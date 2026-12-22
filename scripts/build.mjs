import { chmodSync } from 'node:fs';
import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', target: 'node20', packages: 'external', sourcemap: false, logLevel: 'warning' };
await build({ ...common, format: 'esm', splitting: true, outdir: 'dist/engine', entryPoints: ['src/engine/cli.ts', 'src/engine/mcp-stdio.ts', 'src/engine/lib.ts'] });
await build({ ...common, format: 'cjs', external: ['electron'], outfile: 'dist/electron/main.cjs', entryPoints: ['electron/main.ts'] });
for (const f of ['cli', 'mcp-stdio']) chmodSync(`dist/engine/${f}.js`, 0o755);
