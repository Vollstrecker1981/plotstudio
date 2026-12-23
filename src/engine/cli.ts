#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { Engine } from './engine';
import { runningUrl, startServer } from './server';
import { VERSION } from '../version';

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('klinge [--no-open] [--simulator] [--port N] [--version]\n\nStarts the Klinge cutting studio and opens it in the browser.');
  process.exit(0);
}
if (args.includes('--version')) { console.log(`Klinge ${VERSION}`); process.exit(0); }
const open = (url: string) => { if (!args.includes('--no-open')) spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); };

const existing = await runningUrl();
if (existing) { console.log(`Klinge läuft bereits / already running: ${existing}`); open(existing); process.exit(0); }
const engine = new Engine();
if (args.includes('--simulator')) engine.setConfig({ simulator: true });
const port = Number(args[args.indexOf('--port') + 1]);
const server = await startServer(engine, args.includes('--port') && Number.isInteger(port) ? port : undefined);
console.log(`Klinge: ${server.url}\nMCP:    ${server.url}/mcp`);
open(server.url);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void server.close().then(() => process.exit(0)));
