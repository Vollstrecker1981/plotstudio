import { charsOf, partsOf, patchParts } from './letters';
import type { Box, Contour, DesignObject, Doc, JobSetup, Matrix, TextParams } from './types';
import { boxOfContours, contoursToPath, matrixScale, mul, parsePath, scaleAbout, transformContours, translate, unionBox } from './geometry';
import { offsetContours } from './boolean';
import { DEFAULT_TEXT, emptyDoc, newId, objectBox } from './commands';
import { REG } from './plan';
import { matSize } from './machines';
import { regionInDesign } from './region';
import data from '../../assets/templates.json';
import { problem } from './i18n/message';

/** Where the name goes: centre and largest size, in the coordinates of the motif */
export interface Slot { font: string; x: number; y: number; w: number; h: number; white: boolean }
/** `ink` is printed solid, `cut` is the line around it. Drawn by scripts/templates.mts. */
export interface Template { id: string; name: { de: string; en: string }; group: 'xmas' | 'plain' | 'party' | 'animals' | 'travel' | 'kitchen' | 'jars' | 'hobby' | 'vinyl'; /** Suggested longest side in mm */ size?: number; w: number; h: number; ink: string; /** The coloured version as SVG elements */ art?: string; cut: string; slot: Slot; /** A small second line, for example the year on a jar */ sub?: Slot }
export const TEMPLATES: Template[] = [
  ...(data as Template[]),
  { id: 'folie', name: { de: 'Schriftzug aus Folie', en: 'Vinyl lettering' }, group: 'vinyl', size: 80, w: 80, h: 26, ink: '', cut: '', slot: { font: 'Pacifico', x: 40, y: 13, w: 80, h: 26, white: false } },
  { id: 'folie-rand', name: { de: 'Schriftzug mit Rand, zwei Farben', en: 'Lettering with border, two colours' }, group: 'vinyl', size: 80, w: 80, h: 26, ink: '', cut: '', slot: { font: 'Fredoka', x: 40, y: 13, w: 75, h: 21, white: false } },
];
/** Names of the topics, in the order they are offered */
export const TOPICS: Record<Template['group'], { de: string; en: string }> = {
  plain: { de: 'Schlicht', en: 'Plain' }, xmas: { de: 'Weihnachten', en: 'Christmas' }, party: { de: 'Feste', en: 'Celebrations' }, animals: { de: 'Tiere', en: 'Animals' },
  jars: { de: 'Vorrat und Pflanzen', en: 'Pantry and plants' }, travel: { de: 'Unterwegs', en: 'On the road' }, kitchen: { de: 'Küche und Garten', en: 'Kitchen and garden' }, hobby: { de: 'Schule und Hobby', en: 'School and hobbies' }, vinyl: { de: 'Aus Folie', en: 'Cut from vinyl' },
};
export const findTemplate = (id: string) => TEMPLATES.find((x) => x.id === id);
export interface LabelItem { template: string; name: string; /** Second line, only for motifs that have room for it */ line2?: string; count?: number }
/** How many labels these are, with repeats */
export const countLabels = (items: LabelItem[]) => items.reduce((n, i) => n + Math.max(1, Math.round(i.count ?? 1)), 0);

export const GAP = 4;
export const MAX_NAMES = 300;
type Layout = (t: TextParams) => Contour[];
/** One text per line; tabs count too, because lists are pasted from spreadsheets. A comma may belong to the text. */
export const parseNames = (s: string) => s.split(/[\n\t]+/).map((n) => n.trim().slice(0, 60)).filter(Boolean).slice(0, MAX_NAMES);

/** The largest text that fits into the slot. Two words may stand on two lines if that makes them bigger. */
export function fitName(name: string, slot: Slot, layout: Layout): { text: TextParams; matrix: Matrix; contours: Contour[] } | null {
  const words = name.split(' '), tries = [name];
  for (let i = 1; i < words.length; i++) tries.push(`${words.slice(0, i).join(' ')}\n${words.slice(i).join(' ')}`);
  let best: { text: TextParams; matrix: Matrix; contours: Contour[] } | null = null;
  for (const t of tries) {
    const text = { ...DEFAULT_TEXT, text: t, font: slot.font, size: 20, align: 'center' as const, lineHeight: 1 }, b = boxOfContours(layout(text));
    if (!b || !(b.w > 0) || !(b.h > 0)) continue;
    const k = Math.min(slot.w / b.w, slot.h / b.h);
    if (best && 20 * k <= best.text.size * 1.05) continue;
    const fit = { ...text, size: 20 * k };
    best = { text: fit, matrix: translate(slot.x - (b.x + b.w / 2) * k, slot.y - (b.y + b.h / 2) * k), contours: layout(fit) };
  }
  return best;
}
/** Outline of the name in the coordinates of the motif, for previews */
export function namePath({ template, name, line2 }: LabelItem, layout: Layout): string {
  const t = findTemplate(template), lines = !t ? [] : [fitName(name, t.slot, layout), t.sub && line2 ? fitName(line2, t.sub, layout) : null];
  return lines.map((f) => (f ? contoursToPath(transformContours(f.contours, f.matrix)) : '')).join('');
}

