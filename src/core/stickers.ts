import type { Box, Contour, Doc, JobSetup, Matrix, Pt } from './types';
import { emptyDoc, newId } from './commands';
import { offsetRings, refit } from './boolean';
import { boxOfContours, flatten, polyArea, transformContours, translate } from './geometry';
import { tr, type Lang } from './i18n';
import { nest } from './nest';
import { REG } from './plan';
import { shapeContours } from './shapes';
import { trace, type Raster } from './trace';
import { problem } from './i18n/message';

/** A sheet full of stickers: every picture gets a cut line of its own and is printed inside of it. */
export type StickerShape = 'contour' | 'rect' | 'circle';
/** Materials for peeling off (only the top layer is cut) and for single stickers (cut all the way through) */
export const STICKER_PEEL = ['sticker-paper', 'vinyl-printable'], STICKER_SINGLE = ['sticker-through', 'photo-paper', 'paper-copy'];
export const MIN_STICKER = 10, MAX_STICKER = 250, MAX_BORDER = 15, MAX_STICKER_SHEETS = 12, STICKER_GAP = 3;
/** Most stickers on a sheet that gets filled */
const MOST = 400;
/** Without a white edge the cut runs this far inside the picture, so that no paper shows. */
const INSIDE = 0.4;
/** Rounding of the corners of a picture that is cut square */
const CORNER = 2;

/** Most that a colour may differ from the background and still belong to it */
const LOOSE = 26;
/** Share of dots in a leftover patch that must have exactly the colour of the background */
const CLEAN = 0.6;

export interface CutOut { img: Raster; /** What was removed looks like bare paper, so the picture can be cropped to what is left. */ bare: boolean }
/**
 * The picture without its background, or null if there is none, as in a photo. The background is what is transparent, or one colour
 * that reaches in from the edge. The same colour inside the motif stays, also when only a narrow gap leads there.
 */
