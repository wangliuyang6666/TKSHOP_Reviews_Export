import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from 'csv-parse/sync';
import 'fake-indexeddb/auto';
import type { Review } from '../src/core.ts';
import { prepareExport } from '../src/export.ts';
import {
  defaultOptions,
  selectReviews,
  validateOptions,
  type ExportOptions,
} from '../src/formats.ts';
import { parseReviewPage } from '../src/source.ts';
import { allReviews, clearJob, currentJob, recordPage, startJob } from '../src/storage.ts';
import { originalA, originalB, packet, sampleRow, sourceId, targetId } from './fixtures.ts';

const source = { id: sourceId, title: '网球裙, "经典款"' };
const target = { id: targetId, shop: 'fixture' };
const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const png = () => new Response(pngBytes, { headers: { 'content-type': 'image/png' } });
const rows = Array.from(
  { length: 19 },
  (_, i) => parseReviewPage(packet(i + 1), sourceId, i + 1).reviews,
).flat();

async function write(rows: Review[], options: ExportOptions, fetcher: typeof fetch = png) {
  const result = await prepareExport(
    rows,
    source,
    options.format === 'generic' ? undefined : target,
    options,
    new Set(),
    { fetcher },
  );
  assert.ok('csv' in result);
  return { ...result, records: parse(result.csv, { columns: true, bom: true }) };
}
test('the same 92 reviews yield 92/47/47 rows and format-specific headers', async () => {
  const generic = await write(rows, defaultOptions(), () => {
    throw Error('Unexpected image request');
  });
  assert.equal(generic.records.length, 92);
  assert.equal(generic.csv.charCodeAt(0), 0xfeff);
  assert.deepEqual(Object.keys(generic.records[0]), [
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
  ]);
  const first = generic.records[0];
  assert.equal(first['商品名称'], source.title);
  assert.equal(first['TikTok 商品 ID'], sourceId);
  assert.equal(first['评论 ID'], '9100000000000000000');
  assert.equal(first['评论时间'], new Date(1762344751213).toISOString());
  assert.equal(first['评论内容'], '你好, "review"\nMe encanta 💚');
  assert.equal(first['图片链接'], originalA);
  assert.equal(generic.records.at(-1)['评论内容'], '');
  const okendo = await write(rows, defaultOptions('okendo'));
  const judge = await write(rows, defaultOptions('judgeme'));
  assert.equal(okendo.report.count, 47);
  assert.deepEqual(judge.report, { count: 47, photos: 2, filtered: 0, skipped: { noBody: 45 } });
  assert.deepEqual(Object.keys(judge.records[0]), [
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
  ]);
  assert.ok(
    judge.records.every(
      (r) => r.curated === 'not-yet' && r.product_id === targetId && r.review_date === '05/11/2025',
    ),
  );
  await assert.rejects(
    prepareExport(rows, source, undefined, defaultOptions('judgeme'), new Set()),
    /error\.targetRequired/,
  );
});
test('preview and exports intersect stars with buyer images; only the candidates trigger media reads', async () => {
  for (const format of ['generic', 'okendo', 'judgeme'] as const) {
    const opts = { format, ratings: [1, 2], photosOnly: true };
    assert.equal(selectReviews(rows, opts).rows.length, 2);
    const good = await write(rows, opts);
    assert.equal(good.records.length, 2);
    const seen = new Set<string>();
    const broken = await write(rows, opts, async (url) => {
      seen.add(String(url));
      return String(url) === originalB ? new Response(null, { status: 403 }) : png();
    });
    assert.equal(broken.report.count, format === 'generic' ? 2 : 1);
    assert.equal(broken.report.photos, broken.report.count);
    assert.equal(broken.report.filtered, 90);
    assert.equal(broken.report.skipped.noUsableImage ?? 0, format === 'generic' ? 0 : 1);
    assert.equal(seen.size, format === 'generic' ? 0 : 2);
    const none = await write(rows, { ...opts, ratings: [4, 5] }, () => {
      throw Error('Unexpected image request');
    });
    assert.equal(none.csv, '');
  }
  const partial = await write(
    [{ ...rows[0], images: [originalB, originalA] }],
    {
      ...defaultOptions('judgeme'),
      photosOnly: true,
    },
    async (url) => (String(url) === originalB ? new Response(null, { status: 404 }) : png()),
  );
  assert.equal(partial.records[0].picture_urls, originalA);
  assert.deepEqual(partial.report.skipped, {});
});
test('incomplete, image-only and long reviews have independent eligibility and date precision', async () => {
  const imageOnly = {
    ...sampleRow(),
    date: '',
    name: '',
    rating: null,
    body: '',
    images: [originalA, originalB],
  };
  const missing = { ...sampleRow(), date: '', name: '' };
  const long = { ...sampleRow(), body: '💚'.repeat(5001) };
  const accepted = { ...long, body: '💚'.repeat(5000) };
  const invalidRating = { ...sampleRow(), rating: 7 };
  const generic = await write(
    [imageOnly, missing, long, invalidRating, accepted],
    defaultOptions(),
  );
  assert.equal(generic.records.length, 5);
  assert.equal(generic.records[0]['图片链接'], [originalA, originalB].join('\n'));
  assert.equal(generic.records[0]['图片数量'], '2');
  assert.equal(generic.records[0]['星级'], '');
  assert.equal(generic.records[0]['评论时间'], '');
  assert.equal(generic.records[2]['评论时间'], '2026-01-03');
  const judge = await write(
    [imageOnly, missing, long, invalidRating, accepted],
    defaultOptions('judgeme'),
  );
  assert.deepEqual(judge.report.skipped, {
    noBody: 1,
    bodyTooLong: 1,
    invalidRating: 1,
  });
  assert.equal(judge.records.length, 2);
  assert.equal(judge.records[0].reviewer_name, '');
  assert.equal(judge.records[0].review_date, '');
  assert.equal(judge.records[1].body, accepted.body);
  assert.deepEqual(validateOptions({ ...defaultOptions(), ratings: [5, 2, 5] }).ratings, [2, 5]);
  assert.throws(() => validateOptions({ ...defaultOptions(), ratings: [0] }));
  assert.throws(() => validateOptions({ ...defaultOptions(), format: 'constructor' as never }));
});
test('Judge.me keeps the first five usable images in source order and converts HEIC to JPEG', async () => {
  const urls = Array.from({ length: 7 }, (_, i) => 'https://p16.ttcdn-us.com/' + i + '.png');
  const heic = 'https://p16.ttcdn-us.com/buyer.heic';
  const heicBytes = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic')]);
  const fetcher: typeof fetch = async (input) => {
    const u = String(input);
    if (u === urls[0]) return new Response(null, { status: 403 });
    if (u === heic) return new Response(heicBytes, { headers: { 'content-type': 'image/heic' } });
    if (new URL(u).hostname === 'wsrv.nl') {
      assert.equal(new URL(u).searchParams.get('url'), heic);
      return new Response(new Uint8Array([255, 216, 255, 224]), {
        headers: { 'content-type': 'image/jpeg' },
      });
    }
    return png();
  };
  const judges = await write(
    [{ ...sampleRow(), images: [urls[0], heic, ...urls.slice(1)] }],
    defaultOptions('judgeme'),
    fetcher,
  );
  const images = judges.records[0].picture_urls.split(',');
  assert.equal(images.length, 5);
  assert.equal(new URL(images[0]).hostname, 'wsrv.nl');
  assert.deepEqual(images.slice(1), urls.slice(1, 5));
  const okendo = await write(
    [{ ...sampleRow(), images: [heic] }],
    defaultOptions('okendo'),
    fetcher,
  );
  assert.equal(okendo.records[0].imageUrls, heic);
});
test('Judge.me verifies gallery URL escaping and preserves signed originals', async () => {
  const clean = originalA.split('?')[0];
  const webp = (pixel: number) =>
    new Response(new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, pixel]), {
      headers: { 'content-type': 'image/webp' },
    });
  const jpeg = () =>
    new Response(new Uint8Array([255, 216, 255, 217]), {
      headers: { 'content-type': 'image/jpeg' },
    });
  let changed = false;
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    if (url === originalA) return webp(1);
    if (url === clean) return webp(changed ? 2 : 1);
    const proxy = new URL(url);
    assert.equal(proxy.hostname, 'wsrv.nl');
    const source = proxy.searchParams.get('url');
    if (source === clean || source === originalA) return jpeg();
    return new Response('Unable to parse URI', { status: 400 });
  };
  const review = { ...sampleRow(), images: [originalA] };
  const options = { ...defaultOptions('judgeme'), photosOnly: true };
  const pass = await write([review], options, fetcher);
  const link = pass.records[0].picture_urls;
  assert.equal(new URL(link).pathname, '/buyer-review.jpg');
  assert.equal(new URL(link).searchParams.get('url'), clean);
  assert.equal(link.replaceAll('%', '%25'), link);
  assert.equal((await fetcher(link)).status, 200);

  changed = true;
  const broken = await write([review], options, fetcher);
  assert.equal(broken.report.count, 0);
  assert.equal(broken.report.skipped.noUsableImage, 1);
  const retry = await prepareExport(
    [review],
    source,
    target,
    defaultOptions('judgeme'),
    new Set(),
    {
      fetcher,
    },
  );
  assert.ok('issues' in retry);
  assert.equal(retry.issues[0].cause?.key, 'media.galleryMismatch');
  const okendo = await write([review], defaultOptions('okendo'), fetcher);
  assert.equal(new URL(okendo.records[0].imageUrls).searchParams.get('url'), originalA);
});

