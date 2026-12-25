import type { DesignObject, PenFill, Pt } from './types';
import { boxOfPts, contoursToPath, matrixAngle, polyLength } from './geometry';
import { closedRings, insetSteps, pieces } from './boolean';
import { objectContours } from './shapes';

/** Close enough for a pen of 0.5 to 1 mm to leave no white, wide enough not to soak the paper */
export const DEFAULT_FILL: PenFill = { kind: 'lines', gap: 0.8, angle: 45, outline: true };
export const FILL_KINDS = ['lines', 'cross', 'rings'] as const;
const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
/** Files and assistants may hold anything; a distance of zero would never end. */
export const cleanFill = (f: Partial<PenFill>): PenFill => ({
  kind: FILL_KINDS.includes(f.kind!) ? f.kind! : DEFAULT_FILL.kind, gap: num(f.gap, 0.2, 50, DEFAULT_FILL.gap), angle: num(f.angle, -360, 360, DEFAULT_FILL.angle), outline: f.outline !== false,
});

/** Direction of the lines on the sheet. It turns and flips with the object, but stretching does not bend it. */
export const sheetAngle = (o: DesignObject, angle: number) => { const m = o.matrix; return matrixAngle(m) + (m[0] * m[3] - m[1] * m[2] < 0 ? -angle : angle); };

/** The strokes that fill the closed outlines of an object, on the sheet and in the order in which the pen draws them. */
export function fillPaths(o: DesignObject): Pt[][] {
  if (!o.fill || o.type === 'image') return [];
  // Every change sends the whole document anew, so what counts is the content. The place does not matter for the lines.
  const [a, b, c, d, x, y] = o.matrix, key = `${JSON.stringify(cleanFill(o.fill))} ${[a, b, c, d].join(' ')} ${contoursToPath(o.contours)}`;
  let l = made.get(key);
  if (l) made.delete(key); else l = make({ ...o, matrix: [a, b, c, d, 0, 0] });
  made.set(key, l);
  if (made.size > 200) made.delete(made.keys().next().value!);
  return l.map((p) => p.map(([u, v]): Pt => [u + x, v + y]));
}
const made = new Map<string, Pt[][]>();
function make(o: DesignObject): Pt[][] {
  const f = cleanFill(o.fill!), rings = closedRings(objectContours(o), 0.02), a = sheetAngle(o, f.angle);
  if (!rings.length) return [];
  if (f.kind === 'rings') return nearest(pieces(rings).map((p) => ringPaths(insetSteps(p, f.outline ? f.gap : f.gap / 2, f.gap), f.gap)));
  // Without an outline to run along, the turns of wide lines would show.
  const join = f.outline || f.gap <= 1.2 ? 3 * f.gap : 0;
  return (f.kind === 'cross' ? [a, a + 90] : [a]).flatMap((x) => hatch(rings, f.gap, x, join));
}

interface Cross { k: number; u: number; /** place on the ring: edge number and part of it */ at: number; ring: number; i: number; mate?: Cross; done?: boolean }

/**
 * Parallel lines through closed rings (even-odd). The pen turns at the end of a line and comes back on the next one;
 * on the way it follows the outline itself, so it never leaves the shape. `join` is the longest such turn.
 */
