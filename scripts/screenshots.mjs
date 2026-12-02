// Regenerates the pictures in docs/images/ by driving the built extension against the synthetic
// shop page that the tests use. No real product, review or store appears in them.
//
//   npm run build && CHROME_BIN=<Chrome for Testing> node scripts/screenshots.mjs [--all-dark]
//
// Light pictures are written for every state. Dark ones are written for one state unless
// --all-dark is given, which is useful when reviewing a visual change.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { originalB, packet, sourceId, targetId } from '../tests/fixtures.ts';
import { locales } from '../src/i18n/index.ts';

const executablePath = process.env.CHROME_BIN;
if (!executablePath) throw new Error('Set CHROME_BIN to the Chrome for Testing executable.');
const allDark = process.argv.includes('--all-dark');
const extensionDir = resolve('dist');
const manifest = JSON.parse(await readFile(join(extensionDir, 'manifest.json'), 'utf8'));
const base = manifest.side_panel.default_path.replace(/panel\.html$/, '');
const productTitle = 'High Waist Wide Leg Pants with Pockets, Casual Summer Trousers';
const html = (await readFile('tests/shop-fixture.html', 'utf8')).replace(
  'Fixture product',
  productTitle,
);
const shop = 'https://shop.tiktok.com/us/pdp/fixture/' + sourceId;
const target = 'https://admin.shopify.com/store/your-store/products/' + targetId;

