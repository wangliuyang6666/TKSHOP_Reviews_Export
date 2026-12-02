import { createPrivateKey, sign } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  digest,
  isVersion,
  packageName,
  repository,
  verifiedFiles,
  verifiedMetadata,
} from '../src/update-package.ts';
import { signingPublicKey } from '../src/update-key.ts';

const [
  mode,
  dir = 'release',
  version = JSON.parse(await readFile('package.json', 'utf8')).version,
] = process.argv.slice(2);
if (!['sign', 'verify'].includes(mode) || !isVersion(version))
  throw new Error('Usage: node scripts/release.mjs sign|verify [directory] [version]');
const asset = packageName(version);
const zip = await readFile(join(dir, asset));
if (mode === 'sign') {
  const key = createPrivateKey({
    type: 'pkcs8',
    format: 'der',
    key: Buffer.from(process.env.UPDATE_SIGNING_PRIVATE_KEY ?? '', 'base64'),
  });
  const bytes = Buffer.from(
    JSON.stringify({
      product: repository,
      version,
      asset,
      size: zip.length,
      sha256: await digest(zip),
    }) + '\n',
  );
  const signature = sign('sha256', bytes, { key, dsaEncoding: 'ieee-p1363' });
  await verifiedFiles(zip, await verifiedMetadata(bytes, signature, signingPublicKey, version));
  await writeFile(join(dir, 'update.json'), bytes);
  await writeFile(join(dir, 'update.sig'), signature);
}
const metadata = await verifiedMetadata(
  await readFile(join(dir, 'update.json')),
  await readFile(join(dir, 'update.sig')),
  signingPublicKey,
  version,
);
const { files } = await verifiedFiles(zip, metadata);
console.log(
  'Verified v' +
    version +
    ' · ' +
    Object.keys(files).length +
    ' files · SHA-256 ' +
    metadata.sha256,
);
