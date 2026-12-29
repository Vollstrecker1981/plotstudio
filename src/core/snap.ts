import type { Box, Contour, DesignObject, Doc, PathNode, Pt } from './types';
import { objectContours } from './shapes';

/** Where a point lands: on a node of a path, or somewhere on its line */
export interface Snap { p: Pt; on: 'node' | 'line' }

const lines = new WeakMap<DesignObject, Contour[]>(), hulls = new WeakMap<Contour, Box>();
/** Lines of an object where they lie. An object is replaced whenever it changes, so they are worked out once. */
const linesOf = (o: DesignObject) => { let c = lines.get(o); if (!c) lines.set(o, (c = objectContours(o))); return c; };
/** Box around nodes and handles. The curve never leaves it. */
function hull(c: Contour): Box {
  let b = hulls.get(c);
  if (!b) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of c.nodes) for (const q of [[n.x, n.y] as Pt, n.hi, n.ho]) if (q) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    hulls.set(c, (b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }));
  }
  return b;
}

/** Everything visible that a point can catch on. Locked layers count too: they often hold the template. */
export function snapLines(doc: Doc, without?: string): Contour[] {
  const seen = new Set(doc.layers.filter((l) => l.visible).map((l) => l.id));
  return doc.objects.filter((o) => o.id !== without && o.type !== 'image' && seen.has(o.layerId)).flatMap(linesOf);
}

/**
 * What is left of a path to catch on while one of its nodes is dragged. The two lines at the node move along with it,
 * and neighbours closer than `near` to where it started would hold it back at every small correction.
 */
export function othersOf(c: Contour, ni: number, from: Pt, near: number): Contour[] {
  const close = (n: PathNode) => Math.hypot(n.x - from[0], n.y - from[1]) < near;
  /** `a` and `b`: this end touches the dragged node */
  const cut = (l: PathNode[], a: boolean, b: boolean): Contour => {
    let i = 0, j = l.length;
    if (a) while (i < j && close(l[i])) i++;
    if (b) while (j > i && close(l[j - 1])) j--;
    return { closed: false, nodes: l.slice(i, j) };
  };
  const after = c.nodes.slice(ni + 1), before = c.nodes.slice(0, ni);
  return (c.closed ? [cut([...after, ...before], true, true)] : [cut(before, false, true), cut(after, true, false)]).filter((x) => x.nodes.length > 0);
}

/** The nearest node within `reach`, else the nearest place on a line. Nodes go first: whoever is that close to a corner means the corner. */
export function snapPoint(p: Pt, paths: Contour[], reach: number): Snap | null {
  const [x, y] = p, near = paths.filter((c) => { const b = hull(c); return x >= b.x - reach && x <= b.x + b.w + reach && y >= b.y - reach && y <= b.y + b.h + reach; });
  let best = reach, hit: Pt | null = null;
  for (const c of near) for (const n of c.nodes) { const d = Math.hypot(n.x - x, n.y - y); if (d < best) { best = d; hit = [n.x, n.y]; } }
  if (hit) return { p: hit, on: 'node' };
  for (const c of near) for (let i = 0, n = c.nodes.length; i < (c.closed ? n : n - 1); i++) {
    const q = nearest(c.nodes[i], c.nodes[(i + 1) % n], p, best), d = q ? Math.hypot(q[0] - x, q[1] - y) : Infinity;
    if (d < best) { best = d; hit = q; }
  }
  return hit && { p: hit, on: 'line' };
}

/** Nearest place to p between two nodes, or null if it cannot be closer than `reach` */
function nearest(a: PathNode, b: PathNode, p: Pt, reach: number): Pt | null {
  const c1 = a.ho ?? [a.x, a.y], c2 = b.hi ?? [b.x, b.y];
  for (const [v, l] of [[p[0], [a.x, c1[0], c2[0], b.x]], [p[1], [a.y, c1[1], c2[1], b.y]]] as const) if (v < Math.min(...l) - reach || v > Math.max(...l) + reach) return null;
  if (!a.ho && !b.hi) {
    const dx = b.x - a.x, dy = b.y - a.y, u = Math.max(0, Math.min(1, ((p[0] - a.x) * dx + (p[1] - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return [a.x + dx * u, a.y + dy * u];
  }
  const at = (u: number): Pt => { const v = 1 - u, q = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u]; return [q[0] * a.x + q[1] * c1[0] + q[2] * c2[0] + q[3] * b.x, q[0] * a.y + q[1] * c1[1] + q[2] * c2[1] + q[3] * b.y]; };
  const far = (u: number) => { const q = at(u); return (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; };
  // Coarse steps find the right stretch of the curve, halving it finds the spot.
  const N = 24; let m = 0;
  for (let i = 1; i <= N; i++) if (far(i / N) < far(m / N)) m = i;
  let lo = Math.max(0, (m - 1) / N), hi = Math.min(1, (m + 1) / N);
  for (let i = 0; i < 40; i++) { const l = lo + (hi - lo) / 3, r = hi - (hi - lo) / 3; if (far(l) < far(r)) hi = r; else lo = l; }
  return at((lo + hi) / 2);
}
