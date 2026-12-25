import { describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, type Command } from '../src/core/commands';
import { buildPlan } from '../src/core/plan';
import { preflight } from '../src/core/preflight';
import { boxOfPts } from '../src/core/geometry';
import { forRun, markPaths, onShape, placeOnMaterial, region, within } from '../src/core/region';
import type { Doc } from '../src/core/types';

const run = (d: Doc, ...c: Command[]) => c.reduce((x, y) => applyCommand(x, y, {} as never).doc, d);
const rect = (layerId: string, x: number, y: number, w: number, h: number): Command => ({ type: 'add', objects: [{ type: 'shape', layerId, shape: { kind: 'rect', w, h }, matrix: [1, 0, 0, 1, x, y] }] } as never);
const two = () => run(emptyDoc(), { type: 'layer.add', layer: { name: 'Rot', color: '#ff0000' } } as Command);
function design() { const d = two(); return run(d, rect(d.layers[0].id, 100, 100, 60, 30), rect(d.layers[1].id, 120, 105, 10, 10)); }
const job = (d: Doc, patch: object) => run(d, { type: 'job', patch } as Command);

describe('colour by colour', () => {
  it('puts the crosses at the same place on every colour', () => {
    const d = job(design(), { separate: true, colorMarks: true });
    const [a, b] = d.layers.map((l) => buildPlan(forRun(d, l.id)));
    const marks = markPaths(d).map((m) => JSON.stringify(boxOfPts([m])));
    expect(marks).toHaveLength(2);
    for (const p of [a, b]) {
      expect(p.steps).toHaveLength(1);
      const boxes = p.steps[0].paths.map((q) => boxOfPts([q])!);
      for (const m of marks) { const w = JSON.parse(m); expect(boxes.some((q) => Math.abs(q.x - w.x) < 0.3 && Math.abs(q.y - w.y) < 0.3 && Math.abs(q.w - w.w) < 0.3)).toBe(true); }
    }
  });
  it('keeps the crosses clear of the design', () => {
    const d = job(design(), { colorMarks: true }), all = buildPlan(design()).bounds!;
    for (const m of markPaths(d)) { const b = boxOfPts([m])!; expect(b.y + b.h <= all.y - 3 || b.y >= all.y + all.h + 3).toBe(true); }
  });
  it('cuts the crosses once if all colours share the material', () => {
    const d = job(design(), { colorMarks: true }), plain = design();
    const n = (x: Doc) => buildPlan(x).steps.reduce((s, q) => s + q.paths.length, 0);
    expect(n(d) - n(plain)).toBe(2);
  });
  it('mentions several colours and offers separate runs', () => {
    const i = preflight(design()).find((q) => q.id === 'colors')!;
    const d = run(design(), ...i.fix!.commands);
    expect(d.job.separate && d.job.colorMarks).toBe(true);
    expect(preflight(d).some((q) => q.id === 'colors')).toBe(false);
  });
});

describe('leftover piece', () => {
  for (const mirror of [false, true]) for (const colorMarks of [false, true]) for (const weedBox of [false, true])
    it(`the repair puts the cut on the scrap (mirror ${mirror}, crosses ${colorMarks}, weed box ${weedBox})`, () => {
      const d = job(design(), { materialId: mirror ? 'htv-smooth' : 'vinyl-gloss', mirror, colorMarks, weedBox, scrap: { x: 20, y: 150, w: 75, h: 75 } });
      const i = preflight(d).find((q) => q.id === 'place')!;
      const e = run(d, ...i.fix!.commands), b = buildPlan(e).bounds!;
      expect(within(b, region(e.job))).toBe(true);
      expect(preflight(e).some((q) => q.id === 'place')).toBe(false);
    });
  it('turns the design if it only fits that way, crosses included', () => {
    const d = job(design(), { colorMarks: true, scrap: { x: 10, y: 10, w: 62, h: 70 } });
    const e = run(d, ...placeOnMaterial(d)!.commands!);
    expect(within(buildPlan(e).bounds!, region(e.job))).toBe(true);
  });
  it('crosses follow a quarter turn, and a square is never turned', () => {
    const rel = (d: Doc) => { const b = buildPlan({ ...d, job: { ...d.job, colorMarks: false } }).bounds!; return markPaths(d).map((m) => { const q = boxOfPts([m])!; return [q.x + q.w / 2 - b.x - b.w / 2, q.y + q.h / 2 - b.y - b.h / 2]; }); };
    const d = job(design(), { colorMarks: true, scrap: { x: 10, y: 10, w: 62, h: 70 } }), e = run(d, ...placeOnMaterial(d)!.commands!);
    rel(d).forEach(([x, y], i) => { expect(rel(e)[i][0]).toBeCloseTo(-y, 1); expect(rel(e)[i][1]).toBeCloseTo(x, 1); });
    const s = emptyDoc(), sq = job(run(s, rect(s.layers[0].id, 100, 100, 40, 40)), { colorMarks: true, scrap: { x: 10, y: 10, w: 72, h: 50 } });
    expect(placeOnMaterial(sq)!.commands).toBeNull();
  });
  it('says what is needed if it does not fit', () => {
    const d = job(design(), { scrap: { x: 0, y: 0, w: 40, h: 40 } }), i = preflight(d).find((q) => q.id === 'place')!;
    expect(i.text.de).toContain('6,4 × 3,4 cm');
    expect(i.fix!.label.de).toBe('Passend verkleinern');
    const small = run(d, ...i.fix!.commands), b = buildPlan(small).bounds!;
    expect(preflight(small).some((q) => q.id === 'place')).toBe(false);
    expect(b.w).toBeGreaterThan(30);
  });
  it('keeps the colours in register when they are moved', () => {
    const d = job(design(), { separate: true, scrap: { x: 20, y: 150, w: 80, h: 60 } }), e = run(d, ...placeOnMaterial(d)!.commands!);
    const o = (x: Doc) => x.layers.map((l) => buildPlan(forRun(x, l.id)).bounds!);
    const [a0, b0] = o(d), [a1, b1] = o(e);
    expect(b1.x - a1.x).toBeCloseTo(b0.x - a0.x, 3); expect(b1.y - a1.y).toBeCloseTo(b0.y - a0.y, 3);
  });
  it('clips to the sheet and refuses a piece beside it', () => {
    expect(job(emptyDoc(), { scrap: { x: 280, y: 0, w: 100, h: 50 } }).job.scrap!.w).toBeCloseTo(24.8);
    expect(() => job(emptyDoc(), { scrap: { x: 400, y: 0, w: 50, h: 50 } })).toThrow();
  });
});

