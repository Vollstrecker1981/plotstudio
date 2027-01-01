import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { objectBox } from '../src/core/commands';
import { later } from '../src/core/i18n/message';
import { allMaterials, findMaterial } from '../src/core/materials';
import { printSvg } from '../src/engine/render';
import type { Engine as EngineT } from '../src/engine/engine';
import { file as studio, full, line, square } from './studio-file';

const dir = () => mkdtempSync(join(tmpdir(), 'plotstudio-test-'));
const home = dir(), stdioHome = dir(), files = dir();
process.env.PLOTSTUDIO_HOME = home;
const { Engine, isDoc } = await import('../src/engine/engine');
const { adopt } = await import('../src/engine/paths');
const { Machine } = await import('../src/engine/machine');
const { Simulator } = await import('../src/engine/transport');
const { startServer } = await import('../src/engine/server');
afterAll(() => { for (const d of [home, stdioHome, files]) rmSync(d, { recursive: true, force: true }); });

const until = async (ok: () => boolean, ms = 4000) => { for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 5)); } };
const offline = () => new Engine({ restore: false, machine: new Machine(async () => null) });
const rect = (w = 10, h = w) => ({ type: 'add' as const, objects: [{ type: 'shape' as const, shape: { kind: 'rect' as const, w, h, radius: 0 } }] });
const boxes = (e: EngineT) => e.doc.objects.map((o) => objectBox(o)!);
/** white picture with filled squares of 40 px */
function png(...squares: [number, number, number[]][]) {
  const img = new PNG({ width: 100, height: 100 });
  img.data.fill(255);
  for (const [x0, y0, c] of squares) for (let y = y0; y < y0 + 40; y++) for (let x = x0; x < x0 + 40; x++) img.data.set([...c, 255], (y * 100 + x) * 4);
  return PNG.sync.write(img);
}

