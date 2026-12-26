// Starts a packaged app and checks what differs between systems: the parts written in native code, fonts and the PDF thread.
// node test/app-smoke.mjs <program> [arguments…]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { makePdf, rect } from './pdf-files.mjs';

const home = mkdtempSync(join(tmpdir(), 'plotstudio-')), [program, ...args] = process.argv.slice(2), base = 'http://127.0.0.1:4747';
const app = spawn(program, args, { env: { ...process.env, PLOTSTUDIO_HOME: home }, stdio: 'inherit' });
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { up = await fetch(`${base}/health`).then((r) => r.ok, () => false); if (!up) await new Promise((r) => setTimeout(r, 500)); }
  assert.ok(up, 'the app did not start');
  const c = new Client({ name: 'smoke', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  const call = async (name, a = {}) => { const r = await c.callTool({ name, arguments: a }); assert.ok(!r.isError, `${name}: ${r.content[0].text}`); return r.content; };
  await call('get_document');
  writeFileSync(join(home, 'a.pdf'), makePdf([{ content: `1 0 0 RG ${rect(20, 30, 100, 50)} S` }]));
  assert.deepEqual(JSON.parse((await call('import_file', { path: join(home, 'a.pdf') }))[0].text).created[0].box, { x: 20, y: 30, w: 100, h: 50 });
  const fonts = JSON.parse((await call('list_fonts', { query: '' }))[0].text);
  console.log('fonts of the system:', fonts.installed.length, fonts.installed.slice(0, 5).join(', '));
  assert.ok(fonts.installed.length > 5 && !fonts.installed.some((f) => f.startsWith('.')), 'fonts');
  await call('add_text', { text: 'Käthe', font: fonts.installed.find((f) => /arial|dejavu|noto/i.test(f)) ?? 'Pacifico' });
  const t = Date.now(), picture = (await call('render_preview', { labels: true })).find((x) => x.type === 'image');
  assert.ok(picture, 'no preview');
  mkdirSync('release', { recursive: true });
  writeFileSync('release/preview.png', Buffer.from(picture.data, 'base64'));
  console.log('preview:', Date.now() - t, 'ms');
  // No cutter is connected here, but the USB part has to load: otherwise the state names a problem.
  const state = (await call('machine_status'))[0].text;
  console.log(state);
  assert.match(state, /offline/); assert.doesNotMatch(state, /problem/);
  console.log((await call('report'))[0].text);
  // The app ends itself if the window cannot load the page.
  await new Promise((r) => setTimeout(r, 3000));
  assert.equal(app.exitCode, null, 'the app has ended');
  console.log('app ok');
} finally { app.kill(); setTimeout(() => process.exit(), 3000); }
