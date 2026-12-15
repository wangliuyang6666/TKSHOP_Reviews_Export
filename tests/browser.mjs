import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { parse } from 'csv-parse/sync';
import { originalA, originalB, packet, sourceId, targetId } from './fixtures.ts';
import { OKENDO_HEADERS } from '../src/formats.ts';
import { createTranslator, locales, resolveLocale } from '../src/i18n/index.ts';
import { reportText, skipSummary } from '../src/i18n/describe.ts';

const executablePath = process.env.CHROME_BIN;
// The interface language is pinned through the extension's own setting, which behaves the same
// on every platform. Expected wording comes from the catalog, never from this file.
const LOCALE = process.env.TKSHOP_TEST_LOCALE ?? 'zh-CN';
assert.ok(locales.includes(LOCALE), 'Unknown TKSHOP_TEST_LOCALE ' + LOCALE);
const t = createTranslator(LOCALE);
let languageSaved = false;
let installed = false;
const extensionDir = resolve(process.env.TKSHOP_TEST_EXTENSION_DIR ?? 'dist');
const manifest = JSON.parse(await readFile(join(extensionDir, 'manifest.json'), 'utf8'));
if (!executablePath) throw new Error('Set CHROME_BIN to the Chrome for Testing executable.');
const profile = await mkdtemp(join(tmpdir(), 'reviews-profile-'));
const downloads = await mkdtemp(join(tmpdir(), 'reviews-downloads-'));
const html = await readFile(new URL('./shop-fixture.html', import.meta.url), 'utf8');
const shop = 'https://shop.tiktok.com/us/pdp/fixture/' + sourceId;
const target = 'https://admin.shopify.com/store/fixture/products/' + targetId;
const nextId = '1730000000000000002';
const nextShop = 'https://shop.tiktok.com/us/pdp/second/' + nextId;
let browser, shopPage, panel, extensionId, media, browserSession;
let badPage = 2,
  failImage = true;
let reordered = false;
let reviewTotal = 92;
let mediaGate,
  mediaRequests = 0;
