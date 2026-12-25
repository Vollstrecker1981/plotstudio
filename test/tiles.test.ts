import { describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, objectBox } from '../src/core/commands';
import { boxOfPts, flatten, polyArea } from '../src/core/geometry';
import { objectContours } from '../src/core/shapes';
import { preflight } from '../src/core/preflight';
import { buildTiles, planTiles } from '../src/core/tiles';
import type { Doc, JobSetup } from '../src/core/types';

const ctx = { layoutText: () => [] };
const make = (rects: [number, number, number, number][], job: Partial<JobSetup> = {}): Doc => {
  const d = applyCommand(emptyDoc('Wand'), { type: 'add', objects: rects.map(([x, y, w, h]) => ({ type: 'shape' as const, matrix: [1, 0, 0, 1, x + w / 2, y + h / 2], shape: { kind: 'rect' as const, w, h, radius: 0 } })) }, ctx).doc;
  return { ...d, job: { ...d.job, ...job } };
};
const area = (d: Doc) => d.objects.reduce((s, o) => s + Math.abs(objectContours(o).reduce((a, c) => a + polyArea(flatten(c, 0.01)), 0)), 0);
const ok = (l: Doc[]) => { for (const d of l) expect(preflight(d).filter((i) => i.level === 'error')).toEqual([]); };

describe('large designs on several sheets', () => {
  it('cuts one large shape into overlapping pieces that each fit', () => {
    const d = make([[0, 0, 900, 500]]), p = planTiles(d, undefined, 10)!, l = buildTiles(d, p);
    expect(p.xs).toHaveLength(3 - 1 + 1); expect(p.ys).toHaveLength(1);
    expect(p.tiles).toHaveLength(8);
    ok(l);
    // Every seam counts twice over the width of the overlap.
    expect(area(d)).toBe(450000);
    expect(l.reduce((s, x) => s + area(x), 0)).toBeCloseTo((900 + 3 * 10) * (500 + 10), 0);
    expect(l.map((x) => x.name)[7]).toBe('Wand 8/8');
  });
  it('puts seams into gaps, and then nothing is cut or doubled', () => {
    // Five letters of 110 mm: the even seam at 295 mm would go through the third one.
    const d = make([0, 120, 240, 360, 480].map((x) => [x, 0, 110, 200])), p = planTiles(d, undefined, 10)!, l = buildTiles(d, p);
    expect(p.xs.every((s) => s.gap)).toBe(true);
    expect(l.flatMap((x) => x.objects)).toHaveLength(5);
    expect(l.flatMap((x) => x.objects).every((o) => o.type === 'shape')).toBe(true);
    expect(l.reduce((s, x) => s + area(x), 0)).toBeCloseTo(area(d), 3);
    ok(l);
  });
  it('enlarges to the wanted width and leaves the original alone', () => {
    const d = make([[20, 20, 100, 50]]), before = JSON.stringify(d), p = planTiles(d, 1000, 0)!, l = buildTiles(d, p);
    expect([p.w, p.h]).toEqual([1000, 500]);
    expect(l.reduce((s, x) => s + area(x), 0)).toBeCloseTo(500000, -1);
    expect(JSON.stringify(d)).toBe(before);
    ok(l);
  });
  it('turns the pieces if that saves sheets, also when mirrored', () => {
    for (const mirror of [false, true]) {
      const d = make([[0, 0, 900, 280]], { mat: '12x24', media: { w: 304.8, h: 609.6 }, mirror, ...(mirror ? { materialId: 'htv-smooth' } : {}) }), p = planTiles(d, undefined, 10)!, l = buildTiles(d, p);
      expect(p.turned).toBe(true);
      expect(l).toHaveLength(2);
      ok(l);
      const b = objectBox(l[0].objects[0])!;
      expect([b.x, b.y].map((v) => +v.toFixed(2))).toEqual([mirror ? 21.8 : 3, 3]);
    }
  });
  it('splits open lines for the pen and keeps their length', () => {
    const base = make([]), d: Doc = { ...base, layers: [{ ...base.layers[0], action: 'pen' }], objects: [{ id: 'a', name: '', type: 'path', layerId: 'cut', matrix: [1, 0, 0, 1, 0, 0], contours: [{ closed: false, nodes: [{ x: 0, y: 0 }, { x: 800, y: 200 }] }] }] };
    const l = buildTiles(d, planTiles(d, undefined, 0)!), long = l.flatMap((x) => x.objects.flatMap((o) => objectContours(o))).map((c) => { const p = flatten(c); return Math.hypot(p.at(-1)![0] - p[0][0], p.at(-1)![1] - p[0][1]); });
    expect(long.length).toBeGreaterThan(2);
    expect(long.reduce((a, b) => a + b, 0)).toBeCloseTo(Math.hypot(800, 200), 1);
  });
  it('asks for no empty sheets where only the bounding box reaches', () => {
    const base = make([]);
    // An L: the lower right corner of its box is empty.
    const d: Doc = { ...base, objects: [{ id: 'a', name: '', type: 'path', layerId: 'cut', matrix: [1, 0, 0, 1, 0, 0], contours: [{ closed: true, nodes: [[0, 0], [580, 0], [580, 100], [100, 100], [100, 580], [0, 580]].map(([x, y]) => ({ x, y })) }] }] }, p = planTiles(d, undefined, 10)!;
    expect(p.tiles).toHaveLength(3);
    expect(buildTiles(d, p)).toHaveLength(3);
  });
  it('takes only as much from the roll as each part needs', () => {
    const d = make([[0, 0, 280, 400], [290, 0, 280, 120]], { mat: 'none', media: { w: 304.8, h: 1000 } }), l = buildTiles(d, planTiles(d, undefined, 10)!);
    expect(l.map((x) => x.job.media.h)).toEqual([406, 126]);
    ok(l);
  });
  it('is offered where a design does not fit the sheet, unless it is printed', () => {
    const d = make([[0, 0, 500, 100]]), fix = (x: Doc) => preflight(x).find((i) => i.id === 'outside')?.fix;
    expect(fix(d)).toMatchObject({ open: 'split', commands: [] });
    expect(fix({ ...d, layers: [...d.layers, { ...d.layers[0], id: 'p', action: 'print' }], objects: [...d.objects, { ...d.objects[0], id: 'q', layerId: 'p' }] })?.open).toBeUndefined();
  });
  it('a design that fits needs one sheet, and an empty one none', () => {
    expect(planTiles(make([[0, 0, 100, 100]]), undefined, 10)!.tiles).toHaveLength(1);
    expect(planTiles(emptyDoc(), 500, 10)).toBeNull();
  });
  it('leaves room for the crosses of several colours', () => {
    const d = make([[0, 0, 700, 200]], { colorMarks: true }), l = buildTiles(d, planTiles(d, undefined, 10)!);
    ok(l);
    expect(Math.min(...l.map((x) => boxOfPts(x.objects.flatMap((o) => objectContours(o).map((c) => flatten(c))))!.y))).toBeGreaterThan(12);
  });
  it('is quick for a detailed design of several metres', () => {
    const d = make(Array.from({ length: 400 }, (_, i) => [(i % 40) * 100, Math.floor(i / 40) * 100, 97, 97] as [number, number, number, number]), { mat: 'none', media: { w: 300, h: 3000 } }), t = performance.now(), p = planTiles(d, undefined, 10)!;
    expect(p.tiles.length).toBeLessThan(12);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});
