import { ARM, REPLY } from './source.ts';
import { ChangedPage, isDate, tiktokId, type ReviewPage } from './core.ts';
import { fail, isMsg, msg, Problem, toMsg, type Msg } from './message.ts';

const recent = /^(most recent|recent|newest(?: first)?|latest|時間最近|最近|最新|时间最近)$/i;
const recommended = /^(recommended|most relevant|推薦|推荐)$/i;
const next = /^(next(?: page)?|下一個|下一个|下一頁|下一页)$/i;
const prev = /^(previous(?: page)?|prev|上一個|上一个|上一頁|上一页)$/i;
const reset =
  /^(reset(?: all)? filters?|clear(?: all)? filters?|重設篩選條件|重置筛选条件|重置筛选)$/i;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let activeRead: { key: string; controller: AbortController } | undefined;
const section = () => document.querySelector<HTMLElement>('#pdp-review-section');
const visible = (e: HTMLElement) => e.getClientRects().length > 0;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
function challenge() {
  const elements = document.querySelectorAll<HTMLElement>(
    'iframe[src*="captcha"],[id="captcha_container"],[id="secsdk-captcha-drag-wrapper"],[role="dialog"]',
  );
  return [...elements].some(
    (e) =>
      visible(e) &&
      (e.matches('iframe,[id*="captcha"]') ||
        /verify you are human|security check|complete the verification|安全驗證|安全验证|完成驗證|完成验证/i.test(
          e.innerText,
        )),
  );
}
async function until<T>(
  fn: () => T | undefined | null | false,
  message: Msg,
  ms = 9000,
): Promise<T> {
  const deadline = Date.now() + ms;
  do {
    activeRead?.controller.signal.throwIfAborted();
    if (challenge()) throw fail('error.challenge');
    const value = fn();
    if (value) return value;
    await wait(140);
  } while (Date.now() < deadline);
  throw new Problem(message);
}
function textControl(root: ParentNode, pattern: RegExp) {
  const nodes = [...root.querySelectorAll<HTMLElement>('button,[role="option"],a,span,div')];
  return (
    nodes.find((e) => e.childElementCount === 0 && visible(e) && pattern.test(norm(e.innerText))) ??
    nodes.find((e) => visible(e) && pattern.test(norm(e.innerText)))
  );
}
function press(e: HTMLElement) {
  e.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  e.click();
}
function sortControl() {
  return [
    ...(section()?.querySelectorAll<HTMLElement>('[data-testid="tux-web-select"]') ?? []),
  ].find(
    (e) => visible(e) && (recent.test(norm(e.innerText)) || recommended.test(norm(e.innerText))),
  );
}
async function chooseSort(pattern: RegExp) {
  const control = await until(sortControl, msg('error.noSort'));
  press(control);
  const option = await until(
    () => {
      for (const dialog of document.querySelectorAll('[role="dialog"],[role="listbox"]')) {
        const match = textControl(dialog, pattern);
        if (match) return match;
      }
    },
    msg('error.noSortOption'),
    3500,
  );
  // Scrolling a floating menu item can dismiss its portal before the click reaches it.
  const item = option.closest<HTMLElement>('.tux-menu-item');
  (item?.querySelector<HTMLElement>('[class*="interaction-container"]') ?? option).click();
  await until(
    () => pattern.test(norm(sortControl()?.innerText ?? '')),
    msg('error.sortNotUpdated'),
  );
}
function activeMarker() {
  return section()?.querySelector<HTMLElement>(
    '[aria-current="page"],.Headline-Semibold.background-color-UIText1',
  );
}
function activeIndex() {
  const marker = activeMarker();
  return marker && /^\d+$/.test(marker.innerText.trim()) ? Number(marker.innerText.trim()) : null;
}
function atLastPage(): boolean {
  const marker = activeMarker();
  if (!marker || !visible(marker) || marker.nextElementSibling) return false;
  const forward = marker.parentElement?.nextElementSibling;
  // The shop styles its Next control as inactive without setting a disabled attribute.
  return (
    forward instanceof HTMLElement &&
    visible(forward) &&
    next.test(norm(forward.innerText)) &&
    forward.matches(':disabled,[aria-disabled="true"],.text-color-UITextPlaceholder')
  );
}
function totalInView(root: HTMLElement): number | null {
  for (const el of root.querySelectorAll<HTMLElement>('div,span,h2,h3,p')) {
    if (el.childElementCount || !visible(el)) continue;
    const label = norm(el.innerText);
    const match =
      /^([\d,]+)\s*(?:global (?:reviews?|ratings?)|全球評[論價]|全球评[论价])$/i.exec(label) ??
      /^(?:showing|displaying)\s+[\d,]+\s+(?:of|out of)\s+([\d,]+)\s+reviews?$/i.exec(label);
    if (match) return Number(match[1].replaceAll(',', ''));
  }
  return null;
}
function allFiltersSelected(root: HTMLElement) {
  const hasAll = [...root.querySelectorAll<HTMLElement>('[data-testid="tux-web-select"]')].some(
    (el) => /^(?:all(?: reviews| ratings)?|全部|所有評論|所有评论)$/i.test(norm(el.innerText)),
  );
  if (!hasAll) return false;
  const total = totalInView(root);
  if (total === null) return false;
  // The count beside Reset reflects the rating, media and verified-purchase filters together.
  return [...root.querySelectorAll<HTMLElement>('div,span,p')].some((el) => {
    if (el.childElementCount || !visible(el)) return false;
    const label = norm(el.innerText);
    if (!/^(?:showing|displaying|顯示|显示)/i.test(label)) return false;
    const numbers = label.match(/[\d,]+/g)?.map((n) => Number(n.replaceAll(',', '')));
    return numbers?.length === 2 && numbers.every((n) => n === total);
  });
}
function renderedPage(packet: ReviewPage): boolean {
  const root = section();
  if (!root || totalInView(root) !== packet.total) return false;
  const index = activeIndex();
  if (index !== packet.index && !(index === null && packet.index === 1 && !packet.more))
    return false;
  const cards = [...root.querySelectorAll<HTMLElement>('[aria-label^="Rating:"]')]
    .map((stars) => stars.parentElement)
    .filter((e): e is HTMLElement => !!e?.matches('.flex.flex-col.gap-12') && visible(e));
  if (cards.length !== packet.reviews.length) return false;
  return cards.every((card, i) => {
    const row = packet.reviews[i];
    const name = norm(card.firstElementChild?.textContent ?? '');
    if (row.name && !name.includes(norm(row.name))) return false;
    if (
      row.rating !== null &&
      !card.querySelector('[aria-label^="Rating: ' + row.rating + ' out of"]')
    )
      return false;
    // Use the day actually displayed by the shop, including at timezone boundaries.
    const day = [...card.children].map((e) => e.textContent?.trim() ?? '').find(isDate);
    if (day) row.date = day;
    return true;
  });
}
async function capture(
  product: string,
  index: number,
  action: () => Promise<void> | void,
  sort: 1 | 2 | 'either' = 2,
): Promise<ReviewPage> {
  const token = crypto.randomUUID();
  let page: ReviewPage | undefined;
  let issue: Msg | undefined;
  const onReply = (event: Event) => {
    try {
      const data = JSON.parse((event as CustomEvent<string>).detail);
      if (data.token !== token) return;
      if (data.error) issue = isMsg(data.error) ? data.error : msg('error.unreadableReply');
      else page = data.page;
    } catch {
      issue = msg('error.unreadableReply');
    }
  };
  document.addEventListener(REPLY, onReply);
  document.dispatchEvent(
    new CustomEvent(ARM, { detail: JSON.stringify({ token, product, page: index, sort }) }),
  );
  try {
    await action();
    return await until(
      () => {
        if (issue) throw new Problem(issue);
        if (tiktokId(location.href) !== product) throw fail('error.leftProduct');
        if (page && page.product === product && page.index === index && renderedPage(page)) {
          return { ...page, atLastPage: page.more && atLastPage() };
        }
      },
      msg('error.pageNotVerified', { page: index }),
      14000,
    );
  } finally {
    document.removeEventListener(REPLY, onReply);
    document.dispatchEvent(new CustomEvent(ARM, { detail: 'null' }));
  }
}
export interface PageCommand {
  channel: 'tk-page';
  action: 'ping' | 'read' | 'stop';
  key: string;
  product: string;
  index: number;
  verify?: boolean;
  expectedTotal?: number | null;
}
async function firstPage(product: string, root: HTMLElement): Promise<ReviewPage> {
  if (totalInView(root) === 0 && !root.querySelector('[aria-label^="Rating:"]') && !sortControl()) {
    return { index: 1, product, total: 0, more: false, reviews: [] };
  }
  const clear = textControl(root, reset);
  if (clear && !allFiltersSelected(root)) {
    // Reset re-fetches the first page. Wait for all filters to clear before choosing a sort.
    await capture(product, 1, () => press(clear), 'either');
  }
  const sort = await until(sortControl, msg('error.noSortControl'));
  if (recent.test(norm(sort.innerText))) {
    await capture(product, 1, () => chooseSort(recommended), 1);
  }
  return capture(product, 1, () => chooseSort(recent));
}
async function savedPage(cmd: PageCommand, root: HTMLElement): Promise<ReviewPage> {
  const checkTotal = (total: number | null) => {
    if (total !== null && cmd.expectedTotal != null && total !== cmd.expectedTotal) {
      throw new ChangedPage(msg('error.totalChangedTo', { from: cmd.expectedTotal, to: total }));
    }
  };
  checkTotal(totalInView(root));
  const clear = textControl(root, reset);
  if (!recent.test(norm(sortControl()?.innerText ?? '')) || (clear && !allFiltersSelected(root))) {
    const first = await firstPage(cmd.product, root);
    checkTotal(first.total);
    if (cmd.index === 1) return first;
  }
  let index = activeIndex();
  if (index === null && cmd.index === 1) return firstPage(cmd.product, root);
  if (index === cmd.index && index === 1) return firstPage(cmd.product, root);
  // Re-read the checkpoint from the site. Buttons such as 1 and the last page often
  // let us reach a distant page in two clicks even when the intervening links are collapsed.
  while (index !== null) {
    const marker = activeMarker();
    const distance = Math.abs(index - cmd.index);
    const choices = [...(marker?.parentElement?.children ?? [])]
      .filter((el): el is HTMLElement => el instanceof HTMLElement && visible(el))
      .map((el) => ({
        el,
        page: /^\d+$/.test(el.innerText.trim()) ? Number(el.innerText.trim()) : 0,
      }))
      .filter((c) => c.page > 0 && Math.abs(c.page - cmd.index) < distance)
      .sort((a, b) => Math.abs(a.page - cmd.index) - Math.abs(b.page - cmd.index));
    const direction = index < cmd.index ? 1 : -1;
    const to = choices[0]?.page ?? index + direction;
    const button = choices[0]?.el ?? textControl(root, direction > 0 ? next : prev);
    if (!button || to < 1) break;
    const page = await capture(cmd.product, to, () => press(button));
    checkTotal(page.total);
    if (to === cmd.index) return page;
    index = to;
  }
  throw fail('error.cannotLocatePage', { page: cmd.index });
}
async function read(cmd: PageCommand): Promise<ReviewPage> {
  if (!cmd.product || tiktokId(location.href) !== cmd.product) throw fail('error.returnToProduct');
  const root = await until(section, msg('error.noReviewsSection'), 12000);
  if (cmd.verify) return savedPage(cmd, root);
  if (cmd.index === 1) return firstPage(cmd.product, root);
  if (!recent.test(norm(sortControl()?.innerText ?? '')) || activeIndex() !== cmd.index - 1) {
    throw fail('error.sortOrPageChanged');
  }
  const forward = textControl(root, next);
  if (!forward) throw fail('error.noNextPage');
  return capture(cmd.product, cmd.index, () => press(forward));
}
chrome.runtime.onMessage.addListener((cmd: PageCommand, _sender, respond) => {
  if (cmd.channel !== 'tk-page') return;
  if (cmd.action === 'ping') {
    respond({ ok: true, busy: !!activeRead });
    return;
  }
  if (cmd.action === 'stop') {
    if (activeRead?.key === cmd.key) activeRead.controller.abort(fail('error.readStopped'));
    respond({ ok: true });
    return;
  }
  if (activeRead) {
    respond({ ok: false, error: msg('error.pageBusy') });
    return;
  }
  activeRead = { key: cmd.key, controller: new AbortController() };
  void read(cmd)
    .then(
      (page) => respond({ ok: true, page }),
      (e) => respond({ ok: false, error: toMsg(e), changed: e instanceof ChangedPage }),
    )
    .finally(() => {
      activeRead = undefined;
    });
  return true;
});
