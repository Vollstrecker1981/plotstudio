import C, { type Paths } from 'clipper-lib';
import type { Contour, Pt } from './types';
import { fitContour, flatten, polyArea } from './geometry';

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
