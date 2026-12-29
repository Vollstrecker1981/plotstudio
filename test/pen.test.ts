import { describe, expect, it } from 'vitest';
import { FontLibrary } from '../src/engine/fonts';
import { applyCommand, DEFAULT_TEXT, emptyDoc, type Command } from '../src/core/commands';
import { cleanFill, DEFAULT_FILL, fillPaths, hatch, tour } from '../src/core/hatch';
import { boxOfContours, boxOfPts, flatten, insideRings, polyLength } from '../src/core/geometry';
import { buildPlan, layerSettings, workOf } from '../src/core/plan';
import { objectContours } from '../src/core/shapes';
import { buildTiles, planTiles } from '../src/core/tiles';
import { findPlotter } from '../src/core/machines';
import { preflight } from '../src/core/preflight';
import { exportSvg } from '../src/core/svg-export';
import { printSvg, thumbPng } from '../src/engine/render';
import { isDoc } from '../src/engine/engine';
import type { Doc, PenFill, Pt } from '../src/core/types';

const fonts = new FontLibrary(), ctx = { layoutText: fonts.layout };
const run = (d: Doc, ...cmds: Command[]) => cmds.reduce((r, c) => applyCommand(r.doc, c, ctx), { doc: d, created: [] as string[] });
const pens = fonts.list().filter((f) => f.pen).map((f) => f.name);
const text = (t: object) => ({ ...DEFAULT_TEXT, font: 'EMS Neato', ...t });
const penDoc = () => run(emptyDoc(), { type: 'layer.update', id: 'cut', patch: { action: 'pen' } }).doc;
const rect = (w: number, h: number, x = 100, y = 100, extra = {}) => ({ type: 'add', objects: [{ type: 'shape', shape: { kind: 'rect', w, h, radius: 0 }, matrix: [1, 0, 0, 1, x, y], ...extra }] }) as Command;
const FILL: PenFill = { kind: 'lines', gap: 1, angle: 0, outline: true };
const ring = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];

