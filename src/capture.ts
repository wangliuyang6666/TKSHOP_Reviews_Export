import { ARM, REPLY, route, matchesRequest, parseReviewPage, type Arm } from './source.ts';
import { tiktokId } from './core.ts';
import { fail, toMsg } from './message.ts';

// Observe only review responses produced by a user-visible page action during an active read.
let arm: Arm | null = null;
document.addEventListener(ARM, (event) => {
  try {
    const candidate = JSON.parse((event as CustomEvent<string>).detail);
    arm =
      candidate &&
      candidate.product === tiktokId(location.href) &&
      Number.isInteger(candidate.page) &&
      typeof candidate.token === 'string'
        ? candidate
        : null;
  } catch {
    arm = null;
  }
});
function emit(target: Arm, result: object) {
  if (arm?.token !== target.token) return;
  document.dispatchEvent(
    new CustomEvent(REPLY, { detail: JSON.stringify({ token: target.token, ...result }) }),
  );
}
const original = window.fetch;
window.fetch = function (this: Window, input: RequestInfo | URL, init?: RequestInit) {
  const target = arm;
  let metadata: Promise<unknown> | undefined;
  if (target && tiktokId(location.href) === target.product) {
    try {
      const u = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (u.origin === location.origin && u.pathname === route) {
        if (typeof init?.body === 'string') metadata = Promise.resolve(JSON.parse(init.body));
        else if (input instanceof Request)
          metadata = input
            .clone()
            .json()
            .catch(() => null);
      }
    } catch {
      /* Unrelated or differently shaped traffic stays with the page. */
    }
  }
  const response = original.call(this, input, init);
  if (target && metadata) {
    const request = metadata;
    void response
      .then(async (value) => {
        if (arm?.token !== target.token) return;
        const copy = value.clone();
        if (!matchesRequest(await request, target)) return;
        if (!copy.ok) throw fail('error.pageHttp', { status: copy.status });
        emit(target, { page: parseReviewPage(await copy.json(), target.product, target.page) });
      })
      .catch((e) => {
        emit(target, { error: toMsg(e) });
      });
  }
  return response;
};