test('Judge.me accepts an escaped direct link only when its gallery returns the identical image', async () => {
  const url = 'https://cdn.shopify.com/s/files/buyer%20photo.png';
  const review = { ...sampleRow(), images: [url] };
  const options = { ...defaultOptions('judgeme'), photosOnly: true };
  let galleryByte = 1;
  const fetcher: typeof fetch = async (input) => {
    const address = String(input);
    assert.ok(address === url || address === url.replace('%20', '%2520'));
    const suffix = address === url ? 1 : galleryByte;
    return new Response(new Uint8Array([...pngBytes, suffix]), {
      headers: { 'content-type': 'image/png' },
    });
  };
  assert.equal((await write([review], options, fetcher)).records[0].picture_urls, url);
  galleryByte = 2;
  assert.equal((await write([review], options, fetcher)).report.count, 0);
});

test('an old checkpoint keeps its mapping, rows and media choices; replacement rejects late writes and clears', async () => {
  const { job } = await startJob(1, source);
  const page = parseReviewPage(packet(1), sourceId, 1);
  const checkpoint = await recordPage(job, page, false);
  const { options: _options, ...old } = checkpoint;
  const db = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open('tkshop-review-task', 1);
    req.onsuccess = () => resolve(req.result);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('job', 'readwrite');
    // Releases up to 0.3.0 stored the wording of notes instead of message keys.
    tx.objectStore('job').put(
      {
        ...old,
        phase: 'paused',
        target,
        omit: [rows[0].id],
        note: '已暂停，可以在原商品页继续。',
        restartReason: '评论总数已变化，需要重新核对。',
      },
      'active',
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  const legacy = (await currentJob())!;
  assert.deepEqual(legacy.options, defaultOptions('okendo'));
  assert.deepEqual(legacy.target, target);
  assert.equal(legacy.page, 1);
  assert.deepEqual(legacy.lastIds, checkpoint.lastIds);
  assert.deepEqual(legacy.omit, [rows[0].id]);
  assert.equal(legacy.note, '');
  assert.deepEqual(legacy.notice, {
    tone: 'info',
    text: { key: 'legacy.text', params: { text: '已暂停，可以在原商品页继续。' } },
  });
  assert.deepEqual(legacy.restart, {
    key: 'legacy.text',
    params: { text: '评论总数已变化，需要重新核对。' },
  });
  assert.equal('restartReason' in legacy, false);
  assert.equal((await allReviews(legacy.id)).length, 5);
  await assert.rejects(startJob(2, { ...source, id: '2' }, 'stale'));
  const { job: next, previous } = await startJob(2, { ...source, id: '2' }, legacy.id);
  assert.equal(previous?.id, legacy.id);
  await assert.rejects(recordPage(checkpoint, parseReviewPage(packet(2), sourceId, 2), false));
  await assert.rejects(clearJob(legacy.id));
  assert.deepEqual(next.options, defaultOptions());
  assert.equal(next.target, undefined);
  assert.deepEqual(await allReviews(next.id), []);
  await clearJob(next.id);
});

test('source dates retain their precision and user text stays literal in analysis CSV', async () => {
  const batch = packet(1);
  const sample = batch.data.product_reviews[0];
  sample.review_time = '2026-01-01T00:30:00+08:00';
  sample.review_text = '=1+1';
  const utc = parseReviewPage(batch, sourceId, 1).reviews[0];
  assert.equal(utc.date, '2025-12-31');
  assert.equal(utc.timestamp, '2025-12-31T16:30:00.000Z');
  sample.review_time = '2026-02-03';
  const day = parseReviewPage(batch, sourceId, 1).reviews[0];
  assert.equal(day.timestamp, undefined);
  const general = await write([utc, day], defaultOptions());
  assert.equal(general.records[0]['评论内容'], "'=1+1");
  assert.equal(general.records[1]['评论时间'], '2026-02-03');
});
