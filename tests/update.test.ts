import assert from 'node:assert/strict';
import test from 'node:test';
import { zipSync } from 'fflate';
import {
  digest,
  isVersion,
  newer,
  packageName,
  repository,
  verifiedFiles,
  verifiedMetadata,
} from '../src/update-package.ts';
import { installFiles, installFolder, verifyDirectory } from '../src/update-install.ts';
import { confirmUpdate, waitReason, type UpdateState } from '../src/update-store.ts';

const encode = (s: string) => new TextEncoder().encode(s);
const version = '0.3.1';
const prefix = 'versions/' + version + '/';
const manifest = {
  name: 'TikTok Shop Reviews Exporter',
  manifest_version: 3,
  version,
  background: { service_worker: prefix + 'worker.js' },
  side_panel: { default_path: prefix + 'panel.html' },
};
const files: Record<string, Uint8Array> = { 'manifest.json': encode(JSON.stringify(manifest)) };
for (const name of ['worker.js', 'panel.html', 'setup.html', 'offscreen.html'])
  files[prefix + name] = encode('fixture ' + name);
const zip = zipSync(files);
const metadata = {
  product: repository,
  version,
  asset: packageName(version),
  size: zip.length,
  sha256: await digest(zip),
};

test('stable versions use numeric Chrome components and user confirmation is idempotent', () => {
  assert.equal(newer('0.10.0', '0.3.9'), true);
  for (const value of ['v0.3.1', '0.3.1-beta', '0.03.1', '0.65536.0', '0.0.0'])
    assert.equal(isVersion(value), false);
  assert.equal(newer(version, version), false);
  const state: UpdateState = { latest: version };
  confirmUpdate(state, version);
  state.pending!.stage = 'writing';
  confirmUpdate(state, version);
  assert.equal(state.pending!.stage, 'writing');
  assert.throws(() => confirmUpdate(state, '0.4.0'));
  for (const phase of ['checking', 'collecting', 'downloading']) assert.ok(waitReason(phase));
  for (const phase of ['ready', 'paused', undefined]) assert.equal(waitReason(phase), null);
});
test('signatures bind product, version and exact archive; invalid ZIP entries are rejected', async () => {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const publicKey = Buffer.from(await crypto.subtle.exportKey('spki', keys.publicKey)).toString(
    'base64',
  );
  const bytes = encode(JSON.stringify(metadata));
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, bytes),
  );
  assert.deepEqual(await verifiedMetadata(bytes, signature, publicKey, version), metadata);
  // Node's Buffer.slice() may share a larger slab, including bytes outside the signed view.
  const padded = (data: Uint8Array) =>
    Buffer.concat([Buffer.alloc(7), data, Buffer.alloc(9)]).subarray(7, 7 + data.byteLength);
  assert.deepEqual(
    await verifiedMetadata(padded(bytes), padded(signature), publicKey, version),
    metadata,
  );
  assert.equal(await digest(padded(zip)), metadata.sha256);
  await assert.rejects(verifiedMetadata(bytes, signature, publicKey, '0.4.0'));
  await assert.rejects(verifiedMetadata(encode('{}'), signature, publicKey, version));
  signature[0] ^= 1;
  await assert.rejects(verifiedMetadata(bytes, signature, publicKey, version));
  assert.deepEqual(Object.keys((await verifiedFiles(zip, metadata)).files), Object.keys(files));
  const damaged = zip.slice();
  damaged[10] ^= 1;
  await assert.rejects(verifiedFiles(damaged, metadata), /update\.error\.digest/);
  for (const bad of [
    '../outside',
    prefix + '../escape',
    prefix + 'CON.txt',
    'versions/0.3.0/worker.js',
    prefix + 'PANEL.html',
  ]) {
    const data = zipSync({ ...files, [bad]: encode('x') });
    await assert.rejects(
      verifiedFiles(data, { ...metadata, size: data.length, sha256: await digest(data) }),
    );
  }
});
function directory(initial: Record<string, Uint8Array>) {
  const disk = new Map(Object.entries(initial));
  let failOn = '';
  function at(base: string): FileSystemDirectoryHandle {
    return {
      kind: 'directory',
      name: base.split('/').at(-2) ?? '',
      values: async function* () {
        const names = new Set<string>();
        for (const path of disk.keys())
          if (path.startsWith(base) && path.slice(base.length).includes('/'))
            names.add(path.slice(base.length).split('/')[0]);
        for (const name of names) yield at(base + name + '/');
      },
      getDirectoryHandle: async (name: string) => at(base + name + '/'),
      removeEntry: async (name: string) => {
        disk.delete(base + name);
      },
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        const path = base + name;
        if (!disk.has(path)) {
          if (!options?.create) throw new DOMException('Missing', 'NotFoundError');
          disk.set(path, new Uint8Array());
        }
        return {
          getFile: async () => new File([disk.get(path)!], name),
          createWritable: async () => {
            let bytes: Uint8Array;
            return {
              write: async (a: ArrayBuffer) => {
                bytes = new Uint8Array(a);
              },
              close: async () => {
                if (failOn === path) throw Error('disk full');
                disk.set(path, bytes);
              },
              abort: async () => {},
            };
          },
        };
      },
    } as unknown as FileSystemDirectoryHandle;
  }
  return {
    root: at(''),
    at,
    disk,
    fail: (path: string) => {
      failOn = path;
    },
  };
}
test('only the loaded directory passes the marker check; probes are removed', async () => {
  const first = directory(files),
    duplicate = directory(files);
  const read = async (name: string) => new TextDecoder().decode(first.disk.get(name));
  await verifyDirectory(first.root, read);
  await assert.rejects(verifyDirectory(duplicate.root, read), /update\.error\.notLoadedFolder/);
  assert.equal(first.disk.size, Object.keys(files).length);
  assert.equal(duplicate.disk.size, first.disk.size);
});
test('a folder chosen one level too high is corrected, and one too deep is named', async () => {
  const other = encode(JSON.stringify({ ...manifest, name: 'Another extension' }));
  const outer = directory({
    'notes.txt': encode('x'),
    'other/manifest.json': other,
    ...Object.fromEntries(
      Object.entries(files).map(([path, bytes]) => ['unpacked/' + path, bytes]),
    ),
  });
  const size = outer.disk.size;
  const read = async (name: string) => new TextDecoder().decode(outer.disk.get('unpacked/' + name));
  assert.equal((await installFolder(outer.root, read)).name, 'unpacked');
  assert.equal((await installFolder(outer.at('unpacked/'), read)).name, 'unpacked');
  for (const inside of ['unpacked/versions/', 'unpacked/' + prefix])
    await assert.rejects(installFolder(outer.at(inside), read), /update\.error\.insideFolder/);
  await assert.rejects(installFolder(outer.at('other/'), read), /update\.error\.wrongFolder/);
  // A second copy that Chrome does not load is not accepted in place of the loaded one.
  const copy = directory(
    Object.fromEntries(Object.entries(files).map(([path, bytes]) => ['copy/' + path, bytes])),
  );
  await assert.rejects(installFolder(copy.root, read), /update\.error\.noExtension/);
  assert.equal(outer.disk.size, size);
  assert.equal(copy.disk.size, Object.keys(files).length);
});
test('interruption preserves active files and the old manifest until a verified retry commits', async () => {
  const old = JSON.stringify({ ...manifest, version: '0.3.0' });
  const d = directory({
    'manifest.json': encode(old),
    'versions/0.3.0/worker.js': encode('original'),
  });
  const saved: string[] = [];
  const apply = () =>
    installFiles(
      d.root,
      files,
      '0.3.0',
      async (text) => {
        saved.push(text);
      },
      async () => {},
    );
  d.fail(prefix + 'setup.html');
  await assert.rejects(apply(), /disk full/);
  assert.equal(new TextDecoder().decode(d.disk.get('manifest.json')), old);
  assert.deepEqual(saved, []);
  d.fail('manifest.json');
  await assert.rejects(apply(), /disk full/);
  assert.equal(new TextDecoder().decode(d.disk.get('manifest.json')), old);
  d.fail('');
  await apply();
  await apply();
  assert.equal(saved.at(-1), old);
  assert.equal(new TextDecoder().decode(d.disk.get('versions/0.3.0/worker.js')), 'original');
  assert.deepEqual(d.disk.get('manifest.json'), files['manifest.json']);
});
