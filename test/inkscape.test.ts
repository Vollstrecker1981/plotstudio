import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine as E } from '../src/engine/engine';

const home = mkdtempSync(join(tmpdir(), 'plotstudio-ink-')), profile = join(home, 'inkscape');
const svg = (body: string, w = 100) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="50mm" viewBox="0 0 ${w} 50">${body}</svg>`;
let url = '', engine: E, close = async () => {}, ink: typeof import('../src/engine/inkscape');
beforeAll(async () => {
  Object.assign(process.env, { PLOTSTUDIO_HOME: home, INKSCAPE_PROFILE_DIR: profile, HOME: home, USERPROFILE: home, APPDATA: join(home, 'none'), XDG_CONFIG_HOME: join(home, 'none') });
  const { Engine } = await import('../src/engine/engine'), { startServer } = await import('../src/engine/server');
  ink = await import('../src/engine/inkscape');
  engine = new Engine(); engine.setConfig({ simulator: true });
  const s = await startServer(engine, 0); url = s.url; close = s.close;
});
afterAll(async () => { await close(); rmSync(home, { recursive: true, force: true }); });
const send = (body: string, name = 'Herz', headers: Record<string, string> = { 'content-type': 'image/svg+xml' }) => fetch(`${url}/open-svg?name=${encodeURIComponent(name)}`, { method: 'POST', body, headers });

describe('extension for Inkscape', () => {
  it('knows where each kind of Inkscape keeps its extensions', () => {
    expect(ink.profiles('/home/x', {}, 'linux')).toEqual(['.config/inkscape', '.var/app/org.inkscape.Inkscape/config/inkscape', 'snap/inkscape/current/.config/inkscape'].map((d) => join('/home/x', d)));
    expect(ink.profiles('/Users/x', {}, 'darwin')).toEqual([join('/Users/x', 'Library/Application Support/org.inkscape.Inkscape/config/inkscape')]);
    expect(ink.profiles('C:/x', { APPDATA: 'C:/x/Roaming' }, 'win32')).toEqual([join('C:/x/Roaming', 'inkscape')]);
  });
  it('is only set up on request, follows the language and goes away completely', () => {
    expect(ink.inkscapeState()).toBe('none');
    mkdirSync(join(profile, 'extensions'), { recursive: true }); writeFileSync(join(profile, 'extensions/other.inx'), 'x');
    expect(ink.inkscapeState()).toBe('ready'); ink.refreshInkscape('de'); expect(ink.inkscapeState()).toBe('ready');
    expect(ink.installInkscape('de')).toBe('installed');
    const inx = () => readFileSync(join(profile, 'extensions/plotstudio_send.inx'), 'utf8');
    expect(inx()).toContain('<name>An PlotStudio senden</name>');
    ink.refreshInkscape('fr'); expect(inx()).toContain('Envoyer');
    expect(JSON.parse(readFileSync(join(profile, 'extensions/plotstudio_send.json'), 'utf8')).runtime).toBe(join(home, 'runtime.json'));
    expect(ink.removeInkscape()).toBe('ready'); expect(existsSync(join(profile, 'extensions/other.inx'))).toBe(true);
  });
  it('opens a drawing as a new project in its true size, also a large one', async () => {
    const before = engine.tab;
    expect((await send(svg('<rect x="10" y="5" width="30" height="20"/>'))).status).toBe(200);
    expect(engine.tab).not.toBe(before); expect(engine.doc.name).toBe('Herz'); expect(engine.doc.objects).toHaveLength(1);
    const { objectBox } = await import('../src/core/commands');
    expect(objectBox(engine.doc.objects[0])).toMatchObject({ x: 10, y: 5, w: 30, h: 20 });
    expect((await send(svg('<rect width="600" height="40"/>', 600), 'a/b')).status).toBe(200);
    expect(objectBox(engine.doc.objects[0])!.w).toBeCloseTo(600);
  });
  it('brings neither the material nor the paper of the open project, and leaves no empty layer', async () => {
    engine.dispatch({ type: 'job', patch: { materialId: 'htv-sublimation', mirror: true, regmarks: true, media: { w: 210, h: 297 } } });
    await send(svg('<rect width="30" height="20" fill="#e02020"/><rect x="40" width="30" height="20" fill="#faecd0"/>'), 'Bunt');
    expect(engine.doc.job).toMatchObject({ materialId: 'vinyl-gloss', mirror: false, regmarks: false });
    expect(engine.doc.job.media.w).toBeCloseTo(304.8);
    expect(engine.doc.layers.map((l) => l.name)).toEqual(['Rot', 'Beige']);
    engine.undo(); expect(engine.doc.layers).toHaveLength(1);
    engine.dispatch({ type: 'job', patch: { mat: '12x24', media: { w: 200, h: 500 } } });
    await send(svg('<rect width="30" height="20"/>')); expect(engine.doc.job).toMatchObject({ mat: '12x24', media: { w: 200, h: 500 } }); expect(engine.doc.layers).toHaveLength(1);
  });
  it('leaves everything as it was if there is nothing to cut, and says so', async () => {
    const tab = engine.tab, n = engine.tabs.length, r = await send(svg(''));
    expect(r.status).toBe(422); expect((await r.text()).length).toBeGreaterThan(10); expect([engine.tab, engine.tabs.length]).toEqual([tab, n]);
  });
  it('takes nothing from web pages', async () => {
    expect((await send(svg('<rect width="9" height="9"/>'), 'x', { 'content-type': 'image/svg+xml', origin: 'https://example.com' })).status).toBe(403);
    expect((await send(svg('<rect width="9" height="9"/>'), 'x', { 'content-type': 'text/plain' })).status).toBe(415);
  });
});
