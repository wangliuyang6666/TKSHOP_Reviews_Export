import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { parse } from 'csv-parse/sync';
import { originalA, originalB, packet, sourceId, targetId } from './fixtures.ts';
import { HEADERS } from '../src/core.ts';

const executablePath = process.env.CHROME_BIN;
if (!executablePath) throw new Error('Set CHROME_BIN to the Chrome for Testing executable.');
const profile = await mkdtemp(join(tmpdir(), 'reviews-profile-'));
const downloads = await mkdtemp(join(tmpdir(), 'reviews-downloads-'));
const html = await readFile(new URL('./shop-fixture.html', import.meta.url), 'utf8');
const shop = 'https://shop.tiktok.com/us/pdp/fixture/' + sourceId;
const target = 'https://admin.shopify.com/store/fixture/products/' + targetId;
let browser, shopPage, panel, extensionId, media, browserSession;
let badPage = 2,
  failImage = true;
let reordered = false;
const supplied = [];
async function openChrome() {
  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    pipe: true,
    userDataDir: profile,
    enableExtensions: [resolve('dist')],
    args: ['--disable-background-timer-throttling'],
  });
  const worker = await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().endsWith('/worker.js'),
  );
  extensionId = new URL(worker.url()).hostname;
  const canvasPage = await browser.newPage();
  const images = await canvasPage.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    canvas.getContext('2d').fillRect(0, 0, 2, 2);
    return Object.fromEntries(
      ['image/jpeg', 'image/png', 'image/webp'].map((type) => [
        type,
        canvas.toDataURL(type).split(',')[1],
      ]),
    );
  });
  await canvasPage.close();
  media = await worker.createCDPSession();
  await media.send('Fetch.enable', {
    patterns: [{ urlPattern: 'https://p16.ttcdn-us.com/*' }, { urlPattern: 'https://wsrv.nl/*' }],
  });
  media.on('Fetch.requestPaused', async (event) => {
    const url = event.request.url;
    const fromProxy = new URL(url).hostname === 'wsrv.nl';
    const mime = fromProxy ? 'image/jpeg' : url === originalA ? 'image/webp' : 'image/png';
    const failure = failImage && url === originalB;
    await media.send('Fetch.fulfillRequest', {
      requestId: event.requestId,
      responseCode: failure ? 403 : 200,
      responseHeaders: [{ name: 'Content-Type', value: mime }],
      body: images[mime],
    });
  });
  browserSession = await browser.target().createCDPSession();
  await allowDownload();
  shopPage = await browser.newPage();
  await shopPage.setRequestInterception(true);
  shopPage.on('request', async (req) => {
    if (req.url() === shop) return req.respond({ contentType: 'text/html', body: html });
    if (new URL(req.url()).pathname !== '/api/shop/pdp_desktop/get_product_reviews') return req.abort();
    const input = JSON.parse(req.postData());
    const failure = input.page_start === badPage && input.sort_rule === 2;
    if (failure) badPage = 0;
    supplied.push(input.page_start);
    const reply = failure ? { code: 10000, data: {} } : packet(input.page_start);
    if (!failure && reordered && input.page_start === 4) {
      const rows = reply.data.product_reviews;
      [rows[0], rows[1]] = [rows[1], rows[0]];
    }
    await req.respond({ contentType: 'application/json', body: JSON.stringify(reply) });
  });
  await shopPage.goto(shop);
  await openPanel();
}
function allowDownload() {
  return browserSession.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloads,
  });
}
async function openPanel() {
  panel = await browser.newPage();
  await panel.goto('chrome-extension://' + extensionId + '/panel.html');
  await shopPage.bringToFront();
  await panel.waitForFunction(
    (id) => document.querySelector('#source-id').textContent.includes(id),
    { polling: 100 },
    sourceId,
  );
}
async function press(id) {
  await panel.waitForFunction(
    (id) => {
      const el = document.getElementById(id);
      return el && !el.hidden && !el.disabled;
    },
    { polling: 100 },
    id,
  );
  await panel.evaluate((id) => document.getElementById(id).click(), id);
}
const phase = (label) =>
  panel.waitForFunction(
    (label) =>
      !document.querySelector('#task').hidden && document.querySelector('#phase').textContent === label,
    { polling: 100, timeout: 60000 },
    label,
  );
