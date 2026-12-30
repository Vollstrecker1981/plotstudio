import react from '@vitejs/plugin-react';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { writeCatalog } from './scripts/i18n.mjs';

const engine = 'http://127.0.0.1:4747';

writeCatalog();
/** While developing, a change in `locales/` shows right away. Some editors replace the file instead of changing it. */
const locales: Plugin = {
  name: 'locales',
  configureServer({ watcher, config }) {
    watcher.add(join(import.meta.dirname, 'locales'));
    const update = (f: string) => { if (/\.pot?$/.test(f)) try { writeCatalog(); } catch (e) { config.logger.error((e as Error).message); } };
    for (const event of ['add', 'change', 'unlink'] as const) watcher.on(event, update);
  },
};

export default defineConfig({
  root: 'src/app',
  base: './',
  plugins: [react(), locales],
  build: { outDir: '../../dist/app', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { proxy: Object.fromEntries(['/ws', '/fonts', '/print'].map((p) => [p, { target: engine, ws: p === '/ws', changeOrigin: true, headers: { origin: engine } }])) },
});