describe('engine', () => {
  it('does not take the paper of a print and cut sheet along into the next project', () => {
    const e = offline(), full = e.doc.job.media, print = () => e.dispatch({ type: 'job', patch: { regmarks: true, media: { w: 210, h: 297 } } });
    print(); e.dispatch(rect(0)); e.newStones(); expect(e.doc.job.media).toEqual(full);
    print(); e.newDoc('Neu'); expect(e.doc.job).toMatchObject({ regmarks: false, media: full });
    e.dispatch({ type: 'job', patch: { media: { w: 210, h: 297 } } }); e.newDoc('Noch eins'); expect(e.doc.job.media).toEqual({ w: 210, h: 297 });
  });
  it('starts a project in stones, and a hole test brings its answer back to it', async () => {
    const e = offline();
    await e.fonts.ready;
    const { tab, text } = e.newStones(), o = e.doc.objects[0], b = objectBox(o)!, { media } = e.doc.job;
    expect(o.id).toBe(text); expect(e.tab).toBe(tab); expect(e.doc.job.materialId).toBe('rhinestone-film');
    expect(b.x + b.w / 2).toBeCloseTo(media.w / 2, 0); expect(b.y + b.h / 2).toBeCloseTo(media.h / 2, 0);
    expect(e.stoneTest({ size: 'ss10' }).sizes).toEqual([3.2, 3.3, 3.4, 3.5, 3.6]);
    expect(e.doc.objects.filter((x) => x.type === 'shape')).toHaveLength(15);
    expect(isDoc(JSON.parse(JSON.stringify(e.doc)))).toBe(true);
    expect(e.setHole({ size: 'ss10', hole: 3.2 })).toEqual({ back: true });
    expect(e.tab).toBe(tab); expect(e.doc.objects[0].stones!.hole).toBe(3.2); expect(e.config.stoneHoles).toEqual({ ss10: 3.2 });
    expect(() => e.setHole({ size: 'ss10', hole: NaN })).toThrow('hole size');
    e.setConfig({ stoneHoles: {} });
    await e.close();
  });
  it('keeps good settings for a material, in all projects, until they are reset', () => {
    const e = offline(), usual = findMaterial('vinyl-gloss').settings;
    e.dispatch({ type: 'job', patch: { overrides: { force: 12, speed: 4 } } });
    e.rememberSettings();
    expect(e.doc.job.overrides).toBeUndefined();
    const now = findMaterial('vinyl-gloss', e.config.custom);
    expect(now).toMatchObject({ group: 'vinyl', settings: { ...usual, force: 12, speed: 4 } });
    const list = allMaterials(e.config.custom);
    expect(list).toHaveLength(allMaterials().length);
    expect(list.filter((m) => m.id === 'vinyl-gloss')).toEqual([now]);
    e.dispatch(rect());
    expect(e.plan().steps[0].settings).toMatchObject({ force: 12, speed: 4 });
    e.setConfig({ custom: [] });
    expect(findMaterial('vinyl-gloss', e.config.custom).settings).toEqual(usual);
  });
  it('does not draw with a blade or cut with a pen unless the person says so', async () => {
    const sim = Object.assign(new Simulator(0.001), { kind: 'usb' as never }), e = new Engine({ restore: false, machine: new Machine(async () => sim) });
    e.dispatch(rect());
    e.dispatch({ type: 'align', ids: e.doc.objects.map((o) => o.id), edge: 'center', to: 'media' });
    const layer = e.doc.layers[0].id, reports = async (tools: string) => { sim.tools = tools; await e.machine.poll(); };
    await reports('7,0');
    expect(() => e.cut()).toThrow(/pen in the holder for the blade/);
    e.dispatch({ type: 'layer.update', id: layer, patch: { action: 'pen' } });
    await reports('2,0');
    expect(() => e.cut()).toThrow(/blade in the holder for the pen/);
    expect(e.machine.busy).toBe(false);
    // Assistants that may cut without asking are stopped as well.
    e.setConfig({ aiCut: 'allow' });
    await expect(e.requestCut('cut', 'KI')).rejects.toThrow(/blade in the holder for the pen/);
    e.setConfig({ aiCut: 'ask' });
    for (const start of [() => e.cut('cut', undefined, undefined, undefined, true), async () => { await reports('7,0'); e.cut(); }, async () => { await reports('0,0'); e.cut(); }]) {
      await start();
      expect(e.machine.busy).toBe(true);
      await until(() => e.machine.job.phase === 'done');
      e.machine.dismiss();
    }
    await e.close();
  });
  it('splits a large design into tabs and keeps the original', () => {
    const e = offline();
    e.dispatch(rect(100, 40));
    const tab = e.tab, before = e.doc;
    expect(e.splitDesign({ width: 900, sheet: { mat: 'none', media: { w: 300, h: 1000 } } })).toMatchObject({ sheets: 2, turned: true });
    expect(e.tabs.map((x) => x.name).slice(-2)).toEqual([`${before.name} 1/2`, `${before.name} 2/2`]);
    e.showTab(tab!);
    expect(e.doc).toEqual(before);
    expect(() => offline().splitDesign({ width: 500 })).toThrow('nichts zu teilen');
    expect(() => e.splitDesign({ width: 5000, sheet: { mat: '12x12', media: { w: 304.8, h: 304.8 } } })).toThrow('Bögen');
  });
  it('undo, redo and atomic dispatch', () => {
    const e = offline();
    e.dispatch(rect());
    e.dispatch([rect(), rect()]);
    expect(e.doc.objects).toHaveLength(3);
    e.undo();
    expect(e.doc.objects).toHaveLength(1);
    e.redo();
    expect(e.doc.objects).toHaveLength(3);
    const doc = e.doc, rev = e.revision;
    expect(() => e.dispatch([rect(), { type: 'delete', ids: ['nope'] }])).toThrow(/not found/);
    expect(e.doc).toBe(doc);
    expect(e.revision).toBe(rev);
  });

  it('remembers the cut fill preference without changing the document or toolpaths', () => {
    const e = offline();
    e.dispatch(rect());
    const revision = e.revision, plan = e.plan();
    expect(e.config.showCutFill).toBe(false);
    e.setConfig({ showCutFill: true });
    expect(offline().config.showCutFill).toBe(true);
    expect(e.revision).toBe(revision);
    expect(e.plan()).toEqual(plan);
    e.setConfig({ showCutFill: false });
    expect(offline().config.showCutFill).toBe(false);
  });

  it('autosave is restored', () => {
    const e = offline();
    e.dispatch([rect(), { type: 'rename', name: 'gemerkt' }]);
    e.flush();
    expect(new Engine({ machine: new Machine(async () => null) }).doc).toEqual(e.doc);
  });

  it('takes over the printer measured with 0.1.6 and refuses nonsense', () => {
    const e = offline(), old = () => { rmSync(join(home, 'session.json'), { force: true }); writeFileSync(join(home, 'autosave.json'), JSON.stringify(e.doc)); }, fresh = () => new Engine({ machine: new Machine(async () => null) });
    e.dispatch({ type: 'job', patch: { regmarks: true, media: { w: 210, h: 297 }, regInset: 10 } });
    e.doc = { ...e.doc, job: { ...e.doc.job, printed: { w: 182, h: 266 } } as typeof e.doc.job };
    old();
    const n = fresh();
    expect(n.config.printer!.x).toBeCloseTo(182 / 190);
    expect(n.doc.job).not.toHaveProperty('printed');
    const m = n.plan().regmarks!;
    expect([m.w, m.h].map((v) => Math.round(v * 10) / 10)).toEqual([182, 266]);
    n.setConfig({ printer: null });
    expect(() => n.setConfig({ printer: { x: 0.5, y: 1, sheet: { w: 210, h: 297 } } })).toThrow(/too far off/);
    rmSync(join(home, 'session.json'), { force: true });
  });

  it('takes over the files from when it was called Klinge, once and without touching them', () => {
    const base = mkdtempSync(join(files, 'move-')), old = join(base, 'klinge'), now = join(base, 'plotstudio');
    expect(adopt(base)).toBe(now);
    expect(existsSync(now)).toBe(false);
    mkdirSync(old); writeFileSync(join(old, 'config.json'), '{"aiCut":"never"}');
    adopt(base);
    expect(readFileSync(join(now, 'config.json'), 'utf8')).toBe('{"aiCut":"never"}');
    writeFileSync(join(now, 'config.json'), '{}');
    adopt(base);
    expect(readFileSync(join(now, 'config.json'), 'utf8')).toBe('{}');
    expect(readFileSync(join(old, 'config.json'), 'utf8')).toBe('{"aiCut":"never"}');
  });

  it('imports SVG with colour layers and scales it to fit', async () => {
    const e = offline();
    const r = await e.importFile('big.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000mm" height="500mm" viewBox="0 0 1000 500"><rect width="500" height="500" fill="#ff0000"/><rect x="500" width="500" height="500" fill="#0000ff"/></svg>'));
    expect(r.warnings).toContain('scaled');
    expect(e.doc.layers.slice(1).map((l) => l.name)).toEqual(['Rot', 'Blau']);
    // margin 5 → 294.8 wide, half as high, centred vertically: y = 5 + (294.8 - 147.4) / 2
    const [a, b] = boxes(e);
    for (const [v, x] of [[a.x, 5], [a.y, 78.7], [a.w, 147.4], [a.h, 147.4], [b.x, 152.4]]) expect(v).toBeCloseTo(x, 2);
    e.undo();
    expect(e.doc.layers).toHaveLength(1);
    expect(e.doc.objects).toHaveLength(0);
  });

  it('turns a picture into a sticker: print, cut line and registration marks in one step', async () => {
    const e = offline(), before = e.doc;
    const { created } = await e.importFile('bild.png', png([30, 30, [200, 20, 20]]), { asImage: true, border: 3, width: 50 });
    const [img, line] = created.map((id) => e.doc.objects.find((o) => o.id === id)!), layer = (o: typeof img) => e.doc.layers.find((l) => l.id === o.layerId)!;
    expect([img.type, layer(img).action, layer(line).action, img.groupId === line.groupId]).toEqual(['image', 'print', 'cut', true]);
    // The square is 20 mm wide and starts at 15 mm in the picture; the line keeps 3 mm away from it.
    const b = objectBox(line)!, p = objectBox(img)!;
    expect([b.w, b.x - p.x]).toEqual([expect.closeTo(26, 0), expect.closeTo(12, 0)]);
    expect(e.doc.job).toMatchObject({ regmarks: true, media: { w: 210, h: 297 } });
    expect(e.check().filter((i) => i.level === 'error')).toEqual([]);
    e.undo();
    expect(e.doc).toEqual(before);
  });

  it('mirrors print and cut together but never the registration marks', async () => {
    const e = offline();
    await e.importFile('bild.png', png([0, 30, [200, 20, 20]]), { asImage: true, border: 0, width: 50 });
    const plain = printSvg(e.doc), at = e.plan().bounds!;
    e.dispatch({ type: 'job', patch: { mirror: true, materialId: 'sublimation' } });
    const svg = printSvg(e.doc), marks = (s: string) => s.slice(s.indexOf('</g>'));
    expect(svg).toContain('<g transform="matrix(-1 0 0 1 210 0)"><image');
    expect(marks(svg)).toBe(marks(plain));
    expect(e.plan().bounds!.x).toBeCloseTo(210 - at.x - at.w);
    expect(e.check().filter((i) => i.level === 'error')).toEqual([]);
  });

  it('never cuts what a Silhouette Studio file does not cut', async () => {
    const cut = full({ cut: 'cut' }), green = full({ fill: [0, 1, 0] }), blue = full({ fill: [0, 0, 1] });
    for (const layerMode of ['colors', 'single'] as const) {
      const e = offline(), before = e.doc;
      // The bare line reaches far beyond the sheet and must not shrink the rest.
      const r = await e.importFile('a.studio3', studio(cut, square(10), green, square(30), blue, square(50), full(), line(5000)), { layerMode });
      expect(r.warnings).toEqual(['uncut']);
      const on = e.doc.objects.map((o) => e.doc.layers.find((l) => l.id === o.layerId)!);
      // The window selects what was created, and hidden lines must not be moved along with it.
      expect(r.created).toEqual(e.doc.objects.slice(0, 3).map((o) => o.id));
      expect(e.doc.objects.map((o) => !!o.groupId)).toEqual([true, true, true, false]);
      expect(on.map((l) => [l.action, l.visible])).toEqual([['cut', true], ['print', true], ['print', true], ['print', false]]);
      expect(on.slice(1).map((l) => l.name)).toEqual(['Druck Grün', 'Druck Blau', 'Ohne Schnitt']);
      const plan = e.plan();
      expect(plan.stats.shapes).toBe(1);
      expect(plan.bounds).toMatchObject({ x: 10, y: 0, w: 10, h: 10 });
      e.undo();
      expect(e.doc.layers).toEqual(before.layers); expect(e.doc.objects).toHaveLength(0);
    }
    const two = offline();
    await two.importFile('b.studio3', studio(full({ cut: 'cut', fill: [1, 0, 0] }), square(0), full({ cut: 'cut', fill: [0, 0, 1] }), square(20), green, square(40)));
    expect(two.doc.layers.slice(1).map((l) => [l.name, l.action])).toEqual([['Rot', 'cut'], ['Blau', 'cut'], ['Druck', 'print']]);
    // Every colour to print survives, however many there are.
    const many = offline();
    await many.importFile('m.studio3', studio(...Array.from({ length: 14 }, (_, k) => [full({ fill: [k / 14, 0.5, 0] }), square(k * 12)]).flat()));
    expect(new Set(many.doc.objects.map((o) => many.doc.layers.find((l) => l.id === o.layerId)!.color)).size).toBe(14);
    // Thousands of layers would freeze the window.
    const lots = offline(), got = await lots.importFile('l.studio3', studio(...Array.from({ length: 250 }, (_, k) => [full({ fill: [k / 255, 0.5, 0] }), square(0)]).flat()));
    expect(got.warnings).toContain('inks'); expect(lots.doc.layers.filter((l) => l.action === 'print')).toHaveLength(200); expect(lots.doc.objects).toHaveLength(250); expect(lots.plan().steps).toEqual([]);
    const none = offline();
    expect((await none.importFile('c.studio3', studio(full(), square(0)))).created).toEqual([]);
    expect(none.doc.objects).toHaveLength(1);
    expect(none.plan().steps).toEqual([]);
  });

  it('cuts what a Silhouette Studio file cuts, even if the first layer is for the pen', async () => {
    const e = offline();
    e.dispatch({ type: 'layer.update', id: e.doc.layers[0].id, patch: { action: 'pen' } });
    await e.importFile('a.studio3', studio(full({ cut: 'cut' }), square(10), full({ fill: [0, 1, 0] }), square(30)));
    expect(e.plan().steps.map((s) => [s.kind, s.paths.length])).toEqual([['blade', 1]]);
  });

  it('cuts a dashed fold of a Silhouette Studio file as dashes', async () => {
    const e = offline();
    expect((await e.importFile('fold.studio3', studio(full({ cut: 'cut', dashes: [2.5, 2.5] }), line(20)))).warnings).toEqual([]);
    expect(e.plan().stats).toMatchObject({ shapes: 4 });
    expect(e.plan().stats.cutLength).toBeCloseTo(10, 3);
  });

  it('imports DXF', async () => {
    const e = offline();
    const dxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1', '10', '0', '20', '0', '10', '30', '20', '0', '10', '30', '20', '20', '10', '0', '20', '20', '0', 'ENDSEC', '0', 'EOF', ''].join('\n');
    await e.importFile('a.dxf', Buffer.from(dxf));
    expect(boxes(e)[0].w).toBeCloseTo(30, 3);
    expect(boxes(e)[0].h).toBeCloseTo(20, 3);
  });

  it('traces PNG, as silhouette and in colours, or places it as print image', async () => {
    const e = offline();
    await e.importFile('q.png', png([20, 20, [0, 0, 0]]));
    // 100 px → 100 mm, so the 40 px square is 40 mm, centred on the sheet
    const [b] = boxes(e);
    expect(b.w).toBeCloseTo(40, 0);
    expect(b.x + b.w / 2).toBeCloseTo(152.4, 0);
    const c = offline();
    await c.importFile('c.png', png([5, 5, [255, 0, 0]], [55, 55, [0, 0, 255]]), { trace: { mode: 'colors' } });
    expect(c.doc.layers.slice(1).map((l) => l.name).sort()).toEqual(['Blau', 'Rot']);
    expect(c.doc.objects).toHaveLength(2);
    const p = offline();
    await p.importFile('q.png', png(), { asImage: true });
    expect(p.doc.layers[1].action).toBe('print');
    expect(isDoc(p.doc)).toBe(true);
    const bad = structuredClone(p.doc);
    for (const href of ['https://example.com/a.png', 'file:///etc/passwd', 'data:image/svg+xml;base64,AA']) {
      (bad.objects[0] as { image: { href: string } }).image.href = href;
      expect(isDoc(bad)).toBe(false);
      expect(() => p.openDoc(bad)).toThrow();
    }
  });
});