export function cutOut(img: Raster): CutOut | null {
  const { width: w, height: h, data } = img, n = w * h;
  if (w < 3 || h < 3) return null;
  let clear = 0;
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 128) clear++;
  if (clear > n * 0.02) return clear < n * 0.998 ? { img, bare: true } : null;
  const rim: number[] = [];
  for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) rim.push(y * w, y * w + w - 1);
  const middle = (c: number) => rim.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[rim.length >> 1], bg = [middle(0), middle(1), middle(2)];
  const off = (i: number) => Math.max(Math.abs(data[i * 4] - bg[0]), Math.abs(data[i * 4 + 1] - bg[1]), Math.abs(data[i * 4 + 2] - bg[2])), like = (i: number) => off(i) <= LOOSE;
  const start = rim.filter(like);
  // A motif may touch the edge a little, but a photo has all kinds of colours there.
  if (start.length < rim.length * 0.85) return null;
  // The cleaner the background, the closer a colour has to come to it: dark folds in the motif are not the black behind it.
  const usual = start.map(off).sort((x, y) => x - y)[Math.floor(start.length * 0.9)], strict = Math.min(LOOSE, usual + 16);
  // How far each dot is from the motif. Beyond the edge of the picture the background goes on.
  const room = new Uint8Array(n), reach = Math.max(1, Math.round(Math.max(w, h) / 500)), at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 255 : room[y * w + x]);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) room[i] = off(i) > strict ? 0 : Math.min(254, at(x - 1, y), at(x, y - 1), at(x - 1, y - 1), at(x + 1, y - 1)) + 1;
  for (let y = h - 1, i = n - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--, i--) if (room[i]) room[i] = Math.min(room[i], Math.min(254, at(x + 1, y), at(x, y + 1), at(x + 1, y + 1), at(x - 1, y + 1)) + 1);
  const gone = new Uint8Array(n), stack = new Int32Array(n);
  let top = 0, count = 0;
  const around = (i: number, go: (k: number) => void) => { const x = i % w; if (x > 0) go(i - 1); if (x < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < n - w) go(i + w); };
  // Only where there is room: a gap in the outline of the motif must not let the background run into it.
  const take = (i: number) => { if (!gone[i] && room[i] > reach) { gone[i] = 1; count++; stack[top++] = i; } };
  start.forEach(take);
  while (top) around(stack[--top], take);
  // Then up to the motif and a little into its corners
  let front: number[] = [];
  for (let i = 0; i < n; i++) if (gone[i]) { let open = false; around(i, (k) => { if (!gone[k]) open = true; }); if (open) front.push(i); }
  for (let step = 0; step < reach * 5 && front.length; step++) {
    const next: number[] = [];
    for (const i of front) around(i, (k) => { if (!gone[k] && off(k) <= (step <= reach ? LOOSE : strict)) { gone[k] = 1; count++; next.push(k); } });
    front = next;
  }
  // What is left in narrow places next to it: a clean patch is background, dark drawing has all kinds of shades.
  const seen = new Uint8Array(n);
  for (let s = 0; s < n; s++) if (!gone[s] && !seen[s] && off(s) <= strict) {
    let end = 0, clean = 0, beside = false;
    const add = (k: number) => { if (gone[k]) beside = true; else if (!seen[k] && off(k) <= strict) { seen[k] = 1; stack[end++] = k; } };
    add(s);
    for (let k = 0; k < end; k++) { if (off(stack[k]) <= usual + 3) clean++; around(stack[k], add); }
    if (beside && clean > end * CLEAN) for (let k = 0; k < end; k++) { gone[stack[k]] = 1; count++; }
  }
  if (count < n * 0.02 || count > n * 0.998) return null;
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < n; i++) if (gone[i]) out[i * 4 + 3] = 0;
  return { img: { width: w, height: h, data: out }, bare: Math.min(...bg) >= 225 };
}
/** Outer lines of a picture without background, in pixels */
export const stickerOutline = (img: Raster): Contour[] => trace(img, { mode: 'outline', width: img.width, despeckle: Math.max(12, img.width * img.height * 0.0003) }).flatMap((t) => t.contours);

