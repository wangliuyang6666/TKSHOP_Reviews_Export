// Runs every browser check that CI runs on the current Chrome, in the same order.
// Needs CHROME_BIN and a package built by `npm run package`.
import { execFileSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';

if (!process.env.CHROME_BIN)
  throw new Error('Set CHROME_BIN to the Chrome for Testing executable.');
const run = (script, env = {}) => {
  console.log('\n> node ' + script + ' ' + JSON.stringify(env));
  execFileSync(process.execPath, [script], { stdio: 'inherit', env: { ...process.env, ...env } });
};
run('tests/update-browser.mjs');
for (const release of await readdir('tests/releases'))
  run('tests/update-browser.mjs', { TKSHOP_UPDATE_FROM: release });
run('tests/browser.mjs', { TKSHOP_TEST_LOCALE: 'en' });
