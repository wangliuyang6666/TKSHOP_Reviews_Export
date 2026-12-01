import type { Review } from '../src/core.ts';
export const sourceId = '1730000000000000001',
  targetId = '8836000000001';
export const originalA = 'https://p16.ttcdn-us.com/test/buyer-a.webp?a=1&b=2';
export const originalB = 'https://p16.ttcdn-us.com/test/buyer-b.png';
export function wireRow(n: number) {
  return {
    review_id: (9100000000000000000n + BigInt(n)).toString(),
    product_id: sourceId,
    reviewer_name: '买**家 ' + n,
    review_rating: 1 + (n % 5),
    review_time: '1762344751213',
    review_country: 'US',
    review_text: n < 47 ? (n === 0 ? '你好, "review"\nMe encanta 💚' : 'Test review ' + n) : '',
    sku_specification: 'Blue, M',
    is_verified_purchase: true,
    is_incentivized_review: false,
    reviewer_avatar_url: 'https://p16.ttcdn-us.com/avatar.jpg',
    display_image_url: 'https://p16.ttcdn-us.com/product-or-poster.webp',
    review_images: n === 0 ? [originalA] : n === 1 ? [originalB] : [],
  };
}
export function packet(index: number, total = 92) {
  const from = (index - 1) * 5;
  return {
    code: 0,
    data: {
      total_reviews: String(total),
      has_more: from + 5 < total,
      product_reviews: Array.from({ length: Math.max(0, Math.min(5, total - from)) }, (_, i) =>
        wireRow(from + i),
      ),
    },
  };
}
export const sampleRow = (): Review => ({
  id: '9100000000000000001',
  product: sourceId,
  name: 'A**',
  body: 'hello',
  rating: 5,
  date: '2026-01-03',
  country: 'US',
  variant: 'Blue, M',
  verified: true,
  incentivized: false,
  images: [],
});
