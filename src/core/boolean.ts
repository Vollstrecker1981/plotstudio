import C, { type Paths } from 'clipper-lib';
import type { Contour, Pt } from './types';
import { boxOfPts, fitContour, flatten, insideRings, polyArea } from './geometry';

const S = 10000; // 0.1 µm integer grid
const FINE = 0.004;

const toPaths = (l: Pt[][]): Paths => l.map((p) => p.map(([x, y]) => ({ X: Math.round(x * S), Y: Math.round(y * S) })));
const fromPaths = (l: Paths): Pt[][] => l.map((p) => p.map((q) => [q.X / S, q.Y / S] as Pt));
export const closedRings = (cs: Contour[], tol = FINE): Pt[][] => cs.filter((c) => c.closed && c.nodes.length > 1).map((c) => flatten(c, tol));
export const refit = (rings: Pt[][], minArea = 0.01): Contour[] =>
  rings.filter((r) => Math.abs(polyArea(r)) > minArea).map((r) => fitContour(r, true, 0.012));

/** SVG import uses even-odd or nonzero; objects in a document are always stored so that even-odd is right. */
function normalised(cs: Contour[], tol = FINE): Paths {
  return C.Clipper.SimplifyPolygons(toPaths(closedRings(cs, tol)), C.PolyFillType.pftEvenOdd);
}

export type BooleanOp = 'union' | 'subtract' | 'intersect' | 'xor';

