import {
  isVersion,
  maxZipSize,
  repository,
  textOf,
  verifiedFiles,
  verifiedMetadata,
} from './update-package.ts';
import { signingPublicKey } from './update-key.ts';

const releases = 'https://github.com/' + repository + '/releases/';

export class ReleaseNetworkError extends Error {
  retryAt: number;
  constructor(message: string, retryAt = 0) {
    super(message);
    this.retryAt = retryAt;
  }
}
async function bytesAt(url: string, limit: number) {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    throw new ReleaseNetworkError('暂时无法连接 GitHub。');
  }
  if (!response.ok) {
    const retry = response.headers.get('retry-after');
    const delay =
      retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry ?? '');
    const reset =
      response.headers.get('x-ratelimit-remaining') === '0'
        ? Number(response.headers.get('x-ratelimit-reset')) * 1000
        : 0;
    throw new ReleaseNetworkError(
      'GitHub 返回 HTTP ' + response.status + '。',
      Math.max(delay || 0, reset || 0),
    );
  }
  const allowed = [
    'github.com',
    'release-assets.githubusercontent.com',
    'objects.githubusercontent.com',
  ];
  const final = new URL(response.url);
  if (final.protocol !== 'https:' || !allowed.includes(final.hostname))
    throw new Error('附件来源与发布仓库不符。');
  if (!response.body || Number(response.headers.get('content-length')) > limit)
    throw new Error('发行附件超过大小限制。');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read().catch(() => {
      throw new ReleaseNetworkError('下载中断。');
    });
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new Error('发行附件超过大小限制。');
    }
    chunks.push(value);
  }
  const buffer = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.length;
  }
  return buffer;
}
export async function latestVersion() {
  const info = await bytesAt(releases + 'latest/download/update.json', 4096);
  const version: unknown = JSON.parse(textOf(info))?.version;
  if (!isVersion(version)) throw new Error('正式版更新清单缺少有效版本号。');
  // Pin the signature request to the candidate tag even if "latest" changes between requests.
  const signature = await bytesAt(releases + 'download/v' + version + '/update.sig', 64);
  return (await verifiedMetadata(info, signature, signingPublicKey, version)).version;
}
export async function downloadRelease(version: string) {
  if (!isVersion(version)) throw new Error('无效的更新版本。');
  const base = releases + 'download/v' + version + '/';
  const [info, signature] = await Promise.all([
    bytesAt(base + 'update.json', 4096),
    bytesAt(base + 'update.sig', 64),
  ]);
  const metadata = await verifiedMetadata(info, signature, signingPublicKey, version);
  return verifiedFiles(
    await bytesAt(base + metadata.asset, Math.min(metadata.size, maxZipSize)),
    metadata,
  );
}
