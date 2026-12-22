import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const engine = 'http://127.0.0.1:4747';

export default defineConfig({
  root: 'src/app',
  base: './',
  plugins: [react()],
  build: { outDir: '../../dist/app', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { proxy: Object.fromEntries(['/ws', '/fonts', '/print'].map((p) => [p, { target: engine, ws: p === '/ws', changeOrigin: true, headers: { origin: engine } }])) },
});
