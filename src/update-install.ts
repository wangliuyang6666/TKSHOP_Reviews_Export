import { digest, textOf } from './update-package.ts';

export async function writeBytes(handle: FileSystemFileHandle, bytes: Uint8Array) {
  const stream = await handle.createWritable();
  try {
    await stream.write(bytes.slice().buffer);
    await stream.close();
  } catch (e) {
    await stream.abort().catch(() => {});
    throw e;
  }
}
async function fileBytes(handle: FileSystemFileHandle) {
  return new Uint8Array(await (await handle.getFile()).arrayBuffer());
}
export async function verifyDirectory(
  folder: FileSystemDirectoryHandle,
  readMarker: (name: string) => Promise<string>,
) {
  const manifest = JSON.parse(
    await (await (await folder.getFileHandle('manifest.json')).getFile()).text(),
  );
  if (manifest.name !== 'TikTok Shop Reviews Exporter')
    throw new Error('请选择此扩展原来加载的文件夹。');
  const token = crypto.randomUUID();
  const name = 'tkshop-directory-' + token + '.txt';
  const file = await folder.getFileHandle(name, { create: true });
  try {
    await writeBytes(file, new TextEncoder().encode(token));
    if ((await readMarker(name)) !== token)
      throw new Error('所选文件夹不是 Chrome 当前加载的目录，请选择原安装文件夹。');
  } finally {
    await folder.removeEntry(name);
  }
}
export const readInstalledMarker = async (name: string) => {
  const response = await fetch(chrome.runtime.getURL(name), { cache: 'no-store' }).catch(
    () => null,
  );
  return response?.ok ? response.text() : '';
};
export async function installFiles(
  root: FileSystemDirectoryHandle,
  files: Record<string, Uint8Array>,
  current: string,
  beforeSwitch: (oldManifest: string) => Promise<void>,
  progress: (done: number, total: number) => Promise<void>,
) {
  const rootFile = await root.getFileHandle('manifest.json');
  const oldText = await (await rootFile.getFile()).text();
  const newText = textOf(files['manifest.json']);
  const oldVersion = JSON.parse(oldText).version;
  if (oldVersion !== current && oldText !== newText)
    throw new Error('目录中的版本已改变，请重新加载并核对安装目录。');
  const entries = Object.entries(files).filter(([name]) => name !== 'manifest.json');
  let done = 0;
  for (const [name, contents] of entries) {
    const parts = name.split('/');
    const filename = parts.pop()!;
    let dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
    const file = await dir.getFileHandle(filename, { create: true });
    const expected = await digest(contents);
    if ((await digest(await fileBytes(file))) !== expected) {
      await writeBytes(file, contents);
      if ((await digest(await fileBytes(file))) !== expected)
        throw new Error('文件写后校验失败，请重试更新。');
    }
    await progress(++done, entries.length);
  }
  if (oldText !== newText) {
    if ((await (await rootFile.getFile()).text()) !== oldText)
      throw new Error('安装目录已被其他操作修改。');
    await beforeSwitch(oldText);
    await writeBytes(rootFile, files['manifest.json']);
  }
  if ((await (await rootFile.getFile()).text()) !== newText)
    throw new Error('扩展清单写入失败，请重试更新。');
}