const supplied = [];
// Chrome may replace the extension's worker while it starts, which invalidates the target
// between finding it and attaching to it. Attach to whichever worker is current.
async function attachWorker(browser) {
  for (let attempt = 1; ; attempt++) {
    const target = await browser.waitForTarget(
      (t) => t.type() === 'service_worker' && t.url().endsWith('/worker.js'),
    );
    try {
      return { target, session: await target.createCDPSession() };
    } catch (error) {
      if (attempt === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}
async function openChrome() {
  browser = await puppeteer.launch({
    executablePath,
    headless: 'new',
    pipe: true,
    userDataDir: profile,
    enableExtensions: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    protocolTimeout: 30000,
    args: ['--load-extension=' + extensionDir, '--disable-background-timer-throttling'],
  });
  const first = await attachWorker(browser);
  await first.session.detach();
  extensionId = new URL(first.target.url()).hostname;
  // A fresh install opens the setup page by itself. Close it first, or it can take the active
  // tab away from the shop page after the panel has opened.
  if (!installed) {
    const opened = await browser.waitForTarget((t) => t.url().endsWith('/setup.html'));
    await (await opened.page()).close();
    installed = true;
  }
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
  media = (await attachWorker(browser)).session;
  await media.send('Fetch.enable', {
    patterns: [{ urlPattern: 'https://p16.ttcdn-us.com/*' }, { urlPattern: 'https://wsrv.nl/*' }],
  });
  media.on('Fetch.requestPaused', async (event) => {
    mediaRequests++;
    if (mediaGate) await mediaGate;
    const url = event.request.url;
    const fromProxy = new URL(url).hostname === 'wsrv.nl';
    const sourceIsWebp = new URL(url).pathname === new URL(originalA).pathname;
    const mime = fromProxy ? 'image/jpeg' : sourceIsWebp ? 'image/webp' : 'image/png';
    const failure = (failImage && url === originalB) || (fromProxy && url.includes('%25'));
    await media
      .send('Fetch.fulfillRequest', {
        requestId: event.requestId,
        responseCode: failure ? 403 : 200,
        responseHeaders: [{ name: 'Content-Type', value: mime }],
        body: images[mime],
      })
      .catch(() => {});
  });
  browserSession = await browser.target().createCDPSession();
  await allowDownload();
  shopPage = await browser.newPage();
  await shopPage.setRequestInterception(true);
  shopPage.on('request', async (req) => {
    if ([shop, nextShop].includes(req.url()))
      return req.respond({ contentType: 'text/html', body: html });
    if (new URL(req.url()).pathname !== '/api/shop/pdp_desktop/get_product_reviews')
      return req.abort();
    const input = JSON.parse(req.postData());
    const failure = input.page_start === badPage && input.sort_rule === 2;
    if (failure) badPage = 0;
    supplied.push(input.page_start);
    const reply = failure ? { code: 10000, data: {} } : packet(input.page_start, reviewTotal);
    if (!failure && reviewTotal === 89 && input.page_start === 17) reply.data.product_reviews.pop();
    if (!failure && reviewTotal === 10 && input.page_start === 2) reply.data.has_more = true;
    if (!failure && input.product_id === nextId) {
      for (const row of reply.data.product_reviews) row.product_id = nextId;
    }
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
  await panel.goto('chrome-extension://' + extensionId + '/' + manifest.side_panel.default_path);
  await shopPage.bringToFront();
  await panel.waitForFunction(() => document.documentElement.lang, { polling: 100 });
  // Once chosen, the language must survive panel reloads and browser restarts.
  if (languageSaved) assert.equal(await panel.$eval('#language', (e) => e.value), LOCALE);
  else await useLanguage(LOCALE);
  languageSaved = true;
  await panel.waitForFunction(
    (id) => document.querySelector('#source-id').textContent.includes(id),
    { polling: 100 },
    sourceId,
  );
}
async function useLanguage(choice, expected = choice) {
  await panel.select('#language', choice);
  await panel.waitForFunction(
    (lang) => document.documentElement.lang === lang,
    { polling: 100 },
    expected,
  );
}
const note = (id = 'task-note') =>
  panel.$eval('#' + id, (el) => ({ key: el.dataset.msg, text: el.textContent }));
const textOf = (selector) => panel.$eval(selector, (el) => el.textContent);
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
const phase = (name) =>
  panel.waitForFunction(
    (name) =>
      !document.querySelector('#task').hidden &&
      document.querySelector('#phase').dataset.phase === name,
    { polling: 100, timeout: 60000 },
    name,
  );
const noteIs = (key, id = 'task-note', timeout = 30000) =>
  panel.waitForFunction(
    (key, id) => document.getElementById(id).dataset.msg === key,
    { polling: 100, timeout },
    key,
    id,
  );
async function clearBatch() {
  await press('discard');
  await panel.$eval('#confirm button[value="discard"]', (button) => button.click());
  await panel.waitForFunction(() => document.querySelector('#task').hidden, { polling: 100 });
}
async function assertReady() {
  await phase('ready');
  const values = await panel.evaluate(() =>
    ['page-no', 'progress-label'].map((id) => document.getElementById(id).textContent),
  );
  assert.deepEqual(values, [
    t('progress.pages', { page: 19 }),
    t('progress.collected', { count: 92, total: 92 }),
  ]);
}
async function chooseFormat(value) {
  await panel.$eval('input[name="format"][value="' + value + '"]', (input) => input.click());
  await panel.waitForFunction(
    (v) =>
      document.querySelector('#export-form').elements.format.value === v &&
      !document.querySelector('#settings').disabled,
    { polling: 100 },
    value,
  );
}
async function setTarget(value) {
  await panel.$eval(
    '#target',
    (input, v) => {
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
    value,
  );
}
async function changeCheck(selector) {
  await panel.$eval(selector, (input) => input.click());
  await panel.waitForFunction(() => !document.querySelector('#settings').disabled, {
    polling: 100,
  });
}
async function download() {
  const previous = await panel.evaluate(async () =>
    (await chrome.downloads.search({ state: 'complete' })).map((i) => i.id),
  );
  await press('export');
  await panel.waitForFunction(
    async (ids) =>
      document.querySelector('#phase').dataset.phase === 'ready' &&
      document.querySelector('#task-note').dataset.msg === 'note.downloaded' &&
      document.querySelector('#task-note').dataset.tone === 'success' &&
      (await chrome.downloads.search({ state: 'complete' })).some((i) => !ids.includes(i.id)),
    { polling: 100 },
    previous,
  );
  const item = await panel.evaluate(
    async (ids) =>
      (await chrome.downloads.search({ state: 'complete' })).find((i) => !ids.includes(i.id)),
    previous,
  );
  return parse(await readFile(item.filename, 'utf8'), { columns: true, bom: true });
}
async function finishAtCheckpoint(returnToFirst) {
  await phase('paused');
  assert.equal((await note()).key, 'error.challenge');
  assert.equal((await note()).text, t('error.challenge'));
  assert.equal(await textOf('#progress-label'), t('progress.collected', { count: 85, total: 92 }));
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
// Every supported language renders the same finished batch from its own catalog, without a reload.
async function everyLanguage() {
  const worker = await (
    await browser.waitForTarget(
      (t) => t.type() === 'service_worker' && t.url().endsWith('/worker.js'),
    )
  ).worker();
  // The worker never renders text, but the API the pages rely on must exist there too.
  const ui = await worker.evaluate(() => chrome.i18n.getUILanguage());
  assert.equal(await panel.evaluate(() => chrome.i18n.getUILanguage()), ui);
  await useLanguage('auto', resolveLocale('auto', ui));
  for (const locale of [...locales.filter((l) => l !== LOCALE), LOCALE]) {
    const say = createTranslator(locale);
    await useLanguage(locale);
    const shown = await panel.evaluate(() => ({
      title: document.title,
      phase: document.querySelector('#phase').textContent,
      progress: document.querySelector('#progress-label').textContent,
      pages: document.querySelector('#page-no').textContent,
      submit: document.querySelector('#export').textContent,
      formats: [...document.querySelectorAll('#format .card')].map((card) =>
        [...card.querySelectorAll('strong, span')].map((node) => node.textContent),
      ),
      summary: document.querySelector('#collect-summary').textContent,
      stars: [...document.querySelectorAll('input[name="rating"]')].map((input) => input.ariaLabel),
      empty: [...document.querySelectorAll('[data-i18n]')]
        .filter((node) => !node.textContent.trim())
        .map((node) => node.dataset.i18n),
    }));
    assert.deepEqual(shown, {
      title: say('app.title'),
      phase: say('phase.ready'),
      progress: say('progress.collected', { count: 92, total: 92 }),
      pages: say('progress.pages', { page: 19 }),
      submit: say('export.submit', { format: say('format.generic.label') }),
      formats: ['generic', 'okendo', 'judgeme'].map((id) => [
        say('format.' + id + '.name'),
        say('format.' + id + '.summary'),
      ]),
      summary: say('progress.summary', { count: 92, pages: 19, photos: 2 }),
      stars: [1, 2, 3, 4, 5].map((stars) => say('export.star', { stars })),
      empty: [],
    });
  }
}
try {
  await openChrome();
  await shopPage.evaluate(() => {
    const challenge = document.createElement('div');
    challenge.id = 'captcha_container';
    challenge.textContent = 'Security check';
    document.body.append(challenge);
  });
  await press('start');
  await phase('paused');
  assert.equal((await note()).key, 'error.challenge');
  await shopPage.$eval('#captcha_container', (el) => el.remove());
  await press('resume');
  await phase('paused');
  await noteIs('error.incompleteData');
  assert.equal(await textOf('#progress-label'), t('progress.collected', { count: 5, total: 92 }));
  assert.equal(await panel.$eval('#export', (e) => e.disabled), true);
  // The profile carries the first-page transaction into a fresh browser process.
  await browser.close();
  await openChrome();
  await phase('paused');
  await shopPage.evaluate(() => {
    window.stallPage = 2;
    document.querySelector('#filter').click();
  });
  await press('resume');
  await phase('paused');
  await noteIs('error.pageNotVerified');
  assert.equal((await note()).text, t('error.pageNotVerified', { page: 2 }));
  assert.equal(await panel.$eval('#export', (e) => e.disabled), true);
  await shopPage.evaluate(() => {
    window.challengePage = 18;
  });
  await press('resume');
  await panel.close();
  await openPanel();
  await finishAtCheckpoint(true);
  await everyLanguage();
  assert.equal(await panel.$eval('#target-block', (e) => e.hidden), true);
  const totalRequests = supplied.length;
  const initialMedia = mediaRequests;
  const general = await download();
  assert.equal(general.length, 92);
  assert.equal(general[0]['评论 ID'], '9100000000000000000');
  assert.equal(general[0]['图片链接'], originalA);
  assert.equal(mediaRequests, initialMedia);
  await chooseFormat('okendo');
  assert.equal(await panel.$eval('#export', (e) => e.disabled), true);
  await setTarget('https://example.com/');
  assert.equal(await panel.$eval('#export', (e) => e.disabled), true);
  await setTarget(target);
  await press('export');
  await panel.waitForFunction(() => !document.querySelector('#issues-box').hidden, {
    polling: 100,
  });
  assert.equal(await panel.$$eval('#issues input', (items) => items.length), 1);
  await changeCheck('#issues input');
  const okendo = await download();
  assert.equal(okendo.length, 47);
  assert.deepEqual(Object.keys(okendo[0]), OKENDO_HEADERS);
  assert.ok(
    okendo.every(
      (r) => r.productId === targetId && r.status === 'pending' && r.isApproved === 'false',
    ),
  );
  assert.equal(okendo[1].imageUrls, '');
  failImage = false;
  await chooseFormat('judgeme');
  assert.equal(await textOf('#format-note'), t('format.judgeme.note'));
  assert.equal(
    await panel.$eval('#moderation-settings', (el) => el.href),
    'https://admin.shopify.com/store/fixture/apps/judgeme/settings',
  );
  await setTarget('https://example.com/');
  assert.equal(
    await panel.$eval('#moderation-settings', (el) => el.hidden && !el.hasAttribute('href')),
    true,
  );
  await setTarget(target);
  const judge = await download();
  assert.equal(judge.length, 47);
  assert.ok(judge.every((r) => r.curated === 'not-yet' && r.product_id === targetId));
  const gallery = new URL(judge[0].picture_urls);
  assert.ok(!gallery.href.includes('%'));
  assert.equal(gallery.searchParams.get('url'), originalA.split('?')[0]);
  assert.equal(judge[1].picture_urls, originalB);
  assert.ok(
    (await note()).text.endsWith(
      reportText(LOCALE, { count: 47, photos: 2, filtered: 0, skipped: { noBody: 45 } }),
    ),
    (await note()).text,
  );
  await changeCheck('#photos-only');
  await changeCheck('input[name="rating"][value="1"]');
  await changeCheck('input[name="rating"][value="2"]');
  assert.equal(await textOf('#matches'), t('preview.count', { count: 2 }));
  assert.equal((await download()).length, 2);
  failImage = true;
  assert.equal((await download()).length, 1);
  assert.ok(
    (await note()).text.includes(skipSummary(LOCALE, { noUsableImage: 1 })),
    (await note()).text,
  );
  await chooseFormat('okendo');
  assert.equal((await download()).length, 1);
  await chooseFormat('generic');
  assert.equal((await download()).length, 2);
  await changeCheck('#all-stars');
  await changeCheck('input[name="rating"][value="4"]');
  assert.equal(await panel.$eval('#export', (e) => e.disabled), true);
  assert.equal(await textOf('#matches'), t('preview.count', { count: 0 }));
  assert.equal(supplied.length, totalRequests);
  failImage = false;
  await clearBatch();
  await shopPage.evaluate(() => {
    window.challengePage = 18;
  });
  await press('start');
  await finishAtCheckpoint(false);
  await chooseFormat('okendo');
  await setTarget(target);
  await browserSession.send('Browser.setDownloadBehavior', { behavior: 'deny' });
  await press('export');
  await panel.waitForFunction(
    () =>
      document.querySelector('#phase').dataset.phase === 'ready' &&
      ['note.downloadIncomplete', 'note.exportFailed'].includes(
        document.querySelector('#task-note').dataset.msg,
      ),
    { polling: 100 },
  );
  await assertReady();
  await allowDownload();
  assert.equal((await download())[1].imageUrls, originalB);
  await clearBatch();
  await shopPage.evaluate(() => {
    window.challengePage = 5;
  });
  await press('start');
  await phase('paused');
  assert.equal(await textOf('#progress-label'), t('progress.collected', { count: 20, total: 92 }));
  await shopPage.$eval('#captcha_container', (el) => el.remove());
  reordered = true;
  const beforeRescan = supplied.length;
  await press('resume');
  await assertReady();
  assert.deepEqual(await note('restart-note'), {
    key: 'error.checkpointChanged',
    text: t('note.restartReason', { reason: t('error.checkpointChanged', { page: 4 }) }),
  });
  assert.equal(supplied[beforeRescan], 4);
  assert.deepEqual(
    supplied.slice(-19),
    Array.from({ length: 19 }, (_, i) => i + 1),
  );
  assert.ok(supplied.filter((n) => n === 19).length >= 2);
  // A new active tab alone preserves the saved batch. Replace it while a media request is in flight.
  await chooseFormat('judgeme');
  await setTarget(target);
  let releaseMedia;
  mediaGate = new Promise((resolve) => {
    releaseMedia = resolve;
  });
  await press('export');
  await phase('checking');
  assert.equal(await textOf('#export'), t('export.working', { phase: t('phase.checkingMedia') }));
  await shopPage.goto(nextShop);
  await panel.waitForFunction(
    (id) => document.querySelector('#replace-info').textContent.includes(id),
    { polling: 100 },
    nextId,
  );
  assert.match(await panel.$eval('#source-id', (e) => e.textContent), new RegExp(sourceId));
  await press('start');
  await panel.waitForFunction(
    (id) => document.querySelector('#source-id').textContent.includes(id),
    { polling: 100 },
    nextId,
  );
  mediaGate = undefined;
  releaseMedia();
  await assertReady();
  assert.equal(await panel.$eval('#export-form', (form) => form.elements.format.value), 'generic');
  const nextRows = await download();
  assert.equal(nextRows.length, 92);
  assert.ok(nextRows.every((r) => r['TikTok 商品 ID'] === nextId));

  // Hold Chrome's download-start response across a manual clear, then deliver the late result.
  const workerTarget = await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().endsWith('/worker.js'),
  );
  const backend = await workerTarget.worker();
  await backend.evaluate(() => {
    const download = chrome.downloads.download.bind(chrome.downloads);
    const gate = new Promise((resolve) => {
      self.releaseTestDownload = resolve;
    });
    self.testDownloadSettled = new Promise((done) => {
      chrome.downloads.download = async (options) => {
        chrome.downloads.download = download;
        await gate;
        try {
          return await download(options);
        } finally {
          done();
        }
      };
    });
  });
  await press('export');
  await phase('downloading');
  await clearBatch();
  await backend.evaluate(async () => {
    self.releaseTestDownload();
    await self.testDownloadSettled;
  });
  const state = await panel.evaluate(() =>
    chrome.runtime.sendMessage({ channel: 'tk-panel', action: 'view', tab: -1 }),
  );
  assert.equal(state.job, null);

  // A shop that counts one more review than it lists finishes on the first pass and says so.
  reviewTotal = 89;
  const beforeShort = supplied.length;
  await press('start');
  await phase('ready');
  assert.deepEqual(
    supplied.slice(beforeShort).slice(-18),
    [...Array(18).keys()].map((i) => i + 1),
  );
  assert.equal(await textOf('#page-no'), t('progress.pages', { page: 18 }));
  assert.equal(await textOf('#progress-label'), t('progress.collected', { count: 88, total: 89 }));
  assert.deepEqual(await note('unlisted-note'), {
    key: 'note.unlisted',
    text: t('note.unlisted', { total: 89, count: 88, unlisted: 1 }),
  });
  assert.equal(await panel.$eval('#restart-note', (el) => el.hidden), true);
  assert.equal((await download()).length, 88);
  await clearBatch();

  // A full second page claims there is more, but the shop has greyed out Next.
  reviewTotal = 10;
  const beforeFull = supplied.length;
  await press('start');
  await phase('ready');
  assert.deepEqual(supplied.slice(beforeFull), [1, 1, 2]);
  assert.equal(await textOf('#page-no'), t('progress.pages', { page: 2 }));
  assert.equal(await textOf('#progress-label'), t('progress.collected', { count: 10, total: 10 }));
  assert.equal(await panel.$eval('#restart-note', (el) => el.hidden), true);
  assert.equal(await panel.$eval('#unlisted-note', (el) => el.hidden), true);
  assert.equal((await download()).length, 10);
  console.log(
    'Chrome passed: collection recovery, 92/47/47 CSVs, combined filters, partial media failures, cancellation, repeat downloads, replacement during export and a shop that lists fewer reviews than it counts.',
  );
} catch (error) {
  if (panel && !panel.isClosed())
    console.error(
      await panel
        .evaluate(() => ({
          text: ['phase', 'page-no', 'task-note', 'error', 'matches'].map(
            (id) => document.getElementById(id)?.textContent,
          ),
          format: document.querySelector('#export-form').elements.format.value,
          locked: document.querySelector('#settings').disabled,
          dialogOpen: document.querySelector('#confirm').open,
          choice: document.querySelector('#confirm').returnValue,
        }))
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