describe('correction at the edge', () => {
  it('moves the design into reach, mirrored or not', () => {
    for (const mirror of [false, true]) {
      const d = emptyDoc(), e = job(run(d, rect(d.layers[0].id, 10, 10, 20, 20)), { mirror });
      const b = buildPlan(e).bounds!, f = run(e, { type: 'transform', ids: e.objects.map((o) => o.id), matrix: [1, 0, 0, 1, mirror ? b.x : -b.x, -b.y] });
      expect(buildPlan(f).bounds!.x).toBeCloseTo(0);
      const i = preflight(f, [], null, { x: -3, y: -1 }).find((q) => q.id === 'reach')!;
      const g = buildPlan(run(f, ...i.fix!.commands)).bounds!;
      expect([g.x, g.y]).toEqual([expect.closeTo(3), expect.closeTo(1)]);
      expect(preflight(f).some((q) => q.id === 'reach')).toBe(false);
    }
  });
});

describe('pieces of any shape', () => {
  // A triangle whose largest rectangle is much smaller than what it can hold
  const shape: [number, number][][] = [[[20, 60], [140, 60], [20, 160]]], scrap = { x: 22, y: 62, w: 50, h: 45, shape };
  const wide = () => run(emptyDoc(), rect(emptyDoc().layers[0].id, 200, 200, 84, 20));
  for (const mirror of [false, true]) for (const weedBox of [false, true]) it(`uses all of it (mirror ${mirror}, weed box ${weedBox})`, () => {
    const d = job(wide(), { scrap, mirror, weedBox }), i = preflight(d).find((q) => q.id === 'place')!, e = run(d, ...i.fix!.commands);
    expect(preflight(e).filter((q) => q.level === 'error')).toEqual([]);
    expect(onShape(buildPlan(e).steps.flatMap((s) => s.paths), shape)).toBe(true);
  });
  it('leaves the design upright if the shape allows it', () => {
    const d = job(run(emptyDoc(), rect('', 200, 200, 48, 20)), { scrap }), m = (placeOnMaterial(d)!.commands![0] as { matrix: number[] }).matrix;
    expect(m.slice(0, 4)).toEqual([1, 0, 0, 1]);
  });
  it('turns the design if it only fits at an angle', () => {
    const d = job(run(emptyDoc(), rect('', 200, 200, 118, 9)), { scrap: { x: 60, y: 60, w: 12, h: 12, shape: [[[20, 40], [35, 25], [140, 130], [125, 145]]] } }), p = placeOnMaterial(d)!, e = run(d, ...p.commands!);
    const m = (p.commands![0] as { matrix: number[] }).matrix;
    expect(Math.abs(m[1])).toBeGreaterThan(0.5);
    expect(preflight(e).some((q) => q.id === 'place')).toBe(false);
  });
  it('keeps clear of holes and notices lines that leave a hollow piece', () => {
    const ring: [number, number][][] = [[[10, 10], [110, 10], [110, 110], [10, 110]], [[40, 40], [80, 40], [80, 80], [40, 80]]];
    expect(onShape([[[20, 60], [100, 60]]], ring)).toBe(false);
    expect(onShape([[[20, 20], [100, 20]]], ring)).toBe(true);
    expect(placeOnMaterial(job(run(emptyDoc(), rect('', 200, 200, 60, 60)), { scrap: { x: 11, y: 11, w: 90, h: 25, shape: ring } }))!.commands).toBeNull();
  });
  it('forgets the outline when the sheet gets too small for it', () => {
    expect(job(emptyDoc(), { scrap }).job.scrap!.shape).toBeTruthy();
    expect(job(job(emptyDoc(), { scrap }), { media: { w: 100, h: 200 } }).job.scrap!.shape).toBeUndefined();
  });
});
