import { invalidFields, isDate, isRating, type Review, type Source, type Target } from './core.ts';
import { fail, type MessageKey } from './message.ts';

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'heic';
export interface MediaPolicy {
  maxImages: number;
  directFormats: readonly ImageFormat[];
  verifyGalleryUrl?: boolean;
}

export interface ExportOptions {
  format: ExportFormat;
  ratings: number[];
  photosOnly: boolean;
}
export interface ExportReport {
  count: number;
  photos: number;
  filtered: number;
  // Keyed by a skip code (see skipReason). The panel turns codes into text.
  skipped: Record<string, number>;
}
export interface ExportRow {
  review: Review;
  images: string[];
}
export interface ExportAdapter {
  // name and summary describe the choice; label names the file, as in "Export Okendo CSV".
  name: MessageKey;
  summary: MessageKey;
  label: MessageKey;
  needsTarget: boolean;
  media: MediaPolicy | null;
  bom?: boolean;
  importNote?: MessageKey;
  settingsUrl?: (target: Target) => string;
  // A code: noBody, bodyTooLong, invalidRating, or missing:<field>+<field>.
  skipReason(review: Review): string | undefined;
  headers(rows: ExportRow[]): string[];
  cells(row: ExportRow, source: Source, target: Target | undefined, headers: string[]): string[];
}

function spreadsheetText(value: string) {
  // Keep buyer-supplied text literal when the analysis file is opened in a spreadsheet.
  return /^(?:[\t\r\n]|\s*[=+@-])/.test(value) ? "'" + value : value;
}

const generic: ExportAdapter = {
  name: 'format.generic.name',
  summary: 'format.generic.summary',
  label: 'format.generic.label',
  needsTarget: false,
  media: null,
  bom: true,
  skipReason: () => undefined,
  headers: () => [
    '商品名称',
    'TikTok 商品 ID',
    '评论 ID',
    '用户名',
    '评论时间',
    '星级',
    '评论内容',
    '商品规格',
    '国家或地区',
    '图片数量',
    '图片链接',
  ],
  cells: ({ review: r, images }, source) => [
    spreadsheetText(source.title),
    r.product,
    r.id,
    spreadsheetText(r.name),
    r.timestamp || r.date,
    isRating(r.rating) ? String(r.rating) : '',
    spreadsheetText(r.body),
    spreadsheetText(r.variant),
    r.country,
    String(images.length),
    images.join('\n'),
  ],
};

export const OKENDO_HEADERS = [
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
  'status',
];
const okendo: ExportAdapter = {
  name: 'format.okendo.name',
  summary: 'format.okendo.summary',
  label: 'format.okendo.label',
  needsTarget: true,
  media: { maxImages: Infinity, directFormats: ['jpeg', 'png', 'heic'] },
  skipReason(r) {
    const missing = invalidFields(r);
    if (missing.length) return 'missing:' + missing.join('+');
    if (!r.body.trim()) return 'noBody';
  },
  headers: (rows) =>
    rows.some(({ review }) => review.incentivized)
      ? [...OKENDO_HEADERS, 'isIncentivized']
      : OKENDO_HEADERS,
  cells({ review: r, images }, _source, target, headers) {
    const cells = [
      r.name,
      r.body,
      r.date,
      '',
      '',
      target!.id,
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
    if (headers.includes('isIncentivized')) cells.push(String(r.incentivized));
    return cells;
  },
};

const judgeme: ExportAdapter = {
  name: 'format.judgeme.name',
  summary: 'format.judgeme.summary',
  label: 'format.judgeme.label',
  importNote: 'format.judgeme.note',
  settingsUrl: ({ shop }) => 'https://admin.shopify.com/store/' + shop + '/apps/judgeme/settings',
  needsTarget: true,
  media: { maxImages: 5, directFormats: ['jpeg', 'png'], verifyGalleryUrl: true },
  skipReason(r) {
    if (!r.body.trim()) return 'noBody';
    if (Array.from(r.body).length > 5000) return 'bodyTooLong';
    if (!isRating(r.rating)) return 'invalidRating';
  },
  headers: () => [
    'title',
    'body',
    'rating',
    'review_date',
    'reviewer_name',
    'reviewer_email',
    'product_id',
    'product_handle',
    'reply',
    'picture_urls',
    'curated',
  ],
  cells({ review: r, images }, _source, target) {
    const date = isDate(r.date) ? r.date.split('-').reverse().join('/') : '';
    return [
      '',
      r.body,
      String(r.rating),
      date,
      r.name,
      '',
      target!.id,
      '',
      '',
      images.join(','),
      'not-yet',
    ];
  },
};

export const formats = { generic, okendo, judgeme };
export type ExportFormat = keyof typeof formats;
export const defaultOptions = (format: ExportFormat = 'generic'): ExportOptions => ({
  format,
  ratings: [],
  photosOnly: false,
});

export function validateOptions(options: ExportOptions | undefined): ExportOptions {
  if (
    !options ||
    !Object.hasOwn(formats, options.format) ||
    typeof options.photosOnly !== 'boolean' ||
    !Array.isArray(options.ratings) ||
    !options.ratings.every(isRating)
  ) {
    throw fail('error.invalidOptions');
  }
  return {
    format: options.format,
    ratings: [...new Set(options.ratings)].sort(),
    photosOnly: options.photosOnly,
  };
}

export function selectReviews(reviews: Review[], options: ExportOptions) {
  const format = formats[options.format];
  const rows: Review[] = [];
  const skipped: Record<string, number> = {};
  let filtered = 0;
  for (const review of reviews) {
    if (
      (options.ratings.length && !options.ratings.includes(review.rating ?? 0)) ||
      (options.photosOnly && !review.images.some((url) => url.trim()))
    ) {
      filtered++;
      continue;
    }
    const reason = format.skipReason(review);
    if (reason) skipped[reason] = (skipped[reason] ?? 0) + 1;
    else rows.push(review);
  }
  return { rows, filtered, skipped };
}

function csvLine(cells: string[]) {
  return cells
    .map((cell) => (/[",\r\n]/.test(cell) ? '"' + cell.replaceAll('"', '""') + '"' : cell))
    .join(',');
}
export function serialize(
  format: ExportAdapter,
  rows: ExportRow[],
  source: Source,
  target?: Target,
) {
  if (format.needsTarget && !target) throw fail('error.targetRequired');
  const headers = format.headers(rows);
  const lines = [csvLine(headers)];
  for (const row of rows) lines.push(csvLine(format.cells(row, source, target, headers)));
  return (format.bom ? '\uFEFF' : '') + lines.join('\r\n') + '\r\n';
}
