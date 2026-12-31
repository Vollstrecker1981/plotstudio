import type { Contour, DesignObject, Doc, Matrix, Pt } from './types';
import { applyPt, boxOfPts, contoursToPath, flatten, insideRings, invert, matrixAngle, mul, polyLength, rotateAbout, simplify, transformContours } from './geometry';
import { clipLinesOutside, closedRings, commonRings, offsetRings, pieces, ringsArea } from './boolean';

export const STONE_LAYOUTS = ['rings', 'rows', 'center', 'edge'] as const;
/** A stone set by hand: its place in the object, its size, its hole, and its colour if that is not the one of the rest */
export type OwnStone = [x: number, y: number, size: string, hole: number, color?: string];
export interface Stones {
  /** Id of the size, e.g. ss10, or the diameter in mm for others, e.g. d3.2 */
  size: string;
  /** Diameter of the holes in mm, a little more than the stone */
  hole: number;
  /** Film that stays between two holes, in mm */
  gap: number;
  /** rings = filled along the outline, rows = filled in straight rows, center = one row in the middle, edge = one row on the outline. Lines that are not closed always carry one row. */
  layout: (typeof STONE_LAYOUTS)[number];
  /** Colour of the stones. Without one they have the colour of the layer. It never matters for the cut. */
  color?: string;
  /** Places left empty because a stone of another object is there. `settle` keeps this up to date. */
  skip?: number[];
  /** Set by hand instead of laid out. As soon as the outline changes, the stones are laid out again. */
  own?: OwnStone[];
}
/** The usual sizes. The holes are starting values from tables for template film; stones and film differ, so there is a sheet to try them. */
export const STONES = [
  { id: 'ss6', name: 'SS6', d: 2, hole: 2.5 }, { id: 'ss10', name: 'SS10', d: 2.8, hole: 3.4 }, { id: 'ss16', name: 'SS16', d: 4, hole: 4.4 },
  { id: 'ss20', name: 'SS20', d: 4.7, hole: 5.3 }, { id: 'ss30', name: 'SS30', d: 6.4, hole: 6.9 },
];
/** Film between two holes in mm. Narrower than `THIN_GAP` it may tear. */
export const MIN_GAP = 0.1, THIN_GAP = 0.2;
export const DEFAULT_STONES: Stones = { size: 'ss10', hole: 3.4, gap: 0.6, layout: 'rings' };
/** More would take minutes to lay out, and nobody sets them by hand. */
export const MAX_STONES = 20000;
const others = new Map<string, (typeof STONES)[number]>();
/** Any other size is known by its diameter. Its hole is as much wider as that of the usual ones. */
export const isStone = (id: unknown): id is string => typeof id === 'string' && (STONES.some((s) => s.id === id) || /^d\d{1,2}(\.\d)?$/.test(id));
export const otherSize = (d: number) => `d${Math.round(Math.max(1, Math.min(12, d)) * 10) / 10}`;
export function findStone(id: string) {
  const s = STONES.find((x) => x.id === id) ?? others.get(id);
  if (s || !isStone(id)) return s ?? STONES[1];
  const to = otherSize(Number(id.slice(1))), d = Number(to.slice(1)), made = { id: to, name: `${d} mm`, d, hole: Math.round(d * 10 + 5) / 10 };
  others.set(id, made);
  return made;
}
/** What stones are commonly sold in */
export const STONE_COLORS: { hex: string; de: string; en: string }[] = [
  { hex: '#e3edf2', de: 'Kristall', en: 'Crystal' }, { hex: '#c5cacc', de: 'Silber', en: 'Silver' }, { hex: '#c39a3b', de: 'Gold', en: 'Gold' }, { hex: '#111111', de: 'Schwarz', en: 'Black' },
  { hex: '#d4202f', de: 'Rot', en: 'Red' }, { hex: '#f48fb8', de: 'Rosa', en: 'Pink' }, { hex: '#e0287d', de: 'Pink', en: 'Magenta' }, { hex: '#7a4bb5', de: 'Lila', en: 'Purple' },
  { hex: '#1f62c4', de: 'Blau', en: 'Blue' }, { hex: '#6cbbea', de: 'Hellblau', en: 'Light blue' }, { hex: '#1ba7a6', de: 'Türkis', en: 'Turquoise' }, { hex: '#1f7a45', de: 'Grün', en: 'Green' },
  { hex: '#7bc043', de: 'Hellgrün', en: 'Light green' }, { hex: '#ffc629', de: 'Gelb', en: 'Yellow' }, { hex: '#f07a1c', de: 'Orange', en: 'Orange' },
];
const tone = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
const dyed = (q: [number, number, string, number], color?: string): OwnStone => (color ? [...q, color] : q);
/** The same stone with another hole */
export const withHole = (q: OwnStone, hole: number): OwnStone => { const r: OwnStone = [...q]; r[3] = hole; return r; };
const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
/** Another size brings its own hole, unless one is given. `holes` are those that the person has found out by trying. */
export function cleanStones(s: Partial<Stones>, holes: Record<string, number> = {}): Stones {
  const { id, hole } = findStone(s.size!), own = Array.isArray(s.own) && { own: s.own.filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).slice(0, MAX_STONES).map(([x, y, size, d, c]): OwnStone => { const k = findStone(size); return dyed([x, y, k.id, num(d, 1, 15, k.hole)], tone(c)); }) }, color = tone(s.color);
  return { size: id, hole: num(s.hole, 1, 15, num(holes[id], 1, 15, hole)), gap: num(s.gap, MIN_GAP, 50, DEFAULT_STONES.gap), layout: STONE_LAYOUTS.includes(s.layout!) ? s.layout! : 'rings', ...(color ? { color } : {}), ...own };
}

