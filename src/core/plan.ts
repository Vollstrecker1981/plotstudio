import type { Box, CutSettings, Doc, JobSetup, Layer, Pt } from './types';
import { secondsBetween, secondsPerMm } from './progress';
import { boxOfPts, flatten, insideRings, polyArea, polyLength, polyToContour } from './geometry';
import { booleanRings, clipLinesOutside, closedRings, offsetRings } from './boolean';
import { objectContours } from './shapes';
import { fillPaths, nearest } from './hatch';
import { markPaths, regionInDesign, shapeInDesign, within } from './region';
import { holderOf, type Plotter } from './machines';
import { findMaterial, PEN_SETTINGS, type Material } from './materials';

/** True distance between the registration marks */
/** How far the person's printer is off the true size (1 = exact), and the sheet that this was measured on. */
export interface Printer { x: number; y: number; sheet: { w: number; h: number } }
const upright = (s: { w: number; h: number }) => s.w <= s.h;
/** The scale of a printed sheet. It belongs to the paper, so it turns with it. */
export const printScale = (job: JobSetup, p?: Printer | null) => (!job.regmarks || !p ? null : upright(job.media) === upright(p.sheet) ? { x: p.x, y: p.y } : { x: p.y, y: p.x });
/** Printers shrink by a fixed margin, so another paper size means another scale. */
export const measuredOn = (s: { w: number; h: number }, p: Printer) => Math.abs(Math.min(s.w, s.h) - Math.min(p.sheet.w, p.sheet.h)) < 1 && Math.abs(Math.max(s.w, s.h) - Math.max(p.sheet.w, p.sheet.h)) < 1;
export const regSize = (job: JobSetup) => ({ w: job.media.w - 2 * job.regInset, h: job.media.h - 2 * job.regInset });
export const REG = { arm: 20, line: 0.5, square: 5 } as const;

/** Whether something is printed on the other side of the sheet */
export const hasBack = (doc: Doc) => doc.layers.some((l) => l.side === 'back' && l.visible && l.action === 'print' && doc.objects.some((o) => o.layerId === l.id));
/** One uninterrupted run of the machine with constant settings. */
export interface Step {
  layerId: string;
  name: string;
  color: string;
  kind: 'blade' | 'pen';
  settings: CutSettings;
  paths: Pt[][];
  /** Leading paths that shade the interior, before the outlines. */
  fillCount?: number;
}
export interface Plan {
  steps: Step[];
  mat: JobSetup['mat'];
  regmarks: { inset: number; w: number; h: number } | null;
  stats: { shapes: number; cutLength: number; travel: number; seconds: number };
  bounds: Box | null;
}

export const BLADES = ['ratchet', 'autoblade', 'deepcut', 'kraft', 'rotary', 'blade'];
/**
 * What is missing where the cutter reports the opposite: a blade that would draw, or a pen that would cut.
 * An empty or unknown holder does not count, some pen holders are not recognised. A tool that is changed during the job comes later.
 */
export function wrongTool(steps: Pick<Step, 'kind' | 'settings'>[], machine: Plotter, tools: string[]): Step['kind'] | null {
  const pen = steps.find((s) => s.kind === 'pen'), knife = steps.find((s) => s.kind === 'blade'), at = (s: Pick<Step, 'settings'>) => holderOf(s.settings, machine);
  if (pen && BLADES.includes(tools[at(pen) - 1])) return 'pen';
  return knife && !(pen && at(pen) === at(knife)) && tools[at(knife) - 1] === 'pen' ? 'blade' : null;
}

export function layerSettings(doc: Doc, layer: Layer, custom: Material[] = []): CutSettings {
  if (layer.action === 'pen') return { ...PEN_SETTINGS, ...layer.settings };
  return { ...findMaterial(doc.job.materialId, custom).settings, ...doc.job.overrides, ...layer.settings };
}

/** Drawn, not cut: a pen layer, or any cut layer while the whole job is set to the pen */
export const isPen = (doc: Doc, layer: Layer, custom: Material[] = []) => layer.action === 'pen' || (layer.action === 'cut' && layerSettings(doc, layer, custom).bladeOffset === 0);

export type Work = 'cut' | 'pen' | 'both';
/** What a run does, from whether each of its layers draws */
export const workOf = (pens: boolean[]): Work => (!pens.some(Boolean) ? 'cut' : pens.every(Boolean) ? 'pen' : 'both');

const ORDER = { pen: 0, perforate: 1, cut: 2, print: 9 } as const;

