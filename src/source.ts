import { isDate, type Review, type ReviewPage } from './core.ts';
import { fail } from './message.ts';

export const ARM = 'tkshop-export:arm';
export const REPLY = 'tkshop-export:page';
export const route = '/api/shop/pdp_desktop/get_product_reviews';
type Obj = Record<string, unknown>;
export function object(value: unknown): Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : {};
}
const string = (v: unknown) => (typeof v === 'string' ? v : '');
function reviewTime(value: unknown): Pick<Review, 'date' | 'timestamp'> {
  const s = String(value ?? '');
  if (isDate(s)) return { date: s };
  let millis: number;
  if (/^\d{10}(?:\d{3})?$/.test(s)) {
    millis = Number(s) * (s.length === 10 ? 1000 : 1);
  } else if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(s) &&
    isDate(s.slice(0, 10))
  ) {
    millis = Date.parse(s);
  } else return { date: '' };
  if (!Number.isFinite(millis)) return { date: '' };
  const timestamp = new Date(millis).toISOString();
  return { date: timestamp.slice(0, 10), timestamp };
}
export function parseReviewPage(payload: unknown, product: string, index: number): ReviewPage {
  const envelope = object(payload),
    data = object(envelope.data);
  if (
    envelope.code !== 0 ||
    !Array.isArray(data.product_reviews) ||
    typeof data.has_more !== 'boolean' ||
    !/^\d+$/.test(String(data.total_reviews ?? '')) ||
    !Number.isSafeInteger(Number(data.total_reviews))
  ) {
    throw fail('error.incompleteData');
  }
  const reviews: Review[] = data.product_reviews.map((v: unknown) => {
    const r = object(v);
    if (!/^\d+$/.test(string(r.review_id)) || r.product_id !== product)
      throw fail('error.reviewIdentity');
    const images = r.review_images ?? [];
    if (!Array.isArray(images) || images.some((i) => typeof i !== 'string'))
      throw fail('error.imageField');
    const country = string(r.review_country).trim().toUpperCase();
    return {
      id: string(r.review_id),
      product,
      name: string(r.reviewer_name),
      body: string(r.review_text),
      rating: typeof r.review_rating === 'number' ? r.review_rating : null,
      ...reviewTime(r.review_time),
      country: /^[A-Z]{2}$/.test(country) ? country : '',
      variant: string(r.sku_specification),
      verified: r.is_verified_purchase === true,
      incentivized: r.is_incentivized_review === true,
      images: images.map((url: string) => url.trim()).filter(Boolean),
    };
  });
  return { index, product, total: Number(data.total_reviews), more: data.has_more, reviews };
}
export interface Arm {
  token: string;
  product: string;
  page: number;
  sort?: 1 | 2 | 'either';
}
export function matchesRequest(input: unknown, arm: Arm) {
  const r = object(input),
    filter = object(r.review_filter);
  return (
    r.product_id === arm.product &&
    r.page_start === arm.page &&
    (arm.sort === 'either'
      ? r.sort_rule === 1 || r.sort_rule === 2
      : r.sort_rule === (arm.sort ?? 2)) &&
    filter.filter_type === 1 &&
    filter.filter_value === 6
  );
}
