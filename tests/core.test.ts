import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from 'csv-parse/sync';
import 'fake-indexeddb/auto';
import { parseTarget, tiktokId, reviewClass, ChangedPage, collectedAll } from '../src/core.ts';
import { matchesRequest, parseReviewPage } from '../src/source.ts';
import { currentJob, startJob, recordPage, editJob, allReviews, clearJob } from '../src/storage.ts';
import { imageFormat, resolveImage } from '../src/media.ts';
import { defaultOptions, formats, OKENDO_HEADERS } from '../src/formats.ts';
import { prepareExport } from '../src/export.ts';
import { originalA, originalB, packet, sampleRow, sourceId, targetId } from './fixtures.ts';

test('product matching preserves distinct long identifiers and rejects lookalike origins', () => {
  assert.equal(tiktokId('https://shop.tiktok.com/us/pdp/item/' + sourceId + '?a=1'), sourceId);
  assert.equal(tiktokId('https://shop.tiktok.com/jp/pdp/item/' + sourceId), null);
  assert.deepEqual(
    parseTarget('https://admin.shopify.com/store/test-brand/products/' + targetId + '?view=1'),
    { id: targetId, shop: 'test-brand' },
  );
  for (const s of [
    'https://admin.shopify.com.fake.test/store/test/products/1',
    'https://admin.shopify.com/store/test/products/new',
    'not a url',
  ])
    assert.throws(() => parseTarget(s));
});
test('observe only the current product, page, latest order and all reviews', () => {
  const arm = { token: '1', product: sourceId, page: 2 };
  const p = {
    product_id: sourceId,
    page_start: 2,
    sort_rule: 2,
    review_filter: { filter_type: 1, filter_value: 6 },
  };
  assert.equal(matchesRequest(p, arm), true);
  for (const change of [
    { page_start: 1 },
    { sort_rule: 1 },
    { product_id: '99' },
    { review_filter: { filter_type: 1, filter_value: 5 } },
  ])
    assert.equal(matchesRequest({ ...p, ...change }, arm), false);
  assert.throws(() => parseReviewPage({ code: 10000, data: {} }, sourceId, 25));
  assert.throws(() => parseReviewPage(packet(1), '1', 1));
  const page = parseReviewPage(packet(1), sourceId, 1);
  assert.deepEqual(page.reviews[0].images, [originalA]);
  assert.equal(page.reviews[0].date, '2025-11-05');
  assert.equal(page.reviews[0].id, '9100000000000000000');
});
test('transactional checkpoint, stable counts across pause, duplicates, drift and two independent exports', async () => {
  for (let run = 0; run < 2; run++) {
    let { job } = await startJob(2, { id: sourceId, title: 'Fixture' });
    const parsed = (i: number) => parseReviewPage(packet(i), sourceId, i);
    job = await recordPage(job, parsed(1), false);
    const prev = job;
    job = await editJob(job.id, (j) => ({ ...j, phase: 'paused', revision: j.revision + 1 }));
    await assert.rejects(recordPage(prev, parsed(2), false));
    assert.equal((await currentJob())?.page, 1);
    job = await editJob(job.id, (j) => ({ ...j, phase: 'collecting', revision: j.revision + 1 }));
    await assert.rejects(recordPage(job, { ...parsed(2), total: 91 }, false), ChangedPage);
    await assert.rejects(
      recordPage(job, { ...parsed(2), reviews: parsed(1).reviews }, false),
      ChangedPage,
    );
    await assert.rejects(recordPage(job, parsed(3), false));
    await assert.rejects(recordPage(job, { ...parsed(2), more: false }, false), ChangedPage);
    assert.equal((await allReviews(job.id)).length, 5);
    assert.deepEqual((await currentJob())?.lastIds, job.lastIds);
    job = await recordPage(job, parsed(1), true);
    for (let i = 2; i <= 19; i++) job = await recordPage(job, parsed(i), false);
    assert.equal(job.phase, 'ready');
    assert.equal(job.count, 92);
    assert.equal(job.lastIds.length, 2);
    assert.deepEqual(job.counts, { eligible: 47, ratingsOnly: 45, invalid: 0, photos: 2 });
    const rows = await allReviews(job.id);
    assert.equal(new Set(rows.map((r) => r.id)).size, 92);
    const result = await prepareExport(
      rows,
      job.source,
      { id: targetId, shop: 'test' },
      defaultOptions('okendo'),
      new Set(),
      { fetcher: async () => new Response(png) },
    );
    assert.ok('csv' in result);
    const copied = parse(result.csv, { columns: true });
    assert.equal(copied.length, 47);
    assert.deepEqual(Object.keys(copied[0]), OKENDO_HEADERS);
    assert.deepEqual(new Set(copied.map((r) => r.rating)), new Set(['1', '2', '3', '4', '5']));
    assert.ok(copied.every((r) => r.status === 'pending' && r.isApproved === 'false'));
    assert.equal(copied[0].body, '你好, "review"\nMe encanta 💚');
    assert.equal(copied[0].productId, targetId);
    assert.equal(copied[0].isApproved, 'false');
    assert.equal(copied[0].isVerifiedBuyer, 'false');
    assert.equal(copied[0].videoUrls, '');
    await clearJob(job.id);
    assert.equal(await currentJob(), undefined);
    await assert.rejects(allReviews(job.id));
  }
});
test('a stale has_more needs a confirmed last page and the exact total without repeats', async () => {
  const { job } = await startJob(2, { id: sourceId, title: 'Full last page' });
  const first = await recordPage(job, parseReviewPage(packet(1, 10), sourceId, 1), false);
  const second = { ...parseReviewPage(packet(2, 10), sourceId, 2), more: true };
  await assert.rejects(recordPage(first, second, false), ChangedPage);
  const last = { ...second, atLastPage: true };
  for (const reviews of [
    last.reviews.slice(1),
    [...last.reviews, last.reviews[0]],
    [...last.reviews, { ...last.reviews[0], id: '999' }],
  ]) {
    await assert.rejects(recordPage(first, { ...last, reviews }, false), ChangedPage);
  }
  assert.equal((await allReviews(job.id)).length, 5);
  const done = await recordPage(first, last, false);
  assert.deepEqual([done.phase, done.count, done.unlisted], ['ready', 10, undefined]);
  assert.equal((await allReviews(job.id)).length, 10);
  await clearJob(job.id);
});
test('a shop that counts more reviews than it lists still finishes, but repeats and early ends do not', async () => {
  // 89 counted, 18 pages, and page 17 holds four reviews instead of five.
  const listed = (i: number, drop = 17) => {
    const page = parseReviewPage(packet(i, 89), sourceId, i);
    return i === drop ? { ...page, reviews: page.reviews.slice(0, 4) } : page;
  };
  let { job } = await startJob(3, { id: sourceId, title: 'Short' });
  for (let i = 1; i <= 17; i++) job = await recordPage(job, listed(i), false);
  assert.equal(job.phase, 'collecting');
  assert.equal(collectedAll(job), false);
  job = await recordPage(job, listed(18), false);
  assert.equal(job.phase, 'ready');
  assert.deepEqual([job.count, job.total, job.unlisted], [88, 89, 1]);
  assert.equal(collectedAll(job), true);
  assert.equal((await allReviews(job.id)).length, 88);

  // A repeated review means the pages moved while reading, so the shortfall may be ours.
  job = await editJob(job.id, (j) => ({ ...j, phase: 'collecting' }));
  job = await recordPage(job, listed(1), true);
  assert.deepEqual([job.count, job.unlisted, job.repeats], [5, undefined, 0]);
  for (let i = 2; i <= 16; i++) job = await recordPage(job, listed(i), false);
  const shifted = listed(17, 0);
  shifted.reviews[0] = listed(16).reviews[4];
  job = await recordPage(job, shifted, false);
  await assert.rejects(recordPage(job, listed(18), false), ChangedPage);

  // Ending before the page the total ends on is a gap, however the shop reports it.
  job = await recordPage(job, listed(1), true);
  for (let i = 2; i <= 16; i++) job = await recordPage(job, listed(i), false);
  await assert.rejects(recordPage(job, { ...listed(17), more: false }, false), ChangedPage);
  await clearJob(job.id);
});
test('empty verified collection and invalid fields are separate from star-only feedback', async () => {
  const { job: j } = await startJob(1, { id: sourceId, title: 'Empty' });
  const zero = await recordPage(j, parseReviewPage(packet(1, 0), sourceId, 1), false);
  assert.equal(zero.phase, 'ready');
  assert.equal(zero.counts.eligible, 0);
  await clearJob(j.id);
  assert.equal(reviewClass({ ...sampleRow(), body: '  ' }), 'ratingsOnly');
  for (const v of [{ name: '' }, { rating: 6 }, { date: '2026-02-30' }])
    assert.equal(reviewClass({ ...sampleRow(), ...v }), 'invalid');
});
const jpeg = new Uint8Array([255, 216, 255, 224]),
  png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const webp = new TextEncoder().encode('RIFFxxxxWEBPfoo');