export function buildPlan(doc: Doc, custom: Material[] = [], printer?: Printer | null): Plan {
  const { job } = doc;
  const mx = (p: Pt[]): Pt[] => (job.mirror ? p.map(([x, y]) => [job.media.w - x, y] as Pt) : p);
  const steps: Step[] = [];
  const layers = doc.layers.filter((l) => l.visible && l.action !== 'print').sort((a, b) => ORDER[a.action] - ORDER[b.action]);
  const cutRings: Pt[][] = [];
  let marks = markPaths(doc);
  for (const layer of layers) {
    const settings = layerSettings(doc, layer, custom), pen = isPen(doc, layer, custom), fills: Pt[][][] = [];
    let lines: Pt[][] = [];
    for (const o of doc.objects) {
      if (o.layerId !== layer.id || o.type === 'image') continue;
      const cs = objectContours(o);
      const fill = pen ? fillPaths(o) : [];
      fills.push(fill);
      for (const c of cs) { if (fill.length && c.closed && o.fill!.outline === false) continue; const p = flatten(c); if (pen ? p.length > 1 : polyLength(p) > 0.05) lines.push(p); }
      if (layer.action === 'cut') cutRings.push(...closedRings(cs, 0.05));
    }
    if (!lines.length && !fills.some((f) => f.length)) continue;
    // Colours cut in one go share the material and need the crosses only once.
    if (layer.action === 'cut' && marks.length) { lines.push(...marks); cutRings.push(...marks); marks = []; }
    const kind = layer.action === 'pen' || settings.bladeOffset === 0 ? 'pen' : 'blade';
    const fillLines = pen ? nearest(fills).map(mx) : [];
    lines = orderPaths(lines.map(mx));
    if (pen) lines = lines.map(penDot);
    if (layer.action === 'perforate') lines = lines.flatMap((p) => dash(p, job.perforation.cut, job.perforation.gap));
    // Colouring in comes first, then the outline tidies up the ends of its lines.
    else lines = [...fillLines, ...lines].map((p) => repeat(p, settings.passes, kind === 'blade' ? settings.overcut : 0));
    steps.push({ layerId: layer.id, name: layer.name, color: layer.color, kind, settings, paths: lines, fillCount: fillLines.length });
  }
  const weed = weedPaths(job, cutRings);
  const lastCut = [...steps].reverse().find((s) => s.kind === 'blade');
  // Weeding cuts come last: they release the tension in the sheet.
  if (weed.length && lastCut) lastCut.paths.push(...weed.map(mx).map((p) => repeat(p, lastCut.settings.passes, lastCut.settings.overcut)));

  const size = regSize(job), scale = printScale(job, printer), regmarks = job.regmarks ? { inset: job.regInset, w: size.w * (scale?.x ?? 1), h: size.h * (scale?.y ?? 1) } : null;
  if (scale) {
    // The printer scaled the sheet, so the cut is scaled the same way, seen from the first mark.
    const i = job.regInset;
    for (const s of steps) s.paths = s.paths.map((p) => p.map(([x, y]) => [i + (x - i) * scale.x, i + (y - i) * scale.y] as Pt));
  }
  return { steps, mat: job.mat, regmarks, stats: planStats(steps), bounds: boxOfPts(steps.flatMap((s) => s.paths)) };
}

