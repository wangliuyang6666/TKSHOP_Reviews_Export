import { readInstalledMarker, verifyDirectory } from './update-install.ts';
import { stored, readwrite, saveValue, type Folder } from './update-store.ts';

const choose = document.querySelector<HTMLButtonElement>('#choose-folder')!;
const restore = document.querySelector<HTMLButtonElement>('#restore-permission')!;
const status = document.querySelector<HTMLElement>('#folder-status')!;
let folder: Folder | undefined;
type PickerWindow = Window & {
  showDirectoryPicker(options: { mode: 'readwrite'; id: string }): Promise<Folder>;
};
async function bind(select: () => Promise<Folder>) {
  choose.disabled = restore.disabled = true;
  try {
    const selected = await select();
    await verifyDirectory(selected, readInstalledMarker);
    await saveValue('folder', selected);
    folder = selected;
    const result = await chrome.runtime.sendMessage({ channel: 'tk-update', action: 'bound' });
    if (!result?.ok) throw new Error(result?.error ?? '后台未响应，请重新打开侧栏。');
    restore.hidden = true;
    status.textContent = '已授权「' + selected.name + '」。可以关闭此页并返回扩展侧栏。';
  } catch (e) {
    status.textContent =
      e instanceof DOMException && e.name === 'AbortError'
        ? '已取消选择。'
        : e instanceof Error
          ? e.message
          : String(e);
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
      throw new Error('需要原安装目录的写入权限。');
    return folder;
  });
async function loadFolder() {
  folder = await stored<Folder>('folder');
  if (!folder) return;
  restore.hidden = (await folder.queryPermission(readwrite)) === 'granted';
  status.textContent =
    '已选择「' + folder.name + '」。' + (restore.hidden ? '写入权限有效。' : '请恢复写入权限。');
}
void loadFolder().catch((e) => {
  status.textContent = String(e);
});
