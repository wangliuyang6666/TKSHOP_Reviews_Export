// Run after `npm run package`. Guards the one failure a signed updater cannot recover from:
// a release that clients already in the field refuse to install, or install and then fail to load.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { digest, packageName, repository, verifiedFiles } from '../src/update-package.ts';

const { version } = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
const zip = new Uint8Array(await readFile(join('release', packageName(version))));
const prefix = 'versions/' + version + '/';
const files = unzipSync(zip);
const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString());
const metadata = {
  product: repository,
  version,
  asset: packageName(version),
  size: zip.length,
  sha256: await digest(zip),
};

test('this build passes its own update validator', async () => {
  assert.equal((await verifiedFiles(zip, metadata)).manifest.version, version);
});

for (const release of await readdir('tests/releases')) {
  test('clients on ' + release + ' accept and can load this package', async () => {
    const frozen = await import('./releases/' + release + '/update-package.ts');
    const checked = await frozen.verifiedFiles(zip, metadata);
    assert.equal(checked.manifest.version, version);
    // A build with a released version number is that release, not an update to it.
    assert.equal(frozen.newer(version, release), version !== release);
  });
}

test('the manifest stays loadable when the updater swaps only versions/<v>/ and the root manifest', () => {
  // Chrome needs _locales/ at the extension root for these, where the updater never writes.
  assert.equal('default_locale' in manifest, false);
  assert.doesNotMatch(JSON.stringify(manifest), /__MSG_/);
  assert.equal('key' in manifest, false);
  assert.equal(manifest.name, 'TikTok Shop Reviews Exporter');
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.minimum_chrome_version, '120');
  assert.deepEqual(
    Object.keys(files).filter((name) => name !== 'manifest.json' && !name.startsWith(prefix)),
    [],
  );
  // Every file the manifest names must live in the versioned directory and be in the archive.
  const referenced = [];
  JSON.stringify(manifest, (_key, value) => {
    if (typeof value === 'string' && /\.(?:js|mjs|html|css|png|svg|json|woff2?)$/.test(value))
      referenced.push(value);
    return value;
  });
  assert.ok(referenced.length >= 7);
  for (const path of referenced) {
    assert.ok(path.startsWith(prefix), path + ' is outside ' + prefix);
    assert.ok(Object.hasOwn(files, path), path + ' is missing from the package');
  }
});

test('permissions change only on purpose', () => {
  // Widening either list changes what users are asked to trust. Update this snapshot,
  // README and docs/privacy.md together, with a maintainer's sign-off.
  assert.deepEqual(manifest.permissions, ['sidePanel', 'downloads', 'offscreen', 'alarms']);
  assert.deepEqual(manifest.host_permissions, [
    'https://github.com/*',
    'https://release-assets.githubusercontent.com/*',
    'https://objects.githubusercontent.com/*',
    'https://shop.tiktok.com/*',
    'https://*.ttcdn-us.com/*',
    'https://*.tiktokcdn.com/*',
    'https://*.tiktokcdn-us.com/*',
    'https://*.tiktokcdn-eu.com/*',
    'https://*.ibytedtos.com/*',
    'https://*.ibyteimg.com/*',
    'https://cdn.shopify.com/*',
    'https://wsrv.nl/*',
  ]);
  assert.deepEqual(
    manifest.content_scripts.flatMap((script) => script.matches),
    ['https://shop.tiktok.com/*', 'https://shop.tiktok.com/*'],
  );
});
