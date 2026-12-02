// Sets the one version number that lives in three files, and opens its changelog section.
// Usage: node scripts/bump-version.mjs 0.4.1
import { readFile, writeFile } from 'node:fs/promises';
import { isVersion, newer } from '../src/update-package.ts';

const [next] = process.argv.slice(2);
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (!isVersion(next) || !newer(next, pkg.version))
  throw new Error('Usage: node scripts/bump-version.mjs <version newer than ' + pkg.version + '>');
const json = async (path, edit) => {
  const data = JSON.parse(await readFile(path, 'utf8'));
  edit(data);
  await writeFile(path, JSON.stringify(data, null, 2) + '\n');
};
await json('package.json', (data) => (data.version = next));
await json('package-lock.json', (data) => {
  data.version = next;
  data.packages[''].version = next;
});
await json('public/manifest.json', (data) => (data.version = next));
const log = await readFile('CHANGELOG.md', 'utf8');
const heading = '## [Unreleased]\n';
if (!log.includes(heading)) throw new Error('CHANGELOG.md has no "## [Unreleased]" section.');
const today = new Date().toLocaleDateString('sv-SE');
await writeFile(
  'CHANGELOG.md',
  log.replace(heading, heading + '\n## [' + next + '] - ' + today + '\n'),
);
console.log('Version ' + next + '. Review CHANGELOG.md, then run npm run verify.');