/** Free area for the labels. With registration marks their corners stay clear over the full width. */
function areaOf(job: JobSetup): Box {
  const r = regionInDesign(job);
  if (!job.regmarks) return { x: r.x + 5, y: r.y + 5, w: r.w - 10, h: r.h - 10 };
  const i = job.regInset + 2, y = job.regInset + REG.arm + 2;
  return { x: i, y, w: job.media.w - 2 * i, h: job.media.h - 2 * y };
}
/** Splits finished labels into sheets, row by row in the given order. */
function sheets(labels: { objects: DesignObject[]; w: number; h: number }[], job: JobSetup): DesignObject[][] {
  const area = areaOf(job), cw = Math.max(...labels.map((l) => l.w)), ch = Math.max(...labels.map((l) => l.h));
  const cols = Math.floor((area.w + GAP + 0.01) / (cw + GAP)), rows = Math.floor((area.h + GAP + 0.01) / (ch + GAP));
  if (cols < 1 || rows < 1) throw problem('labels.tooLarge');
  const out: DesignObject[][] = [], left = area.x + (area.w - cols * cw - (cols - 1) * GAP) / 2;
  labels.forEach((l, i) => {
    const n = i % (cols * rows), m = translate(left + (n % cols) * (cw + GAP) + (cw - l.w) / 2, area.y + Math.floor(n / cols) * (ch + GAP) + (ch - l.h) / 2);
    if (!n) out.push([]);
    out[out.length - 1].push(...l.objects.map((o) => ({ ...o, matrix: mul(m, o.matrix) })));
  });
  return out;
}

const BLACK = '#111111', layer = (id: string, name: string, color: string, action: 'cut' | 'print') => ({ id, name, color, action, visible: true, locked: false });
/** Turns the coloured version of a motif into a PNG data URL for a label of this size */
export type Paint = (t: Template, size: number) => string;
/** Finished sheets with one label per name, in colour with `paint`, else for a black and white printer. `size` is the longest side of a label. `job` is where material and mat come from. */
export function buildLabels(items: LabelItem[], size: number, layout: Layout, job: JobSetup, title: string, paint?: Paint): Doc[] {
  if (!items.length) throw problem('labels.noText');
  if (!(size >= 15 && size <= 280)) throw problem('labels.size');
  if (countLabels(items) > MAX_NAMES) throw problem('labels.tooMany', { max: MAX_NAMES });
  const list = items.flatMap((i) => Array<LabelItem>(countLabels([i])).fill(i)).map((i) => { const t = findTemplate(i.template); if (!t) throw problem('make.noTemplate', { name: i.template }); return { t, name: i.name, line2: i.line2?.trim().slice(0, 60) }; });
  const vinyl = list[0].t.group === 'vinyl';
  if (list.some((x) => (x.t.group === 'vinyl') !== vinyl)) throw problem('labels.mixed');
  const border = list.some((x) => x.t.id === 'folie-rand');
  const labels = list.map(({ t, name, line2 }) => {
    const k = size / Math.max(t.w, t.h), m = scaleAbout(k, k, 0, 0), groupId = newId('g'), f = fitName(name, t.slot, layout), objects: DesignObject[] = [];
    if (!f) throw problem('font.cannotWrite', { text: name });
    const base = { groupId, matrix: m, contours: [] as Contour[] };
    // The size goes into the text itself, so that the panel shows what is really on the sheet.
    const text = { ...f.text, size: f.text.size * k }, word: DesignObject = { ...base, id: newId('o'), type: 'text', name, layerId: vinyl ? 'cut' : t.slot.white ? 'name' : 'print', text, contours: layout(text), matrix: translate(f.matrix[4] * k, f.matrix[5] * k) };
    const motif = { ...base, id: newId('o'), name: `${name} Motiv`, layerId: 'print' };
    if (!vinyl) objects.push(paint && t.art ? { ...motif, type: 'image', image: { href: paint(t, size), w: t.w, h: t.h } } : { ...motif, type: 'path', contours: parsePath(t.ink) }, { ...base, id: newId('o'), type: 'path', name: `${name} Kontur`, layerId: 'cut', contours: parsePath(t.cut) });
    if (t.id === 'folie-rand') objects.push({ ...base, id: newId('o'), type: 'path', name: `${name} Rand`, layerId: 'border', matrix: word.matrix, contours: offsetContours(word.contours, 2.5 * k, 'round', true) });
    objects.push(word);
    const g = t.sub && line2 ? fitName(line2, t.sub, layout) : null;
    if (g) { const small = { ...g.text, size: g.text.size * k }; objects.push({ ...base, id: newId('o'), type: 'text', name: line2!, layerId: t.sub!.white ? 'name' : 'print', text: small, contours: layout(small), matrix: translate(g.matrix[4] * k, g.matrix[5] * k) }); }
    if (!vinyl) return { objects, w: t.w * k, h: t.h * k };
    const b = unionBox(objects.map(objectBox))!;
    return { objects: objects.map((o) => ({ ...o, matrix: mul(translate(-b.x, -b.y), o.matrix) })), w: b.w, h: b.h };
  });
  const base = emptyDoc(title), mat = job.mat === 'none' ? base.job.mat : job.mat, print: JobSetup = { ...base.job, materialId: job.regmarks ? job.materialId : 'paper-copy', overrides: job.regmarks ? job.overrides : undefined, media: { w: 210, h: 297 }, regmarks: true, mat };
  // Heat transfer film and paper settings make no sense for a sticker name.
  const film: JobSetup = { ...base.job, separate: border, media: job.regmarks ? matSize(mat) : job.media, mat };
  // The first layer lies on top.
  const layers = vinyl ? [layer('cut', 'Schrift', border ? '#0077c8' : '#d6006d', 'cut'), ...(border ? [layer('border', 'Rand', '#d6006d', 'cut')] : [])]
    : [layer('name', 'Weiße Schrift', '#ffffff', 'print'), layer('print', 'Druck', BLACK, 'print'), layer('cut', 'Kontur', '#d6006d', 'cut')];
  return named(sheets(labels, vinyl ? film : print), title).map(({ name, objects }) => ({ ...base, name, layers, job: vinyl ? film : print, objects }));
}
const named = (list: DesignObject[][], title: string) => list.map((objects, i) => ({ objects, name: list.length > 1 ? `${title} ${i + 1}/${list.length}` : title }));

