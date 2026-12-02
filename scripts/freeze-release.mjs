// Adds a published release to tests/releases/, so every later build is checked by the
// validator that clients on that release run, and tested as an update from it.
// Usage: node scripts/freeze-release.mjs 0.4.0   (scripts/bump-version.mjs runs this for you)
import { execFileSync } from 'node:child_process';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isVersion,
  packageName,
  repository,
  verifiedFiles,
  verifiedMetadata,
} from '../src/update-package.ts';
import { signingPublicKey } from '../src/update-key.ts';

const standIn = `// Stand-in for the one import of the original (./message.ts), so this copy runs on its own.
const fail = (key: string) => new Error(key);
`;
const header = (version) =>
  `// Frozen copy of src/update-package.ts at tag v${version}. Do not edit.
// It is the validator that installed ${version} clients run against every later release,
// so tests/package.test.mjs feeds each new package through it.
`;

// Returns 'frozen', 'present' or 'unpublished'.
export async function freeze(version) {
  if (!isVersion(version)) throw new Error('Not a release version: ' + version);
  const dir = join('tests', 'releases', version);
  if (
    await access(dir).then(
      () => true,
      () => false,
    )
  )
    return 'present';
  const base = 'https://github.com/' + repository + '/releases/download/v' + version + '/';
  // Only "not found" means the release does not exist. A rate limit or an outage must stop the
  // bump: carrying on would leave this release out of the update tests for good.
  const get = async (name) => {
    const response = await fetch(base + name);
    if (response.status === 404) return null;
    if (!response.ok)
      throw new Error(
        'GitHub returned HTTP ' +
          response.status +
          ' for ' +
          name +
          ' of v' +
          version +
          '. Try again.',
      );
    return new Uint8Array(await response.arrayBuffer());
  };
  const info = await get('update.json');
  if (!info) return 'unpublished';
  const [signature, zip] = await Promise.all([get('update.sig'), get(packageName(version))]);
  if (!signature || !zip) throw new Error('Release v' + version + ' is missing an asset.');
  // Only a package that verifies against the built-in key is worth testing against.
  await verifiedFiles(zip, await verifiedMetadata(info, signature, signingPublicKey, version));

  let source;
  try {
    source = execFileSync('git', ['show', 'v' + version + ':src/update-package.ts'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    throw new Error('Tag v' + version + ' is not in this clone. Run: git fetch origin --tags');
  }
  // The copy must run without the rest of that release's source tree.
  source = source.replace("import { fail } from './message.ts';\n", standIn);
  if (/from '\.\.?\//.test(source))
    throw new Error(
      'src/update-package.ts at v' +
        version +
        ' has an import this script cannot replace. Freeze it by hand: copy the file, replace ' +
        'the import with the smallest stand-in, and leave the validation logic untouched.',
    );
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'update-package.ts'), header(version) + source);
  await writeFile(join(dir, packageName(version)), zip);
  return 'frozen';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await freeze(process.argv[2]);
  console.log('v' + process.argv[2] + ': ' + result);
}