export function weedPaths(job: JobSetup, rings: Pt[][]): Pt[][] {
  const b = boxOfPts(rings);
  if (!b || (!job.weedBox && !job.weedLines)) return [];
  const r = regionInDesign(job), shape = shapeInDesign(job), d = job.weedMargin;
  if (shape && !within({ x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d }, r)) {
    // On an odd piece the frame follows the edge of the material; helper cuts would be left hanging, so there are none.
    const frame: Pt[] = [[b.x - d, b.y - d], [b.x + b.w + d, b.y - d], [b.x + b.w + d, b.y + b.h + d], [b.x - d, b.y + b.h + d]];
    return job.weedBox ? booleanRings('intersect', [polyToContour(frame, true)], [shape.map((p) => polyToContour(p, true))]).map((p) => [...p, p[0]]) : [];
  }
  const x0 = Math.max(r.x, b.x - job.weedMargin), y0 = Math.max(r.y, b.y - job.weedMargin);
  const x1 = Math.min(r.x + r.w, b.x + b.w + job.weedMargin), y1 = Math.min(r.y + r.h, b.y + b.h + job.weedMargin);
  const out: Pt[][] = [];
  if (job.weedLines > 0) {
    const n = Math.floor((y1 - y0) / job.weedLines), lines: Pt[][] = [];
    for (let i = 1; i <= n; i++) {
      const y = y0 + i * job.weedLines;
      if (y < y1 - 1) lines.push([[x0, y], [x1, y]]);
    }
    // Keep half a millimetre away from the design so that weeding cuts never nick it.
    // Each ring grows on its own: offsetting them together would let stacked shapes cancel out (even-odd).
    const keepOut = rings.flatMap((r) => offsetRings([{ closed: true, nodes: r.slice(0, -1).map(([x, y]) => ({ x, y })) }], 0.5)).filter((r) => polyArea(r) > 0);
    out.push(...clipLinesOutside(lines, keepOut).filter((l) => polyLength(l) > 1));
  }
  if (job.weedBox) out.push([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
  return out;
}

const isClosed = (p: Pt[]) => p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-3;

/** The dot of an i or a full stop is so short that the pen hardly touches the paper: it gets a visible size and is drawn to and fro. */
function penDot(p: Pt[]): Pt[] {
  const long = polyLength(p);
  if (long >= 0.8) return p;
  let q = p;
  if (long < 0.2) { const b = boxOfPts([p])!, x = b.x + b.w / 2, y = b.y + b.h / 2; q = [[x - 0.1, y], [x + 0.1, y]]; }
  const out = q.slice(), closed = isClosed(q);
  for (let i = 1, one = polyLength(q); i * one < 0.8; i++) out.push(...(closed || i % 2 === 0 ? q : q.slice().reverse()).slice(1));
  return out;
}
/** Runs a path several times without lifting and overshoots the start so that the shape separates cleanly. */
function repeat(p: Pt[], passes: number, overcut: number): Pt[] {
  const closed = isClosed(p), out = p.slice();
  for (let i = 1; i < passes; i++) out.push(...(closed ? p : i % 2 ? p.slice().reverse() : p).slice(1));
  if (closed && overcut > 0) {
    let left = overcut;
    for (let i = 1; i < p.length && left > 1e-6; i++) {
      const [ax, ay] = p[i - 1], [bx, by] = p[i], l = Math.hypot(bx - ax, by - ay);
      if (l <= left) { out.push([bx, by]); left -= l; } else { out.push([ax + ((bx - ax) * left) / l, ay + ((by - ay) * left) / l]); left = 0; }
    }
  }
  return out;
}

/** Pattern: length of a cut, length of a gap, and so on in turns */
export function dash(p: Pt[], ...pattern: number[]): Pt[][] {
  const total = (gap: number) => pattern.reduce((s, v, i) => (i % 2 === gap ? s + v : s), 0);
  if (pattern.length % 2 || pattern.some((v) => !(v >= 0)) || !(total(0) > 0) || !(total(1) > 0)) return [p];
  const out: Pt[][] = [];
  let cur: Pt[] = [p[0]], pen = true, k = 0, left = pattern[0];
  for (let i = 1; i < p.length; i++) {
    let [ax, ay] = p[i - 1];
    const [bx, by] = p[i];
    let l = Math.hypot(bx - ax, by - ay);
    while (l > left) {
      const t = left / l;
      ax += (bx - ax) * t; ay += (by - ay) * t; l -= left;
      if (pen) { cur.push([ax, ay]); out.push(cur); cur = []; } else cur = [[ax, ay]];
      pen = !pen; k = (k + 1) % pattern.length; left = pattern[k];
    }
    left -= l;
    if (pen) cur.push([bx, by]);
  }
  if (pen && cur.length > 1) out.push(cur);
  return out;
}

/**
 * Holes first, then the shape around them, so nothing shifts once it has come loose.
 * Between shapes: nearest neighbour, with paper feed counted as more expensive than carriage travel.
 */
export function orderPaths(paths: Pt[][]): Pt[][] {
  const n = paths.length;
  if (n < 2) return paths;
  const box = paths.map((p) => boxOfPts([p])!), closed = paths.map(isClosed), area = box.map((b) => b.w * b.h);
  const parent = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i === j || !closed[j] || area[j] <= area[i]) continue;
    const a = box[i], b = box[j];
    if (a.x < b.x || a.y < b.y || a.x + a.w > b.x + b.w || a.y + a.h > b.y + b.h) continue;
    if ((parent[i] < 0 || area[j] < area[parent[i]]) && insideRings(paths[i][0][0], paths[i][0][1], [paths[j]])) parent[i] = j;
  }
  const kids: number[][] = Array.from({ length: n }, () => []), roots: number[] = [];
  for (let i = 0; i < n; i++) (parent[i] < 0 ? roots : kids[parent[i]]).push(i);
  const out: Pt[][] = [];
  let x = 0, y = 0;
  const cost = (p: Pt) => Math.hypot(p[0] - x, (p[1] - y) * 1.5);
  const nearest = (p: Pt[]) => { let k = 0; for (let i = 1; i < p.length - 1; i++) if (cost(p[i]) < cost(p[k])) k = i; return k; };
  const visit = (set: number[]) => {
    const left = set.slice();
    while (left.length) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < left.length; i++) {
        const b = box[left[i]];
        const d = cost([Math.max(b.x, Math.min(x, b.x + b.w)), Math.max(b.y, Math.min(y, b.y + b.h))]);
        if (d < bd) { bd = d; bi = i; }
      }
      const id = left.splice(bi, 1)[0];
      visit(kids[id]);
      let p = paths[id];
      if (closed[id]) { const k = nearest(p); if (k) p = [...p.slice(k, -1), ...p.slice(0, k + 1)]; }
      else if (cost(p[p.length - 1]) < cost(p[0])) p = p.slice().reverse();
      out.push(p);
      [x, y] = p[p.length - 1];
    }
  };
  visit(roots);
  return out;
}

