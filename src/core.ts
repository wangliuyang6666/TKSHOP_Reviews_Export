export interface Source {
  id: string;
  title: string;
}
export interface Target {
  id: string;
  shop: string;
}
export interface Review {
  id: string;
  product: string;
  name: string;
  body: string;
  rating: number | null;
  date: string;
  country: string;
  variant: string;
  verified: boolean;
  incentivized: boolean;
  images: string[];
}
export interface ReviewPage {
  index: number;
  product: string;
  total: number;
  more: boolean;
  reviews: Review[];
}
export interface Counts {
  eligible: number;
  ratingsOnly: number;
  invalid: number;
  photos: number;
}
export interface MediaIssue {
  id: string;
  name: string;
  date: string;
  images: number[];
  reason: string;
}
export interface Job {
  id: string;
  revision: number;
  tab: number;
  source: Source;
  target: Target;
  phase: 'collecting' | 'paused' | 'ready' | 'checking' | 'downloading';
  page: number;
  total: number | null;
  count: number;
  lastIds: string[];
  counts: Counts;
  note: string;
  issues: MediaIssue[];
  omit: string[];
  blobUrl?: string;
  downloadId?: number;
  exportedPhotos?: number;
  restartReason?: string;
}
export const emptyCounts = (): Counts => ({ eligible: 0, ratingsOnly: 0, invalid: 0, photos: 0 });
export const problem = (e: unknown) => (e instanceof Error ? e.message : String(e));
export function tiktokId(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://shop.tiktok.com') return null;
    return /^\/us\/pdp\/(?:[^/]+\/)?(\d+)\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}
export function parseTarget(value: string): Target {
  try {
    const u = new URL(value.trim());
    const match = /^\/store\/([a-z0-9][a-z0-9-]*)\/products\/([1-9]\d*)(?:\/variants\/\d+)?\/?$/i.exec(
      u.pathname,
    );
    if (u.origin === 'https://admin.shopify.com' && !u.username && !u.password && match) {
      return { shop: match[1], id: match[2] };
    }
  } catch {
    /* Show one operator-friendly error for invalid input. */
  }
  throw new Error('请粘贴 Shopify 后台单个商品的完整链接。');
}
export function reviewClass(r: Review): 'eligible' | 'ratingsOnly' | 'invalid' {
  if (invalidFields(r).length) return 'invalid';
  return r.body.trim() ? 'eligible' : 'ratingsOnly';
}
export function invalidFields(r: Review): string[] {
  const fields: string[] = [];
  if (!r.name.trim()) fields.push('昵称');
  if (r.rating === null || !Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5)
    fields.push('评分');
  if (!isDate(r.date)) fields.push('发布日期');
  return fields;
}
export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value;
}
export function addCounts(counts: Counts, review: Review) {
  const type = reviewClass(review);
  counts[type]++;
  counts.photos += review.images.length;
}
export class ChangedPage extends Error {}
export function advance(job: Job, page: ReviewPage, newRows: Review[]): Job {
  if (
    page.index !== job.page + 1 ||
    page.product !== job.source.id ||
    page.reviews.some((r) => r.product !== job.source.id)
  ) {
    throw new Error('商品或页码与当前任务不一致，请回到原商品后继续。');
  }
  if (!Number.isSafeInteger(page.total) || page.total < 0 || (page.more && !page.reviews.length)) {
    throw new Error('网页没有返回有效的评论页，已保存进度。');
  }
  if (job.total !== null && page.total !== job.total)
    throw new ChangedPage('评论总数已变化，需要重新核对。');
  const count = job.count + newRows.length;
  if (
    count > page.total ||
    (!page.more && count !== page.total) ||
    (page.more && (count >= page.total || !newRows.length))
  ) {
    throw new ChangedPage('分页有重复或缺口，尚未核对到全部评论。');
  }
  const counts = { ...job.counts };
  for (const row of newRows) addCounts(counts, row);
  return {
    ...job,
    page: page.index,
    total: page.total,
    count,
    counts,
    lastIds: page.reviews.map((r) => r.id),
    phase: page.more ? 'collecting' : 'ready',
    note: '',
  };
}
export const HEADERS = [
  'name',
  'body',
  'dateCreated',
  'email',
  'handle',
  'productId',
  'imageUrls',
  'isApproved',
  'rating',
  'reply',
  'replyDateCreated',
  'sku',
  'title',
  'videoUrls',
  'isVerifiedBuyer',
  'variantId',
  'countryCode',
];
export function okendoCsv(
  reviews: Review[],
  productId: string,
  resolved: Map<string, string>,
  omitted: Set<string>,
) {
  const rows = reviews.filter((r) => reviewClass(r) === 'eligible');
  const hasIncentive = rows.some((r) => r.incentivized);
  const columns = [...HEADERS, 'status'];
  if (hasIncentive) columns.push('isIncentivized');
  const lines = [columns];
  for (const r of rows) {
    const images = omitted.has(r.id)
      ? []
      : r.images.map((source) => {
          const url = resolved.get(source);
          if (!url || url.includes(',')) throw new Error('仍有未确认的图片，请重新检查。');
          return url;
        });
    const row = [
      r.name,
      r.body,
      r.date,
      '',
      '',
      productId,
      images.join(','),
      'false',
      String(r.rating),
      '',
      '',
      '',
      '',
      '',
      'false',
      '',
      r.country,
      'pending',
    ];
    if (hasIncentive) row.push(String(r.incentivized));
    lines.push(row);
  }
  return (
    lines
      .map((row) =>
        row
          .map((cell) => (/[",\r\n]/.test(cell) ? '"' + cell.replaceAll('"', '""') + '"' : cell))
          .join(','),
      )
      .join('\r\n') + '\r\n'
  );
}
