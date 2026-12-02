import { build } from 'vite';
import { resolve } from 'node:path';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile('public/manifest.json', 'utf8'));
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
if (version !== manifest.version) throw new Error('Package and manifest versions must match');
const prefix = 'versions/' + version + '/';
const outDir = resolve('dist', prefix);
await rm(resolve('dist'), { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
const common = { outDir, emptyOutDir: false, target: 'chrome120', sourcemap: false };
await build({
  configFile: false,
  base: './',
  publicDir: false,
  build: {
    ...common,
    rollupOptions: {
      input: {
        panel: resolve('panel.html'),
        offscreen: resolve('offscreen.html'),
        setup: resolve('setup.html'),
        worker: resolve('src/worker.ts'),
      },
      output: { entryFileNames: '[name].js', chunkFileNames: 'chunks/[name]-[hash].js' },
    },
  },
});
for (const entry of ['capture', 'page']) {
  await build({
    configFile: false,
    publicDir: false,
    build: {
      ...common,
      lib: {
        entry: resolve('src/' + entry + '.ts'),
        name: 'ReviewsContent',
        formats: ['iife'],
        fileName: () => entry + '.js',
      },
    },
  });
}
await cp('public/icons', resolve(outDir, 'icons'), { recursive: true });
for (const size of Object.keys(manifest.icons))
  manifest.icons[size] = prefix + manifest.icons[size];
manifest.background.service_worker = prefix + manifest.background.service_worker;
manifest.side_panel.default_path = prefix + manifest.side_panel.default_path;
for (const script of manifest.content_scripts) script.js = script.js.map((path) => prefix + path);
await writeFile('dist/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