export function planStats(steps: Step[]): Plan['stats'] {
  let cut = 0, travel = 0, seconds = 0, shapes = 0, x = 0, y = 0;
  for (const s of steps) {
    for (const p of s.paths) {
      const t = Math.hypot(p[0][0] - x, p[0][1] - y), l = polyLength(p);
      travel += t; cut += l; shapes++;
      seconds += secondsBetween(t) + l * secondsPerMm(s.settings.speed, l);
      [x, y] = p[p.length - 1];
    }
  }
  return { shapes, cutLength: cut, travel, seconds: steps.length ? seconds + 6 : 0 };
}

/** A square with a triangle inside: enough to judge depth, corners and weeding. */
function testFigure(x: number, y: number, size = 10): Pt[][] {
  const s = size, i = size * 0.25;
  return [
    [[x + s / 2, y + i], [x + s - i, y + s - i], [x + i, y + s - i], [x + s / 2, y + i]],
    [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]],
  ];
}
export interface TestCell { row: number; col: number; force: number; speed: number; x: number; y: number; size: number }
export type TestKind = 'test' | 'matrix' | 'fine' | 'position';
/** Moves the whole cut. Registration marks carry their own position, so plans that use them stay as they are. */
export function shiftPlan(plan: Plan, d: { x: number; y: number }): Plan {
  if (plan.regmarks || (!d.x && !d.y)) return plan;
  return { ...plan, steps: plan.steps.map((s) => ({ ...s, paths: s.paths.map((p) => p.map(([x, y]) => [x + d.x, y + d.y] as Pt)) })), bounds: plan.bounds && { ...plan.bounds, x: plan.bounds.x + d.x, y: plan.bounds.y + d.y } };
}
/** One figure, a coarse force × speed grid, single steps of force around the current value, or a cross for measuring the position. */
export function buildTestPlan(doc: Doc, custom: Material[], kind: TestKind, at: Pt = [10, 10], maxSpeed = 30): { plan: Plan; cells: TestCell[] } {
  const layer = doc.layers.find((l) => l.action === 'cut') ?? doc.layers[0];
  const base = layerSettings(doc, layer, custom), cells: TestCell[] = [];
  const clamp = (v: number, hi: number) => Math.max(1, Math.min(hi, Math.round(v)));
  if (kind === 'test' || kind === 'position') cells.push({ row: 0, col: 0, force: base.force, speed: base.speed, x: at[0], y: at[1], size: 10 });
  else if (kind === 'fine') {
    const from = Math.max(1, Math.min(28, base.force - 2));
    for (let i = 0; i < 6; i++) cells.push({ row: Math.floor(i / 3), col: i % 3, force: from + i, speed: base.speed, x: at[0] + (i % 3) * 14, y: at[1] + Math.floor(i / 3) * 14, size: 10 });
  } else {
    const df = Math.max(2, Math.round(base.force * 0.25)), sp = [...new Set([clamp(base.speed * 0.6, maxSpeed), Math.min(base.speed, maxSpeed), clamp(base.speed * 1.6, maxSpeed)])];
    const fo = [...new Set([-1, 0, 1, 2].map((k) => clamp(base.force + k * df, 33)))];
    sp.forEach((speed, row) => fo.forEach((force, col) => cells.push({ row, col, force, speed, x: at[0] + col * 14, y: at[1] + row * 14, size: 10 })));
  }
  const steps: Step[] = cells.map((c) => {
    const settings = { ...base, force: c.force, speed: c.speed };
    return { layerId: layer.id, name: `Test ${c.force}/${c.speed}`, color: layer.color, kind: 'blade', settings, paths: (kind === 'position' ? [[[c.x + 5, c.y], [c.x + 5, c.y + 10]], [[c.x, c.y + 5], [c.x + 10, c.y + 5]]] as Pt[][] : testFigure(c.x, c.y)).map((p) => repeat(p, settings.passes, settings.overcut)) };
  });
  return { cells, plan: { steps, mat: doc.job.mat, regmarks: null, stats: planStats(steps), bounds: boxOfPts(steps.flatMap((s) => s.paths)) } };
}
