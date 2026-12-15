import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { unzipSync, zipSync } from 'fflate';
import puppeteer from 'puppeteer-core';
import { digest, newer, packageName, repository } from '../src/update-package.ts';
import { signingPublicKey } from '../src/update-key.ts';
import { defaultOptions } from '../src/formats.ts';
import { sampleRow, sourceId, targetId } from './fixtures.ts';

const executablePath = process.env.CHROME_BIN;
if (!executablePath) throw Error('Set CHROME_BIN to Chrome for Testing');
// Windows TEMP is inside the protected AppData tree. Use an ordinary user-owned install directory.
const tmp = await realpath(await mkdtemp(join(homedir(), 'tkshop-update-browser-')));
const folder = join(tmp, 'extension'),
  profile = join(tmp, 'profile');
const built = JSON.parse(await readFile('dist/manifest.json', 'utf8')).version;
// By default this build updates to a renamed copy of itself. Set TKSHOP_UPDATE_FROM to a
// version under tests/releases/ to install that published package and update it to this build.
const from = process.env.TKSHOP_UPDATE_FROM;
// 0.3.0 predates message keys: it shows and stores Chinese wording, and has its own quirks.
const legacy = from === '0.3.0';
const base = from ?? built;
// Starting with 0.5.0, dropping the folder binds it and hides the picker button.
const supportsDrop = !newer('0.5.0', base);
const next = from ? built : base.replace(/\d+$/, (n) => String(Number(n) + 1));
const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const testKey = keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const withTestKey = (path, bytes) =>
  path.endsWith('.js')
    ? Buffer.from(Buffer.from(bytes).toString().replaceAll(signingPublicKey, testKey))
    : bytes;
const original = unzipSync(
  await readFile(
    from ? join('tests', 'releases', from, packageName(from)) : join('release', packageName(base)),
  ),
);
const future = {};
// 0.3.0 only shows Chinese wording. Later releases and builds from this tree expose the
// key of what they show, so their checks do not depend on the browser's language.
const shows = (page, selector, key, legacyText, options = {}) =>
  page.waitForFunction(
    (selector, key, legacyText, frozen) => {
      const node = document.querySelector(selector);
      return frozen ? node.textContent.includes(legacyText) : node.dataset.msg === key;
    },
    options,
    selector,
    key,
    legacyText,
    legacy,
  );