export function hatch(rings: Pt[][], gap: number, angle: number, join = 3 * gap): Pt[][] {
  const t = (angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const turned = rings.map((r) => r.map(([x, y]): Pt => [x * c + y * s, y * c - x * s])), b = boxOfPts(turned);
  if (!b || !(gap > 0)) return [];
  // The same margin on both sides, and at least one line in narrow shapes
  const n = Math.max(1, Math.floor(b.h / gap)), v0 = b.y + (b.h - (n - 1) * gap) / 2;
  const lines: Cross[][] = Array.from({ length: n }, () => []), onRing: Cross[][] = [];
  turned.forEach((r, ring) => {
    const list: Cross[] = [];
    for (let e = 1; e < r.length; e++) {
      const [ax, ay] = r[e - 1], [bx, by] = r[e];
      if (ay === by) continue;
      const lo = Math.max(0, Math.ceil((Math.min(ay, by) - v0) / gap)), hi = Math.min(n - 1, Math.ceil((Math.max(ay, by) - v0) / gap) - 1);
      for (let j = 0; j <= hi - lo; j++) {
        const k = by > ay ? lo + j : hi - j, f = Math.max(0, Math.min(1, (v0 + k * gap - ay) / (by - ay)));
        const x: Cross = { k, u: ax + (bx - ax) * f, at: e - 1 + f, ring, i: list.length };
        list.push(x); lines[k].push(x);
      }
    }
    onRing.push(list);
  });
  for (const l of lines) { l.sort((p, q) => p.u - q.u); for (let i = 1; i < l.length; i += 2) { l[i].mate = l[i - 1]; l[i - 1].mate = l[i]; } }

  /** Along the ring from p to its next crossing q, without both ends; null if that is too far */
  const along = (p: Cross, q: Cross): Pt[] | null => {
    const r = turned[p.ring], m = r.length - 1, out: Pt[] = [];
    let e = Math.floor(p.at) + 1, len = 0, last: Pt = [p.u, v0 + p.k * gap];
    const to = q.at > p.at ? q.at : q.at + m;
    for (; e < to; e++) { const v = r[e % m]; len += Math.hypot(v[0] - last[0], v[1] - last[1]); if (len > join) return null; out.push(v); last = v; }
    return len + Math.hypot(q.u - last[0], v0 + q.k * gap - last[1]) > join ? null : out;
  };
  const chains: Pt[][] = [];
  for (const line of lines) for (const first of line) {
    if (first.done || !first.mate) continue;
    const pts: Pt[] = [];
    let from: Cross | undefined = first, way = 1;
    while (from) {
      const end: Cross = from.mate!;
      from.done = end.done = true;
      pts.push([from.u, v0 + from.k * gap], [end.u, v0 + end.k * gap]);
      from = undefined;
      if (!join) break;
      const l = onRing[end.ring], next = l[(end.i + 1) % l.length], prev = l[(end.i + l.length - 1) % l.length];
      const turns = ([[next, true], [prev, false]] as [Cross, boolean][]).filter(([x]) => !x.done && x.mate && Math.abs(x.k - end.k) === 1).sort(([p], [q]) => (q.k - p.k) * way);
      for (const [x, ahead] of turns) {
        const mid = ahead ? along(end, x) : along(x, end)?.reverse();
        if (!mid) continue;
        pts.push(...mid); way = x.k - end.k; from = x;
        break;
      }
    }
    if (polyLength(pts) > 0.1) chains.push(pts);
  }
  return tour(chains).map((p) => p.map(([u, v]): Pt => [u * c - v * s, u * s + v * c]));
}

/** The strokes of one area stay together; the nearest area comes next. */
export function nearest(areas: Pt[][][]): Pt[][] {
  const left = areas.filter((f) => f.length), out: Pt[][] = [];
  let at: Pt = [0, 0];
  const far = (f: Pt[][]) => Math.hypot(f[0][0][0] - at[0], f[0][0][1] - at[1]);
  while (left.length) {
    const [f] = left.splice(left.reduce((m, x, i) => (far(x) < far(left[m]) ? i : m), 0), 1);
    out.push(...f); at = f.at(-1)!.at(-1)!;
  }
  return out;
}

/** Nearest stroke next, from whichever end is closer. Beyond a few thousand strokes the order from top to bottom has to do. */
export function tour(chains: Pt[][]): Pt[][] {
  if (chains.length < 3 || chains.length > 4000) return chains;
  const left = chains.slice(1), out = [chains[0]];
  while (left.length) {
    const [x, y] = out[out.length - 1].at(-1)!;
    let best = Infinity, bi = 0, back = false;
    for (let i = 0; i < left.length; i++) {
      const p = left[i], a = p[0], z = p[p.length - 1], da = (a[0] - x) ** 2 + (a[1] - y) ** 2, dz = (z[0] - x) ** 2 + (z[1] - y) ** 2;
      if (da < best) { best = da; bi = i; back = false; }
      if (dz < best) { best = dz; bi = i; back = true; }
    }
    const p = left[bi];
    left[bi] = left[left.length - 1]; left.pop();
    out.push(back ? p.slice().reverse() : p);
  }
  return out;
}

/** Rings from the outside in. The pen stays down while the next ring is just one step away. */
function ringPaths(steps: Pt[][][], gap: number): Pt[][] {
  const left = steps.map((l) => l.slice()), out: Pt[][] = [];
  const near = (r: Pt[], [x, y]: Pt) => {
    let d = Infinity, e = 1, p: Pt = r[0];
    for (let i = 1; i < r.length; i++) {
      const [ax, ay] = r[i - 1], dx = r[i][0] - ax, dy = r[i][1] - ay, f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), q: Pt = [ax + dx * f, ay + dy * f], l = Math.hypot(q[0] - x, q[1] - y);
      if (l < d) { d = l; e = i; p = q; }
    }
    return { d, ring: [p, ...r.slice(e, -1), ...r.slice(0, e), p] };
  };
  for (let i = 0; i < left.length; i++) while (left[i].length) {
    const pts = left[i].pop()!.slice();
    for (let j = i + 1; j < left.length; j++) {
      const all = left[j].map((r) => near(r, pts[pts.length - 1])), best = all.reduce((m, x, k) => (x.d < (all[m]?.d ?? Infinity) ? k : m), -1);
      if (best < 0 || all[best].d > 1.6 * gap) break;
      pts.push(...all[best].ring); left[j].splice(best, 1);
    }
    out.push(pts);
  }
  return tour(out);
}
