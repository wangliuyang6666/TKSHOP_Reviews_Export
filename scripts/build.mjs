import { build } from 'vite';
import { resolve } from 'node:path';

const common = { target: 'chrome120', sourcemap: false };
await build({
  configFile: false,
  build: {
    ...common,
    rollupOptions: {
      input: {
        panel: resolve('panel.html'),
        offscreen: resolve('offscreen.html'),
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
      emptyOutDir: false,
      lib: {
        entry: resolve('src/' + entry + '.ts'),
        name: 'ReviewsContent',
        formats: ['iife'],
        fileName: () => entry + '.js',
      },
    },
  });
}
