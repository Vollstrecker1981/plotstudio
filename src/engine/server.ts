import { readPdfPictures } from './pdf';
import { PhoneDoor } from './phone';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Command } from '../core/commands';
import type { LabelItem } from '../core/labels';
import type { Material } from '../core/materials';
import { exportSvg } from '../core/svg-export';
import type { Config, CutRequest, Engine, ImportOptions } from './engine';
import { createMcpServer } from './mcp';
import type { Lang } from '../core/i18n';
import { DATA_DIR, ROOT } from './paths';
import { listBluetooth } from './bluetooth';
import { hasBack } from '../core/plan';
import { printPdf } from './print-pdf';
import { backShift, backSvg, duplexSheets, printSvg, testSheetSvg } from './render';
import { inkscapeState, installInkscape, refreshInkscape, removeInkscape } from './inkscape';
import { problem, shown, textOf } from '../core/i18n/message';

export const DEFAULT_PORT = 4747;
const RUNTIME = join(DATA_DIR, 'runtime.json');
export const runningUrl = async (): Promise<string | null> => {
  try {
    const { url } = JSON.parse(readFileSync(RUNTIME, 'utf8')) as { url: string };
    const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1500) });
    return (await r.text()) === 'plotstudio' ? url : null;
  } catch { return null; }
};

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };
const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
/** Blocks other websites (and DNS rebinding) from talking to the plotter through the person's browser. */
export function isLocal(req: IncomingMessage): boolean {
  if (!LOCAL.test(req.headers.host ?? '')) return false;
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}

interface Rpc { id: number; method: string; params?: unknown }

