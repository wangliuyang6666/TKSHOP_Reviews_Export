import type { ExportOptions, ExportReport } from './formats.ts';
import { fail, msg, Problem, type Msg, type Tone } from './message.ts';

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
  timestamp?: string;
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
  // Verified from the rendered pagination controls, independent of the API's has_more.
  atLastPage?: boolean;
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
  // Releases up to 0.3.0 stored rendered text here. Newer ones store `cause`.
  reason: string;
  cause?: Msg;
}
export interface Notice {
  tone: Tone;
  text: Msg;
  report?: ExportReport;
}
export interface Job {
  id: string;
  revision: number;
  tab: number;
  source: Source;
  target?: Target;
  options: ExportOptions;
  report?: ExportReport;
  phase: 'collecting' | 'paused' | 'ready' | 'checking' | 'downloading';
  page: number;
  total: number | null;
  count: number;
  lastIds: string[];
  counts: Counts;
  // Always '' since 0.4.0. storage.ts turns text left by older releases into `notice`.
  note: string;
  notice?: Notice;
  issues: MediaIssue[];
  omit: string[];
  blobUrl?: string;
  downloadId?: number;
  restartReason?: string;
  restart?: Msg;
  // Reviews the shop counts in its total but never lists on any page. Set when collection ends.
  unlisted?: number;
  // Reviews the shop listed more than once so far. A repeat means the pages shifted while reading.
  repeats?: number;
  // The most reviews any page has held, which is how many the shop puts on a full page.
  pageSize?: number;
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
    const match =
      /^\/store\/([a-z0-9][a-z0-9-]*)\/products\/([1-9]\d*)(?:\/variants\/\d+)?\/?$/i.exec(
        u.pathname,
      );
    if (u.origin === 'https://admin.shopify.com' && !u.username && !u.password && match) {
      return { shop: match[1], id: match[2] };
    }
  } catch {
    /* Show one operator-friendly error for invalid input. */
  }
  throw fail('error.targetLink');
}
export function reviewClass(r: Review): 'eligible' | 'ratingsOnly' | 'invalid' {
  if (invalidFields(r).length) return 'invalid';
  return r.body.trim() ? 'eligible' : 'ratingsOnly';
}
export function isRating(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value >= 1 && value <= 5;
}
export type FieldCode = 'name' | 'rating' | 'date' | 'body';
export function invalidFields(r: Review): FieldCode[] {
  const fields: FieldCode[] = [];
  if (!r.name.trim()) fields.push('name');
  if (!isRating(r.rating)) fields.push('rating');
  if (!isDate(r.date)) fields.push('date');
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
export class ChangedPage extends Problem {}
/** Every review the shop lists has been read, including when it lists fewer than it counts. */
export const collectedAll = (job: Job) =>
  job.total !== null && job.count + (job.unlisted ?? 0) === job.total;
export function advance(job: Job, page: ReviewPage, newRows: Review[]): Job {
  if (
    page.index !== job.page + 1 ||
    page.product !== job.source.id ||
    page.reviews.some((r) => r.product !== job.source.id)
  ) {
    throw fail('error.pageMismatch');
  }
  if (!Number.isSafeInteger(page.total) || page.total < 0 || (page.more && !page.reviews.length)) {
    throw fail('error.invalidPage');
  }
  if (job.total !== null && page.total !== job.total)
    throw new ChangedPage(msg('error.totalChanged'));
  const count = job.count + newRows.length;
  const repeats = (job.repeats ?? 0) + page.reviews.length - newRows.length;
  const pageSize = Math.max(job.pageSize ?? 0, page.reviews.length);
  // The shop can count reviews it does not list. Reaching the page its own total ends on, with
  // a steady total and no repeated review, means everything it lists was read.
  const unlisted =
    !page.more && !repeats && count < page.total && page.index * pageSize >= page.total
      ? page.total - count
      : 0;
  // A full final page can still report has_more. Only override it for an exact, clean count.
  const more = page.more && !page.atLastPage;
  if (
    count > page.total ||
    (!more && count + unlisted !== page.total) ||
    (page.more && page.atLastPage && repeats > 0) ||
    (more && (count >= page.total || !newRows.length))
  ) {
    throw new ChangedPage(msg('error.paginationGap'));
  }
  const counts = { ...job.counts };
  for (const row of newRows) addCounts(counts, row);
  return {
    ...job,
    page: page.index,
    total: page.total,
    count,
    counts,
    repeats,
    pageSize,
    unlisted: unlisted || undefined,
    lastIds: page.reviews.map((r) => r.id),
    phase: more ? 'collecting' : 'ready',
    note: '',
    notice: undefined,
  };
}
