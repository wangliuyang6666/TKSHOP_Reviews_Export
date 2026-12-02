import { readInstalledMarker, verifyDirectory } from './update-install.ts';
import { stored, readwrite, saveValue, type Folder } from './update-store.ts';
import { fail, isMsg, msg, Problem, toMsg, type Msg } from './message.ts';
import { initPageLocale, onLocaleChange, setMsg } from './i18n/dom.ts';

const choose = document.querySelector<HTMLButtonElement>('#choose-folder')!;
const restore = document.querySelector<HTMLButtonElement>('#restore-permission')!;
const status = document.querySelector<HTMLElement>('#folder-status')!;
let folder: Folder | undefined;
const manifest = chrome.runtime.getManifest();
document.querySelector<HTMLImageElement>('#brand-icon')!.src = chrome.runtime.getURL(
  manifest.icons!['48'],
);
let current: { message: Msg; tone: string } | undefined;
type PickerWindow = Window & {
  showDirectoryPicker(options: { mode: 'readwrite'; id: string }): Promise<Folder>;
};
function report(message: Msg, tone = 'info') {
  current = { message, tone };
  setMsg(status, message, tone);
}
async function bind(select: () => Promise<Folder>) {
  choose.disabled = restore.disabled = true;
  try {
    const selected = await select();
    await verifyDirectory(selected, readInstalledMarker);
    await saveValue('folder', selected);
    folder = selected;
    const result = await chrome.runtime.sendMessage({ channel: 'tk-update', action: 'bound' });
    if (!result?.ok)
      throw new Problem(isMsg(result?.error) ? result.error : msg('error.noBackground'));
    restore.hidden = true;
    report(msg('setup.bound', { name: selected.name }), 'success');
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') report(msg('setup.cancelled'));
    else report(toMsg(e), 'error');
  } finally {
    choose.disabled = restore.disabled = false;
  }
}
choose.onclick = () =>
  void bind(() =>
    (window as unknown as PickerWindow).showDirectoryPicker({
      mode: 'readwrite',
      id: 'tkshop-install',
    }),
  );
restore.onclick = () =>
  void bind(async () => {
    if (!folder || (await folder.requestPermission(readwrite)) !== 'granted')
      throw fail('setup.needsWrite');
    return folder;
  });
async function loadFolder() {
  folder = await stored<Folder>('folder');
  if (!folder) return;
  restore.hidden = (await folder.queryPermission(readwrite)) === 'granted';
  report(
    msg(restore.hidden ? 'setup.selected' : 'setup.selectedNeedsWrite', { name: folder.name }),
    restore.hidden ? 'success' : 'warning',
  );
}
void initPageLocale()
  .then(() => {
    onLocaleChange(() => current && setMsg(status, current.message, current.tone));
    return loadFolder();
  })
  .catch((e) => report(toMsg(e), 'error'));
