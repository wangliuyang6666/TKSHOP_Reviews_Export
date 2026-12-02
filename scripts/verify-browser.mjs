// Runs every browser check that CI runs on the current Chrome, in the same order.
// Needs CHROME_BIN and a package built by `npm run package`.
//
//   node scripts/verify-browser.mjs            everything
//   node scripts/verify-browser.mjs upgrades   only the updates from published releases
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { newer } from '../src/update-package.ts';

if (!process.env.CHROME_BIN)
  throw new Error('Set CHROME_BIN to the Chrome for Testing executable.');
const only = process.argv[2];
const { version } = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
const run = (script, env = {}) => {
  console.log('\n> node ' + script + ' ' + JSON.stringify(env));
  execFileSync(process.execPath, [script], { stdio: 'inherit', env: { ...process.env, ...env } });
};
if (!only) run('tests/update-browser.mjs');
// Every published release must be able to update to this build. A build that still carries
// a released version number is skipped for that release: there is nothing to update to.
for (const release of await readdir('tests/releases'))
  if (newer(version, release)) run('tests/update-browser.mjs', { TKSHOP_UPDATE_FROM: release });
  else console.log('\nSkipping the update from ' + release + ': this build is ' + version + '.');
if (!only) run('tests/browser.mjs', { TKSHOP_TEST_LOCALE: 'en' });