describe('projects and tabs', () => {
  const rect = (w: number) => ({ type: 'add' as const, objects: [{ type: 'shape' as const, shape: { kind: 'rect' as const, w, h: w, radius: 0 } }] });
  const start = () => new Engine({ machine: new Machine(async () => null) });
  const clean = () => { for (const f of ['session.json', 'autosave.json', 'projects']) rmSync(join(home, f), { recursive: true, force: true }); };
  it('keeps every project with its own history, over a restart', () => {
    clean();
    const e = start();
    expect(e.projects()).toEqual([]); // an untouched project leaves nothing behind
    e.dispatch(rect(10));
    const a = e.tab;
    e.newDoc('Zwei');
    const b = e.tab;
    expect(e.tabs.map((x) => x.id)).toEqual([a, b]);
    expect(e.history.undo).toBe(false);
    e.dispatch([rect(20), rect(30)]);
    e.showTab(a);
    expect([e.doc.objects.length, e.history.undo]).toEqual([1, true]);
    e.undo();
    expect(e.doc.objects).toHaveLength(0);
    e.redo(); e.flush();
    const f = start();
    expect([f.tab, f.tabs.map((x) => x.id), f.doc.objects.length]).toEqual([a, [a, b], 1]);
    f.closeTab(a);
    expect([f.tab, f.projects().length]).toEqual([b, 2]);
    f.openProject(a);
    expect(f.doc.objects).toHaveLength(1);
    f.renameProject(b, ' Anders ');
    const c = f.copyProject(b, 'Anders Kopie');
    f.renameProject(c, 'Dritte');
    expect(f.projects().map((p) => p.name).sort()).toEqual(['Anders', 'Dritte', 'Unbenannt']);
    f.deleteProject(b); f.deleteProject(a);
    expect([f.projects().map((p) => p.id), f.tabs.length, f.doc.objects.length]).toEqual([[c], 1, 0]);
    expect(() => f.openProject('../../etc/passwd')).toThrow();
    expect(f.library.thumb('../index')).toBe(null);
    expect(f.library.thumb(c)!.subarray(1, 4).toString()).toBe('PNG');
  });
  it('drops untouched tabs, opens the same file once and survives damaged files', () => {
    clean();
    const e = start();
    e.newDoc(); e.newDoc();
    expect(e.tabs).toHaveLength(1);
    const file = { ...structuredClone(e.doc), name: 'Datei' };
    e.openDoc(file); const id = e.tab;
    e.newDoc(); e.dispatch(rect(5)); e.openDoc(structuredClone(file));
    expect([e.tab, e.projects().length]).toEqual([id, 2]);
    writeFileSync(join(home, 'projects/index.json'), '{kaputt');
    writeFileSync(join(home, 'projects', `${id}.json`), '[]');
    const f = start();
    expect(f.projects()).toHaveLength(1);
    expect(f.doc.objects).toHaveLength(1);
  });
  it('takes over the single project from before', () => {
    clean();
    const old = start();
    old.dispatch(rect(10));
    const d = structuredClone(old.doc);
    clean();
    writeFileSync(join(home, 'autosave.json'), JSON.stringify({ ...d, name: 'Alt' }));
    const e = start();
    expect([e.doc.name, e.projects().map((p) => p.name)]).toEqual(['Alt', ['Alt']]);
    e.deleteProject(e.tab);
    expect(start().projects()).toEqual([]); // and does not bring it back
  });
  it('says layer names that are put together word by word', () => {
    const e = offline(), team = { players: [{ name: 'Ana', number: '7', size: 'M' }], font: 'Bebas Neue', color: '#ffffff', border: '#111111', height: 120, title: 'Team' }, names = () => e.doc.layers.map((l) => l.name).sort();
    e.speak('en'); e.createTeam(team);
    expect(names()).toEqual(['Border Black', 'White']);
    e.speak('es'); e.createTeam(team);
    expect(names()).toEqual(['Blanco', 'Borde Negro']);
    // Names that people gave are not taken apart when a design is split over sheets.
    const mine = ['Base 1', 'Light sky', 'Pause 1'];
    expect(mine.map((n) => (e as unknown as { word(s: string): string }).word(n))).toEqual(mine);
  });
  it('an untouched project takes the language of the window, one in use keeps its names', () => {
    const e = offline(), names = () => [e.doc.name, e.doc.layers[0].name];
    e.newDoc(); e.speak('en');
    expect(names()).toEqual(['Untitled', 'Design']);
    e.speak('de');
    expect(names()).toEqual(['Unbenannt', 'Motiv']);
    e.speak('es');
    expect(names()).toEqual(['Sin título', 'Diseño']);
    e.speak('fr'); e.speak('es'); e.speak('de');
    expect(names()).toEqual(['Unbenannt', 'Motiv']);
    e.dispatch(rect(10)); e.speak('en');
    expect(names()).toEqual(['Unbenannt', 'Motiv']);
    e.newDoc();
    expect(names()).toEqual(['Untitled', 'Design']);
    expect(() => e.speak('xx' as 'en')).toThrow();
  });
  it('takes the language of the system if the saved one comes from a newer version', () => {
    writeFileSync(join(home, 'config.json'), '{"lang":"xx","unit":"cm"}');
    try { expect(offline().config).toMatchObject({ lang: null, unit: 'cm' }); } finally { rmSync(join(home, 'config.json')); }
  });
  it('pastes into another project with layers and groups, in one step', () => {
    const e = offline();
    const [red] = e.dispatch({ type: 'layer.add', layer: { name: 'Rot', color: '#ff0000' } }).created;
    const ids = e.dispatch([rect(10), rect(20)]).created;
    e.dispatch([{ type: 'update', ids, patch: { layerId: red } }, { type: 'group', ids }]);
    const { objects, layers } = e.doc;
    e.newDoc('Ziel');
    for (let i = 0; i < 2; i++) e.dispatch({ type: 'add', objects, layers });
    expect(e.doc.layers.map((l) => l.name)).toEqual(['Motiv', 'Rot']);
    expect(new Set(e.doc.objects.map((o) => o.layerId))).toEqual(new Set([e.doc.layers[1].id]));
    expect(new Set(e.doc.objects.map((o) => o.groupId)).size).toBe(2);
    e.undo(); e.undo();
    expect(e.doc.layers).toHaveLength(1);
  });
});

