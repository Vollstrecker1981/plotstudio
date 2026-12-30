import type { Contour, DesignObject, Doc, Matrix, Pt } from './types';
import { boxOfPts, flatten, mul, polyToContour, translate } from './geometry';
import { booleanOp, clipLinesInside } from './boolean';
import { objectContours } from './shapes';
import { MARK } from './region';
import { flat, newId } from './commands';

/** One sheet's share of a large design, in the coordinates of the enlarged design. `n` counts row by row. */
export interface Tile { n: number; x: number; y: number; w: number; h: number }
/** `gap`: this seam runs between the shapes and cuts none of them */
export interface Seam { at: number; gap: boolean }
export interface TilePlan { w: number; h: number; scale: number; origin: Pt; xs: Seam[]; ys: Seam[]; tiles: Tile[]; /** The tiles lie sideways on the sheet */ turned: boolean; edge: number }
export const MAX_TILES = 24;

/** What each vertical line at 1 mm distance would cut through: millimetres of material plus a bit for every single cut */
function crossings(parts: { rings: Pt[][]; open: Pt[][] }[], length: number, axis: 0 | 1): number[] {
  const n = Math.ceil(length) + 1, cost = new Array<number>(n).fill(0), other = axis ? 0 : 1;
  const hits = (lines: Pt[][], closed: boolean) => {
    const at = new Map<number, number[]>();
    for (const p of lines) for (let i = closed ? 0 : 1; i < p.length; i++) {
      const a = p[(i || p.length) - 1], b = p[i], lo = Math.min(a[axis], b[axis]), hi = Math.max(a[axis], b[axis]);
      for (let k = Math.max(0, Math.ceil(lo)); k < hi && k < n; k++) { const v = a[other] + ((b[other] - a[other]) * (k - a[axis])) / (b[axis] - a[axis]), l = at.get(k); if (l) l.push(v); else at.set(k, [v]); }
    }
    return at;
  };
  for (const { rings, open } of parts) {
    for (const [k, v] of hits(rings, true)) { v.sort((a, b) => a - b); for (let i = 0; i + 1 < v.length; i += 2) cost[k] += v[i + 1] - v[i] + 3; }
    for (const [k, v] of hits(open, false)) cost[k] += 3 * v.length;
  }
  return cost;
}
/** The fewest pieces of at most `max`, with seams where they do the least harm. Null if a piece cannot be that small. */
function seams(cost: number[], length: number, max: number, overlap: number): Seam[] | null {
  if (length <= max) return [];
  const n = cost.length - 1, pad = (p: number) => (p > 0 && p < n && cost[p] > 0 ? overlap / 2 : 0), len = (a: number, b: number) => Math.min(b, length) - a + pad(a) + pad(b);
  if (max <= overlap + 1) return null;
  // Whole millimetres; the last position stands for the far edge.
  for (let k = Math.ceil(length / max), ends = k + 40; k <= ends; k++) {
    let best = new Array<number>(n + 1).fill(Infinity);
    const from: Int32Array[] = [];
    best[0] = 0;
    for (let s = 1; s <= k; s++) {
      const next = new Array<number>(n + 1).fill(Infinity), back = new Int32Array(n + 1).fill(-1), ideal = (length * s) / k;
      for (let p = 1; p <= n; p++) {
        if (s === k && p < n) continue;
        for (let q = p - 1; q >= 0 && p - q <= max + 1; q--) if (best[q] < Infinity && len(q, p) <= max + 1e-6 && best[q] < next[p]) { next[p] = best[q]; back[p] = q; }
        next[p] += (p < n ? cost[p] : 0) + Math.abs(p - ideal) * 0.04;
      }
      best = next; from.push(back);
    }
    if (best[n] === Infinity) continue;
    const out: Seam[] = [];
    for (let s = k - 1, p = n; s > 0; s--) { p = from[s][p]; out.unshift({ at: p, gap: cost[p] === 0 }); }
    return out;
  }
  return null;
}

