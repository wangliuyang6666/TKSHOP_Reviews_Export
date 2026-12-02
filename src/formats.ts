import { invalidFields, isDate, isRating, type Review, type Source, type Target } from './core.ts';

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
  skipped: Record<string, number>;
}
export interface ExportRow {
  review: Review;
  images: string[];
}
export interface ExportAdapter {
  label: string;
  needsTarget: boolean;
  media: MediaPolicy | null;
  bom?: boolean;
  importNote?: string;
  settingsUrl?: (target: Target) => string;
  skipReason(review: Review): string | undefined;
  headers(rows: ExportRow[]): string[];
  cells(row: ExportRow, source: Source, target: Target | undefined, headers: string[]): string[];
}

function spreadsheetText(value: string) {
  // Keep buyer-supplied text literal when the analysis file is opened in a spreadsheet.
  return /^(?:[\t\r\n]|\s*[=+@-])/.test(value) ? "'" + value : value;
}

const generic: ExportAdapter = {
  label: '通用分析 CSV',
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
  label: 'Okendo CSV',
  needsTarget: true,
  media: { maxImages: Infinity, directFormats: ['jpeg', 'png', 'heic'] },
  skipReason(r) {
    const missing = invalidFields(r);
    if (missing.length) return '缺少有效的' + missing.join('、');
    if (!r.body.trim()) return '缺少正文';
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
  label: 'Judge.me CSV',
  importNote:
    '要先审核，请在 Judge.me 的「发布与审核 → 自动发布条件」选择「手动审核所有新收到的评论」。导入后会显示「已隐藏」，可手动发布。启用自动发布时，符合店铺条件的评论会直接发布。附图由后台抓取，请在导入至少 15 分钟后核对。',
  settingsUrl: ({ shop }) => 'https://admin.shopify.com/store/' + shop + '/apps/judgeme/settings',
  needsTarget: true,
  media: { maxImages: 5, directFormats: ['jpeg', 'png'], verifyGalleryUrl: true },
  skipReason(r) {
    if (!r.body.trim()) return '缺少正文';
    if (Array.from(r.body).length > 5000) return '正文超过 5,000 字符';
    if (!isRating(r.rating)) return '缺少有效的星级';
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
    throw new Error('导出格式或筛选条件无效。');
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
export function serialize(format: ExportAdapter, rows: ExportRow[], source: Source, target?: Target) {
  if (format.needsTarget && !target) throw new Error('请先填写 Shopify 目标商品。');
  const headers = format.headers(rows);
  const lines = [csvLine(headers)];
  for (const row of rows) lines.push(csvLine(format.cells(row, source, target, headers)));
  return (format.bom ? '\uFEFF' : '') + lines.join('\r\n') + '\r\n';
}
export function skipSummary(skipped: Record<string, number>) {
  return Object.entries(skipped)
    .map(([reason, count]) => reason + ' ' + count + ' 条')
    .join('、');
}