export interface StickerLook {
  /** Pixels of the whole picture */
  w: number; h: number;
  /** From `stickerOutline`, on the same pixels. Without one the picture is cut square or round. */
  outline?: Contour[];
  bare?: boolean;
}
export interface StickerForm { cut: Contour[]; /** Where the whole picture lies, in mm */ at: Box; /** What is printed of it */ clip?: Contour[]; /** The part of the sheet that the print covers */ print: Box; /** Where the picture shows, if it can be moved in there. Not when the cut follows the motif. */ frame?: Box }
/** Which part of a picture shows. `zoom` 1 is what PlotStudio picks by itself, `x` and `y` move the picture by parts of the frame. */
export interface StickerView { zoom: number; x: number; y: number }
export const NO_VIEW: StickerView = { zoom: 1, x: 0, y: 0 }, MAX_ZOOM = 8;
const wide = (b: Box, d: number): Box => ({ x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d });
const rounded = (b: Box, radius: number) => transformContours(shapeContours({ kind: 'rect', w: b.w, h: b.h, radius: Math.max(0, Math.min(radius, b.w / 2, b.h / 2)) }), translate(b.x + b.w / 2, b.y + b.h / 2));
/** One closed line around all parts of a motif. Parts that lie apart are bridged, a sticker is one piece. */
function around(outline: Contour[], d: number): Contour[] {
  const outer = (r: Pt[][]) => r.filter((p) => polyArea(p) > 0), poly = (r: Pt[][]): Contour[] => r.map((p) => ({ closed: true, nodes: p.map(([x, y]) => ({ x, y })) }));
  let out: Pt[][] = [];
  for (let bridge = 1; bridge <= 128; bridge *= 2) {
    const grown = outer(offsetRings(outline, Math.max(d, 0) + bridge));
    if (grown.length !== 1) continue;
    out = outer(offsetRings(poly(grown), Math.min(d, 0) - bridge));
    if (out.length === 1) break;
  }
  // Small parts of what is left when the line moves inwards would be crumbs.
  return refit(out.sort((a, b) => polyArea(b) - polyArea(a)).slice(0, 1));
}
/** The cut line of a sticker and its picture. `size` is the longest side of the finished sticker, white edge included. */
export function stickerForm(p: StickerLook, shape: StickerShape, size: number, border: number, view: StickerView = NO_VIEW): StickerForm {
  if (!(size >= MIN_STICKER && size <= MAX_STICKER)) throw problem('sticker.size', { min: MIN_STICKER, max: MAX_STICKER });
  if (!(border >= 0 && border <= MAX_BORDER && size - 2 * border >= 5)) throw problem('sticker.border');
  const inner = border ? size - 2 * border : size + 2 * INSIDE, d = border || -INSIDE, seen = p.outline?.length ? boxOfContours(p.outline) : null;
  const placed = (k: number): Box => ({ x: 0, y: 0, w: p.w * k, h: p.h * k }), scaled = (b: Box, k: number): Box => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
  if (shape === 'contour' && seen && p.outline) {
    const k = inner / Math.max(seen.w, seen.h), cut = around(transformContours(p.outline, [k, 0, 0, k, 0, 0]), d);
    if (cut.length) return { cut, at: placed(k), print: scaled(seen, k) };
  }
  const crop = cropOf(p), round = shape === 'circle', whole = round && !!p.bare && !!p.outline?.length, k = baseScale(crop, round, whole, inner);
  // The frame stays where it is, whatever shows inside. So nothing has to be laid out again while somebody moves the picture.
  const frame: Box = round ? { x: -inner / 2, y: -inner / 2, w: inner, h: inner } : { x: 0, y: 0, w: crop.w * k, h: crop.h * k }, v = cleanView(p, shape, view), z = k * v.zoom;
  const at: Box = { x: frame.x + frame.w * (0.5 + v.x) - (crop.x + crop.w / 2) * z, y: frame.y + frame.h * (0.5 + v.y) - (crop.y + crop.h / 2) * z, w: p.w * z, h: p.h * z }, moved = v.zoom !== 1 || v.x !== 0 || v.y !== 0;
  if (round) {
    const ring = (r: number) => rounded({ x: -r, y: -r, w: 2 * r, h: 2 * r }, r);
    return { cut: ring(size / 2), at, frame, ...(whole && !moved ? { print: { x: at.x + crop.x * z, y: at.y + crop.y * z, w: crop.w * z, h: crop.h * z } } : { clip: ring(inner / 2), print: frame }) };
  }
  return { cut: rounded(wide(frame, d), CORNER + d), at, frame, print: frame, ...(border || moved ? { clip: rounded(frame, border ? CORNER : 0) } : {}) };
}
/** Drawings are cropped to what is there, photos are used to their edges. */
function cropOf(p: StickerLook): Box { return (p.bare && p.outline?.length && boxOfContours(p.outline)) || { x: 0, y: 0, w: p.w, h: p.h }; }
/** A drawing lies in the circle as a whole, a photo fills it. */
const baseScale = (c: Box, round: boolean, whole: boolean, inner: number) => inner / (!round ? Math.max(c.w, c.h) : whole ? Math.hypot(c.w, c.h) : Math.min(c.w, c.h));
/** Keeps the picture in its frame: a larger one leaves no gap, a smaller one stays inside. A round photo can shrink until all of it shows. */
export function cleanView(p: StickerLook, shape: StickerShape, v: StickerView): StickerView {
  const c = cropOf(p), round = shape === 'circle', drawn = !!p.bare && !!p.outline?.length, k = baseScale(c, round, drawn, 1), fw = round ? 1 : c.w * k, fh = round ? 1 : c.h * k;
  const zoom = Math.max(round && !drawn ? Math.min(c.w, c.h) / Math.hypot(c.w, c.h) : 1, Math.min(MAX_ZOOM, v.zoom)), hold = (at: number, most: number) => Math.max(-most, Math.min(most, at)) || 0;
  return { zoom, x: hold(v.x, Math.abs((c.w * k * zoom) / fw - 1) / 2), y: hold(v.y, Math.abs((c.h * k * zoom) / fh - 1) / 2) };
}