export const far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const CIRCLE = 0.5522847498;
export const circle = ([x, y]: Pt, r: number): Contour => {
  const k = r * CIRCLE;
  return { closed: true, nodes: [
    { x: x - r, y, hi: [x - r, y + k], ho: [x - r, y - k] }, { x, y: y - r, hi: [x - k, y - r], ho: [x + k, y - r] },
    { x: x + r, y, hi: [x + r, y - k], ho: [x + r, y + k] }, { x, y: y + r, hi: [x + k, y + r], ho: [x - k, y + r] },
  ] };
};

const made = new Map<string, Pt[]>();
export interface Stone { p: Pt; size: string; hole: number; /** Without one it has the colour of the layer. */ color?: string }
const known = new WeakMap<DesignObject, Stone[]>();
/** The stones on the sheet, without those that a neighbour leaves no room for */
export function stonesOf(o: DesignObject): Stone[] {
  let l = known.get(o);
  if (!l) { const s = new Set(o.stones?.skip); known.set(o, (l = allStones(o).filter((_, i) => !s.has(i)))); }
  return l;
}
/** Their centres */
export const stonePoints = (o: DesignObject): Pt[] => stonesOf(o).map((q) => q.p);
function allStones(o: DesignObject): Stone[] {
  if (!o.stones || o.type === 'image') return [];
  const { size, hole, color, own } = cleanStones(o.stones), dye = (c = color) => (c ? { color: c } : {});
  return own ? own.map(([x, y, size, hole, c]) => ({ p: applyPt(o.matrix, x, y), size, hole, ...dye(c) })) : allPoints(o).map((p) => ({ p, size, hole, ...dye() }));
}
/** Stretching an object sets them anew, so that the holes keep their size. */
function allPoints(o: DesignObject): Pt[] {
  // Turning takes the stones along instead of setting them anew. The place does not matter either.
  const s = cleanStones(o.stones!), [a, b, c, d, x, y] = o.matrix, deg = matrixAngle(o.matrix), back = mul(rotateAbout(-deg, 0, 0), [a, b, c, d, 0, 0]), key = `${JSON.stringify(s)} ${back.map((v) => v.toFixed(6)).join(' ')} ${contoursToPath(o.contours)}`;
  let l = made.get(key);
  if (l) made.delete(key); else l = layStones(transformContours(o.contours, back), s);
  made.set(key, l);
  if (made.size > 3000) made.delete(made.keys().next().value!);
  const m: Matrix = rotateAbout(deg, 0, 0);
  return l.map(([u, v]): Pt => [m[0] * u + m[2] * v + x, m[1] * u + m[3] * v + y]);
}
const drawn = new WeakMap<DesignObject, Contour[]>();
/** The holes of the template on the sheet */
export function stoneHoles(o: DesignObject): Contour[] {
  let l = drawn.get(o);
  if (!l) drawn.set(o, (l = stonesOf(o).map((q) => circle(q.p, q.hole / 2))));
  return l;
}

