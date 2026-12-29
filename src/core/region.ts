import type { Box, Doc, JobSetup, Layer, Pt } from './types';
import { boxOfPts, flatten, insideRings, mul, polyToContour, rotateAbout, scaleAbout, translate } from './geometry';
import { offsetRings } from './boolean';
import { objectContours } from './shapes';
import { MATS } from './machines';
import type { Command } from './commands';
import { knockOut } from './knockout';

/** A sheet may stick out of the mat at the right and at the end, but there it has nothing under it to be cut on. */
const onMat = ({ mat, media, regmarks }: JobSetup): Box => { const s = mat === 'none' || regmarks ? media : MATS[mat]; return { x: 0, y: 0, w: Math.min(media.w, s.w), h: Math.min(media.h, s.h) }; };
/** Where material lies, seen as the machine sees the mat: the scrap if one is set, else the sheet as far as it is on the mat. */
export const region = (job: JobSetup): Box => (job.scrap && !job.regmarks ? job.scrap : onMat(job));
/** The same area in the coordinates of the design, which is only mirrored when it is cut. */
export function regionInDesign(job: JobSetup): Box {
  const r = region(job);
  return job.mirror ? { ...r, x: job.media.w - r.x - r.w } : r;
}
/** The full outline of the scrap where it is known, in the coordinates of the design. */
export function shapeInDesign(job: JobSetup): Pt[][] | null {
  const s = job.scrap && !job.regmarks ? job.scrap.shape : null;
  return s ? job.mirror ? s.map((r) => r.map(([x, y]) => [job.media.w - x, y] as Pt)) : s : null;
}
/** Whether lines stay on a piece of any shape the whole way, not only at their ends. */
export function onShape(lines: Pt[][], shape: Pt[][]): boolean {
  // Lines along the very edge count as inside.
  const rings = offsetRings(shape.map((p) => polyToContour(p, true)), 0.05);
  return lines.every((l) => l.every(([x, y], i) => {
    const [a, b] = i ? l[i - 1] : [x, y], n = Math.max(1, Math.ceil(Math.hypot(x - a, y - b)));
    for (let k = 1; k <= n; k++) if (!insideRings(a + ((x - a) * k) / n, b + ((y - b) * k) / n, rings)) return false;
    return true;
  }));
}
export const within = (b: Box, r: Box, e = 0.01) => b.x >= r.x - e && b.y >= r.y - e && b.x + b.w <= r.x + r.w + e && b.y + b.h <= r.y + r.h + e;

const hasLines = (doc: Doc, l: Layer) => doc.objects.some((o) => o.layerId === l.id && o.type !== 'image' && o.contours.length > 0);
/** Layers that the machine works on, one run each when the job is cut colour by colour. */
export const runLayers = (doc: Doc) => doc.layers.filter((l) => l.visible && l.action !== 'print' && hasLines(doc, l));
/**
 * The document reduced to one colour and, if given, to single objects. Everything that has to stay in register
 * still looks at all layers; single objects are repairs and get no crosses.
 */
export const forRun = (doc: Doc, only?: string | null, ids?: string[] | null): Doc => { const cut = knockOut(doc); return oneColour(ids ? { ...cut, objects: cut.objects.filter((o) => ids.includes(o.id)), job: { ...cut.job, colorMarks: false } } : cut, only); };
const oneColour = (doc: Doc, only?: string | null): Doc => (only ? { ...doc, layers: doc.layers.map((l) => (l.id === only || l.action === 'print' ? l : { ...l, visible: false })) } : doc);

/** Box around everything the machine could cut or draw, hidden layers included. */
function contentBox(doc: Doc, cutOnly: boolean): Box | null {
  const ids = new Set(doc.layers.filter((l) => l.action !== 'print' && (!cutOnly || l.action !== 'pen')).map((l) => l.id));
  return boxOfPts(doc.objects.filter((o) => ids.has(o.layerId) && o.type !== 'image').flatMap((o) => objectContours(o).map((c) => flatten(c, 0.02))));
}

