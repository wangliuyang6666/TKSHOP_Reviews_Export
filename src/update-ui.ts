import { newer } from './update-package.ts';
import type { UpdateState } from './update-store.ts';

const now = document.querySelector<HTMLButtonElement>('#update-now')!;
const settings = document.querySelector<HTMLButtonElement>('#update-settings')!;
const versionText = document.querySelector<HTMLElement>('#update-version')!;
const note = document.querySelector<HTMLElement>('#update-note')!;
const manifest = chrome.runtime.getManifest();
document.querySelector<HTMLImageElement>('#brand-icon')!.src = chrome.runtime.getURL(
  manifest.icons!['48'],
);
let target: string | undefined;
let needsFolder = false;
let generation = 0;
function openSettings() {
  const url = new URL('setup.html', chrome.runtime.getURL(manifest.side_panel!.default_path!)).href;
  void chrome.tabs.create({ url }).catch((e) => {
    note.textContent = String(e);
  });
}
async function refresh(action = 'view', version?: string) {
  const id = ++generation;
  try {
    const data = await chrome.runtime.sendMessage({ channel: 'tk-update', action, version });
    if (id !== generation) return;
    if (!data?.ok) throw new Error(data?.error ?? '无法读取更新状态。');
    const s: UpdateState = data.state;
    target = s.pending?.version ?? s.latest;
    const available = !!target && newer(target, data.current);
    const stage = s.pending?.stage;
    needsFolder = stage === 'permission' || !data.bound;
    settings.textContent = data.bound ? '管理更新目录' : '设置更新目录';
    versionText.textContent = available
      ? '有新版本 v' + target + '（当前 v' + data.current + '）'
      : '当前版本 v' + data.current;
    note.textContent =
      s.pending?.note ??
      (s.checkError ||
        (s.installed === data.current
          ? '已成功更新到 v' + data.current + '。'
          : !data.bound
            ? '授权原安装目录后，即可一键更新。'
            : ''));
    now.hidden = !available || (!!stage && !['permission', 'failed'].includes(stage));
    now.disabled = false;
    now.textContent =
      stage === 'permission' ? '授权并继续更新' : stage === 'failed' ? '重试更新' : '立即更新';
  } catch (e) {
    if (id === generation) {
      note.textContent = e instanceof Error ? e.message : String(e);
      now.disabled = false;
    }
  }
}
settings.onclick = openSettings;
now.onclick = () => {
  if (!target || now.disabled) return;
  now.disabled = true;
  if (needsFolder) openSettings();
  void refresh('confirm', target);
};
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.channel === 'tk-update-changed') void refresh();
});
void refresh('open');