/** How much of the wanted film has to stay between two stones, and what still holds where a hole has grown a little */
const NEAR = 0.65, TIGHT = 0.5;
/** Where objects meet, the earlier one keeps its stones and the later one leaves out those that would not fit. Moved away, it has them all again. */
export function settle(doc: Doc): Doc {
  const shown = new Set(doc.layers.filter((l) => l.visible).map((l) => l.id)), l = doc.objects.filter((o) => o.stones && o.type !== 'image' && shown.has(o.layerId));
  if (!l.length) return doc;
  const wide = Math.max(...l.map((o) => { const s = cleanStones(o.stones!); return s.gap + (s.own ?? []).reduce((d, q) => Math.max(d, q[3]), s.own ? 1 : s.hole); })), cells = new Map<string, { p: Pt; r: number; gap: number; i: number }[]>(), out = new Map<string, number[]>();
  l.forEach((o, i) => {
    const s = cleanStones(o.stones!), all = allStones(o), kept: [string, { p: Pt; r: number; gap: number; i: number }][] = [];
    let skip: number[] = [];
    all.forEach(({ p, hole }, k) => {
      const r = hole / 2, x = Math.floor(p[0] / wide), y = Math.floor(p[1] / wide);
      for (let u = x - 1; u <= x + 1; u++) for (let v = y - 1; v <= y + 1; v++) if (cells.get(`${u} ${v}`)?.some((q) => (s.own || q.i !== i) && far(p, q.p) < r + q.r + (q.i === i ? TIGHT : NEAR) * Math.min(s.gap, q.gap) - 1e-3)) { skip.push(k); return; }
      const it = { p, r, gap: s.gap, i }, at = `${x} ${y}`;
      // Those set by hand can also get too close to each other, when their object is made smaller.
      if (s.own) { const c = cells.get(at); if (c) c.push(it); else cells.set(at, [it]); } else kept.push([at, it]);
    });
    // A few stones left of a whole line, say the inner one of a double frame, would only look like a mistake.
    if (!s.own && all.length > 5 && kept.length < 0.2 * all.length) skip = all.map((_, k) => k);
    else for (const [at, it] of kept) { const c = cells.get(at); if (c) c.push(it); else cells.set(at, [it]); }
    if (skip.join() !== (o.stones!.skip ?? []).join()) out.set(o.id, skip);
  });
  if (!out.size) return doc;
  return { ...doc, objects: doc.objects.map((o) => { const skip = out.get(o.id); if (!skip) return o; const { skip: _, ...stones } = o.stones!; return { ...o, stones: skip.length ? { ...stones, skip } : stones }; }) };
}
/** Stones by their colour, for everything that shows them */
export function stoneColors(o: DesignObject): { color?: string; stones: Stone[] }[] {
  const out = new Map<string | undefined, Stone[]>();
  for (const q of stonesOf(o)) { const l = out.get(q.color); if (l) l.push(q); else out.set(q.color, [q]); }
  return [...out].map(([color, stones]) => ({ color, stones }));
}
/** Either a colour of their own, or the layer that stands for it: people name it after the stones they have. */
export interface StoneCount { size: string; layerId?: string; color?: string; count: number }
/** How many stones of which size and colour a design needs */
export function countStones(doc: Doc): StoneCount[] {
  const kinds = new Map<string, Map<string, StoneCount>>();
  for (const l of doc.layers) if (l.visible) for (const o of doc.objects) if (o.stones && o.layerId === l.id) for (const { size, color } of stonesOf(o)) {
    const key = color ?? l.id, of = kinds.get(key) ?? new Map<string, StoneCount>(), c = of.get(size);
    if (c) c.count++; else of.set(size, { size, ...(color ? { color } : { layerId: l.id }), count: 1 });
    kinds.set(key, of);
  }
  return [...kinds.values()].flatMap((m) => [...m.values()].sort((a, b) => findStone(a.size).d - findStone(b.size).d));
}
/** Some get lost, and some fall into the wrong hole. */
export const withSpare = (n: number) => Math.ceil(Math.round(n * 1100) / 1000);

