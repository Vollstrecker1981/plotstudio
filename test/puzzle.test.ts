import { describe, expect, it } from 'vitest';
import type { Pt } from '../src/core/types';
import { cutPuzzle, planPuzzle, puzzleDocs, puzzleGrid, type PuzzleSpec } from '../src/core/puzzle';
import { booleanRings, ringsArea } from '../src/core/boolean';
import { boxOfPts, polyToContour } from '../src/core/geometry';
import { emptyDoc, objectBox } from '../src/core/commands';
import { buildPlan } from '../src/core/plan';
import { preflight } from '../src/core/preflight';

const A4 = { w: 210, h: 297 }, base: PuzzleSpec = { shape: 'rect', w: 180, h: 130, count: 24, nose: 'classic', seed: 3 }, job = { ...emptyDoc().job, media: A4, materialId: 'cardstock' };
const crosses = (a: Pt, b: Pt, c: Pt, d: Pt) => { const o = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < -1e-9 && o(c, d, a) * o(c, d, b) < -1e-9; };

describe('puzzle', () => {
  it('picks a grid with nearly square pieces', () => {
    expect(puzzleGrid(180, 120, 24)).toEqual({ cols: 6, rows: 4 });
    expect(puzzleGrid(100, 300, 12)).toEqual({ cols: 2, rows: 6 });
  });
  it('covers the whole shape with pieces that hang together, for every shape and nose', () => {
    for (const shape of ['rect', 'circle', 'heart'] as const) for (const nose of ['classic', 'playful', 'angular'] as const) for (const seed of [1, 2]) {
      const c = cutPuzzle({ ...base, shape, h: shape === 'rect' ? 130 : 170, nose, seed }), whole = ringsArea(c.outline), least = 0.35 * c.cell.w * c.cell.h, name = `${shape} ${nose} ${seed}`;
      expect(Math.abs(c.pieces.reduce((s, p) => s + ringsArea(p.rings), 0) - whole), name).toBeLessThan(whole * 0.002);
      expect(c.pieces.every((p) => p.rings.length === 1 && ringsArea(p.rings) > least), name).toBe(true);
      expect(c.lines.every((l) => l.pieces[0] !== l.pieces[1]), name).toBe(true);
      // Every piece holds on to a neighbour, and in a rectangle every line has a nose.
      const held = c.lines.filter((l) => l.line.length > 4);
      expect(new Set(held.flatMap((l) => l.pieces)).size, name).toBe(c.pieces.length);
      if (shape === 'rect') expect(held.length, name).toBe(c.lines.length);
    }
  });
  it('never lets two lines cross', () => {
    const { lines } = cutPuzzle({ ...base, nose: 'playful', count: 40, seed: 9 });
    let n = 0;
    for (let i = 0; i < lines.length; i++) for (let k = i + 1; k < lines.length; k++) {
      const a = lines[i].line, b = lines[k].line, x = boxOfPts([a])!, y = boxOfPts([b])!;
      if (x.x > y.x + y.w || y.x > x.x + x.w || x.y > y.y + y.h || y.y > x.y + x.h) continue;
      for (let p = 1; p < a.length; p++) for (let q = 1; q < b.length; q++) if (crosses(a[p - 1], a[p], b[q - 1], b[q]) && !((p === 1 || p === a.length - 1) && (q === 1 || q === b.length - 1))) n++;
    }
    expect(n).toBe(0);
  });
  it('gives the same puzzle for the same number and another for another', () => {
    const line = (seed: number) => JSON.stringify(cutPuzzle({ ...base, seed }).lines);
    expect(line(5)).toBe(line(5)); expect(line(5)).not.toBe(line(6));
  });
  it('makes one solid piece of a motif with holes and thin parts', () => {
    const c = cutPuzzle({ ...base, shape: 'motif', w: 170, h: 170, d: 'M0 0H100V60H52V100H50V60H0ZM20 20H40V40H20ZM150 0H160V10H150Z' }), b = boxOfPts(c.outline)!;
    expect(c.outline).toHaveLength(1);
    expect(b.w).toBeCloseTo(170, 0); expect(b.h).toBeLessThan(120);
  });
  it('cuts the inner lines first, each once, then the edge', () => {
    const plan = planPuzzle(base, A4, false), [doc] = puzzleDocs(plan, job, 'P');
    expect(plan.count).toBe(24);
    const { steps } = buildPlan(doc), c = cutPuzzle(base), cm = (l: Pt[]) => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
    expect(steps.map((s) => s.layerId)).toEqual(['inner', 'rim']);
    expect(steps[0].paths).toHaveLength(8);
    expect(steps[0].paths.reduce((s, p) => s + cm(p), 0)).toBeCloseTo(c.lines.reduce((s, l) => s + cm(l.line), 0), 0);
    expect(preflight(doc).filter((i) => i.level !== 'info' || i.id === 'open')).toEqual([]);
  });
  it('spreads a large puzzle along the lines between the pieces', () => {
    const q = { ...base, w: 400, h: 300, count: 60 }, plan = planPuzzle(q, A4, false), docs = puzzleDocs(plan, job, 'P'), pieces = cutPuzzle(q).pieces;
    expect(docs.length).toBeGreaterThan(1);
    expect(docs[0].name).toBe(`P 1/${docs.length}`);
    for (const d of docs) for (const o of d.objects) { const b = objectBox(o)!; expect(b.x > 0 && b.y > 0 && b.x + b.w < 210 && b.y + b.h < 297).toBe(true); }
    const area = plan.sheets.reduce((s, x) => s + ringsArea(x.rim.map((r) => r.nodes.map((n): Pt => [n.x, n.y]))), 0);
    expect(area / pieces.reduce((s, p) => s + ringsArea(p.rings), 0)).toBeCloseTo(1, 1);
  });
  it('keeps the photo clear of the registration marks and lets it reach over the edge', () => {
    const plan = planPuzzle({ ...base, back: true }, A4, true), [front, back] = puzzleDocs(plan, job, 'P', ['data:image/png;base64,AA=='], 'en');
    expect(front.job.regmarks).toBe(true); expect(back.job.regmarks).toBe(false);
    expect(front.layers.find((l) => l.action === 'print')).toBeTruthy(); expect(back.objects.some((o) => o.type === 'image')).toBe(false);
    expect(back.name).toBe('P back');
    expect(preflight(front).filter((i) => i.level === 'error')).toEqual([]);
    const s = plan.sheets[0], cover = s.cover!.map((r) => polyToContour(r, true));
    expect(ringsArea(booleanRings('subtract', s.rim, [cover]))).toBeLessThan(0.01);
  });
  it('puts a frame around it with a plate of the same size', () => {
    const plan = planPuzzle({ ...base, w: 150, h: 110, frame: true }, A4, false);
    expect(plan.sheets.map((s) => s.kind)).toEqual(['puzzle', 'plate']);
    expect(plan.sheets[0].rim).toHaveLength(2); expect(plan.sheets[1].rim).toHaveLength(1);
    expect(() => planPuzzle({ ...base, w: 200, h: 200, frame: true }, A4, false)).toThrow('Rahmen');
  });
  it('explains what does not work', () => {
    expect(() => planPuzzle({ ...base, count: 400 }, A4, false)).toThrow('reißen');
    expect(() => planPuzzle({ ...base, w: NaN }, A4, false)).toThrow('3 bis 150 cm');
    expect(() => planPuzzle({ ...base, shape: 'motif' }, A4, false)).toThrow('Motiv');
    expect(() => planPuzzle({ ...base, w: 1500, h: 1500, count: 100 }, A4, false)).toThrow('Bögen');
  });
});
