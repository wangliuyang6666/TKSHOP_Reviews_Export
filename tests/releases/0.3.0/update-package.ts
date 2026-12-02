// Frozen copy of src/update-package.ts at tag v0.3.0. Do not edit.
// It is the validator that installed 0.3.0 clients run against every later release,
// so tests/package.test.mjs feeds each new package through it.
import { unzipSync } from 'fflate';

export const repository = 'wangliuyang6666/TKSHOP_Reviews_Export';
export const maxZipSize = 8 * 1024 * 1024;
const maxExpandedSize = 24 * 1024 * 1024;
export const packageName = (version: string) => 'TKSHOP-Reviews-Exporter-' + version + '.zip';
export const textOf = (bytes: Uint8Array) =>
  new TextDecoder('utf-8', { fatal: true }).decode(bytes);

export function isVersion(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(value) &&
    value !== '0.0.0' &&
    value.split('.').every((n) => Number(n) <= 65535)
  );
}
export function newer(candidate: string, current: string) {
  if (!isVersion(candidate) || !isVersion(current)) return false;
  const left = candidate.split('.').map(Number);
  const right = current.split('.').map(Number);
  const index = left.findIndex((part, i) => part !== right[i]);
  return index >= 0 && left[index] > right[index];
}
export async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice().buffer);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

export interface ReleaseMetadata {
  product: string;
  version: string;
  asset: string;
  size: number;
  sha256: string;
}
export async function verifiedMetadata(
  bytes: Uint8Array,
  signature: Uint8Array,
  spki: string,
  version: string,
): Promise<ReleaseMetadata> {
  const key = await crypto.subtle.importKey(
    'spki',
    Uint8Array.from(atob(spki), (c) => c.charCodeAt(0)),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  if (
    signature.length !== 64 ||
    !(await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      signature.slice().buffer,
      bytes.slice().buffer,
    ))
  )
    throw new Error('发布签名校验失败，原有版本已保留。');
  const m = JSON.parse(textOf(bytes));
  if (
    !isVersion(version) ||
    m?.product !== repository ||
    m.version !== version ||
    m.asset !== packageName(version) ||
    !Number.isSafeInteger(m.size) ||
    m.size <= 0 ||
    m.size > maxZipSize ||
    !/^[0-9a-f]{64}$/.test(m.sha256)
  )
    throw new Error('签名清单与目标产品或版本不符。');
  return m;
}

function safePath(name: string) {
  return (
    name.length <= 230 &&
    name
      .split('/')
      .every(
        (part) =>
          /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part) &&
          !part.endsWith('.') &&
          !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part),
      )
  );
}
export async function verifiedFiles(zip: Uint8Array, metadata: ReleaseMetadata) {
  if (zip.length !== metadata.size || (await digest(zip)) !== metadata.sha256)
    throw new Error('安装包大小或 SHA-256 不符，原有版本已保留。');
  const prefix = 'versions/' + metadata.version + '/';
  const seen = new Set<string>();
  let size = 0;
  // Our packager writes file entries only. Check central-directory sizes before inflating.
  const files = unzipSync(zip, {
    filter(entry) {
      const name = entry.name;
      size += entry.originalSize;
      if (
        !safePath(name) ||
        (name !== 'manifest.json' && !name.startsWith(prefix)) ||
        seen.has(name.toLowerCase()) ||
        seen.size >= 256 ||
        size > maxExpandedSize ||
        ![0, 8].includes(entry.compression)
      )
        throw new Error('安装包含有不允许的文件路径或超过大小限制。');
      seen.add(name.toLowerCase());
      return true;
    },
  });
  const manifest = JSON.parse(textOf(files['manifest.json'] ?? new Uint8Array()));
  if (
    manifest.name !== 'TikTok Shop Reviews Exporter' ||
    manifest.version !== metadata.version ||
    manifest.manifest_version !== 3 ||
    'key' in manifest
  )
    throw new Error('扩展清单与已签名版本不符。');
  const paths = [
    manifest.background?.service_worker,
    manifest.side_panel?.default_path,
    ...Object.values(manifest.icons ?? {}),
    ...(manifest.content_scripts ?? []).flatMap((s: { js?: string[]; css?: string[] }) => [
      ...(s.js ?? []),
      ...(s.css ?? []),
    ]),
    prefix + 'setup.html',
    prefix + 'offscreen.html',
  ];
  if (
    paths.some(
      (path) => typeof path !== 'string' || !path.startsWith(prefix) || !Object.hasOwn(files, path),
    )
  )
    throw new Error('安装包缺少扩展运行所需的文件。');
  return { files, manifest };
}