/** Stones on the sheet as the list that an object keeps */
export function ownStones(o: DesignObject, l: Stone[]): OwnStone[] {
  const m = invert(o.matrix), r = (v: number) => Math.round(v * 1e5) / 1e5;
  return l.map((q) => { const [x, y] = applyPt(m, q.p[0], q.p[1]); return dyed([r(x), r(y), q.size, q.hole], q.color === o.stones?.color ? undefined : q.color); });
}
/** What stands in the way of a stone: its neighbours in the object and in others */
export interface Post { p: Pt; hole: number; gap: number }
export function postsAround(doc: Doc, id: string): Post[] {
  const shown = new Set(doc.layers.filter((l) => l.visible).map((l) => l.id));
  return doc.objects.flatMap((o) => { if (!o.stones || o.id === id || !shown.has(o.layerId)) return []; const { gap } = cleanStones(o.stones); return stonesOf(o).map((q) => ({ p: q.p, hole: q.hole, gap })); });
}
const room = (hole: number, gap: number, q: Post) => (hole + q.hole) / 2 + NEAR * Math.min(gap, q.gap) + 1e-3;
/** The place next to `p` where a hole has room: right there, or touching what is in the way. Null if there is none within `reach`. */
export function freeSpot(p: Pt, hole: number, gap: number, posts: Post[], reach: number): Pt | null {
  const need = (q: Post) => room(hole, gap, q);
  if (!posts.some((q) => far(p, q.p) < need(q))) return p;
  const l = posts.map((q) => ({ p: q.p, r: need(q) })).filter((q) => far(p, q.p) < reach + 2 * q.r), spots: Pt[] = [];
  for (let i = 0; i < l.length; i++) {
    const a = l[i], d = far(p, a.p), u: Pt = d > 1e-6 ? [(p[0] - a.p[0]) / d, (p[1] - a.p[1]) / d] : [1, 0];
    spots.push([a.p[0] + u[0] * a.r, a.p[1] + u[1] * a.r]);
    for (let k = 0; k < i; k++) {
      const b = l[k], e = far(a.p, b.p);
      if (e > a.r + b.r || e < 1e-6) continue;
      const t = (e * e + a.r * a.r - b.r * b.r) / (2 * e), hh = a.r * a.r - t * t;
      if (hh < 0) continue;
      const h = Math.sqrt(hh), v: Pt = [(b.p[0] - a.p[0]) / e, (b.p[1] - a.p[1]) / e];
      for (const s of [h, -h]) spots.push([a.p[0] + v[0] * t - v[1] * s, a.p[1] + v[1] * t + v[0] * s]);
    }
  }
  spots.sort((a, b) => far(p, a) - far(p, b));
  return spots.find((s) => far(p, s) <= reach && !l.some((q) => far(s, q.p) < q.r - 1e-6)) ?? null;
}
/** The hole for a size in this project: the one it has here already, else the one that was found by trying */
export function holeFor(doc: Doc, size: string, holes?: Record<string, number>): number {
  for (const o of doc.objects) if (o.stones) { const q = o.stones.own ? o.stones.own.find((x) => x[2] === size)?.[3] : o.stones.size === size ? o.stones.hole : undefined; if (q) return q; }
  return cleanStones({ size }, holes).hole;
}
/** Moves the picked stones. They slide along what is in the way; null if one finds no place at all. */
export function moveStones(l: Stone[], picked: number[], dx: number, dy: number, gap: number, around: Post[]): Stone[] | null {
  const on = new Set(picked), posts = [...around, ...l.filter((_, i) => !on.has(i)).map((q) => ({ p: q.p, hole: q.hole, gap }))], out = [...l];
  // Without anything in the way they keep their distances, and thousands move at once.
  const next = picked.map((i): Pt => [l[i].p[0] + dx, l[i].p[1] + dy]);
  if (picked.every((i, k) => !posts.some((q) => far(next[k], q.p) < room(l[i].hole, gap, q)))) { picked.forEach((i, k) => { out[i] = { ...l[i], p: next[k] }; }); return out; }
  for (const i of picked) {
    const q = l[i], p = freeSpot([q.p[0] + dx, q.p[1] + dy], q.hole, gap, posts, q.hole * 3);
    if (!p) return null;
    out[i] = { ...q, p }; posts.push({ p, hole: q.hole, gap });
  }
  return out;
}
/** The picked stones stay, and those in their way go. */
function makeRoom(l: Stone[], picked: number[], gap: number): { stones: Stone[]; picked: number[] } {
  const on = new Set(picked), keep = new Set<number>();
  const free = (i: number, by: Iterable<number>) => { for (const k of by) if (far(l[i].p, l[k].p) < (l[i].hole + l[k].hole) / 2 + TIGHT * gap - 1e-3) return false; return true; };
  for (const i of picked) if (free(i, keep)) keep.add(i);
  const first = [...keep];
  l.forEach((_, i) => { if (!on.has(i) && free(i, first)) keep.add(i); });
  const order = l.map((_, i) => i).filter((i) => keep.has(i));
  return { stones: order.map((i) => l[i]), picked: order.flatMap((i, k) => (on.has(i) ? [k] : [])) };
}
/** Gives the picked stones another size. */
export const resizeStones = (l: Stone[], picked: number[], size: string, hole: number, gap: number) => { const on = new Set(picked); return makeRoom(l.map((q, i) => (on.has(i) ? { ...q, size, hole } : q)), picked, gap); };
/** Sets stones exactly where they are wanted. */
export const addStones = (l: Stone[], add: Stone[], gap: number) => makeRoom([...l, ...add], add.map((_, i) => l.length + i), gap).stones;