export interface StickerPlan { /** Per sheet: which sticker lies where */ sheets: { index: number; m: Matrix }[][] }
/** Free places next to the registration marks. They stand in three corners. */
export function planStickers(cuts: Contour[][], counts: number[] | 'fill', sheet: { w: number; h: number }, inset = 10): StickerPlan {
  const parts = cuts.map((c) => c.map((q) => flatten(q, 0.1))), a = inset + REG.arm + 1, blocked = [{ x: 0, y: 0, w: a, h: a }, { x: sheet.w - a, y: 0, w: a, h: a }, { x: 0, y: sheet.h - a, w: a, h: a }];
  const lay = (which: number[], fill: number) => {
    const r = nest(which.map((i) => parts[i]), sheet, STICKER_GAP, inset + 1, [0, 90], { blocked, fill });
    const at = r.placed.map((q) => ({ index: which[q.index], m: (q.angle ? [0, 1, -1, 0, q.dx, q.dy] : [1, 0, 0, 1, q.dx, q.dy]) as Matrix }));
    return { at, left: r.failed.map((i) => which[i]) };
  };
  const large = () => problem('sticker.tooLarge');
  if (counts === 'fill') {
    const r = lay(cuts.map((_, i) => i), MOST);
    if (cuts.length && !r.at.length) throw large();
    if (r.left.length) throw problem('sticker.notAll');
    return { sheets: r.at.length ? [r.at] : [] };
  }
  const sheets: StickerPlan['sheets'] = [];
  for (let left = counts.flatMap((n, i) => Array.from({ length: n }, () => i)); left.length;) {
    const r = lay(left, 0);
    if (!r.at.length) throw large();
    sheets.push(r.at); left = r.left;
    if (left.length && sheets.length >= MAX_STICKER_SHEETS) throw problem('sticker.tooManySheets', { max: MAX_STICKER_SHEETS });
  }
  return { sheets };
}

/** A sticker ready to be laid out: the picture as it is printed, where it lies, and the line around it */
export interface StickerPiece { href: string; print: Box; cut: Contour[]; name?: string; count?: number }
export function stickerDocs(pieces: StickerPiece[], plan: StickerPlan, setup: JobSetup, title: string, lang: Lang = 'de'): Doc[] {
  const base = emptyDoc(title), many = plan.sheets.length > 1, layer = (id: string, name: string, color: string, action: 'cut' | 'print') => ({ id, name, color, action, visible: true, locked: false });
  return plan.sheets.map((at, n): Doc => ({
    ...base, name: many ? `${title} ${n + 1}/${plan.sheets.length}` : title, job: { ...setup, regmarks: true, mirror: false, scrap: null },
    layers: [layer('rim', 'Kontur', '#d6006d', 'cut'), layer('print', 'Druck', '#5b6470', 'print')],
    objects: at.flatMap(({ index, m }) => {
      const p = pieces[index], groupId = newId('g'), { x, y, w, h } = p.print;
      return [
        { id: newId('o'), type: 'image' as const, name: p.name || tr(lang, 'Bild', 'Picture'), layerId: 'print', groupId, matrix: [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as Matrix, contours: [], image: { href: p.href, w, h } },
        { id: newId('o'), type: 'path' as const, name: tr(lang, 'Kontur', 'Outline'), layerId: 'rim', groupId, matrix: m, contours: p.cut },
      ];
    }),
  }));
}
