import { advise, type Outcome, type Tried } from '../src/core/advice';
import { MATERIALS } from '../src/core/materials';
import { preflight } from '../src/core/preflight';
import { describe, expect, it } from 'vitest';
import { fitContour, flatten, parsePath, polyArea, polyLength, polyToContour, simplify, insideRings } from '../src/core/geometry';
import { booleanOp, booleanRings, offsetContours, ringsArea, weldNonZero } from '../src/core/boolean';
import { findPlotter } from '../src/core/machines';
import { buildPlan, buildTestPlan, dash, orderPaths, weedPaths, wrongTool } from '../src/core/plan';
import { nest } from '../src/core/nest';
import type { Contour, DesignObject, Doc, JobSetup, Layer, Pt } from '../src/core/types';

const nodes = (c: Contour) => c.nodes.map((n) => [n.x, n.y]);
const rectD = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;
const rect = (x: number, y: number, w: number, h: number) => parsePath(rectD(x, y, w, h));
const rectPts = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const circlePts = (r: number, n: number, cx = 0, cy = 0): Pt[] =>
  Array.from({ length: n }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)] as Pt);

describe('parsePath', () => {
  it('handles M/L/H/V, implicit lineto and relative variants', () => {
    const [c] = parsePath('M1 2 3 4L5,6H10V12h-2v-3l1 1z');
    expect(nodes(c)).toEqual([[1, 2], [3, 4], [5, 6], [10, 6], [10, 12], [8, 12], [8, 9], [9, 10]]);
    expect(c.closed).toBe(true);
    expect(nodes(parsePath('m1 1 2 0 0 2')[0])).toEqual([[1, 1], [3, 1], [3, 3]]);
  });
  it('continues relative to the subpath start after Z', () => {
    const [a, b] = parsePath('M10 10h5v5z m1 2h2');
    expect(a.closed).toBe(true);
    expect(nodes(b)).toEqual([[11, 12], [13, 12]]);
    expect(b.closed).toBe(false);
    expect(nodes(parsePath('M10 10h5v5zl-1 0')[1])).toEqual([[10, 10], [9, 10]]);
  });
  it('reflects control points for S and T', () => {
    const [c] = parsePath('M0 0C0 1 2 1 2 0S4 -1 4 0');
    expect(c.nodes[1].ho).toEqual([2, -1]);
    expect(c.nodes[2].hi).toEqual([4, -1]);
    const [q] = parsePath('M0 0Q3 3 6 0T12 0');
    expect(q.nodes[0].ho).toEqual([2, 2]);
    expect(q.nodes[1].ho).toEqual([8, -2]);
    expect(q.nodes[2].hi).toEqual([10, -2]);
    expect(parsePath('M1 1S2 2 3 1')[0].nodes[0].ho).toEqual([1, 1]);
    const [r] = parsePath('m0 0c0 1 2 1 2 0s2 -1 2 0');
    expect(nodes(r)).toEqual([[0, 0], [2, 0], [4, 0]]);
    expect(r.nodes[2].hi).toEqual([4, -1]);
  });
  it('reads compact numbers and arc flags', () => {
    const [c] = parsePath('M0 0a1 1 0 01.5.5');
    const end = c.nodes[c.nodes.length - 1];
    expect([end.x, end.y]).toEqual([0.5, 0.5]);
    expect(nodes(parsePath('M-1-2L.5.5-3-4')[0])).toEqual([[-1, -2], [0.5, 0.5], [-3, -4]]);
    // Two half circles of radius 5
    const [o] = parsePath('M0 0A5 5 0 1110 0a5 5 0 11-10 0z');
    expect(o.closed).toBe(true);
    expect(Math.abs(polyArea(flatten(o, 0.001)))).toBeCloseTo(Math.PI * 25, 1);
  });
  it('rejects garbage', () => {
    expect(() => parsePath('M0 0L1')).toThrow();
    expect(() => parsePath('1 2')).toThrow();
  });
});

