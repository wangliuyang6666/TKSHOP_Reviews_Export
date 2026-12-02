import { newer } from './update-package.ts';
import type { UpdateState } from './update-store.ts';
import { isMsg, msg, Problem, toMsg, type Msg } from './message.ts';
import { onLocaleChange, setMsg, t } from './i18n/dom.ts';

const now = document.querySelector<HTMLButtonElement>('#update-now')!;
const settings = document.querySelector<HTMLButtonElement>('#update-settings')!;
const versionText = document.querySelector<HTMLElement>('#update-version')!;
const note = document.querySelector<HTMLElement>('#update-note')!;
const manifest = chrome.runtime.getManifest();
interface View {
  state: UpdateState;
  current: string;
  bound: boolean;
}
let view: View | undefined;
let failure: Msg | undefined;
let target: string | undefined;
let needsFolder = false;
let generation = 0;
function openSettings() {
  const url = new URL('setup.html', chrome.runtime.getURL(manifest.side_panel!.default_path!)).href;
  void chrome.tabs.create({ url }).catch((e) => {
    failure = toMsg(e);
    render();
  });
}
function render() {
  if (failure) setMsg(note, failure, 'error');
  if (!view) return;
  const { state: s, current, bound } = view;
  target = s.pending?.version ?? s.latest;
  const available = !!target && newer(target, current);
  const stage = s.pending?.stage;
  needsFolder = stage === 'permission' || !bound;
  settings.textContent = t(bound ? 'update.settings.manage' : 'update.settings.set');
  versionText.textContent = available
    ? t('update.available', { target: target!, current })
    : t('update.current', { current });
  if (!failure) {
    const status = s.pending
      ? s.pending.notice
      : (s.checkProblem ??
        (s.installed === current
          ? msg('update.installed', { current })
          : !bound
            ? msg('update.bindHint')
            : undefined));
    setMsg(note, status, stage === 'failed' ? 'error' : 'info');
    // Releases up to 0.3.0 stored these two as rendered text.
    if (!status) note.textContent = s.pending ? (s.pending.note ?? '') : (s.checkError ?? '');
  }
  now.hidden = !available || (!!stage && !['permission', 'failed'].includes(stage));
  now.textContent = t(
    stage === 'permission'
      ? 'update.authorize'
      : stage === 'failed'
        ? 'update.retry'
        : 'update.now',
  );
}
async function refresh(action = 'view', version?: string) {
  const id = ++generation;
  try {
    const data = await chrome.runtime.sendMessage({ channel: 'tk-update', action, version });
    if (id !== generation) return;
    if (!data?.ok) throw new Problem(isMsg(data?.error) ? data.error : msg('update.error.noState'));
    view = data;
    failure = undefined;
  } catch (e) {
    if (id !== generation) return;
    failure = toMsg(e);
  }
  now.disabled = false;
  render();
}
export function initUpdateUi() {
  document.querySelector<HTMLImageElement>('#brand-icon')!.src = chrome.runtime.getURL(
    manifest.icons!['48'],
  );
  settings.onclick = openSettings;
  now.onclick = () => {
    if (!target || now.disabled) return;
    now.disabled = true;
    if (needsFolder) openSettings();
    void refresh('confirm', target);
  };
  chrome.runtime.onMessage.addListener((event) => {
    if (event?.channel === 'tk-update-changed') void refresh();
  });
  onLocaleChange(render);
  void refresh('open');
}