/** Keeps the stones apart. A place too close to an earlier one stays empty. */
class Board {
  readonly out: Pt[] = [];
  private cells = new Map<string, Pt[]>();
  constructor(private near: number) {}
  free(p: Pt) {
    const i = Math.floor(p[0] / this.near), j = Math.floor(p[1] / this.near);
    for (let u = i - 1; u <= i + 1; u++) for (let v = j - 1; v <= j + 1; v++) if (this.cells.get(`${u} ${v}`)?.some((q) => far(p, q) < this.near)) return false;
    return true;
  }
  put(p: Pt) {
    if (this.out.length >= MAX_STONES || !this.free(p)) return;
    const k = `${Math.floor(p[0] / this.near)} ${Math.floor(p[1] / this.near)}`, l = this.cells.get(k);
    if (l) l.push(p); else this.cells.set(k, [p]);
    this.out.push(p);
  }
}

export function layStones(cs: Contour[], s: Stones): Pt[] {
  const p = s.hole + s.gap, r = s.hole / 2, board = new Board(s.hole + NEAR * s.gap), put = (l: Pt[]) => { for (const q of l) board.put(q); };
  for (const area of pieces(closedRings(cs, 0.02))) {
    const ring = (l: Pt[][]) => { for (const x of l) put(spread(x, p, true)); };
    if (s.layout === 'edge') { ring(area); continue; }
    let mid: Pt[][] | undefined;
    const spine = () => (mid ??= middle(area, r));
    const row = (l: Pt[][]) => { for (const x of l) put(spread(x, p)); };
    if (s.layout === 'center') { row(spine()); continue; }
    const inner = offsetRings(asContours(area), -r);
    if (s.layout === 'rows') { const l = grid(inner, p); if (l.length) put(l); else row(spine()); continue; }
    for (let room = inner, first = true; first || room.length; first = false) {
      // Where two rows would not fit side by side, one runs in the middle.
      const less = pieces(offsetRings(asContours(room), -p / 2)).filter((l) => ringsArea(l) > 0.6 * p * p || ringsArea(l) > 0.1 * ringsArea(room)).flat(), wide = less.length ? commonRings(offsetRings(asContours(less), p * 0.71), room) : [];
      ring(wide);
      const lines = first ? spine() : clipLinesOutside(spine().filter((l) => l.length > 1), offsetRings(asContours(room), 0.05), true);
      row(wide.length ? [...clipLinesOutside(lines.filter((l) => l.length > 1), offsetRings(asContours(wide), p * 0.97))] : lines);
      if (board.out.length >= MAX_STONES) break;
      room = wide.length ? offsetRings(asContours(wide), -p) : [];
    }
    // Where the rings meet in the middle, there may still be room for a stone here and there.
    put(gaps(offsetRings(asContours(inner), -0.9 * p), p / 8).filter((q) => board.free(q)));
  }
  for (const c of cs) if (!c.closed) put(spread(flatten(c, 0.02), p));
  return board.out;
}
const asContours = (l: Pt[][]): Contour[] => l.map((r) => ({ closed: true, nodes: r.map(([x, y]) => ({ x, y })) }));

/** Evenly spaced places on a line. Corners and ends always get a stone. */
function spread(line: Pt[], p: number, ring = false): Pt[] {
  let l = line.filter((q, i) => !i || far(q, line[i - 1]) > 1e-4);
  const closed = ring || (l.length > 3 && far(l[0], l[l.length - 1]) < 1e-3);
  if (closed && l.length > 1 && far(l[0], l[l.length - 1]) < 1e-3) l = l.slice(0, -1);
  if (l.length < 2) return l;
  const n = l.length, bend = (i: number) => {
    const a = l[(i + n - 1) % n], b = l[i], c = l[(i + 1) % n], ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
  };
  const corners = l.map((_, i) => i).filter((i) => (closed || (i > 0 && i < n - 1)) && bend(i) > 0.7);
  if (!closed) corners.unshift(0), corners.push(n - 1);
  else if (!corners.length) return along([...l, l[0]], p, true);
  const out = corners.map((i) => l[i]);
  for (let k = 0; k < corners.length - (closed ? 0 : 1); k++) {
    const a = corners[k], b = corners[(k + 1) % corners.length], part = b > a ? l.slice(a, b + 1) : [...l.slice(a), ...l.slice(0, b + 1)];
    out.push(...along(part, p, false).slice(1, -1));
  }
  return out;
}
/** As many places as fit with at least `p` from one to the next, as the crow flies */
function along(l: Pt[], p: number, closed: boolean): Pt[] {
  const total = polyLength(l), b = boxOfPts([l])!, mid: Pt = [b.x + b.w / 2, b.y + b.h / 2];
  for (let n = Math.floor(total / p + 0.03); n > (closed ? 1 : 0); n--) {
    const out: Pt[] = [l[0]];
    let done = 0;
    for (let i = 1; i < l.length; i++) {
      const [ax, ay] = l[i - 1], [bx, by] = l[i], d = Math.hypot(bx - ax, by - ay);
      while (out.length < n && done + d >= (out.length * total) / n) { const f = (((out.length * total) / n - done) / d); out.push([ax + (bx - ax) * f, ay + (by - ay) * f]); }
      done += d;
    }
    if (!closed) out.push(l[l.length - 1]);
    if (out.every((q, i) => (!i && !closed) || far(q, out[(i + out.length - 1) % out.length]) > p * 0.96)) return out;
  }
  if (closed) return [mid];
  return [l[0], l[l.length - 1]];
}

