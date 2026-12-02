import type { MediaIssue, Review } from './core.ts';
import { fail, toMsg, type Msg } from './message.ts';
import type { ImageFormat, MediaPolicy } from './formats.ts';

const imageHosts = [
  'ttcdn-us.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'ibytedtos.com',
  'ibyteimg.com',
];
function imageUrl(value: string) {
  const u = new URL(value);
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    !(
      u.hostname === 'cdn.shopify.com' ||
      imageHosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))
    )
  ) {
    throw fail('media.hostNotAllowed');
  }
  // Both app templates separate attachments with a literal comma. Verify the encoded URL we will actually export.
  return u.href.replaceAll(',', '%2C');
}
export function imageFormat(b: Uint8Array): ImageFormat | null {
  const ascii = (start: number, length: number) =>
    String.fromCharCode(...b.slice(start, start + length));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v)) return 'png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  if (ascii(4, 4) === 'ftyp') {
    const boxSize = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0);
    const brands = [ascii(8, 4)];
    for (let i = 16; i + 4 <= Math.min(b.length, boxSize); i += 4) brands.push(ascii(i, 4));
    if (brands.some((brand) => /^(heic|heix|hevc|hevx|heim|heis)$/.test(brand))) return 'heic';
  }
  return null;
}
type Fetcher = typeof fetch;
export interface MediaServices {
  fetcher?: Fetcher;
  signal?: AbortSignal;
  progress?: (done: number, total: number) => void;
}
async function check(url: string, fetcher: Fetcher, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(18000);
  const res = await fetcher(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok || res.status === 206) throw fail('media.http', { status: res.status });
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const blob = await res.blob();
  const format = imageFormat(new Uint8Array(await blob.slice(0, 160).arrayBuffer()));
  const compatible: Record<string, string[]> = {
    jpeg: ['image/jpeg', 'image/jpg'],
    png: ['image/png'],
    webp: ['image/webp'],
    heic: ['image/heic', 'image/heif', 'image/heic-sequence'],
  };
  if (
    !format ||
    (type && type !== 'application/octet-stream' && !compatible[format].includes(type))
  )
    throw fail('media.unsupported');
  if (format !== 'heic' && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { resizeWidth: 1, resizeHeight: 1 });
      bitmap.close();
    } catch {
      throw fail('media.undecodable');
    }
  }
  return { format, blob };
}

async function sameImageAt(
  url: string,
  reference: { format: ImageFormat; blob: Blob },
  fetcher: Fetcher,
  signal?: AbortSignal,
) {
  try {
    const image = await check(url, fetcher, signal);
    if (reference.format !== image.format || reference.blob.size !== image.blob.size) return false;
    const [expected, actual] = await Promise.all([
      reference.blob.arrayBuffer(),
      image.blob.arrayBuffer(),
    ]);
    const bytes = new Uint8Array(actual);
    return new Uint8Array(expected).every((byte, i) => byte === bytes[i]);
  } catch {
    signal?.throwIfAborted();
    return false;
  }
}

// In a nested URL, these characters need escaping for the conversion service to receive the original address.
const nestedDelimiters = /[%&+#,]/;

export async function resolveImage(
  source: string,
  policy: MediaPolicy,
  { fetcher = fetch, signal }: MediaServices = {},
) {
  let url = imageUrl(source);
  const original = await check(url, fetcher, signal);
  const direct = policy.directFormats.includes(original.format);
  const needsEscapes = direct ? url.includes('%') : nestedDelimiters.test(url);
  if (policy.verifyGalleryUrl && needsEscapes) {
    const clean = new URL(url);
    clean.search = '';
    clean.hash = '';
    // Some TikTok URLs work without tracking parameters. Signed URLs may require them or select a different image.
    if (clean.href !== url && (await sameImageAt(clean.href, original, fetcher, signal))) {
      url = clean.href;
    }
  }

  let output = original;
  if (!direct) {
    const converted = new URL(
      policy.verifyGalleryUrl ? 'https://wsrv.nl/buyer-review.jpg' : 'https://wsrv.nl/',
    );
    if (policy.verifyGalleryUrl && !nestedDelimiters.test(url)) {
      converted.search = '?url=' + url + '&output=jpg';
    } else {
      converted.searchParams.set('url', url);
      converted.searchParams.set('output', 'jpg');
    }
    url = converted.href;
    output = await check(url, fetcher, signal);
    if (output.format !== 'jpeg') throw fail('media.notJpeg');
  }

  // Judge.me's gallery re-escapes each percent sign in the imported picture URL.
  if (
    policy.verifyGalleryUrl &&
    url.includes('%') &&
    !(await sameImageAt(url.replaceAll('%', '%25'), output, fetcher, signal))
  ) {
    throw fail('media.galleryMismatch');
  }
  return url;
}
export async function inspectImages(
  rows: Review[],
  policy: MediaPolicy,
  omit: Set<string>,
  services: MediaServices = {},
) {
  const candidates = rows.filter((r) => !omit.has(r.id));
  const urls = [...new Set(candidates.flatMap((r) => r.images))];
  const resolved = new Map<string, string>(),
    errors = new Map<string, Msg>();
  let next = 0,
    done = 0;
  async function worker() {
    while (next < urls.length) {
      services.signal?.throwIfAborted();
      const src = urls[next++];
      try {
        resolved.set(src, await resolveImage(src, policy, services));
      } catch (e) {
        services.signal?.throwIfAborted();
        errors.set(src, toMsg(e));
      }
      services.progress?.(++done, urls.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, urls.length) }, worker));
  const images = new Map<string, string[]>(),
    issues: MediaIssue[] = [];
  for (const r of candidates) {
    const accepted: string[] = [],
      failed: number[] = [];
    for (const [index, src] of r.images.entries()) {
      const url = resolved.get(src);
      if (url) accepted.push(url);
      else failed.push(index + 1);
      if (accepted.length === policy.maxImages) break;
    }
    images.set(r.id, accepted);
    if (failed.length && accepted.length < policy.maxImages) {
      issues.push({
        id: r.id,
        name: r.name,
        date: r.date,
        images: failed,
        reason: '',
        cause: errors.get(r.images[failed[0] - 1])!,
      });
    }
  }
  return { images, issues };
}
