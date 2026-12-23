import type { Box, Doc, JobSetup, Layer, Pt } from './types';
import { boxOfPts, flatten, mul, rotateAbout, translate } from './geometry';
import { objectContours } from './shapes';
import type { Command } from './commands';

/** Where material lies, seen as the machine sees the mat: the scrap if one is set, else the whole sheet. */
export const region = (job: JobSetup): Box => (job.scrap && !job.regmarks ? job.scrap : { x: 0, y: 0, w: job.media.w, h: job.media.h });
/** The same area in the coordinates of the design, which is only mirrored when it is cut. */
export function regionInDesign(job: JobSetup): Box {
  const r = region(job);
  return job.mirror ? { ...r, x: job.media.w - r.x - r.w } : r;
}
export const within = (b: Box, r: Box, e = 0.01) => b.x >= r.x - e && b.y >= r.y - e && b.x + b.w <= r.x + r.w + e && b.y + b.h <= r.y + r.h + e;

const hasLines = (doc: Doc, l: Layer) => doc.objects.some((o) => o.layerId === l.id && o.type !== 'image' && o.contours.length > 0);
/** Layers that the machine works on, one run each when the job is cut colour by colour. */
export const runLayers = (doc: Doc) => doc.layers.filter((l) => l.visible && l.action !== 'print' && hasLines(doc, l));
/**
 * The document reduced to one colour and, if given, to single objects. Everything that has to stay in register
 * still looks at all layers; single objects are repairs and get no crosses.
 */
export const forRun = (doc: Doc, only?: string | null, ids?: string[] | null): Doc => oneColour(ids ? { ...doc, objects: doc.objects.filter((o) => ids.includes(o.id)), job: { ...doc.job, colorMarks: false } } : doc, only);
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

export interface Placing { need: { w: number; h: number }; commands: Command[] | null }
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
  if (w + 2 * edge > r.w + 1e-6 || h + 2 * edge > r.h + 1e-6) return { need, commands: null };
  // Into the corner that is top left on the mat, with room for the weeding box where there is some.
  const want = Math.max(edge, doc.job.weedBox ? doc.job.weedMargin + edge : edge), mx = Math.min(want, (r.w - w) / 2), my = Math.min(want, (r.h - h) / 2);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, tx = (doc.job.mirror ? r.x + r.w - mx - w : r.x + mx) + w / 2, ty = r.y + my + h / 2;
  const m = mul(translate(tx - cx, ty - cy), turn ? rotateAbout(90, cx, cy) : translate(0, 0));
  return { need, commands: [{ type: 'transform', ids: doc.objects.map((o) => o.id), matrix: m }] };
}