test('anonymous image reads, conversion, multiple images, retry and per-review opt out', async () => {
  let fail = true;
  const seen = new Map<string, number>();
  const fetcher: typeof fetch = async (input, init) => {
    const u = String(input);
    seen.set(u, (seen.get(u) ?? 0) + 1);
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.referrerPolicy, 'no-referrer');
    if (u === originalA) return new Response(webp, { headers: { 'content-type': 'image/webp' } });
    if (u === originalB)
      return fail
        ? new Response('gone', { status: 403 })
        : new Response(png, { headers: { 'content-type': 'image/png' } });
    assert.equal(new URL(u).searchParams.get('url'), originalA);
    return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } });
  };
  const a = { ...sampleRow(), id: '1', images: [originalB, originalA], incentivized: true };
  const b = { ...sampleRow(), id: '2', images: [originalA] };
  const write = (omit: string[]) =>
    prepareExport(
      [a, b],
      { id: sourceId, title: 'test' },
      { id: targetId, shop: 'test' },
      defaultOptions('okendo'),
      new Set(omit),
      { fetcher },
    );
  const checked = await write([]);
  assert.ok('issues' in checked);
  assert.deepEqual(checked.issues[0].images, [1]);
  assert.equal(seen.get(originalA), 1);
  assert.equal(checked.issues.length, 1);
  const result = await write(['1']);
  assert.ok('csv' in result);
  const partial = parse(result.csv, { columns: true });
  assert.equal(partial[0].imageUrls, '');
  assert.ok(partial[1].imageUrls.startsWith('https://wsrv.nl/'));
  assert.equal(partial[0].isIncentivized, 'true');
  assert.deepEqual(Object.keys(partial[0]), [...OKENDO_HEADERS, 'isIncentivized']);
  assert.ok(partial.every((r) => r.status === 'pending'));
  fail = false;
  const retry = await write([]);
  assert.ok('csv' in retry);
  const [first, second] = parse(retry.csv, { columns: true });
  assert.equal(first.imageUrls, [originalB, second.imageUrls].join(','));
});
test('file signatures distinguish HEIC, AVIF, WebP and HTML placeholders', async () => {
  const heic = Uint8Array.from([
    0,
    0,
    0,
    24,
    ...new TextEncoder().encode('ftypmif1'),
    0,
    0,
    0,
    0,
    ...new TextEncoder().encode('mif1heic'),
  ]);
  assert.equal(imageFormat(heic), 'heic');
  assert.equal(imageFormat(new TextEncoder().encode('xxxxftypavif')), null);
  assert.equal(imageFormat(new TextEncoder().encode('<html>')), null);
  await assert.rejects(
    resolveImage(originalB, formats.okendo.media!, {
      fetcher: async () => new Response(png, { headers: { 'content-type': 'text/html' } }),
    }),
  );
});
