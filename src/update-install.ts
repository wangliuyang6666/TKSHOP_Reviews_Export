import { digest, textOf } from './update-package.ts';
import { fail } from './message.ts';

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
  if (manifest.name !== 'TikTok Shop Reviews Exporter') throw fail('update.error.wrongFolder');
  const token = crypto.randomUUID();
  const name = 'tkshop-directory-' + token + '.txt';
  const file = await folder.getFileHandle(name, { create: true });
  try {
    await writeBytes(file, new TextEncoder().encode(token));
    if ((await readMarker(name)) !== token) throw fail('update.error.notLoadedFolder');
  } finally {
    await folder.removeEntry(name);
  }
}
const has = (folder: FileSystemDirectoryHandle, file: string) =>
  folder.getFileHandle(file).then(
    () => true,
    () => false,
  );
type Listed = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
// The install folder is easy to miss by one level: the ZIP often unpacks into a wrapper
// folder, and the folder itself holds only manifest.json and versions/. A choice one level
// too high is corrected here. One that is too deep cannot be, because a handle has no
// parent, so it is named instead.
export async function installFolder<F extends FileSystemDirectoryHandle>(
  chosen: F,
  readMarker: (name: string) => Promise<string>,
): Promise<F> {
  if (await has(chosen, 'manifest.json')) {
    await verifyDirectory(chosen, readMarker);
    return chosen;
  }
  if (chosen.name === 'versions' || (await has(chosen, 'worker.js')))
    throw fail('update.error.insideFolder', { name: chosen.name });
  let seen = 0;
  for await (const entry of (chosen as unknown as Listed).values()) {
    if (entry.kind !== 'directory') continue;
    if (++seen > 200) break;
    const inner = entry as F;
    if (!(await has(inner, 'manifest.json'))) continue;
    try {
      await verifyDirectory(inner, readMarker);
      return inner;
    } catch {
      // Another extension, or a second copy of this one that Chrome does not load.
    }
  }
  throw fail('update.error.noExtension', { name: chosen.name });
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
  if (oldVersion !== current && oldText !== newText) throw fail('update.error.versionMoved');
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
        throw fail('update.error.verifyWrite');
    }
    await progress(++done, entries.length);
  }
  if (oldText !== newText) {
    if ((await (await rootFile.getFile()).text()) !== oldText)
      throw fail('update.error.folderModified');
    await beforeSwitch(oldText);
    await writeBytes(rootFile, files['manifest.json']);
  }
  if ((await (await rootFile.getFile()).text()) !== newText)
    throw fail('update.error.manifestWrite');
}
