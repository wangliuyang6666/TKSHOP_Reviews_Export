import { problem, reviewClass, type MediaIssue, type Review } from './core.ts';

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
    throw new Error('该图片地址超出扩展可匿名检查的媒体域名。');
  }
  // Okendo separates attachments with a literal comma. Verify the encoded URL we will actually export.
  return u.href.replaceAll(',', '%2C');
}
export function imageFormat(b: Uint8Array): 'jpeg' | 'png' | 'webp' | 'heic' | null {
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
async function check(url: string, fetcher: Fetcher) {
  const res = await fetcher(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.timeout(18000),
  });
  if (!res.ok || res.status === 206) throw new Error('匿名读取返回 HTTP ' + res.status + '。');
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const blob = await res.blob();
  const format = imageFormat(new Uint8Array(await blob.slice(0, 160).arrayBuffer()));
  const compatible: Record<string, string[]> = {
    jpeg: ['image/jpeg', 'image/jpg'],
    png: ['image/png'],
    webp: ['image/webp'],
    heic: ['image/heic', 'image/heif', 'image/heic-sequence'],
  };
  if (!format || (type && type !== 'application/octet-stream' && !compatible[format].includes(type)))
    throw new Error('文件格式或响应类型不是受支持的买家图片。');
  if (format !== 'heic' && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { resizeWidth: 1, resizeHeight: 1 });
      bitmap.close();
    } catch {
      throw new Error('图片文件未能完整解码，请重试或选择该条仅导正文。');
    }
  }
  return format;
}
export async function resolveImage(source: string, fetcher: Fetcher = fetch): Promise<string> {
  const url = imageUrl(source);
  if ((await check(url, fetcher)) !== 'webp') return url;
  const converted = new URL('https://wsrv.nl/');
  converted.searchParams.set('url', url);
  converted.searchParams.set('output', 'jpg');
  if ((await check(converted.href, fetcher)) !== 'jpeg') throw new Error('转换服务没有返回 JPEG。');
  return converted.href;
}
export async function inspectImages(
  rows: Review[],
  omit: Set<string>,
  fetcher: Fetcher = fetch,
  progress?: (done: number, total: number) => void,
) {
  const eligible = rows.filter((r) => reviewClass(r) === 'eligible' && !omit.has(r.id));
  const urls = [...new Set(eligible.flatMap((r) => r.images))];
  const resolved = new Map<string, string>(),
    errors = new Map<string, string>();
  let next = 0,
    done = 0;
  async function worker() {
    while (next < urls.length) {
      const src = urls[next++];
      try {
        resolved.set(src, await resolveImage(src, fetcher));
      } catch (error) {
        errors.set(src, problem(error));
      }
      progress?.(++done, urls.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, urls.length) }, worker));
  const issues: MediaIssue[] = [];
  for (const row of eligible) {
    const failed = row.images.flatMap((url, i) => (errors.has(url) ? [i + 1] : []));
    if (failed.length)
      issues.push({
        id: row.id,
        name: row.name,
        date: row.date,
        images: failed,
        reason: errors.get(row.images[failed[0] - 1])!,
      });
  }
  return { resolved, issues };
}