describe('pen fonts', () => {
  it('come with the program and carry a preview', () => {
    expect(pens.length).toBe(7);
    for (const f of fonts.list().filter((x) => x.pen)) { expect(f.pen!.d).toMatch(/^M/); expect(f.pen!.w).toBeGreaterThan(10); }
  });
  it.each(pens)('%s writes German, prices and punctuation with open strokes', (font) => {
    const wide = (s: string) => fonts.layout(text({ font, text: s }));
    for (const c of 'abzABZäöüÄÖÜß0123456789€.,;:!?-–()/&@\'"+„“‚‘’”…§éèçñšŁłčžğİıőø') {
      const cs = wide(c);
      expect(cs.length, c).toBeGreaterThan(0);
      expect(cs.every((x) => !x.closed && x.nodes.length > 1), c).toBe(true);
    }
    for (const [a, o] of [['ä', 'a'], ['Ö', 'O'], ['ü', 'u'], ['š', 's'], ['ő', 'o']]) expect(boxOfContours(wide(a))!.y, a).toBeLessThan(boxOfContours(wide(o))!.y);
    const comma = boxOfContours(wide(','))!, low = boxOfContours(wide('„'))!, high = boxOfContours(wide('’'))!;
    expect(low.w).toBeGreaterThan(comma.w); expect(low.y).toBeCloseTo(comma.y); expect(high.y).toBeLessThan(comma.y - 5);
    // Something unknown is shown as an empty box instead of vanishing, a joiner is not.
    expect(wide('漢')).toHaveLength(1);
    expect(wide('a\u200db')).toHaveLength(wide('ab').length);
  });
  it('follow size, spacing, lines, alignment and bend', () => {
    const b = (t: object) => boxOfContours(fonts.layout(text({ text: 'Grüße', ...t })))!, a = b({});
    expect(b({ size: 50 }).w).toBeCloseTo(a.w * 2, 1);
    expect(b({ letterSpacing: 2 }).w).toBeCloseTo(a.w + 8, 1);
    expect(b({ text: 'Grüße\nGrüße', lineHeight: 2 }).h).toBeCloseTo(a.h + 50, 1);
    expect(b({ align: 'right' }).x).toBeLessThan(a.x - a.w / 2);
    expect(b({ text: 'nnnnnnnn', bend: 180 }).h).toBeGreaterThan(b({ text: 'nnnnnnnn' }).h * 2);
    // Welding and bridges are for outlines.
    expect(fonts.layout(text({ weld: true, bridge: 1 }))).toEqual(fonts.layout(text({ weld: false })));
  });
  it('on a cutting layer: a warning that is gone after one click', () => {
    const a = run(emptyDoc(), { type: 'add', objects: [{ type: 'text', text: text({ text: 'Hallo' }), matrix: [1, 0, 0, 1, 50, 50] }] }).doc;
    const i = preflight(a).find((x) => x.id === 'pen-text')!;
    expect(i.level).toBe('warning');
    expect(preflight(a).some((x) => x.id === 'open')).toBe(false);
    const b = run(a, ...i.fix!.commands).doc;
    expect(b.layers).toHaveLength(1); expect(b.layers[0].action).toBe('pen');
    expect(preflight(b).map((x) => x.id)).toEqual(['pen']);
    expect(preflight(b)[0].level).toBe('info');
    // A blade in the holder would do the drawing.
    expect(preflight(b, [], 'autoblade')[0].level).toBe('warning');
    expect(buildPlan(b).steps.map((s) => s.kind)).toEqual(['pen']);
  });
  it('move to a pen layer of their own when a card is cut on the same layer', () => {
    const a = run(emptyDoc(), rect(148, 105), { type: 'add', objects: [{ type: 'text', text: text({ text: 'Hallo' }), matrix: [1, 0, 0, 1, 50, 100] }] }).doc;
    const b = run(a, ...preflight(a).find((x) => x.id === 'pen-text')!.fix!.commands).doc;
    expect(b.layers.map((l) => l.action)).toEqual(['pen', 'cut']);
    expect(buildPlan(b).steps.map((s) => s.kind)).toEqual(['pen', 'blade']);
    // The next text joins the pen layer that is already there.
    const c = run(b, { type: 'add', objects: [{ type: 'text', layerId: 'cut', text: text({ text: 'Zwei' }) }] });
    expect(run(c.doc, { type: 'draw', ids: c.created }).doc.layers).toHaveLength(2);
  });
  it('outline, weld and cut-out do something sensible or say why not', () => {
    const a = run(emptyDoc(), rect(148, 105), { type: 'add', objects: [{ type: 'text', text: text({ text: 'Hallo' }), matrix: [1, 0, 0, 1, 50, 100] }] }).doc, ids = a.objects.map((o) => o.id);
    expect(() => run(a, { type: 'boolean', op: 'subtract', ids })).toThrow('keine Fläche');
    const welded = run(a, { type: 'boolean', op: 'union', ids }).doc.objects[0].contours;
    expect(welded.filter((c) => !c.closed)).toHaveLength(a.objects[1].contours.length);
    const border = run(a, { type: 'offset', ids: [ids[1]], distance: 3, outerOnly: true });
    expect(border.doc.objects.find((o) => o.id === border.created[0])!.contours.every((c) => c.closed)).toBe(true);
  });
  it('stay lines when printed and exported', () => {
    const a = run(emptyDoc(), { type: 'layer.update', id: 'cut', patch: { action: 'print' } }, { type: 'add', objects: [{ type: 'text', text: text({ text: 'Hallo' }), matrix: [2, 0, 0, 2, 50, 50] }] }).doc;
    expect(printSvg(a)).toMatch(/fill="none" stroke="#d6006d" stroke-width="0.25"/);
    expect(exportSvg(a)).toMatch(/fill="none" stroke="#d6006d" stroke-width="0.5"/);
  });
});

