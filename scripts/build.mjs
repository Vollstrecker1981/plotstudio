import { chmodSync, cpSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { writeCatalog } from './i18n.mjs';

writeCatalog();

const common = { bundle: true, platform: 'node', target: 'node20', packages: 'external', sourcemap: false, logLevel: 'warning' };
await build({ ...common, format: 'esm', splitting: true, outdir: 'dist/engine', entryPoints: ['src/engine/cli.ts', 'src/engine/mcp-stdio.ts', 'src/engine/lib.ts', 'src/engine/ble-helper.ts'] });
await build({ ...common, format: 'cjs', external: ['electron'], outfile: 'dist/electron/main.cjs', entryPoints: ['electron/main.ts'] });
// pdf.js goes into one file with the thread that uses it, so the package itself (37 MB) is not shipped, only its fonts, colour tables and decoders.
await build({ ...common, packages: 'bundle', external: ['@napi-rs/canvas'], format: 'esm', minify: true, legalComments: 'none', outfile: 'dist/engine/pdf-worker.js', entryPoints: ['src/engine/pdf-worker.ts'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
rmSync('dist/pdf', { recursive: true, force: true });
for (const d of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) cpSync(`node_modules/pdfjs-dist/${d}`, `dist/pdf/${d}`, { recursive: true, filter: (f) => !/quickjs|nowasm/i.test(f) });
for (const f of ['cli', 'mcp-stdio']) chmodSync(`dist/engine/${f}.js`, 0o755);