/** Every place on a fine grid within closed rings */
function gaps(rings: Pt[][], step: number): Pt[] {
  const b = boxOfPts(rings), out: Pt[] = [];
  if (b && (b.w * b.h) / step / step < 4e6) for (let y = b.y + step / 2; y < b.y + b.h; y += step) for (const [from, to] of spans(rings, y)) for (let x = Math.ceil(from / step) * step; x <= to; x += step) out.push([x, y]);
  return out;
}
/** Where a level line runs inside closed rings (even-odd) */
function spans(rings: Pt[][], y: number): Pt[] {
  const cuts: number[] = [];
  for (const r of rings) for (let i = 0, k = r.length - 1; i < r.length; k = i++) if (r[i][1] > y !== r[k][1] > y) cuts.push(((r[k][0] - r[i][0]) * (y - r[i][1])) / (r[k][1] - r[i][1]) + r[i][0]);
  cuts.sort((a, b) => a - b);
  return Array.from({ length: cuts.length >> 1 }, (_, i): Pt => [cuts[2 * i], cuts[2 * i + 1]]);
}

/** Offset rows. Of several positions the one with most stones wins, an even one if there is little between them. */
function grid(rings: Pt[][], p: number): Pt[] {
  const b = boxOfPts(rings);
  if (!b) return [];
  const h = (p * Math.sqrt(3)) / 2, cx = b.x + b.w / 2, cy = b.y + b.h / 2, eps = 1e-3;
  const lay = (dx: number, dy: number) => {
    const out: Pt[] = [], from = Math.ceil((b.y - cy - dy) / h - eps), to = Math.floor((b.y + b.h - cy - dy) / h + eps);
    for (let j = from; j <= to && out.length < MAX_STONES; j++) {
      const y = Math.max(b.y + eps, Math.min(b.y + b.h - eps, cy + dy + j * h)), x0 = cx + dx + (j & 1 ? p / 2 : 0);
      for (const [a, z] of spans(rings, y)) for (let k = Math.ceil((a - x0) / p - eps); k <= (z - x0) / p + eps; k++) out.push([x0 + k * p, y]);
    }
    return out;
  };
  let best: Pt[] = [], score = 0;
  for (const v of [0, 0.5, 0.25, -0.25]) for (let u = 0; u < 4; u++) {
    const l = lay((u * p) / 4, v * h), n = l.length * (u % 2 || v % 0.5 ? 1 : 1.04);
    if (n > score) { best = l; score = n; }
  }
  return best;
}

interface Edge { a: number; b: number; pts: Pt[] }
/**
 * The line in the middle of an area, for one row of stones in a stroke of any width. The area is thinned on a fine grid until one line of
 * cells is left; the short twigs that lead into its corners go, and every end stops as far from the outline as the stroke is half wide.
 */