async function capture(locale) {
  const out = join('docs', 'images', locale);
  const profile = await mkdtemp(join(tmpdir(), 'reviews-shots-'));
  const downloads = await mkdtemp(join(tmpdir(), 'reviews-shots-dl-'));
  await mkdir(out, { recursive: true });
  // Let Chrome save the CSV under its real name. Taking over downloads through DevTools would
  // rename the file to a random ID, which then shows in the picture.
  await mkdir(join(profile, 'Default'), { recursive: true });
  await writeFile(
    join(profile, 'Default', 'Preferences'),
    JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }),
  );
  const browser = await puppeteer.launch({
    executablePath,
    headless: 'new',
    pipe: true,
    userDataDir: profile,
    enableExtensions: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--load-extension=' + extensionDir, '--disable-background-timer-throttling'],
  });
  try {
    const worker = await browser.waitForTarget(
      (t) => t.type() === 'service_worker' && t.url().endsWith('/worker.js'),
    );
    const origin = 'chrome-extension://' + new URL(worker.url()).hostname + '/' + base;

    // Buyer photos and their converted copies are answered locally with a tiny image.
    const canvas = await browser.newPage();
    const images = await canvas.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 2;
      c.getContext('2d').fillRect(0, 0, 2, 2);
      return Object.fromEntries(
        ['image/jpeg', 'image/png', 'image/webp'].map((type) => [
          type,
          c.toDataURL(type).split(',')[1],
        ]),
      );
    });
    await canvas.close();
    let failPhoto = true;
    const media = await worker.createCDPSession();
    await media.send('Fetch.enable', {
      patterns: [{ urlPattern: 'https://p16.ttcdn-us.com/*' }, { urlPattern: 'https://wsrv.nl/*' }],
    });
    media.on('Fetch.requestPaused', (event) => {
      const url = new URL(event.request.url);
      const mime =
        url.hostname === 'wsrv.nl'
          ? 'image/jpeg'
          : url.pathname.endsWith('.webp')
            ? 'image/webp'
            : 'image/png';
      void media
        .send('Fetch.fulfillRequest', {
          requestId: event.requestId,
          responseCode: failPhoto && event.request.url === originalB ? 403 : 200,
          responseHeaders: [{ name: 'Content-Type', value: mime }],
          body: images[mime],
        })
        .catch(() => {});
    });

    // The synthetic shop. One page of reviews can be held back to picture a collection in flight.
    let release;
    let held = new Promise((done) => (release = done));
    const shopPage = await browser.newPage();
    await shopPage.setRequestInterception(true);
    shopPage.on('request', async (request) => {
      if (request.url() === shop) return request.respond({ contentType: 'text/html', body: html });
      if (new URL(request.url()).pathname !== '/api/shop/pdp_desktop/get_product_reviews')
        return request.abort();
      const input = JSON.parse(request.postData());
      if (input.page_start === 9 && input.sort_rule === 2) await held;
      await request.respond({
        contentType: 'application/json',
        body: JSON.stringify(packet(input.page_start)),
      });
    });

    const panel = await browser.newPage();
    await panel.setViewport({ width: 360, height: 560, deviceScaleFactor: 2 });
    // A picture is as tall as its content, with the action bar at the bottom where the panel keeps it.
    const shot = async (page, name, dark = allDark) => {
      const viewport = page.viewport();
      const height = await page.evaluate(() => {
        document.body.style.minHeight = '0';
        const content = document.documentElement.scrollHeight;
        document.body.style.minHeight = '';
        return content;
      });
      await page.setViewport({ ...viewport, height: Math.max(viewport.height, height) });
      for (const theme of dark ? ['light', 'dark'] : ['light']) {
        await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
        await page.screenshot({
          path: join(out, name + (theme === 'dark' ? '-dark' : '') + '.png'),
        });
      }
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
      await page.setViewport(viewport);
    };
    const until = (test, ...args) => panel.waitForFunction(test, { polling: 100 }, ...args);
    const press = async (id) => {
      await until((id) => {
        const node = document.getElementById(id);
        return node && !node.hidden && !node.disabled;
      }, id);
      await panel.evaluate((id) => document.getElementById(id).click(), id);
    };
    const phase = (name) =>
      until((name) => document.querySelector('#phase').dataset.phase === name, name);
    const settled = () => until(() => !document.querySelector('#settings').disabled);
    const tick = async (selector) => {
      await panel.$eval(selector, (input) => input.click());
      await settled();
    };
    const updateState = (state) =>
      panel.evaluate(async (state) => {
        // Let a version check that started with the browser finish before replacing its result.
        await navigator.locks.request('tk-update-check', () => {});
        const db = await new Promise((done) => {
          const open = indexedDB.open('tkshop-extension-updates');
          open.onsuccess = () => done(open.result);
        });
        await new Promise((done) => {
          const tx = db.transaction('updates', 'readwrite');
          tx.objectStore('updates').put(state, 'state');
          tx.oncomplete = done;
        });
        db.close();
      }, state);
    const open = async () => {
      await panel.goto(origin + 'panel.html');
      await until(() => document.documentElement.lang);
      await panel.select('#language', locale);
      await until((l) => document.documentElement.lang === l, locale);
    };

    await open();
    const later = Date.now() + 86400000;
    await updateState({ nextCheck: later });
    await open();
    await until(() => !document.querySelector('#empty').hidden);
    await shot(panel, 'empty');

    await shopPage.bringToFront();
    await shopPage.goto(shop);
    await until((id) => document.querySelector('#source-id').textContent.includes(id), sourceId);
    await shot(panel, 'start');

    await press('start');
    await until(() => document.querySelector('#count-value').textContent === '40');
    await shot(panel, 'collecting');

    await shopPage.evaluate(() => {
      window.challengePage = 12;
    });
    release();
    await phase('paused');
    await until(() => document.querySelector('#task-note').dataset.msg === 'error.challenge');
    await shot(panel, 'paused');

    await shopPage.$eval('#captcha_container', (node) => node.remove());
    await press('resume');
    await phase('ready');
    await settled();
    await tick('input[name="rating"][value="4"]');
    await tick('input[name="rating"][value="5"]');
    await shot(panel, 'filters', true);

    await tick('#all-stars');
    await tick('input[name="format"][value="judgeme"]');
    await panel.$eval(
      '#target',
      (input, value) => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      },
      target,
    );
    await press('export');
    await until(() => !document.querySelector('#issues-box').hidden);
    await shot(panel, 'photos');

    await tick('#issues input');
    await press('export');
    await until(() => document.querySelector('#task-note').dataset.msg === 'note.downloaded');
    await shot(panel, 'exported');

    await press('discard');
    await until(() => document.querySelector('#confirm').open);
    await shot(panel, 'confirm');
    await panel.$eval('#confirm button[value="cancel"]', (button) => button.click());

    await updateState({ latest: '0.9.0', nextCheck: later });
    await open();
    await until(() => !document.querySelector('#update-banner').hidden);
    await phase('ready');
    await shot(panel, 'update');

    const setup = await browser.newPage();
    await setup.setViewport({ width: 720, height: 520, deviceScaleFactor: 2 });
    await setup.goto(origin + 'setup.html');
    await setup.waitForFunction(() => document.querySelector('h1').textContent);
    await shot(setup, 'setup');
    held = undefined;
  } finally {
    await browser.close();
    await Promise.all(
      [profile, downloads].map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 3 })),
    );
  }
}

for (const locale of locales) {
  await capture(locale);
  console.log('docs/images/' + locale);
}
