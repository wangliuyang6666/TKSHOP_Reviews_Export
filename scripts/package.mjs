import { readFile, mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const { version } = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
await mkdir('release', { recursive: true });
const output = resolve('release', 'TKSHOP-Reviews-Exporter-' + version + '.zip');
await rm(output, { force: true });
execFileSync('zip', ['-q', '-r', output, '.'], { cwd: 'dist' });
console.log(output);