describe('server and MCP', () => {
  const sim = new Simulator(0.001);
  let engine: EngineT, url = '', port = 0, server: { url: string; close(): Promise<void> }, client: Client;
  beforeAll(async () => {
    engine = new Engine({ restore: false, machine: new Machine(async () => sim, 50) });
    server = await startServer(engine, 0);
    url = server.url; port = Number(new URL(url).port);
    client = new Client({ name: 'testclient', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
    await until(() => engine.machine.state.status === 'ready');
  });
  afterAll(async () => { await client.close(); await server.close(); });

  type Res = { isError?: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[] };
  let seen = '';
  /** Like an assistant that looks again whenever the project changed */
  const call = async (name: string, args: Record<string, unknown> = {}) => { if (seen !== engine.tab) { seen = engine.tab; await client.callTool({ name: 'get_document', arguments: {} }); } const r = (await client.callTool({ name, arguments: args })) as Res; if (/^project/.test(name)) seen = engine.tab; return r; };
  const ok = async (name: string, args: Record<string, unknown> = {}) => { const r = await call(name, args); expect(r.isError, r.content[0].text).toBeFalsy(); return r.content[0].text ? JSON.parse(r.content[0].text) : r; };
  const fresh = () => engine.newDoc();
  const addRect = (x = 50, y = 50, w = 20, h = w) => ok('add_shape', { shape: { kind: 'rect', w, h }, x, y });

  const http = (path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; body: string }>((res, rej) => {
    request({ host: '127.0.0.1', port, path, method, headers }, (r) => { let body = ''; r.on('data', (d) => (body += d)); r.on('end', () => res({ status: r.statusCode!, body })); }).on('error', rej).end();
  });
  const socket = (headers: Record<string, string> = {}) => new Promise<boolean>((res) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    ws.on('open', () => { ws.close(); res(true); });
    ws.on('error', () => res(false));
  });

  it('an assistant creates boxes, one tab per sheet, and learns why a size fails', async () => {
    const before = engine.tabs.length, r = await ok('create_box', { kind: 'explosion', w: 65, h: 65, title: 'Gift' });
    expect(r.sheets).toBe(2); expect(engine.tabs.length).toBe(before + 1); /* the empty tab is used up */ expect(r.assembly).toContain('lid');
    expect(engine.doc.job.media).toEqual({ w: 210, h: 297 }); expect(engine.doc.layers.map((l) => l.action)).toEqual(['perforate', 'cut']);
    const bad = await call('create_box', { kind: 'gable', w: 40, d: 90, h: 60 });
    expect(bad.isError).toBe(true); expect(bad.content[0].text).toContain('deeper');
    expect((await call('create_box', { kind: 'lid', w: 300, d: 300, h: 80 })).content[0].text).toContain('larger sheet');
    fresh();
  });

  it('an assistant reads as plain text what went wrong with the cutter', async () => {
    const { machine } = engine, { job, state } = machine;
    machine.job = { ...job, phase: 'error', error: later('marks.notFound', { code: '1' }) }; machine.state = { ...state, problem: later('bluetooth.taken') };
    try {
      const r = await ok('machine_status');
      expect(r.job.error).toMatch(/^Passermarken nicht gefunden.* \/ registration marks/i); expect(r.machine.problem).toMatch(/ \/ /);
      expect((await ok('get_document')).machine.problem).toBe(r.machine.problem);
    } finally { machine.job = job; machine.state = state; }
  });

  it('an assistant creates stickers', async () => {
    const file = join(process.env.PLOTSTUDIO_HOME!, 'plain.png'), png = new PNG({ width: 60, height: 40 }); png.data.fill(200); writeFileSync(file, PNG.sync.write(png));
    // A drawing on white is cut along its outline, a plain picture square. Both come painted, without their background.
    const art = join(process.env.PLOTSTUDIO_HOME!, 'art.png'), dot = new PNG({ width: 120, height: 120 }); dot.data.fill(255);
    for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) if (Math.hypot(x - 60, y - 60) < 40) dot.data.set([200, 30, 40], (y * 120 + x) * 4);
    writeFileSync(art, PNG.sync.write(dot));
    const st = await ok('create_stickers', { stickers: [{ picture: art, count: 3 }, { picture: file, size: 30 }], size: 40 });
    expect(st).toMatchObject({ sheets: 1, stickers: 4, each: [3, 1] }); expect(st.created).toHaveLength(1); expect(engine.doc.job).toMatchObject({ regmarks: true, materialId: 'sticker-paper' });
    expect(engine.doc.objects.filter((o) => o.type === 'image').map((o) => Math.round(o.type === 'image' ? o.image.w : 0)).sort()).toEqual([26, 36, 36, 36]);
    const first = engine.doc.objects.find((o) => o.type === 'image')!, seen = PNG.sync.read(Buffer.from(first.type === 'image' ? first.image.href.split(',')[1] : '', 'base64')); expect(seen.data[3]).toBe(0); fresh();
    const fill = await ok('create_stickers', { stickers: [{ picture: art }], size: 30, fill: true, material: 'sticker-through' }); expect(fill.stickers).toBeGreaterThan(30); expect(engine.doc.job.materialId).toBe('sticker-through'); fresh();
    expect((await call('create_stickers', { stickers: [{ picture: art }], size: 250 })).isError).toBe(true);
  });
  it('an assistant creates a banner and puzzles', async () => {
    const b = await ok('create_banner', { text: 'JA ♥', colors: ['#d4202f', '#ffffff'], title: 'Wedding' });
    expect(b.sheets).toBe(2); expect(b.length).toBeGreaterThan(200); expect(engine.doc.job.regmarks).toBe(false);
    expect((await call('create_banner', { text: '' })).content[0].text).toContain('text'); fresh();
    const [set] = (await ok('add_shape', { shape: { kind: 'heart', w: 60, h: 55 } })).created;
    expect((await ok('edit_objects', { ids: [set.id], stones: { size: 'ss16', layout: 'rows' } })).objects[0].stones).toMatchObject({ size: 'ss16', hole: 4.4, layout: 'rows', count: expect.any(Number) });
    expect((await ok('edit_objects', { ids: [set.id], stones: { gap: 1 } })).objects[0].stones).toMatchObject({ size: 'ss16', gap: 1, layout: 'rows' });
    // Single stones, in another size too
    const was = (await ok('edit_objects', { ids: [set.id], stones: { relay: true } })).objects[0], far = { x: was.box.x + was.box.w + 30, y: was.box.y };
    const one = (await ok('edit_objects', { ids: [set.id], stones: { set: [{ ...far, size: 'ss30' }] } })).objects[0].stones;
    expect(one).toMatchObject({ byHand: true, count: was.stones.count + 1, sizes: { ss30: 1, ss16: was.stones.count } });
    expect(one.own).toBeUndefined();
    expect((await ok('edit_objects', { ids: [set.id], stones: { remove: [far] } })).objects[0].stones).toMatchObject({ byHand: true, count: was.stones.count });
    expect((await ok('edit_objects', { ids: [set.id], stones: { relay: true } })).objects[0].stones.byHand).toBeUndefined();
    expect((await ok('edit_objects', { ids: [set.id], stones: null })).objects[0].stones).toBeUndefined();
    expect((await ok('create_stone_test', { size: 'ss6' })).sizes).toHaveLength(5);
    const p = await ok('create_puzzle', { w: 150, h: 100, count: 12, shape: 'heart' });
    expect(p.pieces).toBeGreaterThan(8); expect(engine.doc.layers.map((l) => l.id)).toEqual(['inner', 'rim']); fresh();
    const file = join(process.env.PLOTSTUDIO_HOME!, 'photo.png'), png = new PNG({ width: 60, height: 40 }); png.data.fill(200); writeFileSync(file, PNG.sync.write(png));
    await ok('create_puzzle', { w: 150, h: 100, count: 12, photo: file });
    expect(engine.doc.job.regmarks).toBe(true); expect(engine.doc.objects.some((o) => o.type === 'image' && o.image.href.startsWith('data:image/png;base64,'))).toBe(true); fresh();
    const k = await ok('create_cards', { cards: [{ front: file, count: 7 }], backPattern: 'dots' });
    expect(k).toMatchObject({ cards: 7, perSheet: 6, sheets: 2 }); expect(engine.doc.layers.find((l) => l.id === 'back')?.side).toBe('back');
    const pages = async () => (await http('/print')).body.match(/<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="210mm"/g)?.length;
    expect(await pages()).toBe(2); expect((await http('/print?test=210x297&back')).body).toContain('break-before:page'); fresh();
    await ok('create_cards', { cards: [{ front: file }], w: 60, h: 60 }); expect(await pages()).toBe(1); fresh();
    expect((await call('create_cards', { cards: [{ front: file, count: 500 }] })).isError).toBe(true);
    // Right after creating, the next tool works without a detour, and both sides can be looked at.
    const raw = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as Res;
    for (const [name, args] of [['create_cards', { cards: [{ front: file }], backPattern: 'dots' }], ['create_stickers', { stickers: [{ picture: file }] }], ['create_puzzle', { w: 100, h: 80, count: 6 }], ['create_banner', { text: 'A' }], ['create_box', { kind: 'pillow', w: 60, h: 80, d: 20 }]] as const) {
      expect((await raw(name, args)).isError, name).toBeFalsy(); expect((await raw('render_preview')).isError, name).toBeFalsy(); expect((await raw('check_job')).isError, name).toBeFalsy();
      expect(!!(await raw('render_preview', { back: true })).isError).toBe(name !== 'create_cards'); fresh();
    }
    // An assistant may clear away its own fresh sheets, but nothing that belongs to the person or was changed since.
    fresh(); await addRect(); const mine = engine.tab, two = await ok('create_cards', { cards: [{ front: file, count: 7 }] });
    expect(two.created).toHaveLength(2);
    await ok('projects', { action: 'discard', id: two.created[1] }); expect(engine.projects().map((p) => p.id)).not.toContain(two.created[1]);
    expect((await call('projects', { action: 'discard', id: mine })).isError).toBe(true);
    engine.openProject(two.created[0]); engine.renameProject(two.created[0], 'Kept');
    expect((await call('projects', { action: 'discard', id: two.created[0] })).content[0].text).toContain('unchanged'); expect(engine.projects().map((p) => p.id)).toEqual(expect.arrayContaining([mine, two.created[0]])); fresh();
    expect((await call('create_puzzle', { shape: 'motif' })).isError).toBe(true);
    expect((await call('create_puzzle', { count: 500 })).content[0].text).toContain('tear');
  });

  it('rejects foreign hosts and origins, and path traversal', async () => {
    for (const h of [{ host: 'evil.example' }, { host: '127.0.0.1.evil.example' }, { origin: 'https://evil.example' }, { origin: 'null' }] as Record<string, string>[]) {
      expect((await http('/', h)).status).toBe(403);
      expect((await http('/mcp', h, 'POST')).status).toBe(403);
      expect(await socket(h)).toBe(false);
    }
    expect(await socket({ origin: url })).toBe(true);
    for (const p of ['/../package.json', '/..%2f..%2fpackage.json', '/fonts/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/fonts/../../package.json']) {
      const r = await http(p);
      expect(r.status).toBe(404);
      expect(r.body).not.toContain('plotstudio');
    }
    expect((await http('/health')).body).toBe('plotstudio');
    await until(() => engine.viewers === 0);
  });

  it('designs shirts: template, motif, jerseys and text on a line', async () => {
    const r = await ok('create_tshirt', { template: 'camping', texts: ['Zeltlager'], motif: 'fire', size: 'L', place: 'back' });
    expect(r.films).toHaveLength(r.layers.length); expect(r.layers.length).toBeGreaterThan(1); expect(engine.doc.job).toMatchObject({ mirror: true, separate: true, shirt: { size: 'L', place: 'back' } });
    expect((await call('create_tshirt', { template: 'camping', motif: 'no-such-motif' })).isError).toBe(true);
    expect((await call('create_tshirt', {})).isError).toBe(true);
    await ok('set_job', { knockout: 1 }); expect(engine.doc.job.knockout).toBe(1);
    const team = await ok('create_tshirt', { players: [{ name: 'Emma', number: '7', size: '128' }, { name: 'Jana', number: '23' }], border: '#111111' });
    expect(team.players).toBe(2);
    const roll = await ok('create_tshirt', { players: [{ name: 'Emma', number: '7' }, { name: 'Jana', number: '23' }], roll: { w: 300, l: 1500 } });
    expect(engine.doc.job).toMatchObject({ mat: 'none', media: { w: 300, h: roll.film } }); expect((await call('create_tshirt', { players: [{ name: 'Emma' }], roll: { w: 900, l: 1500 } })).isError).toBe(true);
    await ok('create_tshirt', { players: [{ name: 'Emma', number: '7', size: '128' }, { name: 'Jana', number: '23' }], border: '#111111' }); expect(engine.doc.layers).toHaveLength(2);
    fresh();
    const found = await ok('motifs', { query: 'dog' }); expect(found.motifs.map((m: { id: string }) => m.id)).toContain('dog');
    expect((await ok('motifs', { id: 'dog', colourful: true, width: 60 })).created.length).toBeGreaterThan(1);
    const [text] = (await ok('add_text', { text: 'Rundherum', path: { kind: 'circle', d: 80 } })).created, [ring] = (await ok('add_shape', { shape: { kind: 'ellipse', w: 90, h: 60 } })).created;
    expect(text.text.path).toEqual({ kind: 'circle', d: 80 });
    expect((await ok('text_on_line', { id: text.id, line: ring.id })).object.text.path.kind).toBe('own');
    await ok('set_job', { material: 'vinyl-gloss', mirror: false });
    fresh(); expect(engine.doc.job.shirt).toBeUndefined();
  });
  it('lists tools, none of which can change what the AI may cut', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['get_document', 'add_text', 'add_shape', 'edit_objects', 'combine', 'render_preview', 'check_job', 'project_file', 'start_cut']));
    expect(JSON.stringify(tools.map((t) => t.inputSchema))).not.toMatch(/aiCut|config/i);
  });

  it('writes with a pen font and colours in', async () => {
    fresh();
    const { pen } = JSON.parse((await call('list_fonts')).content[0].text!);
    expect(pen).toContain('EMS Neato');
    engine.dispatch({ type: 'layer.update', id: 'cut', patch: { action: 'pen' } });
    await ok('add_text', { text: 'Grüße', font: 'EMS Neato' });
    const [r] = (await addRect(100, 120)).created;
    await ok('edit_objects', { ids: [r.id], penFill: { gap: 2, kind: 'cross' } });
    expect(engine.doc.objects[1].fill).toEqual({ kind: 'cross', gap: 2, angle: 45, outline: true });
    expect(JSON.stringify(await ok('get_document'))).toContain('"penFill":{"kind":"cross"');
    await ok('edit_objects', { ids: [r.id], penFill: null });
    expect(engine.doc.objects[1].fill).toBeUndefined();
    expect((await call('edit_objects', { ids: [r.id], penFill: { gap: 0 } })).isError).toBe(true);
  });

  it('adds text and shapes, edits, combines and renders', async () => {
    fresh();
    await ok('add_text', { text: 'Hallo', font: 'Pacifico', x: 20, y: 30 });
    const [t] = boxes(engine);
    expect([t.x, t.y]).toEqual([expect.closeTo(20, 2), expect.closeTo(30, 2)]);
    expect(t.w).toBeGreaterThan(20);
    const n = (await addRect(100, 120)).created[0];
    expect(n.box).toEqual({ x: 100, y: 120, w: 20, h: 20 });
    engine.undo(); // one step removes the whole addition
    expect(engine.doc.objects).toHaveLength(1);
    engine.redo();
    const b = (await addRect(110, 120)).created[0];
    const moved = await ok('edit_objects', { ids: [n.id, b.id], x: 10, y: 200, width: 60 });
    expect(moved.objects.map((o: { box: object }) => o.box)).toEqual([{ x: 10, y: 200, w: 40, h: 40 }, { x: 30, y: 200, w: 40, h: 40 }]);
    engine.undo(); // resize and move are one step, too
    expect(boxes(engine).slice(1).map((x) => [x.x, x.w])).toEqual([[100, 20], [110, 20]]);
    engine.redo();
    const u = await ok('combine', { ids: [n.id, b.id], operation: 'union' });
    expect(u.created[0].box).toEqual({ x: 10, y: 200, w: 60, h: 40 });
    const png = (await call('render_preview', { width: 400 })).content[0];
    expect(png.mimeType).toBe('image/png');
    expect(PNG.sync.read(Buffer.from(png.data!, 'base64')).width).toBe(400);
  });

  it('keeps printed shapes off the cut when an assistant moves a group', async () => {
    fresh();
    const [print] = engine.dispatch({ type: 'layer.add', layer: { action: 'print' } }).created, cut = engine.doc.layers.find((l) => l.action === 'cut')!.id;
    const [a, b] = [(await addRect(10, 10)).created[0].id, (await addRect(50, 10)).created[0].id], on = (id: string) => engine.doc.objects.find((o) => o.id === id)!.layerId;
    engine.dispatch([{ type: 'update', ids: [b], patch: { layerId: print } }, { type: 'group', ids: [a, b] }]);
    const r = await ok('edit_objects', { ids: [a, b], layer: cut, name: 'Karte' });
    expect(r.notMoved).toEqual([b]);
    expect([on(a), on(b)]).toEqual([cut, print]);
    expect(engine.doc.objects.filter((o) => o.name === 'Karte')).toHaveLength(2);
    expect((await ok('edit_objects', { ids: [a, b], layer: print })).notMoved).toBeUndefined();
    expect([on(a), on(b)]).toEqual([print, print]);
  });

  it('arranging one member of a group takes the whole group along', async () => {
    fresh();
    const a = (await addRect()).created[0].id, b = (await addRect(55, 55, 5)).created[0].id;
    await ok('combine', { ids: [a, b], operation: 'group' });
    await ok('arrange', { ids: [a], action: 'grid', cols: 2, rows: 2, gap: 5 });
    expect(engine.doc.objects).toHaveLength(8);
    expect(new Set(engine.doc.objects.map((o) => o.groupId)).size).toBe(4);
  });

  it('check_job repairs the mirroring of heat transfer film', async () => {
    fresh();
    await addRect();
    await ok('set_job', { material: 'htv-smooth' });
    expect((await ok('check_job')).issues.map((i: { id: string }) => i.id)).toContain('mirror');
    expect((await ok('check_job', { fix: ['mirror'] })).issues.map((i: { id: string }) => i.id)).not.toContain('mirror');
    expect(engine.doc.job.mirror).toBe(true);
    await ok('set_job', { material: 'vinyl-gloss', mirror: false });
  });

  it('project_file refuses to overwrite and wrong extensions', async () => {
    const path = join(files, 'a.plotstudio');
    await ok('project_file', { action: 'save', path });
    const first = readFileSync(path, 'utf8');
    await addRect(200, 200);
    expect((await call('project_file', { action: 'save', path })).isError).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe(first);
    await ok('project_file', { action: 'save', path, overwrite: true });
    expect(readFileSync(path, 'utf8')).not.toBe(first);
    for (const [action, p] of [['save', 'a.txt'], ['export_svg', 'a.plotstudio'], ['open', 'a.json']]) {
      expect((await call('project_file', { action, path: join(files, p), overwrite: true })).isError).toBe(true);
    }
    expect(existsSync(join(files, 'a.txt'))).toBe(false);
  });

  describe('start_cut', () => {
    let ws: WebSocket, request_: { id: string; by: string } | null = null;
    const openWindow = async () => {
      ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.event === 'machine') request_ = m.request; });
      await new Promise((r) => ws.on('open', r));
    };
    const send = (method: string, params: unknown) => ws.send(JSON.stringify({ id: 1, method, params }));
    const pending = async () => {
      sim.log = '';
      let settled = false;
      const result = call('start_cut').finally(() => { settled = true; });
      await until(() => !!request_);
      expect(request_!.by).toBe('testclient');
      await new Promise((r) => setTimeout(r, 60));
      expect(settled).toBe(false);
      return result;
    };
    const answer = async (ok_: boolean, before?: () => Promise<unknown>) => {
      const p = pending();
      await until(() => !!request_);
      await new Promise((r) => setTimeout(r, 80));
      await before?.();
      send('answer', { id: request_!.id, ok: ok_ });
      const r = await p;
      await until(() => !request_);
      return r;
    };
    const noCut = () => expect(sim.log).not.toMatch(/(^|\x03)D\d/);

    it('is refused without a window', async () => {
      fresh();
      await addRect();
      await until(() => engine.viewers === 0);
      sim.log = '';
      const r = await call('start_cut');
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/no PlotStudio window/);
      noCut();
    });
    it('deny does not cut', async () => {
      await openWindow();
      expect((await answer(false)).content[0].text).toMatch(/declined/);
      noCut();
    });
    it('a design changed after the request is not cut', async () => {
      const r = await answer(true, () => addRect(100, 100));
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/changed/);
      noCut();
    });
    it('approve starts the job', async () => {
      expect((await answer(true)).content[0].text).toMatch(/started/);
      await until(() => engine.machine.job.phase === 'done');
      expect(sim.log).toMatch(/\x03D\d/);
    });
    it('a test cut goes to the chosen spot and leads to advice', async () => {
      const r = call('test_cut', { mode: 'fine', x: 40, y: 50 });
      await until(() => !!engine.request);
      expect(engine.request).toMatchObject({ kind: 'fine', at: [40, 50] });
      engine.answerRequest(engine.request!.id, true);
      expect((await r).isError).toBeFalsy();
      expect(engine.testCells.map((c) => c.force)).toHaveLength(6);
      expect(engine.testCells[0]).toMatchObject({ x: 40, y: 50 });
      await until(() => engine.machine.job.phase === 'done');
      expect(() => engine.cut('matrix', [300, 300])).toThrow(/does not fit/);
      expect(() => engine.cut('test', ['x', null] as never)).toThrow(/does not fit/);
      const before = engine.revision, a = await ok('test_advice', { outcome: 'partial' });
      expect(a.change.force).toBeGreaterThan(a.current.force);
      expect(engine.revision).toBe(before);
    });
    it('cuts colour by colour, on a leftover piece', async () => {
      await engine.machine.cancel();
      engine.machine.dismiss();
      const old = engine.doc;
      engine.newDoc('farben');
      const [id] = engine.dispatch({ type: 'layer.add', layer: { name: 'Rot', color: '#ff0000' } }).created, first = engine.doc.layers[0].id;
      engine.dispatch([first, id].map((layerId) => ({ type: 'add' as const, objects: [{ type: 'shape' as const, layerId, shape: { kind: 'rect' as const, w: 20, h: 20, radius: 0 } }] })));
      await call('set_job', { separate: true, colorMarks: true, scrap: { x: 30, y: 200, w: 90, h: 80 } });
      expect(engine.doc.job.scrap).toEqual({ x: 30, y: 200, w: 90, h: 80 });
      const missing = await call('start_cut');
      expect(missing.isError).toBe(true);
      expect(missing.content[0].text).toContain(`${id} = Rot`);
      const wrong = await call('start_cut', { layer: 'gibtsnicht' });
      expect(wrong.isError).toBe(true);
      await call('check_job', { fix: ['place'] });
      expect(engine.check(id).filter((i) => i.level === 'error')).toEqual([]);
      const r = call('start_cut', { layer: id });
      await until(() => !!engine.request);
      expect(engine.request).toMatchObject({ kind: 'cut', layer: id });
      engine.answerRequest(engine.request!.id, true);
      expect((await r).isError).toBeFalsy();
      await until(() => engine.cutLayers.length > 0, 15000);
      expect(engine.cutLayers).toEqual([id]);
      engine.newDoc();
      expect([engine.cutLayers, engine.doc.job.scrap, engine.doc.job.separate]).toEqual([[], null, false]);
      engine.openDoc(old);
      engine.machine.dismiss();
    }, 20000);
    it('keeps a running job with its project and assistants in theirs', async () => {
      await engine.machine.cancel(); engine.machine.dismiss();
      const before = engine.tab;
      engine.newDoc('Erstes');
      engine.dispatch(rect(60));
      engine.dispatch({ type: 'align', ids: engine.doc.objects.map((o) => o.id), edge: 'inside', to: 'media' });
      const first = engine.tab;
      await ok('get_document');
      engine.cut('cut');
      expect(() => engine.closeTab(first)).toThrow();
      engine.newDoc('Zweites'); // the person moves on while the machine works
      expect(engine.jobTab).toBe(first);
      const r = (await client.callTool({ name: 'add_shape', arguments: { shape: { kind: 'rect', w: 5, h: 5 } } })) as Res;
      expect(r.isError).toBe(true);
      expect(engine.doc.objects).toHaveLength(0);
      expect((await ok('projects', { action: 'list' })).projects.some((p: { id: string }) => p.id === first)).toBe(true);
      await until(() => !engine.machine.busy, 15000);
      await ok('projects', { action: 'open', id: first });
      await addRect();
      expect(engine.doc.objects).toHaveLength(2);
      engine.closeTab(first);
      expect([engine.jobTab, engine.machine.job.phase]).toEqual([null, 'idle']);
      engine.openProject(before);
    }, 20000);
    it('repeats single objects and leaves finished colours alone', async () => {
      const [a, b] = engine.dispatch([rect(12), rect(20)]).created, done = engine.cutLayers;
      engine.dispatch({ type: 'align', ids: [a, b], edge: 'inside', to: 'media' });
      expect((await call('start_cut', { objects: ['weg'] })).isError).toBe(true);
      expect(engine.plan(undefined, [a]).stats.shapes).toBeLessThan(engine.plan().stats.shapes);
      expect(engine.check(undefined, [a]).filter((i) => i.level === 'error')).toEqual([]);
      const r = call('start_cut', { objects: [a] });
      await until(() => !!engine.request);
      expect(engine.request).toMatchObject({ ids: [a] });
      engine.answerRequest(engine.request!.id, true);
      expect((await r).isError).toBeFalsy();
      expect(engine.runParts).toEqual([a]);
      await until(() => engine.machine.job.phase === 'done', 15000);
      expect(engine.cutLayers).toEqual(done);
      engine.machine.dismiss();
      engine.dispatch({ type: 'delete', ids: [a, b] });
    }, 20000);
    it('the position correction reaches the machine', async () => {
      engine.setConfig({ offset: { x: 1.5, y: -2 } });
      sim.log = '';
      engine.cut('position', [20, 30]);
      await until(() => engine.machine.job.phase === 'done', 15000);
      // y before x in twentieths of a millimetre; the upright line runs from 25/30 to 25/40
      expect(sim.log).toMatch(/[MD]560,530\x03/);
      expect(sim.log).toMatch(/[MD]760,530\x03/);
      expect(() => engine.setConfig({ offset: { x: 50, y: 0 } })).toThrow();
      expect(() => engine.setConfig({ offset: { x: NaN, y: 0 } })).toThrow();
      engine.setConfig({ offset: { x: 0, y: 0 } });
      engine.machine.dismiss();
    }, 20000);
    it('keeps a colour of one\'s own, and nothing that is not a colour', async () => {
      send('config', { accent: '#2a5db0' });
      await until(() => engine.config.accent === '#2a5db0');
      for (const accent of ['', 'red', '#fff', '#2a5db0; }', 5]) expect(() => engine.setConfig({ accent: accent as string })).toThrow(/invalid colour/);
      expect(engine.config.accent).toBe('#2a5db0');
      expect(() => engine.setConfig({ unit: 'ell' as never })).toThrow(/unknown unit/);
      expect(() => engine.setConfig({ lang: 'xx' as never })).toThrow(/unknown language/);
      send('config', { accent: null });
      await until(() => engine.config.accent === null);
    });
    it('aiCut never blocks', async () => {
      send('config', { aiCut: 'never' });
      await until(() => engine.config.aiCut === 'never');
      sim.log = '';
      for (const tool of ['start_cut', 'test_cut']) expect((await call(tool)).isError).toBe(true);
      noCut();
      ws.close();
    });
  });
});

describe('stdio bridge', () => {
  it('lists tools and adds a shape', async () => {
    const client = new Client({ name: 'stdio-test', version: '1' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', resolve('src/engine/mcp-stdio.ts'), '--no-open'], env: { ...(process.env as Record<string, string>), PLOTSTUDIO_HOME: stdioHome } }));
    try {
      expect((await client.listTools()).tools.map((t) => t.name)).toContain('add_shape');
      const r = (await client.callTool({ name: 'add_shape', arguments: { shape: { kind: 'ellipse', w: 30, h: 20 }, x: 10, y: 15 } })) as { content: { text: string }[] };
      expect(JSON.parse(r.content[0].text).created[0].box).toEqual({ x: 10, y: 15, w: 30, h: 20 });
    } finally { await client.close(); }
  }, 60000);
});