/** Whether a line enters the rectangle or a shape covers it. A bounding box alone would ask for empty sheets. */
function touches({ rings, open }: { rings: Pt[][]; open: Pt[][] }, x0: number, y0: number, x1: number, y1: number) {
  const enters = (a: Pt, b: Pt) => {
    let lo = 0, hi = 1;
    for (const [p, d, min, max] of [[a[0], b[0] - a[0], x0, x1], [a[1], b[1] - a[1], y0, y1]]) {
      if (Math.abs(d) < 1e-9) { if (p <= min || p >= max) return false; continue; }
      const s = (min - p) / d, e = (max - p) / d;
      lo = Math.max(lo, Math.min(s, e)); hi = Math.min(hi, Math.max(s, e));
    }
    return hi - lo > 1e-9;
  };
  if (rings.some((r) => r.some((p, i) => enters(r[(i || r.length) - 1], p))) || open.some((r) => r.some((p, i) => i > 0 && enters(r[i - 1], p)))) return true;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > cy !== r[j][1] > cy && cx < ((r[j][0] - r[i][0]) * (cy - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
  return inside;
}
export const shown = (doc: Doc) => { const l = new Set(doc.layers.filter((x) => x.visible && x.action !== 'print').map((x) => x.id)); return doc.objects.filter((o) => l.has(o.layerId) && o.type !== 'image' && o.contours.length); };
export const hasPrint = (doc: Doc) => { const l = new Set(doc.layers.filter((x) => x.visible && x.action === 'print').map((x) => x.id)); return doc.job.regmarks || doc.objects.some((o) => l.has(o.layerId)); };

/** How a design of the given width is spread over sheets. `limit`: what the machine reaches. Null if there is nothing to split or the sheet is far too small. */
export function planTiles(doc: Doc, width: number | undefined, overlap: number, limit: { w: number; h: number } = { w: Infinity, h: Infinity }): TilePlan | null {
  const objs = shown(doc), all = objs.map((o) => objectContours(o)), b = boxOfPts(all.flat().map((c) => flatten(c, 0.05)));
  if (!b || !(b.w > 0.1) || !(overlap >= 0)) return null;
  const scale = width ? width / b.w : 1, w = b.w * scale, h = b.h * scale, { job } = doc;
  // Room for a weeding box or for the crosses that line up several colours
  const edge = 3 + Math.max(job.weedBox ? job.weedMargin : 0, job.colorMarks ? MARK.gap + MARK.size : 0), W = Math.min(job.media.w, limit.w) - 2 * edge, H = Math.min(job.media.h, limit.h) - 2 * edge;
  const move = (c: Contour) => flatten(c, 0.1 / scale).map(([x, y]): Pt => [(x - b.x) * scale, (y - b.y) * scale]);
  const parts = all.map((cs) => ({ rings: cs.filter((c) => c.closed).map(move), open: cs.filter((c) => !c.closed).map(move) })), cx = crossings(parts, w, 0), cy = crossings(parts, h, 1);
  const boxes = parts.map((p) => boxOfPts([...p.rings, ...p.open]));
  const lay = (tw: number, th: number, turned: boolean): TilePlan | null => {
    if (tw < 20 || th < 20) return null;
    const xs = seams(cx, w, tw, overlap), ys = seams(cy, h, th, overlap);
    if (!xs || !ys) return null;
    const cuts = (s: Seam[], end: number) => { const p = [{ at: 0, gap: true }, ...s, { at: end, gap: true }]; return p.slice(1).map((q, i) => { const from = p[i].at - (p[i].gap ? 0 : overlap / 2), to = q.at + (q.gap ? 0 : overlap / 2); return [from, to - from] as const; }); };
    const tiles: Tile[] = [];
    for (const [y, tall] of cuts(ys, h)) for (const [x, wide] of cuts(xs, w)) {
      const hit = parts.some((p, i) => { const q = boxes[i]; return !!q && q.x < x + wide && q.x + q.w > x && q.y < y + tall && q.y + q.h > y && touches(p, x, y, x + wide, y + tall); });
      if (hit) tiles.push({ n: tiles.length + 1, x, y, w: wide, h: tall });
    }
    return { w, h, scale, origin: [b.x, b.y], xs, ys, tiles, turned, edge };
  };
  const a = lay(W, H, false), t = lay(H, W, true);
  return !a ? t : !t || t.tiles.length >= a.tiles.length ? a : t;
}

/** One project per sheet. Shapes that a seam runs through are cut there; everything else stays as it was, texts included. */
export function buildTiles(doc: Doc, plan: TilePlan): Doc[] {
  const { job } = doc, objs = shown(doc), grow: Matrix = [plan.scale, 0, 0, plan.scale, -plan.origin[0] * plan.scale, -plan.origin[1] * plan.scale];
  const ready = objs.map((o) => { const m = mul(grow, o.matrix), cs = objectContours({ ...o, matrix: m }); return { o: { ...o, matrix: m }, cs, b: boxOfPts(cs.map((c) => flatten(c, 0.05)))! }; });
  const sheets = plan.tiles.map((q): DesignObject[] => {
    const place: Matrix = plan.turned ? [0, 1, -1, 0, 0, 0] : [1, 0, 0, 1, 0, 0], frame: Contour = polyToContour([[q.x, q.y], [q.x + q.w, q.y], [q.x + q.w, q.y + q.h], [q.x, q.y + q.h]], true);
    const objects = ready.flatMap(({ o, cs, b }): DesignObject[] => {
      if (b.x >= q.x + q.w || b.x + b.w <= q.x || b.y >= q.y + q.h || b.y + b.h <= q.y) return [];
      if (b.x >= q.x - 0.01 && b.y >= q.y - 0.01 && b.x + b.w <= q.x + q.w + 0.01 && b.y + b.h <= q.y + q.h + 0.01) return [{ ...o, id: newId('o'), matrix: mul(place, o.matrix) }];
      // A stone lies on one sheet or on the other, never on both.
      if (o.stones) { const contours = cs.filter(({ nodes: [l, , r] }) => { const x = (l.x + r.x) / 2, y = (l.y + r.y) / 2; return x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h; }); return contours.length ? [{ id: newId('o'), type: 'path', name: o.name, layerId: o.layerId, groupId: o.groupId, matrix: place, contours }] : []; }
      const closed = cs.filter((c) => c.closed), open = cs.filter((c) => !c.closed), rect: [Pt, Pt] = [[q.x, q.y], [q.x + q.w, q.y + q.h]];
      const contours = [...(closed.length ? booleanOp('intersect', closed, [[frame]]) : []), ...(open.length ? clipLinesInside(open.map((c) => flatten(c, 0.02)), rect).map((p) => polyToContour(p, false)) : [])];
      return contours.length ? [{ id: newId('o'), type: 'path', name: o.name, layerId: o.layerId, groupId: o.groupId, matrix: place, contours, ...flat(o) }] : [];
    });
    // Into the corner where the material starts, so that little of it is wasted
    const b = boxOfPts(objects.flatMap((o) => objectContours(o).map((c) => flatten(c, 0.05))));
    if (!b) return [];
    const move = translate((job.mirror ? job.media.w - plan.edge - b.w : plan.edge) - b.x, plan.edge - b.y);
    return objects.map((o) => ({ ...o, matrix: mul(move, o.matrix) }));
  }).filter((l) => l.length);
  // From the roll only as much as this part needs
  const media = (l: DesignObject[]) => { if (job.mat !== 'none') return job.media; const b = boxOfPts(l.flatMap((o) => objectContours(o).map((c) => flatten(c, 0.05))))!; return { w: job.media.w, h: Math.min(job.media.h, Math.max(50, Math.ceil(b.y + b.h + plan.edge))) }; };
  return sheets.map((objects, i) => ({ ...doc, name: `${doc.name} ${i + 1}/${sheets.length}`, objects, job: { ...job, scrap: null, media: media(objects) } }));
}
