import { readFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { zipSync } from 'fflate';

const { version } = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
const files = {};
async function addDirectory(relative = '') {
  const entries = await readdir(join('dist', relative), { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const name = relative + entry.name;
    if (entry.isDirectory()) await addDirectory(name + '/');
    else if (entry.isFile()) files[name] = await readFile(join('dist', name));
    else throw new Error('Unexpected build entry: ' + name);
  }
}
await addDirectory();
await mkdir('release', { recursive: true });
const output = join('release', 'TKSHOP-Reviews-Exporter-' + version + '.zip');
await writeFile(output, zipSync(files, { level: 6, mtime: new Date(2020, 0, 1) }));
console.log(output);