describe('fitting and simplifying', () => {
  it('fits a circle polyline with few nodes within tolerance', () => {
    const c = fitContour(circlePts(20, 400), true, 0.03);
    expect(c.closed).toBe(true);
    expect(c.nodes.length).toBeLessThanOrEqual(12);
    for (const [x, y] of flatten(c, 0.001)) expect(Math.abs(Math.hypot(x, y) - 20)).toBeLessThan(0.05);
  });
  it('keeps a square at four nodes', () => {
    const c = fitContour(rectPts(0, 0, 10, 10), true);
    expect(nodes(c)).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]]);
    expect(c.nodes.every((n) => !n.hi && !n.ho)).toBe(true);
    const dense: Pt[] = [];
    for (let i = 0; i < 40; i++) dense.push(i < 10 ? [i, 0] : i < 20 ? [10, i - 10] : i < 30 ? [30 - i, 10] : [0, 40 - i]);
    const d = fitContour(dense, true);
    expect(d.nodes).toHaveLength(4);
    expect(Math.abs(polyArea(flatten(d)))).toBeCloseTo(100, 6);
  });
  it('simplifies with Douglas-Peucker', () => {
    expect(simplify([[0, 0], [1, 0.01], [2, -0.01], [3, 0]], 0.1)).toEqual([[0, 0], [3, 0]]);
    expect(simplify([[0, 0], [5, 5], [10, 0]], 0.1)).toHaveLength(3);
    expect(simplify(rectPts(0, 0, 4, 4), 0.1)).toEqual(rectPts(0, 0, 4, 4));
    expect(polyLength(rectPts(0, 0, 3, 4))).toBe(14);
  });
});

describe('booleans and offsets', () => {
  const a = rect(0, 0, 10, 10), b = rect(5, 0, 10, 10);
  const area = (cs: Contour[]) => ringsArea(cs.map((c) => flatten(c, 0.001)));
  it('union, subtract, intersect, xor', () => {
    expect(area(booleanOp('union', a, [b]))).toBeCloseTo(150, 2);
    expect(area(booleanOp('subtract', a, [b]))).toBeCloseTo(50, 2);
    expect(area(booleanOp('intersect', a, [b]))).toBeCloseTo(50, 2);
    expect(area(booleanOp('xor', a, [b]))).toBeCloseTo(100, 2);
    expect(booleanOp('intersect', a, [rect(20, 20, 1, 1)])).toEqual([]);
  });
  it('keeps holes', () => {
    const ring = booleanOp('subtract', rect(0, 0, 10, 10), [rect(2, 2, 6, 6)]);
    expect(ring).toHaveLength(2);
    expect(area(ring)).toBeCloseTo(64, 2);
    // the bar fills 6x2 of the hole and adds nothing elsewhere
    expect(area(booleanOp('union', ring, [rect(2, 4, 6, 2)]))).toBeCloseTo(76, 2);
    expect(area(booleanOp('subtract', ring, [rect(0, 0, 10, 5)]))).toBeCloseTo(32, 2);
  });
  it('offsets a square', () => {
    expect(area(offsetContours(a, 1))).toBeCloseTo(100 + 40 + Math.PI, 0);
    expect(area(offsetContours(a, 1, 'miter'))).toBeCloseTo(144, 2);
    expect(area(offsetContours(a, -1))).toBeCloseTo(64, 2);
    const ring = booleanOp('subtract', rect(0, 0, 10, 10), [rect(3, 3, 4, 4)]);
    expect(offsetContours(ring, 1, 'miter', true)).toHaveLength(1);
  });
  it('welds overlapping same-direction outlines', () => {
    const w = weldNonZero([...a, ...b]);
    expect(w).toHaveLength(1);
    expect(area(w)).toBeCloseTo(150, 2);
  });
});

const layer = (id: string, action: Layer['action'], extra: Partial<Layer> = {}): Layer =>
  ({ id, name: id, color: '#000000', action, visible: true, locked: false, ...extra });
const obj = (id: string, layerId: string, d: string): DesignObject =>
  ({ id, name: id, layerId, type: 'path', matrix: [1, 0, 0, 1, 0, 0], contours: parsePath(d) });
const job = (extra: Partial<JobSetup> = {}): JobSetup => ({
  materialId: 'vinyl-gloss', mirror: false, mat: '12x12', media: { w: 200, h: 200 }, weedBox: false, weedMargin: 5,
  weedLines: 0, regmarks: false, regInset: 10, perforation: { cut: 2, gap: 1 }, ...extra,
});
const doc = (objects: DesignObject[], extra: Partial<JobSetup> = {}, layers = [layer('c', 'cut')]): Doc =>
  ({ version: 1, name: 't', layers, objects, job: job(extra) });
const len = (paths: Pt[][]) => paths.reduce((s, p) => s + polyLength(p), 0);