let browser, id, setup, panel;
const row = { ...sampleRow(), ordinal: 0 };
const job = {
  id: 'update-test',
  revision: 3,
  tab: -1,
  source: { id: sourceId, title: 'Fixture' },
  target: { id: targetId, shop: 'fixture' },
  options: defaultOptions(),
  phase: 'collecting',
  page: 1,
  total: 2,
  count: 1,
  lastIds: [row.id],
  counts: { eligible: 1, ratingsOnly: 0, invalid: 0, photos: 0 },
  note: '',
  issues: [],
  omit: [],
};
const bindings = new Map();
let zipDownloads = 0;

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
async function open() {
  browser = await puppeteer.launch({
    executablePath,
    pipe: true,
    headless: 'new',
    enableExtensions: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    protocolTimeout: 30000,
    userDataDir: profile,
    args: ['--load-extension=' + folder],
  });
  const manager = await browser.newPage();
  await manager.goto('chrome://extensions/');
  await manager.waitForFunction(() =>
    document
      .querySelector('extensions-manager')
      ?.shadowRoot?.querySelector('extensions-toolbar')
      ?.shadowRoot?.querySelector('#devMode'),
  );
  await manager.evaluate(() => {
    const toggle = document
      .querySelector('extensions-manager')
      .shadowRoot.querySelector('extensions-toolbar')
      .shadowRoot.querySelector('#devMode');
    if (!toggle.checked) toggle.click();
  });
  const { target: worker, session: cdp } = await attachWorker(browser);
  const loadedId = new URL(worker.url()).hostname;
  if (id) assert.equal(loadedId, id);
  id = loadedId;
  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: 'https://github.com/*' }],
  });
  cdp.on('Fetch.requestPaused', async (event) => {
    const path = new URL(event.request.url).pathname;
    const name = path.split('/').at(-1);
    const payload = bindings.get(name);
    if (name === packageName(next)) zipDownloads++;
    await cdp
      .send('Fetch.fulfillRequest', {
        requestId: event.requestId,
        responseCode: payload ? 200 : 404,
        responseHeaders: [{ name: 'Content-Type', value: 'application/octet-stream' }],
        body: Buffer.from(payload ?? '').toString('base64'),
      })
      .catch(() => {});
  });
  const setupURL = 'chrome-extension://' + id + '/versions/' + base + '/setup.html';
  // Starting with 0.5.0 a fresh install opens the setup page by itself.
  if (supportsDrop && !setup)
    await browser.waitForTarget((t) => t.url() === setupURL, { timeout: 15000 });
  setup = await browser.newPage();
  await setup.goto(setupURL);
  await manager.close();
}
async function setWriteDecision(value) {
  const path = join(profile, 'Default', 'Preferences');
  const prefs = JSON.parse(await readFile(path, 'utf8'));
  prefs.profile.default_content_setting_values.file_system_write_guard = value;
  await writeFile(path, JSON.stringify(prefs));
}
async function dbOp(page, dbName, op, data) {
  return page.evaluate(
    async (dbName, op, data) => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open(dbName);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      try {
        return await new Promise((res, rej) => {
          const tx = db.transaction(
            op === 'batch' || op === 'seed' ? ['job', 'reviews'] : ['updates'],
            'readwrite',
          );
          let value;
          if (op === 'seed') {
            tx.objectStore('job').put(data.job, 'active');
            tx.objectStore('reviews').put(data.row);
          } else if (op === 'batch') {
            const a = tx.objectStore('job').get('active'),
              b = tx.objectStore('reviews').getAll();
            tx.oncomplete = () => res({ job: a.result, rows: b.result });
            return;
          } else {
            const store = tx.objectStore('updates');
            const r = store.get(data.key);
            r.onsuccess = () => {
              value = r.result;
              if (op === 'stale') store.put({ ...value, nextCheck: 0 }, 'state');
            };
          }
          tx.oncomplete = () => res(value);
          tx.onabort = () => rej(tx.error);
        });
      } finally {
        db.close();
      }
    },
    dbName,
    op,
    data,
  );
}
async function dropFolder() {
  const cdp = await setup.target().createCDPSession();
  const data = { items: [], files: [folder], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'])
    await cdp.send('Input.dispatchDragEvent', { type, x: 35, y: 45, data });
}
async function chooseDirectory() {
  if (supportsDrop) {
    await dropFolder();
    await shows(setup, '#folder-status', 'setup.bound', '', { timeout: 20000 });
    // Once the folder is authorized the steps give way to the result.
    assert.deepEqual(
      await setup.evaluate(() => [
        document.querySelector('main').dataset.phase,
        document.querySelector('.steps').hidden,
        document.querySelector('#change-folder').offsetParent !== null,
      ]),
      ['done', true, true],
    );
    return;
  }
  // Older releases only have the picker button, and WebDriver cannot drive the OS
  // directory picker. Supply the same real disk handle Chrome issues for a user dropping
  // this temporary folder. The production binding UI still requests access, verifies the
  // marker, and persists the real handle.
  await setup.evaluate(() => {
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      window.testSelection = e.dataTransfer.items[0].getAsFileSystemHandle();
    });
    window.showDirectoryPicker = async (options) => {
      const dir = await window.testSelection;
      window.testPermission = dir && (await dir.queryPermission({ mode: options.mode }));
      if (!dir || (await dir.requestPermission({ mode: options.mode })) !== 'granted')
        throw Error('Test folder authorization failed');
      return dir;
    };
  });
  await dropFolder();
  await setup.waitForFunction(() => !!window.testSelection);
  await setup.click('#choose-folder');
  await setup.waitForFunction(
    () =>
      !document.querySelector('#choose-folder').disabled &&
      document.querySelector('#folder-status').textContent,
    { timeout: 20000 },
  );
  await shows(setup, '#folder-status', 'setup.bound', '已授权');
}
async function openPanel(version) {
  panel = await browser.newPage();
  await panel.goto('chrome-extension://' + id + '/versions/' + version + '/panel.html');
  // Builds from this tree can be pinned to a language, to rehearse a CI machine's locale.
  const locale = process.env.TKSHOP_TEST_LOCALE;
  if (locale && version === built) {
    await panel.waitForFunction(() => document.documentElement.lang);
    await panel.select('#language', locale);
    await panel.waitForFunction((l) => document.documentElement.lang === l, {}, locale);
  }
}
try {
  let rekeyed = false;
  for (const [path, originalBytes] of Object.entries(original)) {
    const bytes = withTestKey(path, originalBytes);
    rekeyed ||= bytes !== originalBytes && !Buffer.from(originalBytes).equals(bytes);
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), bytes);
    if (from) continue;
    const nextPath = path.replace('versions/' + base + '/', 'versions/' + next + '/');
    future[nextPath] =
      path === 'manifest.json'
        ? Buffer.from(Buffer.from(bytes).toString().replaceAll(base, next))
        : bytes;
  }
  assert.ok(rekeyed, 'The installed package does not embed the release public key');
  if (from)
    for (const [path, bytes] of Object.entries(
      unzipSync(await readFile(join('release', packageName(next)))),
    ))
      future[path] = withTestKey(path, bytes);
  const zip = zipSync(future);
  const metadata = Buffer.from(
    JSON.stringify({
      product: repository,
      version: next,
      asset: packageName(next),
      size: zip.length,
      sha256: await digest(zip),
    }),
  );
  bindings.set(packageName(next), zip);
  bindings.set('update.json', metadata);
  bindings.set(
    'update.sig',
    sign('sha256', metadata, { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }),
  );
  await mkdir(join(profile, 'Default'), { recursive: true });
  // This disposable profile supplies the browser permission decision for CI only.
  await writeFile(
    join(profile, 'Default', 'Preferences'),
    JSON.stringify({
      profile: {
        default_content_setting_values: { file_system_write_guard: 1, file_system_read_guard: 1 },
      },
    }),
  );
  await open();
  console.log('Testing folder authorization in ' + (await browser.version()));
  await chooseDirectory();
  await browser.close();
  await setWriteDecision(2);
  await open();
  await setup.waitForFunction(() => !document.querySelector('#restore-permission').hidden);
  if (supportsDrop)
    assert.equal(await setup.$eval('main', (main) => main.dataset.phase), 'restore');
  await browser.close();
  await setWriteDecision(1);
  await open();
  const grant = await setup.evaluate(async () => {
    const db = await new Promise((res) => {
      const r = indexedDB.open('tkshop-extension-updates');
      r.onsuccess = () => res(r.result);
    });
    const handle = await new Promise((res) => {
      const r = db.transaction('updates').objectStore('updates').get('folder');
      r.onsuccess = () => res(r.result);
    });
    db.close();
    return [handle.kind, await handle.queryPermission({ mode: 'readwrite' })];
  });
  assert.deepEqual(grant, ['directory', 'granted']);
  console.log('The saved folder handle and its permission survived the browser restart.');
  await openPanel(base);
  await panel.waitForFunction(() =>
    document.querySelector('#update-version').textContent.includes('v'),
  );
  // Allow any startup check that began before the DevTools fixture was attached to drain.
  await panel.evaluate(() => navigator.locks.request('tk-update-check', () => {}));
  await dbOp(panel, 'tkshop-extension-updates', 'stale', { key: 'state' });
  await panel.evaluate(() => chrome.runtime.sendMessage({ channel: 'tk-update', action: 'open' }));
  await panel.waitForFunction(() => !document.querySelector('#update-now').hidden);
  // The forced check runs in the background. Wait for its result and not only for the button,
  // which is already showing when an earlier check found the same version.
  let cached;
  const deadline = Date.now() + 20000;
  while (true) {
    cached = await dbOp(panel, 'tkshop-extension-updates', 'get', { key: 'state' });
    if (cached?.latest === next && cached.nextCheck > Date.now()) break;
    assert.ok(
      Date.now() < deadline,
      'The forced update check did not finish: ' + JSON.stringify(cached),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await browser.close();
  await open();
  await openPanel(base);
  // 0.3.0 does not restore the badge after a restart.
  await panel.waitForFunction(
    async (frozen) =>
      !document.querySelector('#update-now').hidden &&
      (frozen || (await chrome.action.getBadgeText({})) === 'NEW'),
    {},
    legacy,
  );
  const restored = await dbOp(panel, 'tkshop-extension-updates', 'get', { key: 'state' });
  assert.equal(restored.nextCheck, cached.nextCheck);
  job.tab = await setup.evaluate(async () => (await chrome.tabs.getCurrent()).id);
  await dbOp(panel, 'tkshop-review-task', 'seed', { job, row });
  await panel.click('#update-now');
  await shows(panel, '#update-note', 'update.wait.collecting', '采集完成或暂停');
  await panel.evaluate(
    (version) => chrome.runtime.sendMessage({ channel: 'tk-update', action: 'confirm', version }),
    next,
  );
  assert.equal(zipDownloads, 0);
  const pause = await panel.evaluate(
    (job) =>
      chrome.runtime.sendMessage({
        channel: 'tk-panel',
        action: 'pause',
        id: job.id,
        revision: job.revision,
        tab: job.tab,
      }),
    job,
  );
  assert.equal(pause.ok, true, pause.error);
  const expected = 'chrome-extension://' + id + '/versions/' + next + '/worker.js';
  await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url() === expected, {
    timeout: 30000,
  });
  await openPanel(next);
  // The panel is now the new build, whichever release it replaced.
  await panel.waitForFunction(
    (v) => {
      const note = document.querySelector('#update-note');
      return note.dataset.msg === 'update.installed' && note.textContent.includes(v);
    },
    { timeout: 15000 },
    next,
  );
  const saved = await dbOp(panel, 'tkshop-review-task', 'batch', {});
  assert.deepEqual(saved.rows, [row]);
  assert.deepEqual(saved.job, {
    ...job,
    phase: 'paused',
    revision: job.revision + 1,
    // The release that was running wrote the pause. 0.3.0 stored its wording.
    ...(legacy
      ? { note: '已暂停，可以在原商品页继续。' }
      : { notice: { tone: 'info', text: { key: 'note.paused' } } }),
  });
  // The new panel still shows a note that an older release left behind.
  if (legacy)
    await panel.waitForFunction(() => {
      const note = document.querySelector('#task-note');
      return note.dataset.msg === 'legacy.text' && note.textContent.includes('已暂停');
    });
  assert.equal(JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8')).version, next);
  assert.equal(
    JSON.parse(
      (await dbOp(panel, 'tkshop-extension-updates', 'get', { key: 'previous-manifest' })).manifest,
    ).version,
    base,
  );
  assert.equal(zipDownloads, 1);
  console.log(
    'Signed disk update passed on ' +
      process.platform +
      ': authorized folder survived restart; one click advanced ' +
      base +
      ' to ' +
      next +
      '; extension ID, batch, checkpoint and target survived.',
  );
  await browser.close();
  browser = undefined;
  // Exercise all three exporters using the installed target version.
  execFileSync(process.execPath, ['tests/browser.mjs'], {
    env: { ...process.env, TKSHOP_TEST_EXTENSION_DIR: folder },
    stdio: 'inherit',
  });
} catch (e) {
  for (const page of [setup, panel]) {
    if (page && !page.isClosed())
      console.error(
        await page
          .evaluate(() => ({
            status: document.querySelector('#folder-status, #update-note')?.textContent,
            permission: window.testPermission,
            pickerActive: document.querySelector('#choose-folder')?.disabled,
          }))
          .catch(() => 'closed'),
      );
  }
  throw e;
} finally {
  await browser?.close();
  await rm(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}