export async function startServer(engine: Engine, wanted = DEFAULT_PORT): Promise<{ url: string; close(): Promise<void> }> {
  const ui = join(ROOT, 'dist/app');
  const sessions = new Map<string, StreamableHTTPServerTransport>();

  const http = createServer((req, res) => { handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }); });
  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (!isLocal(req)) { res.writeHead(403).end('forbidden'); return; }
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path === '/health') { res.end('plotstudio'); return; }
    if (path === '/mcp') return mcp(req, res);
    if (path === '/open-svg' && req.method === 'POST') return openSvg(req, res);
    if (req.method !== 'GET') { res.writeHead(405).end(); return; }
    if (path === '/print') {
      // ?test=210x297 prints a sheet for measuring instead of the design, with &back one for both sides
      const query = new URL(req.url!, 'http://x').searchParams, test = /^(\d{2,4}(?:\.\d+)?)x(\d{2,4}(?:\.\d+)?)$/.exec(query.get('test') ?? ''), { w, h } = test ? { w: Number(test[1]), h: Number(test[2]) } : engine.doc.job.media;
      res.setHeader('content-type', MIME['.html']);
      const shift = backShift(engine.config.duplex), pages = !test ? [printSvg(engine.doc), ...(hasBack(engine.doc) ? [backSvg(engine.doc, shift)] : [])] : query.has('back') ? duplexSheets(w, h, shift) : [testSheetSvg(w, h, engine.doc.job.regInset)];
      res.end(`<!doctype html><meta charset="utf-8"><title>PlotStudio</title><style>@page{size:${w}mm ${h}mm;margin:0}body{margin:0}svg{display:block}svg+svg{break-before:page}</style>${pages.join('')}<script>onload=()=>print()</script>`);
      return;
    }
    if (path === '/print.pdf') { res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment', 'cache-control': 'no-store' }).end(printPdf(engine.doc)); return; }
    if (path.startsWith('/thumb/') || path.startsWith('/motif/')) {
      const png = (path.startsWith('/motif/') ? engine.ownMotifs : engine.library).thumb(path.slice(7));
      if (!png) { res.writeHead(404).end('not found'); return; }
      // The address carries the time of the last change.
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000, immutable' }).end(png);
      return;
    }
    const base = path.startsWith('/fonts/') ? join(ROOT, 'assets') : ui;
    const file = normalize(join(base, path === '/' ? 'index.html' : decodeURIComponent(path)));
    if (!file.startsWith(base + sep) || !existsSync(file)) { res.writeHead(404).end('not found'); return; }
    res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
    res.setHeader('x-frame-options', 'DENY');
    createReadStream(file).on('error', () => res.end()).pipe(res);
  }

  /** From the extension for Inkscape: the drawing becomes a new project in its true size. */
  async function openSvg(req: IncomingMessage, res: ServerResponse) {
    // A web page cannot send this kind of content here without being asked first, and nobody answers that.
    if (!/^image\/svg\+xml\b/.test(req.headers['content-type'] ?? '')) { res.writeHead(415).end(); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 60e6) { res.writeHead(413).end(); return; } chunks.push(c); }
    try { await engine.openSvg(new URL(req.url!, 'http://x').searchParams.get('name') ?? '', Buffer.concat(chunks)); } catch (e) { res.writeHead(422, { 'content-type': 'text/plain; charset=utf-8' }).end(shown(engine.speaks, textOf(e))); return; }
    const front = JSON.stringify({ event: 'front', front: Date.now() });
    for (const c of wss.clients) c.send(front);
    engine.emit('front');
    res.end('ok');
  }

  async function mcp(req: IncomingMessage, res: ServerResponse) {
    const id = req.headers['mcp-session-id'];
    const known = typeof id === 'string' ? sessions.get(id) : undefined;
    let body: unknown;
    if (req.method === 'POST') {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) { size += c.length; if (size > 20e6) { res.writeHead(413).end(); return; } chunks.push(c); }
      try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { res.writeHead(400).end('invalid json'); return; }
    }
    if (known) return known.handleRequest(req, res, body);
    if (id) { res.writeHead(404).end('unknown session'); return; }
    if (!isInitializeRequest(body)) { res.writeHead(400).end('initialize first'); return; }
    const t: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, onsessioninitialized: (s) => { sessions.set(s, t); engine.emit('machine'); } });
    t.onclose = () => { if (t.sessionId) sessions.delete(t.sessionId); engine.emit('machine'); };
    await createMcpServer(engine).connect(t);
    return t.handleRequest(req, res, body);
  }

  const phone = new PhoneDoor();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 100e6 });
  http.on('upgrade', (req, sock, head) => {
    if (!isLocal(req) || req.url !== '/ws') { sock.destroy(); return; }
    wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws));
  });
  const docMsg = () => JSON.stringify({ event: 'doc', doc: engine.doc, revision: engine.revision, tab: engine.tab, tabs: engine.tabs, unsaved: engine.unsaved, history: engine.history });
  const machineMsg = () => JSON.stringify({ event: 'machine', machine: engine.machine.state, job: engine.machine.job, pausing: engine.machine.pausing, request: engine.request, testCells: engine.testCells, running: engine.running, jobTab: engine.jobTab, runLayer: engine.runLayer, runParts: engine.runParts, cutLayers: engine.cutLayers, config: engine.config, mcpClients: sessions.size });
  const all = (m: string) => { for (const c of wss.clients) if (c.readyState === 1) c.send(m); };
  // Several changes within one tick become a single message.
  const batched = (make: () => string) => { let q = false; return () => { if (q) return; q = true; setImmediate(() => { q = false; all(make()); }); }; };
  const onDoc = batched(docMsg), onMachine = batched(machineMsg);
  engine.on('doc', onDoc); engine.on('machine', onMachine);

  wss.on('connection', (ws: WebSocket) => {
    engine.viewers = wss.clients.size;
    ws.on('error', () => {});
    ws.on('close', () => { engine.viewers = wss.clients.size; if (!wss.clients.size) phone.close(); });
    ws.on('message', async (raw) => {
      let m: Rpc;
      try { m = JSON.parse(String(raw)) as Rpc; } catch { return; }
      try { ws.send(JSON.stringify({ id: m.id, result: (await call(m.method, m.params)) ?? null })); }
      catch (e) { ws.send(JSON.stringify({ id: m.id, error: textOf(e) })); }
    });
    void engine.fonts.ready.then(() => { ws.send(docMsg()); ws.send(machineMsg()); ws.send(JSON.stringify({ event: 'fonts', fonts: engine.fonts.list().map((f) => ({ name: f.name, bundled: f.bundled, pen: f.pen })) })); });
  });

  async function call(method: string, p: unknown): Promise<unknown> {
    switch (method) {
      case 'dispatch': return engine.dispatch(p as Command[]);
      case 'undo': return engine.undo();
      case 'redo': return engine.redo();
      case 'new': return engine.newDoc((p as { name?: string } | undefined)?.name);
      case 'open': return engine.openDoc(p);
      case 'tab.show': return engine.showTab((p as { id: string }).id);
      case 'tab.close': return engine.closeTab((p as { id: string }).id);
      case 'projects': return engine.projects();
      case 'project.open': return engine.openProject((p as { id: string }).id);
      case 'project.read': engine.flush(); return engine.library.read((p as { id: string }).id);
      case 'project.copy': return engine.copyProject((p as { id: string }).id, (p as { name: string }).name);
      case 'project.rename': return engine.renameProject((p as { id: string }).id, String((p as { name: string }).name));
      case 'project.delete': return engine.deleteProject((p as { id: string }).id);
      case 'labels': return engine.createLabels(p as Parameters<Engine['createLabels']>[0]);
      case 'box': return engine.createBox(p as Parameters<Engine['createBox']>[0]);
      case 'banner': return engine.createBanner(p as Parameters<Engine['createBanner']>[0]);
      case 'banner.picture': return engine.bannerPicture(p as Parameters<Engine['bannerPicture']>[0]);
      case 'puzzle': return engine.createPuzzle(p as Parameters<Engine['createPuzzle']>[0]);
      case 'pdf.pictures': return readPdfPictures(Buffer.from((p as { data: string }).data, 'base64')).then((l) => l.map((b) => `data:image/png;base64,${b.toString('base64')}`));
      case 'stones.new': return engine.newStones(p as Parameters<Engine['newStones']>[0]);
      case 'stones.hole': return engine.setHole(p as Parameters<Engine['setHole']>[0]);
      case 'stones.test': return engine.stoneTest(p as Parameters<Engine['stoneTest']>[0]);
      case 'stickers': return engine.createStickers(p as Parameters<Engine['createStickers']>[0]);
      case 'cards': return engine.createCards(p as Parameters<Engine['createCards']>[0]);
      case 'motifs': return engine.motifs();
      case 'motif.add': return engine.addMotif(p as Parameters<Engine['addMotif']>[0]);
      case 'tee.picture': return engine.teePicture(p as Parameters<Engine['teePicture']>[0]);
      case 'tee': return engine.createTee(p as Parameters<Engine['createTee']>[0]);
      case 'tee.blank': return engine.blankShirt(p as Parameters<Engine['blankShirt']>[0]);
      case 'team.picture': return engine.teamPictures(p as Parameters<Engine['teamPictures']>[0]);
      case 'team': return engine.createTeam(p as Parameters<Engine['createTeam']>[0]);
      case 'inkscape': { const { do: what } = p as { do?: 'install' | 'remove' }; return what === 'install' ? installInkscape(engine.speaks) : what === 'remove' ? removeInkscape() : inkscapeState(); }
      case 'text.letters': return engine.letters((p as { id: string }).id);
      case 'text.fit': return engine.fitText(p as Parameters<Engine['fitText']>[0]);
      case 'labels.names': return engine.labelNames((p as { items: LabelItem[] }).items);
      case 'import': { const { name, data, options } = p as { name: string; data: string; options?: ImportOptions }; return engine.importFile(name, Buffer.from(data, 'base64'), options); }
      case 'motif.list': return engine.ownMotifs.list();
      case 'motif.keep': return engine.keepMotif(p as Parameters<Engine['keepMotif']>[0]);
      case 'motif.own': return engine.addOwnMotif(p as Parameters<Engine['addOwnMotif']>[0]);
      case 'motif.rename': return engine.renameMotif((p as { id: string }).id, String((p as { name: string }).name));
      case 'motif.delete': return engine.ownMotifs.remove((p as { id: string }).id);
      case 'export': return (p as { format: string }).format === 'gpgl' ? engine.gpgl() : exportSvg(engine.doc);
      case 'cut': { const { kind, at, layer, ids, sure } = p as { kind: CutRequest['kind']; at?: [number, number]; layer?: string; ids?: string[]; sure?: boolean }; return engine.cut(kind, at, layer, ids, sure === true); }
      case 'split': return engine.splitDesign(p as Parameters<Engine['splitDesign']>[0]);
      case 'phone.open': return phone.open((p as { lang: Lang }).lang);
      case 'phone.wait': return phone.wait();
      case 'phone.close': return phone.close();
      case 'report': return engine.report();
      case 'bluetooth.list': return listBluetooth();
      case 'colours.reset': return engine.resetColours();
      case 'cancel': return engine.machine.cancel();
      case 'locate': return engine.locate((p as { to: 'home' | 'end' | [number, number] }).to);
      case 'pause': return engine.machine.pause();
      case 'resume': return engine.machine.resume();
      case 'dismiss': engine.testCells = []; return engine.machine.dismiss();
      case 'answer': { const { id, ok } = p as { id: string; ok: boolean }; return engine.answerRequest(id, ok); }
      case 'problem': return engine.problem(String((p as { text?: unknown }).text));
      case 'holder': { const { holder, as } = p as { holder: 1 | 2; as: 'pen' | 'blade' | null }; if (![1, 2].includes(holder) || !['pen', 'blade', null].includes(as)) throw problem('cutter.holder'); return engine.machine.choose(holder, as); }
      case 'config': { const { simulator, aiCut, lang, theme, accent, snap, showCutFill, unit, matUnit, updates, offset, search, printer, stoneHoles, stoneKinds, duplex, bluetooth, gentle, plotter } = p as Partial<Config>; engine.setConfig(JSON.parse(JSON.stringify({ simulator, aiCut, lang, theme, accent, snap, showCutFill, unit, matUnit, updates, offset, search, printer, stoneHoles, stoneKinds, duplex, bluetooth, gentle, plotter }))); if (lang !== undefined) refreshInkscape(engine.speaks); return; }
      case 'lang': return engine.speak((p as { lang: Lang }).lang);
      case 'material.remember': return engine.rememberSettings();
      case 'material.save': { const m = p as Material; return engine.setConfig({ custom: [...engine.config.custom.filter((x) => x.id !== m.id), m] }); }
      case 'material.delete': return engine.setConfig({ custom: engine.config.custom.filter((x) => x.id !== (p as { id: string }).id) });
      default: throw new Error(`Unknown method ${method}`);
    }
  }

  const port = await listen(http, wanted);
  const url = `http://127.0.0.1:${port}`;
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(RUNTIME, JSON.stringify({ url, pid: process.pid }));
  engine.machine.start();
  refreshInkscape(engine.speaks);
  return {
    url,
    async close() {
      engine.off('doc', onDoc); engine.off('machine', onMachine);
      rmSync(RUNTIME, { force: true });
      phone.close();
      for (const c of wss.clients) c.terminate();
      for (const s of sessions.values()) await s.close().catch(() => {});
      await engine.close();
      http.closeAllConnections();
      await new Promise((r) => http.close(r));
    },
  };
}
function listen(http: Server, port: number): Promise<number> {
  return new Promise((ok, fail) => {
    http.once('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EADDRINUSE' && port) listen(http, 0).then(ok, fail); else fail(e); });
    http.listen(port, '127.0.0.1', () => { const a = http.address(); ok(typeof a === 'object' && a ? a.port : port); });
  });
}