describe('plan', () => {
  it('cuts holes before their outer shape and shortens travel', () => {
    const outer = rectPts(10, 10, 50, 50), hole = rectPts(20, 20, 10, 10), far = rectPts(150, 10, 5, 5), near = rectPts(0, 0, 4, 4);
    const input = [outer, far, hole, near];
    const out = orderPaths(input);
    const which = (p: Pt[]) => input.findIndex((q) => polyLength(q) === polyLength(p));
    const order = out.map(which);
    expect(order.indexOf(2)).toBeLessThan(order.indexOf(0));
    expect(order[0]).toBe(3);
    const travel = (ps: Pt[][]) => ps.reduce((s, p, i) => {
      const from = i ? ps[i - 1][ps[i - 1].length - 1] : [0, 0];
      return s + Math.hypot(p[0][0] - from[0], p[0][1] - from[1]);
    }, 0);
    expect(travel(out)).toBeLessThan(travel(input));
    expect(len(out)).toBeCloseTo(len(input), 6);
  });
  it('dashes with exact lengths across corners', () => {
    const d = dash([[0, 0], [10, 0]], 2, 1);
    expect(d.map((p) => [p[0][0], p[p.length - 1][0]])).toEqual([[0, 2], [3, 5], [6, 8], [9, 10]]);
    const bent = dash([[0, 0], [3, 0], [3, 3]], 4, 1);
    expect(bent.map(polyLength)).toEqual([4, 1]);
    expect(dash([[0, 0], [1, 0]], 0, 1)).toHaveLength(1);
  });
  it('mirrors about the media width', () => {
    const d = doc([obj('a', 'c', rectD(10, 20, 30, 10))], { mirror: true, overrides: { overcut: 0 } });
    expect(buildPlan(d).bounds).toEqual({ x: 160, y: 20, w: 30, h: 10 });
  });
  it('adds exactly the overcut to closed paths only, and repeats passes', () => {
    const d = doc([obj('a', 'c', rectD(10, 10, 20, 20)), obj('l', 'c', 'M50 50h10')], { overrides: { overcut: 0.7, passes: 1 } });
    expect(len(buildPlan(d).steps[0].paths)).toBeCloseTo(80.7 + 10, 6);
    d.job.overrides = { overcut: 0.7, passes: 3 };
    expect(len(buildPlan(d).steps[0].paths)).toBeCloseTo(3 * 80 + 0.7 + 30, 6);
    expect(buildPlan(d).stats.cutLength).toBeCloseTo(270.7, 6);
  });
  it('orders pen, perforate, cut and leaves out invisible and print layers', () => {
    const layers = [layer('c', 'cut'), layer('h', 'cut', { visible: false }), layer('pr', 'print'), layer('pf', 'perforate'), layer('p', 'pen')];
    const d = doc(layers.map((l, i) => obj(l.id, l.id, rectD(i * 20, 10, 10, 10))), {}, layers);
    const plan = buildPlan(d);
    expect(plan.steps.map((s) => s.layerId)).toEqual(['p', 'pf', 'c']);
    expect(plan.steps[0].kind).toBe('pen');
    expect(len(plan.steps[0].paths)).toBeCloseTo(40, 6);
    expect(plan.steps[1].paths.length).toBeGreaterThan(10);
  });
  it('cuts the weed box last', () => {
    const d = doc([obj('a', 'c', rectD(20, 20, 30, 30))], { weedBox: true, overrides: { overcut: 0 } });
    const paths = buildPlan(d).steps[0].paths;
    expect(paths).toHaveLength(2);
    expect(paths[1]).toEqual(rectPts(15, 15, 40, 40));
  });
  const weedClear = (rings: Pt[][], shapes: Pt[][]) => {
    const lines = weedPaths(job({ weedLines: 4 }), rings);
    expect(lines.length).toBeGreaterThan(0);
    for (const [[x0, y], [x1]] of lines) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 0.1) {
      for (const s of shapes) expect(insideRings(x, y, [s]), `weed line enters design at ${x},${y}`).toBe(false);
    }
  };
  it('never runs weed lines through the design', () => {
    const a = rectPts(20, 20, 30, 30), b = rectPts(70, 20, 10, 30);
    weedClear([a, b], [a, b]);
  });
  it('keeps weed lines out of overlapping and duplicated objects', () => {
    const a = rectPts(20, 20, 30, 30), b = rectPts(35, 25, 30, 30);
    weedClear([a, b], [a, b]);
    weedClear([a, a, rectPts(70, 20, 5, 30)], [a]);
  });
  it('builds a force x speed test matrix with distinct cells', () => {
    for (const force of [1, 10, 33]) for (const speed of [1, 5, 30]) {
      const { cells, plan } = buildTestPlan(doc([], { overrides: { force, speed } }), [], 'matrix');
      expect(plan.steps).toHaveLength(cells.length);
      expect(new Set(cells.map((c) => `${c.force}/${c.speed}`)).size).toBe(cells.length);
      expect(new Set(cells.map((c) => `${c.x}/${c.y}`)).size).toBe(cells.length);
      for (const c of cells) {
        expect(c.force).toBeGreaterThanOrEqual(1);
        expect(c.force).toBeLessThanOrEqual(33);
        expect(c.speed).toBeGreaterThanOrEqual(1);
        expect(c.speed).toBeLessThanOrEqual(30);
      }
    }
    expect(buildTestPlan(doc([]), [], 'test').cells).toHaveLength(1);
  });
});

