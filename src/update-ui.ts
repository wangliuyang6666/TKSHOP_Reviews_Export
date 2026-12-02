import { newer } from './update-package.ts';
import type { UpdateState } from './update-store.ts';
import { isMsg, msg, Problem, toMsg, type Msg } from './message.ts';
import { onLocaleChange, setMsg, show, t } from './i18n/dom.ts';

const query = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const banner = query('#update-banner');
const title = query('#update-title');
const note = query('#update-note');
const now = query<HTMLButtonElement>('#update-now');
const dismiss = query<HTMLButtonElement>('#update-dismiss');
const settings = query<HTMLButtonElement>('#update-settings');
const versionText = query('#update-version');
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
// The banner appears only when there is something to do or to confirm. The footer always
// shows the installed version, and carries a failed background check as a quiet hint.
function render() {
  versionText.textContent = 'v' + (view?.current ?? manifest.version);
  if (!view) {
    banner.hidden = !failure;
    banner.dataset.tone = 'error';
    setMsg(note, failure, 'error');
    return;
  }
  const { state: s, current, bound } = view;
  target = s.pending?.version ?? s.latest;
  const available = !!target && newer(target, current);
  const stage = s.pending?.stage;
  const installed = s.installed === current && !s.pending && !available;
  needsFolder = stage === 'permission' || !bound;
  title.textContent = available ? t('update.available', { target: target! }) : '';
  const status =
    failure ??
    (s.pending
      ? s.pending.notice
      : installed
        ? msg('update.installed', { current })
        : available && !bound
          ? msg('update.bindHint')
          : undefined);
  const tone = failure || stage === 'failed' ? 'error' : 'info';
  setMsg(note, status, tone);
  // Releases up to 0.3.0 stored this as rendered text.
  if (!status && s.pending?.note) note.textContent = s.pending.note;
  banner.dataset.tone = tone;
  banner.hidden = !(failure || available || s.pending || installed);
  now.hidden = !available || (!!stage && !['permission', 'failed'].includes(stage));
  now.textContent = t(
    stage === 'permission'
      ? 'update.authorize'
      : stage === 'failed'
        ? 'update.retry'
        : 'update.now',
  );
  dismiss.hidden = !installed || !!failure;
  const checkFailed = s.checkProblem ? show(s.checkProblem) : (s.checkError ?? '');
  versionText.title = checkFailed;
  if (checkFailed) versionText.dataset.tone = 'warning';
  else delete versionText.dataset.tone;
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
  settings.onclick = openSettings;
  now.onclick = () => {
    if (!target || now.disabled) return;
    now.disabled = true;
    if (needsFolder) openSettings();
    void refresh('confirm', target);
  };
  dismiss.onclick = () => void refresh('ack');
  chrome.runtime.onMessage.addListener((event) => {
    if (event?.channel === 'tk-update-changed') void refresh();
  });
  onLocaleChange(render);
  render();
  void refresh('open');
}