describe('filling with the pen', () => {
  it('draws one line back and forth through a rectangle', () => {
    const l = hatch([ring(0, 0, 20, 10)], 1, 0);
    expect(l).toHaveLength(1);
    expect(polyLength(l[0])).toBeCloseTo(10 * 20 + 9, 5);
    expect(boxOfPts(l)).toEqual({ x: 0, y: 0.5, w: 20, h: 9 });
  });
  it('keeps out of holes, at any angle', () => {
    const rings = [ring(0, 0, 40, 40), ring(10, 10, 20, 20)];
    for (const angle of [0, 30, 45, 90, 137]) {
      const l = hatch(rings, 0.8, angle);
      expect(l.reduce((s, p) => s + polyLength(p), 0)).toBeGreaterThan(1200 / 0.8 * 0.97);
      for (const p of l) for (let i = 1; i < p.length; i++) {
        const mx = (p[i][0] + p[i - 1][0]) / 2, my = (p[i][1] + p[i - 1][1]) / 2;
        expect(mx > 10.001 && mx < 29.999 && my > 10.001 && my < 29.999, `${angle}: ${mx} ${my}`).toBe(false);
        expect(mx > -0.001 && mx < 40.001 && my > -0.001 && my < 40.001).toBe(true);
      }
      expect(l.length).toBeLessThan(12);
    }
  });
  it('travels little between its strokes', () => {
    const d = run(penDoc(), { type: 'add', objects: [{ type: 'shape', shape: { kind: 'star', points: 12, r: 60, inner: 0.5 }, fill: { ...FILL, gap: 0.8, angle: 45 } }] }).doc, l = fillPaths(d.objects[0]);
    const travel = l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0][0] - l[i].at(-1)![0], p[0][1] - l[i].at(-1)![1]), 0);
    expect(travel).toBeLessThan(0.1 * l.reduce((s, p) => s + polyLength(p), 0));
  });
  it('rings and crossed lines fill the same area', () => {
    const of = (kind: PenFill['kind']) => { const d = run(penDoc(), rect(40, 40, 100, 100, { fill: { ...FILL, kind } })).doc; return fillPaths(d.objects[0]); };
    const len = (l: Pt[][]) => l.reduce((s, p) => s + polyLength(p), 0);
    expect(len(of('cross'))).toBeCloseTo(2 * len(of('lines')), 0);
    expect(of('rings')).toHaveLength(1);
    expect(len(of('rings'))).toBeGreaterThan(1400);
    expect(of('rings')[0].every(([x, y]) => insideRings(x, y, [ring(80.9, 80.9, 38.2, 38.2)]))).toBe(true);
  });
  it('is part of the plan on pen layers only and leaves the outline out if wanted', () => {
    const d = run(penDoc(), rect(20, 10, 100, 100, { fill: FILL })).doc, id = d.objects[0].id, paths = (x: Doc) => buildPlan(x).steps[0].paths.length;
    expect(paths(d)).toBe(2);
    expect(paths(run(d, { type: 'fill', ids: [id], fill: { outline: false } }).doc)).toBe(1);
    expect(paths(run(d, { type: 'fill', ids: [id], fill: null }).doc)).toBe(1);
    expect(paths(run(d, { type: 'layer.update', id: 'cut', patch: { action: 'cut' } }).doc)).toBe(1);
    // The whole job set to the pen as its material
    const m = run(d, { type: 'layer.update', id: 'cut', patch: { action: 'cut' } }, { type: 'job', patch: { materialId: 'pen' } }).doc;
    expect(paths(m)).toBe(2);
    expect(exportSvg(d)).toContain(`${id}-fill`);
    expect(thumbPng(d).length).toBeGreaterThan(200);
  });
  it('turns and flips with the object and keeps its distance when scaled', () => {
    const d = run(penDoc(), rect(20, 10, 0, 0, { fill: { ...FILL, angle: 30 } })).doc, id = d.objects[0].id;
    const dir = (x: Doc) => { const o = x.objects[0], [p, q] = fillPaths(o)[0]; return ((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI + 360) % 180; };
    expect(dir(d)).toBeCloseTo(30, 3);
    expect(dir(run(d, { type: 'transform', ids: [id], matrix: [0, 1, -1, 0, 0, 0] }).doc)).toBeCloseTo(120, 3);
    expect(dir(run(d, { type: 'transform', ids: [id], matrix: [-1, 0, 0, 1, 0, 0] }).doc)).toBeCloseTo(150, 3);
    expect(dir(run(d, { type: 'transform', ids: [id], matrix: [3, 0, 0, 1, 0, 0] }).doc)).toBeCloseTo(30, 3);
    // Welding bakes the turn into the outline, the lines stay as they were.
    const t = run(d, { type: 'transform', ids: [id], matrix: [0, 1, -1, 0, 0, 0] }).doc;
    expect(dir(run(t, { type: 'boolean', op: 'union', ids: [id] }).doc)).toBeCloseTo(120, 3);
  });
  it('survives copying, node editing and splitting', () => {
    const d = run(penDoc(), rect(20, 10, 0, 0, { fill: FILL })).doc, id = d.objects[0].id;
    expect(run(d, { type: 'duplicate', ids: [id], dx: 5, dy: 5 }).doc.objects[1].fill).toEqual(FILL);
    expect(run(d, { type: 'contours', id, contours: d.objects[0].contours }).doc.objects[0].fill).toEqual(FILL);
    const two = run(d, rect(5, 5, 100, 100)).doc, one = run(two, { type: 'boolean', op: 'union', ids: two.objects.map((o) => o.id) }).doc;
    expect(run(one, { type: 'split', ids: [one.objects[0].id] }).doc.objects.map((o) => o.fill)).toEqual([FILL, FILL]);
  });
  it('stays when a large design is split over sheets, in the same direction on every sheet', () => {
    const d = run(penDoc(), { type: 'job', patch: { media: { w: 200, h: 200 } } }, rect(300, 100, 150, 100, { fill: { ...FILL, angle: 30 } })).doc;
    const turned = run(d, { type: 'transform', ids: [d.objects[0].id], matrix: [0, 1, -1, 0, 200, 0] }).doc, plan = planTiles(turned, undefined, 0)!;
    const sheets = buildTiles(turned, plan);
    expect(sheets.length).toBeGreaterThan(1);
    for (const s of sheets) {
      const [p, q] = fillPaths(s.objects[0])[0], a = ((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI + 360) % 180;
      expect(a).toBeCloseTo(plan.turned ? 30 : 120, 2);
      const b = boxOfPts(s.objects.flatMap((o) => objectContours(o).map((c) => flatten(c, 0.05))))!;
      for (const [x, y] of fillPaths(s.objects[0]).flat()) expect(x > b.x - 0.01 && y > b.y - 0.01 && x < b.x + b.w + 0.01 && y < b.y + b.h + 0.01).toBe(true);
    }
  });
  it('copes with nonsense and with files that know nothing of it', () => {
    expect(cleanFill({ gap: 0, angle: NaN, kind: 'x' as never })).toEqual({ ...DEFAULT_FILL, gap: 0.2 });
    const d = run(penDoc(), rect(20, 10)).doc, bad = { ...d, objects: d.objects.map((o) => ({ ...o, fill: { gap: -1 } as never })) };
    expect(isDoc(JSON.parse(JSON.stringify(bad)))).toBe(true);
    expect(fillPaths(bad.objects[0]).length).toBeGreaterThan(0);
    expect(fillPaths(d.objects[0])).toEqual([]);
    expect('fill' in d.objects[0]).toBe(false);
  });
  it('fills a whole sheet at half a millimetre quickly', () => {
    const d = run(penDoc(), rect(304, 304, 152, 152, { fill: { ...FILL, gap: 0.5, angle: 45 } })).doc, t = performance.now();
    expect(buildPlan(d).steps[0].paths).toHaveLength(2);
    expect(performance.now() - t).toBeLessThan(200);
  });
  it('visits every stroke once', () => { expect(tour([[[0, 0], [1, 0]], [[9, 0], [8, 0]], [[3, 0], [2, 0]]])).toEqual([[[0, 0], [1, 0]], [[2, 0], [3, 0]], [[8, 0], [9, 0]]]); });
});