describe('test cut help', () => {
  const vinyl = MATERIALS.find((m) => m.id === 'vinyl-gloss')!.settings;
  it('fine comparison steps by one and stays in range', () => {
    for (const [force, want] of [[1, 1], [10, 8], [33, 28]]) {
      const { cells } = buildTestPlan(doc([], { overrides: { force } }), [], 'fine', [20, 30]);
      expect(cells.map((c) => c.force)).toEqual([0, 1, 2, 3, 4, 5].map((i) => want + i));
      expect(cells.some((c) => c.force === force)).toBe(true);
      expect([cells[0].x, cells[0].y]).toEqual([20, 30]);
    }
  });
  it('narrows the force down between too little and too much', () => {
    // What happened on the first real Cameo 4: 10 was too little, 13 scored the backing
    expect(advise('deep', { ...vinyl, force: 13 }, [{ force: 10, outcome: 'partial' }]).change).toEqual({ force: 12 });
    expect(advise('partial', { ...vinyl, force: 11 }, [{ force: 12, outcome: 'deep' }]).change).toMatchObject({ force: 11, speed: 3 });
    expect(advise('clean', vinyl).change).toBeUndefined();
    expect(advise('none', vinyl).change).toEqual({ force: 14, depth: 2 });
    expect(advise('none', vinyl, [], true).change).toEqual({ force: 14 });
    expect(advise('partial', { ...vinyl, force: 33 }).change).toEqual({ passes: 2 });
    expect(advise('deep', { ...vinyl, force: 1 }).change).toEqual({ depth: 0 });
    // Contradiction: the latest result wins
    expect(advise('partial', { ...vinyl, force: 14 }, [{ force: 12, outcome: 'deep' }]).change).toEqual({ force: 16 });
  });
  it('finds every reachable force without repeating a failed one', () => {
    for (let good = 1; good <= 33; good++) for (const start of [1, 5, 10, 20, 33]) {
      const tried: Tried[] = [];
      let force = start, n = 0;
      while (force !== good) {
        const o: Outcome = force < good ? 'partial' : 'deep', next = advise(o, { ...vinyl, force }, tried).change?.force;
        tried.push({ force, outcome: o });
        expect(next, `${start} -> ${good}, tried ${tried.map((x) => x.force)}`).toBeDefined();
        expect(tried.some((x) => x.force === next)).toBe(false);
        force = next!;
        expect(++n).toBeLessThan(25);
      }
    }
  });
  it('knows a blade in place of the pen and a pen in place of the blade', () => {
    const step = (kind: 'pen' | 'blade', tool: 1 | 2 = 1) => ({ kind, settings: { ...buildPlan(doc([obj('a', 'c', rectD(20, 20, 30, 30))])).steps[0].settings, tool } });
    const two = findPlotter('cameo4')!, one = findPlotter('portrait3')!;
    expect([one.holders, two.holders]).toEqual([1, 2]);
    const ask = (steps: ReturnType<typeof step>[], tools: string[], m = two) => wrongTool(steps, m, tools);
    expect(ask([step('pen')], ['autoblade', 'empty'])).toBe('pen');
    expect(ask([step('pen')], ['blade', 'empty'])).toBe('pen');
    for (const t of ['pen', 'empty', 'unknown', 'error']) expect(ask([step('pen')], [t, 'empty'])).toBe(null);
    expect(ask([step('pen')], [])).toBe(null);
    expect(ask([step('pen', 2)], ['autoblade', 'pen'])).toBe(null);
    expect(ask([step('pen', 2)], ['pen', 'kraft'])).toBe('pen');
    expect(ask([step('pen', 2)], ['autoblade'], one)).toBe('pen');
    expect(ask([step('blade')], ['pen', 'empty'])).toBe('blade');
    expect(ask([step('blade')], ['autoblade', 'pen'])).toBe(null);
    // Same holder: the pen comes first, the machine stops for the blade later.
    expect(ask([step('pen'), step('blade')], ['pen', 'empty'])).toBe(null);
    expect(ask([step('pen'), step('blade')], ['autoblade', 'empty'])).toBe('pen');
    expect(ask([step('pen', 2), step('blade')], ['pen', 'pen'])).toBe('blade');
  });
  it('warns about an empty holder and explains the ratchet blade', () => {
    const o = obj('a', 'c', rectD(20, 20, 30, 30)), ids = (tool: string | null) => preflight(doc([o]), [], tool).map((i) => i.id);
    expect(ids('empty')).toContain('holder-empty');
    expect(ids('ratchet')).toContain('ratchet');
    for (const tool of [null, 'autoblade']) expect(ids(tool)).not.toEqual(expect.arrayContaining(['holder-empty']));
  });
});