export function middle(area: Pt[][], r: number): Pt[][] {
  const b = boxOfPts(area)!, u = Math.max(r / 8, Math.max(b.w, b.h) / 700), W = Math.ceil(b.w / u) + 4, H = Math.ceil(b.h / u) + 4, on = new Uint8Array(W * H);
  const at = (i: number): Pt => [b.x + ((i % W) - 1.5) * u, b.y + (Math.floor(i / W) - 1.5) * u];
  for (let j = 2; j < H - 2; j++) {
    for (const [a, z] of spans(area, b.y + (j - 1.5) * u)) for (let k = Math.ceil((a - b.x) / u + 1.5); k <= (z - b.x) / u + 1.5; k++) on[j * W + k] = 1;
  }
  const centre = (): Pt[][] => [[[b.x + b.w / 2, b.y + b.h / 2]]];
  thin(on, W);

  // Cells with one neighbour are ends, those with three or more belong to a junction.
  const N = [1, W, -1, -W], D: [number, number, number][] = [[W + 1, W, 1], [W - 1, W, -1], [-W + 1, -W, 1], [-W - 1, -W, -1]];
  const next = (i: number) => [...N.filter((d) => on[i + d]).map((d) => i + d), ...D.filter(([d, p, q]) => on[i + d] && !on[i + p] && !on[i + q]).map(([d]) => i + d)];
  const cells: number[] = [];
  on.forEach((v, i) => { if (v) cells.push(i); });
  if (!cells.length) return centre();
  const links = new Map(cells.map((i) => [i, next(i)])), node = new Map<number, number>(), places: Pt[] = [];
  for (const i of cells) if (links.get(i)!.length !== 2 && !node.has(i)) {
    const n = places.length, group = [i];
    node.set(i, n);
    if (links.get(i)!.length > 2) for (let k = 0; k < group.length; k++) for (const j of links.get(group[k])!) if (links.get(j)!.length > 2 && !node.has(j)) { node.set(j, n); group.push(j); }
    places.push(group.map(at).reduce((s, q): Pt => [s[0] + q[0] / group.length, s[1] + q[1] / group.length], [0, 0]));
  }
  let edges: Edge[] = [];
  const seen = new Set<number>(), walk = (from: number, i: number): Edge | null => {
    const pts: Pt[] = [places[node.get(from) ?? -1] ?? at(from)];
    for (let last = from; ;) {
      if (node.has(i)) { const b = node.get(i)!; return { a: node.get(from)!, b, pts: [...pts, places[b]] }; }
      if (seen.has(i)) return null;
      seen.add(i); pts.push(at(i));
      const [p, q] = links.get(i)!, to = p === last ? q : p;
      last = i; i = to;
    }
  };
  const direct = new Set<string>();
  for (const [i, n] of node) for (const j of links.get(i)!) {
    if (node.has(j)) { const m = node.get(j)!, k = `${Math.min(n, m)} ${Math.max(n, m)}`; if (n === m || direct.has(k)) continue; direct.add(k); }
    const e = walk(i, j);
    if (e) edges.push(e);
  }
  const loops: Pt[][] = [];
  for (const i of cells) if (!node.has(i) && !seen.has(i)) {
    const loop: Pt[] = [];
    for (let k: number | undefined = i; k !== undefined; k = links.get(k)!.find((j) => !seen.has(j))) { seen.add(k); loop.push(at(k)); }
    loops.push(smooth([...loop, loop[0]], true, u));
  }

  const degree = () => { const d = new Uint32Array(places.length); for (const e of edges) { d[e.a]++; d[e.b]++; } return d; };
  let deg = degree();
  const was = deg;
  edges = edges.filter((e) => { const [end, root] = was[e.a] === 1 ? [e.a, e.b] : [e.b, e.a]; if (was[end] !== 1 || was[root] < 3) return true;
    // On the way into a corner the outline comes closer all the time. A real stroke, even a short one like the bar of a t, is still wide where it leaves the other one.
    const long = polyLength(e.pts), half = toOutline(places[root], area);
    if (long > 1.5 * half) return true;
    const pts = e.a === root ? e.pts : e.pts.slice().reverse(), tip = pts[pts.length - 1], [x, y] = places[root], d = far(tip, [x, y]);
    if (d < 1e-6) return false;
    const ux = (tip[0] - x) / d, uy = (tip[1] - y) / d;
    let reach = d;
    while (reach < 3 * half && insideRings(x + ux * reach, y + uy * reach, area)) reach += half / 20;
    return reach > 1.45 * half && toOutline([x + ux * half, y + uy * half], area) > 0.52 * half;
  });
  deg = degree();
  const alone = places.filter((_, n) => !deg[n]);
  for (let n = 0; n < places.length; n++) if (deg[n] === 2) {
    const [e, f] = edges.filter((x) => x.a === n || x.b === n);
    if (!f) continue; // a loop that starts and ends here
    const p = e.b === n ? e : { a: e.b, b: e.a, pts: e.pts.slice().reverse() }, q = f.a === n ? f : { a: f.b, b: f.a, pts: f.pts.slice().reverse() };
    edges = [...edges.filter((x) => x !== e && x !== f), { a: p.a, b: q.b, pts: [...p.pts, ...q.pts.slice(1)] }];
  }
  const lines = edges.map((e) => {
    if (e.a === e.b) return smooth(e.pts, true, u);
    let l = smooth(e.pts, false, u);
    if (deg[e.b] === 1) l = finish(l, area, r);
    if (deg[e.a] === 1) l = finish(l.reverse(), area, r).reverse();
    return l;
  }).filter((l) => l.length);
  // Long strokes first: they keep an even row, and what is left goes to the short ones.
  lines.sort((p, q) => polyLength(q) - polyLength(p));
  const all = [...loops, ...lines, ...(edges.length || loops.length ? [] : alone.slice(0, 1).map((q) => [q]))];
  return all.length ? all : centre();
}