describe('pen and blade', () => {
  it('a layer that becomes a cutting layer forgets the force of the pen', () => {
    const d = run(penDoc(), { type: 'layer.update', id: 'cut', patch: { settings: { force: 4 } } }).doc;
    expect(layerSettings(d, d.layers[0]).force).toBe(4);
    const c = run(d, { type: 'layer.update', id: 'cut', patch: { action: 'cut' } }).doc;
    expect(layerSettings(c, c.layers[0]).force).toBe(10);
  });
  it('two pen colours: a hint that one pen draws both', () => {
    const a = run(penDoc(), rect(10, 10), { type: 'layer.add', layer: { action: 'pen', color: '#0077c8' } }), d = run(a.doc, rect(10, 10, 50, 50, { layerId: a.created[0] })).doc, i = preflight(d).find((x) => x.id === 'pens')!;
    expect(preflight(run(d, ...i.fix!.commands).doc).some((x) => x.id === 'pens')).toBe(false);
  });
});

describe('drawing that does not fit', () => {
  it('is made smaller instead of splitting an envelope', () => {
    const d = run(penDoc(), { type: 'job', patch: { media: { w: 220, h: 110 } } }, rect(260, 60)).doc, i = preflight(d).find((x) => x.id === 'outside')!;
    expect(i.fix!.commands?.length).toBeGreaterThan(0);
    expect(preflight(run(d, ...i.fix!.commands!).doc).some((x) => x.id === 'outside')).toBe(false);
  });
  it('asks for the pen first when the job also cuts', () => {
    const a = run(penDoc(), rect(10, 10), { type: 'layer.add', layer: { action: 'cut', color: '#0077c8' } }), d = run(a.doc, rect(30, 30, 50, 50, { layerId: a.created[0] })).doc;
    expect(preflight(d).find((x) => x.id === 'pen')!.level).toBe('warning');
    // With the pen in the right holder both can stay in.
    const two: Doc = { ...d, layers: d.layers.map((l) => (l.action === 'pen' ? { ...l, settings: { tool: 2 } } : l)) }, ids = (m: string, tools: string[]) => preflight(two, [], tools[0], undefined, null, findPlotter(m), tools).map((x) => x.id);
    expect(ids('cameo5alpha', ['autoblade', 'pen'])).toEqual([]);
    expect(ids('cameo5alpha', ['empty', 'pen'])).toEqual(['holder-empty']);
    expect(ids('cameo5alpha', ['autoblade', 'empty'])).toEqual(['pen']);
    expect(preflight(two, [], 'autoblade', undefined, null, findPlotter('cameo5alpha'), ['autoblade', 'empty'])[0].text.en).toContain('right holder');
    // The hint names the side the blade really sits on.
    const right: Doc = { ...d, layers: d.layers.map((l) => (l.action === 'cut' ? { ...l, settings: { tool: 2 } } : l)) };
    expect(preflight(right, [], 'pen', undefined, null, findPlotter('cameo5alpha'), ['pen', 'empty']).find((x) => x.id === 'holder-empty')!.text).toMatchObject({ de: expect.stringContaining('rechts'), en: expect.stringContaining('right holder') });
    // A single holder: still one after the other.
    expect(ids('portrait4', ['autoblade'])).toEqual(expect.arrayContaining(['pen', 'toolchange']));
  });
  it('tells drawing, cutting and both apart', () => {
    expect([[], [false], [true, true], [true, false]].map(workOf)).toEqual(['cut', 'cut', 'pen', 'both']);
  });
});