/** The first operand is the subject; everything else is combined against it. */
export function booleanRings(op: BooleanOp, first: Contour[], rest: Contour[][]): Pt[][] {
  const type = { union: C.ClipType.ctUnion, subtract: C.ClipType.ctDifference, intersect: C.ClipType.ctIntersection, xor: C.ClipType.ctXor }[op];
  let acc = normalised(first);
  for (const r of rest) {
    const c = new C.Clipper(), out: Paths = [];
    c.AddPaths(acc, C.PolyType.ptSubject, true);
    c.AddPaths(normalised(r), C.PolyType.ptClip, true);
    c.Execute(type, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
    acc = out;
  }
  return fromPaths(acc);
}
export const booleanOp = (op: BooleanOp, first: Contour[], rest: Contour[][]) => refit(booleanRings(op, first, rest));

/** Nonzero union of raw outlines, used to weld script lettering. */
export function weldNonZero(cs: Contour[]): Contour[] {
  return refit(fromPaths(C.Clipper.SimplifyPolygons(toPaths(closedRings(cs)), C.PolyFillType.pftNonZero)), 1e-4);
}

/** Positive distances grow, negative ones shrink. */
export function offsetRings(cs: Contour[], d: number, join: 'round' | 'miter' = 'round'): Pt[][] {
  const o = new C.ClipperOffset(4, 0.01 * S), out: Paths = [];
  o.AddPaths(normalised(cs), join === 'round' ? C.JoinType.jtRound : C.JoinType.jtMiter, C.EndType.etClosedPolygon);
  const open = cs.filter((c) => !c.closed).map((c) => flatten(c, FINE));
  if (open.length && d > 0) o.AddPaths(toPaths(open), C.JoinType.jtRound, C.EndType.etOpenRound);
  o.Execute(out, d * S);
  return fromPaths(out);
}
export function offsetContours(cs: Contour[], d: number, join: 'round' | 'miter' = 'round', outerOnly = false): Contour[] {
  let r = offsetRings(cs, d, join);
  if (outerOnly) r = r.filter((p) => polyArea(p) > 0);
  return refit(r);
}

/** Separate pieces of an area (even-odd), each with its holes. Smaller jobs, and the pen finishes one before the next. */
export function pieces(rings: Pt[][]): Pt[][][] {
  const all = fromPaths(C.Clipper.SimplifyPolygons(toPaths(rings), C.PolyFillType.pftEvenOdd)).map((p) => ({ p, a: polyArea(p), b: boxOfPts([p])! }));
  const outer = all.filter((x) => x.a > 0).sort((x, y) => x.a - y.a).map((x) => ({ ...x, holes: [] as Pt[][] }));
  for (const h of all) if (h.a < 0) {
    const [x, y] = h.p[0];
    outer.find(({ p, a, b }) => a > -h.a && x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h && insideRings(h.p[0][0], h.p[0][1], [p]))?.holes.push(h.p);
  }
  return outer.map((x) => [x.p, ...x.holes]);
}
/** Rings further and further inside: the first at `first`, then every `step` until nothing is left. */
export function insetSteps(rings: Pt[][], first: number, step: number): Pt[][][] {
  const out: Pt[][][] = [];
  let now = C.Clipper.CleanPolygons(toPaths(rings), 0.02 * S);
  while (out.length < 5000) {
    const o = new C.ClipperOffset(4, 0.02 * S), next: Paths = [];
    o.AddPaths(now, C.JoinType.jtRound, C.EndType.etClosedPolygon);
    o.Execute(next, -(out.length ? step : first) * S);
    // Without cleaning, every step adds points to the arcs of the one before.
    now = C.Clipper.CleanPolygons(next, 0.02 * S).filter((p) => p.length > 2);
    if (!now.length) break;
    out.push(fromPaths(now).map((p) => [...p, p[0]]));
  }
  return out;
}

/** Rings after resolving overlaps, by the fill rule of the program that drew them. */
export const plainRings = (cs: Contour[], evenOdd: boolean) => fromPaths(C.Clipper.SimplifyPolygons(toPaths(closedRings(cs)), evenOdd ? C.PolyFillType.pftEvenOdd : C.PolyFillType.pftNonZero));
/** Common area of two sets of rings that are already free of overlaps. */
export function commonRings(a: Pt[][], b: Pt[][]): Pt[][] {
  const c = new C.Clipper(), out: Paths = [];
  c.AddPaths(toPaths(a), C.PolyType.ptSubject, true);
  c.AddPaths(toPaths(b), C.PolyType.ptClip, true);
  c.Execute(C.ClipType.ctIntersection, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return fromPaths(out);
}

/** Parts of open lines that lie outside the given closed areas, or inside them. */
export function clipLinesOutside(lines: Pt[][], areas: Pt[][], inside = false): Pt[][] {
  if (!lines.length) return [];
  const c = new C.Clipper(), tree = new C.PolyTree();
  c.AddPaths(toPaths(lines), C.PolyType.ptSubject, false);
  c.AddPaths(C.Clipper.SimplifyPolygons(toPaths(areas), C.PolyFillType.pftNonZero), C.PolyType.ptClip, true);
  c.Execute(inside ? C.ClipType.ctIntersection : C.ClipType.ctDifference, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return fromPaths(C.Clipper.OpenPathsFromPolyTree(tree));
}
/** Parts of open lines inside a rectangle */
export function clipLinesInside(lines: Pt[][], [[x0, y0], [x1, y1]]: [Pt, Pt]): Pt[][] {
  const c = new C.Clipper(), tree = new C.PolyTree();
  c.AddPaths(toPaths(lines), C.PolyType.ptSubject, false);
  c.AddPaths(toPaths([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]), C.PolyType.ptClip, true);
  c.Execute(C.ClipType.ctIntersection, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return fromPaths(C.Clipper.OpenPathsFromPolyTree(tree));
}
export const ringsArea = (r: Pt[][]) => Math.abs(r.reduce((s, p) => s + polyArea(p), 0));
/**
 * What thread laid to and fro covers: the lines made as wide as `w`, joined where less than `gap` is free between them.
 * Works through long threads in pieces, which is much faster than all at once.
 */
export function coverOfLines(lines: Pt[][], w: number, gap: number): Pt[][] {
  const grow = (p: Paths, d: number, end: number) => { const o = new C.ClipperOffset(2, 0.05 * S), out: Paths = []; o.AddPaths(p, C.JoinType.jtRound, end); o.Execute(out, d * S); return out; };
  const join = (a: Paths, b: Paths) => { const c = new C.Clipper(), out: Paths = []; c.AddPaths(a, C.PolyType.ptSubject, true); c.AddPaths(b, C.PolyType.ptSubject, true); c.Execute(C.ClipType.ctUnion, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero); return out; };
  let parts: Paths[] = [];
  for (const l of lines) for (let i = 0; i + 1 < l.length; i += 80) parts.push(grow(toPaths([l.slice(i, i + 81)]), (w + gap) / 2, C.EndType.etOpenRound));
  if (!parts.length) return [];
  while (parts.length > 1) parts = parts.flatMap((p, i) => (i % 2 ? [] : [parts[i + 1] ? join(p, parts[i + 1]) : p]));
  return fromPaths(grow(parts[0], -gap / 2, C.EndType.etClosedPolygon));
}