export const MARK = { size: 8, arm: 2.4, gap: 4 } as const;
function cross(cx: number, cy: number): Pt[] {
  const s = MARK.size / 2, a = MARK.arm / 2;
  return ([[-a, -s], [a, -s], [a, -a], [s, -a], [s, a], [a, a], [a, s], [-a, s], [-a, a], [-s, a], [-s, -a], [-a, -a], [-a, -s]] as Pt[]).map(([x, y]) => [cx + x, cy + y]);
}
/**
 * Two crosses outside the design at diagonal corners. They depend on the outline of all colours together and on
 * nothing else, so every colour gets them in the same place relative to the design, however the sheet changes.
 * A quarter turn of the design turns the crosses with it.
 */
export function markPaths(doc: Doc): Pt[][] {
  const b = doc.job.colorMarks && !doc.job.regmarks ? contentBox(doc, true) : null;
  if (!b) return [];
  const s = MARK.size / 2, d = MARK.gap + s, x1 = b.x + b.w, y1 = b.y + b.h;
  return b.w >= b.h ? [cross(b.x + s, b.y - d), cross(x1 - s, y1 + d)] : [cross(x1 + d, b.y + s), cross(b.x - d, y1 - s)];
}

/** Even-odd fill on a 1 mm grid, row by row. */
function fill(rings: Pt[][], x0: number, y0: number, W: number, H: number, put: (x: number, y: number) => void) {
  const rows: number[][] = Array.from({ length: H }, () => []);
  for (const p of rings) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[i], [bx, by] = p[j], lo = Math.min(ay, by) - y0, hi = Math.max(ay, by) - y0;
    for (let y = Math.max(0, Math.ceil(lo)); y < hi && y < H; y++) rows[y].push(ax + ((bx - ax) * (y + y0 - ay)) / (by - ay) - x0);
  }
  rows.forEach((r, y) => { r.sort((a, b) => a - b); for (let i = 0; i + 1 < r.length; i += 2) for (let x = Math.max(0, Math.ceil(r[i])); x < r[i + 1] && x < W; x++) put(x, y); });
}
/** Turn and move that put the lines onto a piece of any shape, nearest to its top edge. Holes may end up in gaps of the design. */
function fitShape(lines: Pt[][], solid: Pt[][], shape: Pt[][], angles: number[]) {
  const s = boxOfPts(shape)!, W = Math.ceil(s.w) + 1, H = Math.ceil(s.h) + 1, raw = new Uint8Array(W * H), free = new Uint8Array(W * H), c = boxOfPts(lines)!, cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  fill(shape, s.x, s.y, W, H, (x, y) => { raw[y * W + x] = 1; });
  // One cell of distance to the edge makes up for the coarse grid.
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; free[i] = raw[i] & raw[i - 1] & raw[i + 1] & raw[i - W] & raw[i + W] & raw[i - W - 1] & raw[i - W + 1] & raw[i + W - 1] & raw[i + W + 1]; }
  for (const angle of angles) {
    const m = rotateAbout(angle, cx, cy), turned = (l: Pt[][]) => l.map((p) => p.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as Pt)), ls = turned(lines), b = boxOfPts(ls)!, bw = Math.ceil(b.w) + 1, bh = Math.ceil(b.h) + 1;
    if (bw > W || bh > H) continue;
    const cells = new Set<number>(), put = (x: number, y: number) => cells.add(Math.round(y - b.y) * 4096 + Math.round(x - b.x));
    for (const l of ls) l.forEach(([x, y], i) => { const [px, py] = i ? l[i - 1] : [x, y], n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) * 2)); for (let k = 0; k <= n; k++) put(px + ((x - px) * k) / n, py + ((y - py) * k) / n); });
    fill(turned(solid), b.x, b.y, bw, bh, (x, y) => cells.add(y * 4096 + x));
    // The outermost cells first: they are the ones that stick out.
    const order = [...cells].map((v) => ({ x: v % 4096, y: Math.floor(v / 4096) })).sort((p, q) => Math.hypot(q.x - bw / 2, q.y - bh / 2) - Math.hypot(p.x - bw / 2, p.y - bh / 2)).map((p) => p.y * W + p.x);
    for (let y = 0; y + bh <= H; y++) for (let x = 0; x + bw <= W; x++) {
      const at = y * W + x;
      if (!order.every((o) => free[at + o])) continue;
      const move = mul(translate(s.x + x - b.x, s.y + y - b.y), m), done = lines.map((p) => p.map(([u, v]) => [move[0] * u + move[2] * v + move[4], move[1] * u + move[3] * v + move[5]] as Pt));
      if (onShape(done, shape)) return move;
    }
  }
  return null;
}

