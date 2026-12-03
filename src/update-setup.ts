import { installFolder, readInstalledMarker } from './update-install.ts';
import { stored, readwrite, saveValue, type Folder } from './update-store.ts';
import { fail, isMsg, msg, Problem, toMsg, type Msg } from './message.ts';
import { initPageLocale, onLocaleChange, setMsg } from './i18n/dom.ts';

const page = document.querySelector<HTMLElement>('main')!;
const choose = document.querySelector<HTMLButtonElement>('#choose-folder')!;
const restore = document.querySelector<HTMLButtonElement>('#restore-permission')!;
const change = document.querySelector<HTMLButtonElement>('#change-folder')!;
const locate = document.querySelector<HTMLButtonElement>('#locate-folder')!;
const zone = document.querySelector<HTMLElement>('#drop-zone')!;
const status = document.querySelector<HTMLElement>('#folder-status')!;
const stepLocate = document.querySelector<HTMLElement>('#step-locate')!;
const stepDrop = document.querySelector<HTMLElement>('#step-drop')!;
const manifest = chrome.runtime.getManifest();
document.querySelector<HTMLImageElement>('#brand-icon')!.src = chrome.runtime.getURL(
  manifest.icons!['48'],
);
// The file manager opens inside the install folder. How to step back out depends on the system.
const platform = navigator.platform.toLowerCase();
document.querySelector<HTMLElement>('#step-drop-body')!.dataset.i18n = platform.startsWith('mac')
  ? 'setup.step2.mac'
  : platform.startsWith('win')
    ? 'setup.step2.win'
    : 'setup.step2.other';

type Phase = 'setup' | 'restore' | 'done';
// `saved` is the folder updates are written to. `offered` was dropped here but Chrome has
// not granted write access to it yet.
let saved: Folder | undefined;
let offered: Folder | undefined;
let current: { message: Msg; tone: string } | undefined;
type PickerWindow = Window & {
  showDirectoryPicker(options: { mode: 'readwrite'; id: string }): Promise<Folder>;
};
function report(message?: Msg, tone = 'info') {
  current = message && { message, tone };
  setMsg(status, message, tone);
}
function enter(phase: Phase) {
  page.dataset.phase = phase;
  for (const node of document.querySelectorAll<HTMLElement>('[data-for]'))
    node.hidden = !node.dataset.for!.split(' ').includes(phase);
  restore.hidden = phase !== 'restore';
}
// Shows where things stand for the saved folder: nothing chosen, access withdrawn, or ready.
async function settle() {
  offered = undefined;
  if (!saved) {
    enter('setup');
    report();
  } else if ((await saved.queryPermission(readwrite)) === 'granted') {
    enter('done');
    report(msg('setup.bound', { name: saved.name }), 'success');
  } else {
    enter('restore');
    report(msg('setup.selectedNeedsWrite', { name: saved.name }), 'warning');
  }
}
async function bind(select: () => Promise<Folder>) {
  choose.disabled = restore.disabled = change.disabled = true;
  try {
    const selected = await installFolder(await select(), readInstalledMarker);
    await saveValue('folder', selected);
    saved = selected;
    const result = await chrome.runtime.sendMessage({ channel: 'tk-update', action: 'bound' });
    if (!result?.ok)
      throw new Problem(isMsg(result?.error) ? result.error : msg('error.noBackground'));
    await settle();
  } catch (e) {
    // A refused request for the saved folder leaves that request on screen. Anything else
    // went wrong with a newly chosen folder, so the steps come back with the reason.
    if (offered || page.dataset.phase !== 'restore') {
      offered = undefined;
      enter('setup');
    }
    if (e instanceof DOMException && e.name === 'AbortError') report(msg('setup.cancelled'));
    else report(toMsg(e), 'error');
  } finally {
    choose.disabled = restore.disabled = change.disabled = false;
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
    const folder = offered ?? saved;
    if (!folder || (await folder.requestPermission(readwrite)) !== 'granted')
      throw fail('setup.needsWrite');
    return folder;
  });
change.onclick = () => {
  offered = undefined;
  enter('setup');
  report();
};
// Chrome does not tell an extension where it was loaded from, but its details page shows the
// path and opens the folder in the file manager. From there the folder can be dragged here.
locate.onclick = () => {
  stepLocate.dataset.state = 'done';
  stepDrop.dataset.state = 'current';
  void chrome.tabs
    .create({ url: 'chrome://extensions/?id=' + chrome.runtime.id })
    .catch((e) => report(toMsg(e), 'error'));
};
type DroppedItem = DataTransferItem & {
  getAsFileSystemHandle(): Promise<FileSystemHandle | null>;
};
const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
async function accept(dropped: Promise<FileSystemHandle | null> | undefined) {
  const handle = await dropped;
  if (handle?.kind !== 'directory') {
    enter('setup');
    return report(msg('setup.notFolder'), 'error');
  }
  const chosen = handle as Folder;
  // Chrome may refuse to ask from a drop, or the person may dismiss the question. Either
  // way the folder is kept, and one click on the button asks again.
  const answer = await chosen.requestPermission(readwrite).catch(() => 'prompt');
  if (answer === 'granted') return bind(async () => chosen);
  offered = chosen;
  enter('restore');
  report(msg('setup.dropped', { name: chosen.name }), 'warning');
}
window.addEventListener('dragover', (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  zone.dataset.active = '';
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) delete zone.dataset.active;
});
window.addEventListener('drop', (e) => {
  if (!carriesFiles(e)) return;
  e.preventDefault();
  delete zone.dataset.active;
  if (choose.disabled) return;
  // The handle has to be requested before the event handler returns.
  const item = [...e.dataTransfer!.items].find((i) => i.kind === 'file') as DroppedItem | undefined;
  void accept(item?.getAsFileSystemHandle()).catch((e) => report(toMsg(e), 'error'));
});
void initPageLocale()
  .then(async () => {
    onLocaleChange(() => setMsg(status, current?.message, current?.tone));
    saved = await stored<Folder>('folder');
    await settle();
  })
  .catch((e) => report(toMsg(e), 'error'));