/** Thinning after Zhang and Suen, looking only at the rim, then a pass that takes the steps out of slanted lines */
function thin(on: Uint8Array, W: number) {
  const R = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1], mark = new Int32Array(on.length);
  let rim: number[] = [], round = 0;
  const free = (i: number) => !on[i - 1] || !on[i + 1] || !on[i - W] || !on[i + W];
  on.forEach((v, i) => { if (v && free(i)) rim.push(i); });
  for (let idle = 0, step = 0; idle < 2 && rim.length; step ^= 1) {
    const gone: number[] = [];
    for (const i of rim) {
      let n = 0, turns = 0;
      for (let k = 0; k < 8; k++) { const v = on[i + R[k]]; n += v; if (!v && on[i + R[(k + 1) % 8]]) turns++; }
      if (n < 2 || n > 6 || turns !== 1) continue;
      const [up, rt, dn, lf] = [on[i - W], on[i + 1], on[i + W], on[i - 1]];
      if (step ? !(up && rt && lf) && !(up && dn && lf) : !(up && rt && dn) && !(rt && dn && lf)) gone.push(i);
    }
    idle = gone.length ? 0 : idle + 1;
    for (const i of gone) on[i] = 0;
    round++;
    const keep = rim.filter((i) => on[i]);
    for (const i of keep) mark[i] = round;
    for (const i of gone) for (const d of R) { const j = i + d; if (on[j] && mark[j] !== round) { mark[j] = round; keep.push(j); } }
    rim = keep;
  }
  on.forEach((v, i) => {
    if (!v) return;
    let n = 0, turns = 0;
    // Groups of neighbours, where cells that touch at a corner count as joined
    for (let k = 0; k < 8; k++) n += on[i + R[k]];
    for (let k = 0; k < 8; k += 2) if (!on[i + R[k]] && (on[i + R[k + 1]] || on[i + R[(k + 2) % 8]])) turns++;
    if (n > 1 && turns === 1) on[i] = 0;
  });
}
function smooth(l: Pt[], closed: boolean, u: number): Pt[] {
  let p = closed ? l.slice(0, -1) : l;
  const n = p.length;
  for (let k = 0; k < 12; k++) p = p.map((q, i) => { if (!closed && (!i || i === n - 1)) return q; const a = p[(i + n - 1) % n], b = p[(i + 1) % n]; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4]; });
  return simplify(closed ? [...p, p[0]] : p, u * 0.3);
}
function toOutline([x, y]: Pt, area: Pt[][]): number {
  let d = Infinity;
  for (const l of area) for (let i = 0, k = l.length - 1; i < l.length; k = i++) {
    const [ax, ay] = l[k], dx = l[i][0] - ax, dy = l[i][1] - ay, f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(ax + dx * f - x, ay + dy * f - y));
  }
  return d;
}
/** Shortens a line by a length from its end. */
function cut(l: Pt[], by: number): Pt[] {
  const p = l.slice();
  while (p.length > 1) {
    const a = p[p.length - 2], z = p[p.length - 1], d = far(a, z);
    if (d > by) { p[p.length - 1] = [z[0] + ((a[0] - z[0]) * by) / d, z[1] + ((a[1] - z[1]) * by) / d]; break; }
    by -= d; p.pop();
  }
  return p;
}
/** Thinning leaves the last point anywhere between the middle and the outline. */
function finish(l: Pt[], area: Pt[][], r: number): Pt[] {
  const long = polyLength(l);
  if (long < 1e-6) return l;
  const half = toOutline(cut(l, long / 2).at(-1)!, area), back = cut(l, Math.min(long * 0.6, half)), q = back[back.length - 1], w = Math.min(half, Math.max(toOutline(q, area), 0.55 * Math.min(half, r)));
  const early = cut(l, Math.min(long * 0.9, half * 2)), e = early[early.length - 1], d = far(e, q);
  if (d < 1e-6) return l;
  const ux = (q[0] - e[0]) / d, uy = (q[1] - e[1]) / d, step = w / 20;
  let t = 0;
  while (t < 4 * half && insideRings(q[0] + ux * t, q[1] + uy * t, area)) t += step;
  return t > w ? [...back, [q[0] + ux * (t - w), q[1] + uy * (t - w)]] : cut(back, w - t);
}
