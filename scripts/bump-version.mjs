// Prepares a release in one step:
//   1. adds the release that is current now to the update tests, if it was published;
//   2. sets the one version number that lives in three files;
//   3. opens the new version's section and links in the changelog.
// Usage: node scripts/bump-version.mjs 0.4.1
import { readFile, writeFile } from 'node:fs/promises';
import { isVersion, newer, repository } from '../src/update-package.ts';
import { freeze } from './freeze-release.mjs';

const [next] = process.argv.slice(2);
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const previous = pkg.version;
if (!isVersion(next) || !newer(next, previous))
  throw new Error('Usage: node scripts/bump-version.mjs <version newer than ' + previous + '>');
const log = await readFile('CHANGELOG.md', 'utf8');
const heading = '## [Unreleased]\n';
const links = /^\[Unreleased\]: .*$/m;
if (!log.includes(heading) || !links.test(log))
  throw new Error('CHANGELOG.md needs a "## [Unreleased]" section and an "[Unreleased]:" link.');

const frozen = await freeze(previous);
console.log(
  {
    frozen: 'Added v' + previous + ' to tests/releases/.',
    present: 'v' + previous + ' is already in tests/releases/.',
    unpublished: 'v' + previous + ' was never published, so there is nothing to add to the tests.',
  }[frozen],
);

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
const compare = 'https://github.com/' + repository + '/compare/';
const today = new Date().toLocaleDateString('sv-SE');
await writeFile(
  'CHANGELOG.md',
  log
    .replace(heading, heading + '\n## [' + next + '] - ' + today + '\n')
    .replace(
      links,
      '[Unreleased]: ' +
        compare +
        'v' +
        next +
        '...HEAD\n[' +
        next +
        ']: ' +
        compare +
        'v' +
        previous +
        '...v' +
        next,
    ),
);
console.log('Version ' + next + '. Review CHANGELOG.md, then run npm run verify.');