async function start() {
  await panel.evaluate((value) => {
    const input = document.querySelector('#target');
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, target);
  await press('start');
}
async function assertReady() {
  await phase('采集完成');
  const values = await panel.evaluate(() =>
    ['page-no', 'progress-label', 'eligible', 'ratings-only', 'invalid', 'photos'].map(
      (id) => document.getElementById(id).textContent,
    ),
  );
  assert.deepEqual(values, ['已核对 19 页', '已采集 92 / 92 条', '47', '45', '0', '2']);
}
async function waitDownload() {
  await panel.waitForFunction(
    () => !document.querySelector('#notice').hidden && document.querySelector('#task').hidden,
    { polling: 100 },
  );
  const items = await panel.evaluate(() =>
    chrome.downloads.search({ state: 'complete', orderBy: ['-startTime'] }),
  );
  const csv = parse(await readFile(items[0].filename, 'utf8'), { columns: true });
  assert.equal(csv.length, 47);
  assert.deepEqual(Object.keys(csv[0]), [...HEADERS, 'status']);
  assert.ok(
    csv.every(
      (r) =>
        r.productId === targetId &&
        r.isApproved === 'false' &&
        r.isVerifiedBuyer === 'false' &&
        r.status === 'pending',
    ),
  );
  assert.equal(csv[0].body, '你好, "review"\nMe encanta 💚');
  assert.equal(new URL(csv[0].imageUrls).searchParams.get('url'), originalA);
  return csv;
}
async function finishAtCheckpoint(returnToFirst) {
  await phase('采集已暂停');
  assert.match(await panel.$eval('#task-note', (el) => el.textContent), /验证/);
  assert.equal(await panel.$eval('#progress-label', (el) => el.textContent), '已采集 85 / 92 条');
  // These are fixture controls. Model the two different positions a real verification can leave behind.
  await shopPage.$eval('#captcha_container', (el) => el.remove());
  if (returnToFirst) {
    await shopPage.$eval('#reset', (el) => el.click());
    await shopPage.waitForFunction(
      () => document.querySelector('[aria-current=page]')?.textContent === '1',
    );
  }
  const before = supplied.length;
  await press('resume');
  await assertReady();
  assert.deepEqual(supplied.slice(before), returnToFirst ? [1, 19, 17, 18, 19] : [17, 18, 19]);
  assert.equal(await panel.$eval('#restart-note', (el) => el.hidden), true);
}
try {
  await openChrome();
  await shopPage.evaluate(() => {
    const challenge = document.createElement('div');
    challenge.id = 'captcha_container';
    challenge.textContent = 'Security check';
    document.body.append(challenge);
  });
  await start();
  await phase('采集已暂停');
  assert.match(await panel.$eval('#task-note', (e) => e.textContent), /验证/);
  await shopPage.$eval('#captcha_container', (el) => el.remove());
  await press('resume');
  await phase('采集已暂停');
  await panel.waitForFunction(
    () => document.querySelector('#task-note').textContent.includes('TikTok'),
    { polling: 100 },
  );
  assert.ok((await panel.$eval('#progress-label', (e) => e.textContent)).includes('5 / 92'));
  assert.equal(await panel.$eval('#export', (e) => e.disabled), true);
  // The profile carries the first-page transaction into a fresh browser process.
  await browser.close();
  await openChrome();
  await phase('采集已暂停');
  await shopPage.evaluate(() => {
    window.stallPage = 2;
    document.querySelector('#filter').click();
  });
  await press('resume');
  await panel.waitForFunction(
    () =>
      document.querySelector('#phase').textContent === '采集已暂停' &&
      document.querySelector('#task-note').textContent.includes('页码'),
    { polling: 100, timeout: 30000 },
  );
  assert.equal(await panel.$eval('#export', (e) => e.disabled), true);
  await shopPage.evaluate(() => {
    window.challengePage = 18;
  });
  await press('resume');
  await panel.close();
  await openPanel();
  await finishAtCheckpoint(true);
  await press('export');
  await panel.waitForFunction(() => !document.querySelector('#issues-box').hidden, { polling: 100 });
  assert.equal(await panel.$$eval('#issues input', (items) => items.length), 1);
  await panel.$eval('#issues input', (e) => e.click());
  await panel.waitForFunction(
    () =>
      document.querySelector('#issues input')?.checked && !document.querySelector('#export').disabled,
    { polling: 100 },
  );
  await press('export');
  assert.equal((await waitDownload())[1].imageUrls, '');
  failImage = false;
  await shopPage.evaluate(() => {
    window.challengePage = 18;
  });
  await start();
  await finishAtCheckpoint(false);
  await browserSession.send('Browser.setDownloadBehavior', { behavior: 'deny' });
  await press('export');
  await panel.waitForFunction(
    () =>
      document.querySelector('#phase').textContent === '采集完成' &&
      /未完成/.test(document.querySelector('#task-note').textContent),
    { polling: 100 },
  );
  await assertReady();
  await allowDownload();
  await press('export');
  assert.equal((await waitDownload())[1].imageUrls, originalB);
  await shopPage.evaluate(() => {
    window.challengePage = 5;
  });
  await start();
  await phase('采集已暂停');
  assert.equal(await panel.$eval('#progress-label', (e) => e.textContent), '已采集 20 / 92 条');
  await shopPage.$eval('#captcha_container', (el) => el.remove());
  reordered = true;
  const beforeRescan = supplied.length;
  await press('resume');
  await assertReady();
  assert.match(await panel.$eval('#restart-note', (e) => e.textContent), /第 4 页/);
  assert.equal(supplied[beforeRescan], 4);
  assert.deepEqual(
    supplied.slice(-19),
    Array.from({ length: 19 }, (_, i) => i + 1),
  );
  assert.ok(supplied.filter((n) => n === 19).length >= 2);
  console.log(
    'Chrome passed: saved 85 at page 17 and resumed from both pages 1 and 18; confirmed rescan only for changed IDs. Business error, stalled page, browser restart, media choice, cancelled download and two 47-row exports passed.',
  );
} catch (error) {
  if (panel && !panel.isClosed())
    console.error(
      await panel
        .evaluate(() =>
          ['phase', 'page-no', 'task-note', 'error', 'notice'].map((id) => [
            id,
            document.getElementById(id)?.textContent,
          ]),
        )
        .catch(() => []),
    );
  throw error;
} finally {
  await browser?.close();
  await Promise.all([
    rm(profile, { recursive: true, force: true }),
    rm(downloads, { recursive: true, force: true }),
  ]);
}