export interface Placing { need: { w: number; h: number }; commands: Command[] | null }
/** Makes a design that is too large just small enough for the material. */
export function shrinkOntoMaterial(doc: Doc, need: { w: number; h: number }): Command[] | null {
  const r = regionInDesign(doc.job), ids = doc.objects.map((o) => o.id), b = contentBox(doc, false);
  if (!b) return null;
  let f = Math.min(1, 0.995 * Math.max(Math.min(r.w / need.w, r.h / need.h), Math.min(r.w / need.h, r.h / need.w)));
  // Crosses keep their size and an odd piece has corners missing, so it may take a few steps.
  for (let i = 0; i < 6; i++, f *= 0.85) {
    const matrix = scaleAbout(f, f, b.x, b.y), p = placeOnMaterial({ ...doc, objects: doc.objects.map((o) => ({ ...o, matrix: mul(matrix, o.matrix) })) });
    if (p?.commands) return [{ type: 'transform', ids, matrix }, ...p.commands];
  }
  return null;
}
/** Moves the design as one block onto the material, turned by 90° if it only fits that way. */
export function placeOnMaterial(doc: Doc): Placing | null {
  const all = contentBox(doc, false), marks = boxOfPts(markPaths(doc));
  if (!all) return null;
  const x = Math.min(all.x, marks?.x ?? Infinity), y = Math.min(all.y, marks?.y ?? Infinity);
  const b = { x, y, w: Math.max(all.x + all.w, marks ? marks.x + marks.w : -Infinity) - x, h: Math.max(all.y + all.h, marks ? marks.y + marks.h : -Infinity) - y };
  // Foil is rarely laid down to the millimetre, so the design keeps a little distance from the edge.
  const r = regionInDesign(doc.job), edge = 2, need = { w: b.w + 2 * edge, h: b.h + 2 * edge };
  // A turned square looks like an unturned one, so its crosses would end up at the wrong corners.
  const core = marks && contentBox(doc, true), square = !!core && Math.abs(core.w - core.h) < 0.1;
  const turn = !square && (need.w > r.w || need.h > r.h), w = turn ? b.h : b.w, h = turn ? b.w : b.h;
  const shape = shapeInDesign(doc.job), misfit = w + 2 * edge > r.w + 1e-6 || h + 2 * edge > r.h + 1e-6;
  if (misfit && !shape) return { need, commands: null };
  // An odd piece may take the design upright where its rectangle would need a turn.
  if (shape && (misfit || turn)) {
    const ids = new Set(doc.layers.filter((l) => l.action !== 'print').map((l) => l.id)), parts = doc.objects.filter((o) => ids.has(o.layerId) && o.type !== 'image').flatMap(objectContours), crosses = markPaths(doc);
    // The crosses follow quarter turns only, see markPaths. Without them any angle will do.
    const angles = crosses.length ? (square ? [0] : [0, 90]) : [0, 90, 180, 270, ...Array.from({ length: 24 }, (_, i) => i * 15).filter((a) => a % 90)];
    const matrix = fitShape([...parts.map((c) => flatten(c, 0.05)), ...crosses], [...parts.filter((c) => c.closed).map((c) => flatten(c, 0.2)), ...crosses], shape, angles);
    return { need, commands: matrix && [{ type: 'transform', ids: doc.objects.map((o) => o.id), matrix }] };
  }
  // Into the corner that is top left on the mat, with room for the weeding box where there is some.
  const want = Math.max(edge, doc.job.weedBox ? doc.job.weedMargin + edge : edge), mx = Math.min(want, (r.w - w) / 2), my = Math.min(want, (r.h - h) / 2);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, tx = (doc.job.mirror ? r.x + r.w - mx - w : r.x + mx) + w / 2, ty = r.y + my + h / 2;
  const m = mul(translate(tx - cx, ty - cy), turn ? rotateAbout(90, cx, cy) : translate(0, 0));
  return { need, commands: [{ type: 'transform', ids: doc.objects.map((o) => o.id), matrix: m }] };
}