/** Texts of a project that could be the name, largest first */
export const nameTexts = (doc: Doc) => doc.objects.filter((o) => o.type === 'text').filter((o, i, l) => !o.text.link || l.findIndex((x) => x.text.link === o.text.link) === i).map((o) => ({ o, b: objectBox(o) })).filter((x) => x.b).sort((p, q) => q.o.text.size * matrixScale(q.o.matrix) - p.o.text.size * matrixScale(p.o.matrix)).map((x) => ({ id: x.o.id, text: x.o.text.text }));
/** Any project works as a template: one text is replaced by each name, everything around it is repeated. */
export function fillProject(doc: Doc, textId: string | undefined, names: string[], layout: Layout, title: string): Doc[] {
  if (!names.length) throw problem('labels.noText');
  const id = textId ?? nameTexts(doc)[0]?.id, field = doc.objects.find((o) => o.id === id);
  if (field?.type !== 'text') throw problem('labels.noTextField');
  // On a sheet with several grouped labels the group around the text is the label.
  const all = field.groupId ? doc.objects.filter((o) => o.groupId === field.groupId) : doc.objects, parts = partsOf(all, field), own = boxOfContours(parts.flatMap((o) => o.contours))!;
  const labels = names.map((name) => {
    const groupId = newId('g'), link = newId('t'), old = charsOf(field.text.text).length;
    // A letter in another colour or size stays that way at its place, for example the initial.
    const now = new Map(patchParts(parts, { text: name }, charsOf(name).map((_, i) => (i < old ? i : null))).map((p) => [p.id, p.text]));
    const objects = all.flatMap((o): DesignObject[] => {
      const mine = now.get(o.id);
      if (!parts.some((p) => p.id === o.id)) return [ { ...o, id: newId('o'), groupId }];
      if (!mine) return [];
      const { only: _o, link: was, ...whole } = mine;
      let text: TextParams = whole, b = boxOfContours(layout(text));
      if (!b) throw problem('font.cannotWrite', { text: name });
      const k = Math.min(1, own.w / b.w, (own.h * 1.25) / b.h);
      text = { ...text, size: text.size * k, letterSpacing: text.letterSpacing * k };
      b = boxOfContours(layout(text))!;
      if (was) text = { ...text, only: mine.only, link };
      return [{ ...o, type: 'text', id: newId('o'), groupId, name, text, contours: layout(text), matrix: mul(field.matrix, translate(own.x + own.w / 2 - b.x - b.w / 2, own.y + own.h / 2 - b.y - b.h / 2)) }];
    }), b = unionBox(objects.map(objectBox))!;
    return { objects: objects.map((o) => ({ ...o, matrix: mul(translate(-b.x, -b.y), o.matrix) })), w: b.w, h: b.h };
  });
  return named(sheets(labels, doc.job), title).map(({ name, objects }) => ({ ...doc, name, objects }));
}