describe('nest', () => {
  const place = (part: Pt[][], p: { angle: number; dx: number; dy: number }): Contour[] => {
    const a = (p.angle * Math.PI) / 180;
    return part.map((r) => polyToContour(r.map(([x, y]) => [Math.cos(a) * x - Math.sin(a) * y + p.dx, Math.sin(a) * x + Math.cos(a) * y + p.dy] as Pt), true));
  };
  const check = (parts: Pt[][][], sheet: { w: number; h: number }, spacing: number, margin: number, angles: number[]) => {
    const res = nest(parts, sheet, spacing, margin, angles);
    const shapes = res.placed.map((p) => place(parts[p.index], p));
    for (const s of shapes) for (const c of s) for (const n of c.nodes) {
      expect(Math.min(n.x, n.y)).toBeGreaterThanOrEqual(margin - 0.02);
      expect(n.x).toBeLessThanOrEqual(sheet.w - margin + 0.02);
      expect(n.y).toBeLessThanOrEqual(sheet.h - margin + 0.02);
    }
    // Grown by almost half the spacing each, parts still must not touch.
    const grown = shapes.map((s) => offsetContours(s, spacing / 2 - 0.05));
    for (let i = 0; i < grown.length; i++) for (let j = i + 1; j < grown.length; j++) {
      expect(ringsArea(booleanRings('intersect', grown[i], [grown[j]])), `${i}/${j}`).toBeLessThan(0.01);
    }
    return res;
  };
  const tri: Pt[] = [[100, 100], [130, 100], [100, 140], [100, 100]];
  const L: Pt[] = [[-5, -5], [25, -5], [25, 5], [5, 5], [5, 25], [-5, 25], [-5, -5]];

  it('places mixed parts without overlap, respecting spacing and sheet', () => {
    const parts = [[tri], [L], [circlePts(12, 60, 50, -30)], [rectPts(0, 0, 40, 20)], [L], [tri]];
    const res = check(parts, { w: 150, h: 200 }, 3, 5, [0, 90, 180, 270]);
    expect(res.failed).toEqual([]);
    expect(res.placed.map((p) => p.index).sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('tells apart parts that only differ late in their outline', () => {
    const head = Array.from({ length: 45 }, (_, i) => [i * 0.2, 0] as Pt);
    // same point count, same first 45 points, same bounding box
    const part = (y: number): Pt[] => [...head, [20, 0], [20, y], [0, 40]];
    const res = check([[part(1)], [part(40)], [part(40)]], { w: 30, h: 140 }, 2, 2, [0, 180]);
    expect(res.failed).toEqual([]);
  });
  it('reserves space for straight strokes and reports empty masks without crashing', () => {
    const line: Pt[] = [[0, 0], [0, 20]];
    const res = nest([[line], [line], [[[0, 0], [0, 0], [0, 0]]]], { w: 100, h: 100 }, 2, 5, [0]);
    expect(res.failed).toEqual([2]);
    expect(res.placed).toHaveLength(2);
    expect(res.placed[1].dx - res.placed[0].dx).toBeGreaterThanOrEqual(2);
  });
  it('reports parts that do not fit', () => {
    const res = nest([[rectPts(0, 0, 300, 10)], [rectPts(0, 0, 10, 10)], []], { w: 100, h: 100 }, 2, 5, [0, 90]);
    expect(res.failed.sort()).toEqual([0, 2]);
    expect(res.placed.map((p) => p.index)).toEqual([1]);
  });
  it('nests 60 parts in under 3 s', () => {
    const parts = Array.from({ length: 60 }, (_, i) => [i % 3 === 0 ? tri : i % 3 === 1 ? L : circlePts(8 + (i % 5), 60)]);
    const t = performance.now();
    const res = nest(parts, { w: 304.8, h: 609.6 }, 2, 5, [0, 90, 180, 270]);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(res.failed).toEqual([]);
    check(parts, { w: 304.8, h: 609.6 }, 2, 5, [0, 90, 180, 270]);
  });
});
