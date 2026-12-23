#!/usr/bin/env node
/**
 * Bridge for AI clients that start a local command. It joins the running app, so person and
 * assistant work on the same document; if nothing is running it starts PlotStudio first.
 */
import { spawn } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { Engine } from './engine';
import { runningUrl, startServer } from './server';
import { VERSION } from '../version';

// stdout belongs to the protocol
console.log = console.error;

let own: Awaited<ReturnType<typeof startServer>> | null = null;
async function connect(): Promise<Client> {
  let url = await runningUrl();
  if (!url) {
    own = await startServer(new Engine());
    url = own.url;
    if (!process.argv.includes('--no-open')) spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  }
  const c = new Client({ name: process.env.PLOTSTUDIO_CLIENT ?? 'KI-Assistent', version: VERSION });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
  return c;
}
let client = await connect();
const server = new Server({ name: 'plotstudio', version: VERSION }, { capabilities: { tools: {} }, instructions: client.getInstructions() });
server.setRequestHandler(ListToolsRequestSchema, () => client.listTools());
server.setRequestHandler(CallToolRequestSchema, async (r) => {
  const call = () => client.callTool(r.params, undefined, { timeout: 180000 });
  // The person may have closed and reopened the app in the meantime.
  if (!own && !(await runningUrl())) client = await connect();
  return call();
});
const quit = async () => { await client.close().catch(() => {}); await own?.close(); process.exit(0); };
server.onclose = () => void quit();
process.stdin.on('end', () => void quit());
process.once('SIGTERM', () => void quit());
await server.connect(new StdioServerTransport());
