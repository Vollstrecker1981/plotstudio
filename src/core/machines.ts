import type { MatKind } from './types';

/**
 * What PlotStudio knows about each cutter. Sizes, mat codes and command dialects follow the notes of the
 * inkscape-silhouette project. `tested`: cuts on a real machine are confirmed, on the Cameo 4 by us, on the others by users.
 */
export interface Plotter {
  id: string;
  name: string;
  usb: [vendor: number, product: number];
  /** Widest cut in mm */
  width: number;
  /** Widest sheet that can be fed; the edges beyond `width` stay out of reach of the blade */
  feed: number;
  /** Mats made for it, the usual one first */
  mats: Exclude<MatKind, 'none'>[];
  holders: 1 | 2;
  maxSpeed: number;
  /** 3: Cameo 3, older commands without tool detection. 4: everything newer */
  dialect: 3 | 4;
  tested?: boolean;
}

const GRAPHTEC = 0x0b4d, ALPHA = 0x3844;
/** USB vendor ids that need access rights on Linux */
export const VENDORS = [GRAPHTEC, ALPHA];
const p = (id: string, name: string, product: number, width: number, mats: Plotter['mats'], o: Partial<Plotter> = {}): Plotter => ({ id, name, usb: [GRAPHTEC, product], width, feed: width, mats, holders: 2, maxSpeed: 30, dialect: 4, ...o });
/** Goes into every Cameo too; the usual mats stay in front */
export const SMALL_MAT = '8.5x12';
const FOOT: Plotter['mats'] = ['12x12', '12x24', SMALL_MAT], PLUS: Plotter['mats'] = ['15x15', ...FOOT], PRO: Plotter['mats'] = ['24x24', ...FOOT];
export const PLOTTERS: Plotter[] = [
  p('cameo4', 'Cameo 4', 0x1137, 304.8, FOOT, { tested: true }),
  p('cameo4plus', 'Cameo 4 Plus', 0x1138, 372, PLUS, { tested: true }),
  p('cameo4pro', 'Cameo 4 Pro', 0x1139, 600, PRO, { tested: true }),
  p('cameo5', 'Cameo 5', 0x1140, 330.2, FOOT),
  p('cameo5plus', 'Cameo 5 Plus', 0x1141, 372, PLUS),
  p('cameo5alpha', 'Cameo 5 Alpha', 0x0001, 330.2, FOOT, { usb: [ALPHA, 0x0001], tested: true }),
  p('cameo5alphaplus', 'Cameo 5 Alpha Plus', 0x0002, 372, PLUS, { usb: [ALPHA, 0x0002] }),
  p('cameopromk2', 'Cameo Pro MK-II', 0x1146, 609, PRO),
  p('cameo3', 'Cameo 3', 0x112f, 304.8, FOOT, { maxSpeed: 10, dialect: 3, tested: true }),
  p('portrait3', 'Portrait 3', 0x113a, 203, ['8x12'], { holders: 1, feed: 216 }),
  p('portrait4', 'Portrait 4', 0x113f, 216, ['8.5x12', '8x12'], { holders: 1, tested: true }),
];
export const DEFAULT_PLOTTER = PLOTTERS[0];
/** The holder a step really uses: machines with a single one have no second */
export const holderOf = (s: { tool: 1 | 2 }, m: Plotter = DEFAULT_PLOTTER): 1 | 2 => (m.holders === 1 ? 1 : s.tool);
/** Recognised, but without a mat command nobody could tell where their cut would land. */
const TOO_OLD: Record<number, string> = { 0x1121: 'Cameo', 0x112b: 'Cameo 2', 0x1123: 'Portrait', 0x1132: 'Portrait 2' };

export const findPlotter = (id?: string | null) => PLOTTERS.find((m) => m.id === id) ?? DEFAULT_PLOTTER;
export const plotterByUsb = (vendor: number, product: number) => PLOTTERS.find((m) => m.usb[0] === vendor && m.usb[1] === product);
export const oldModel = (vendor: number, product: number): string | null => (vendor === GRAPHTEC ? TOO_OLD[product] ?? null : null);
/** Bluetooth only knows a name such as "CAMEO4PLUS-1234" or "Silhouette CAMEO 5". */
export function plotterByName(name: string): Plotter | undefined {
  const n = name.toLowerCase().replace(/silhouette|[^a-z0-9]/g, '').replace('promark2', 'promk2').replace('promkii', 'promk2');
  return [...PLOTTERS].sort((a, b) => b.id.length - a.id.length).find((m) => n.startsWith(m.id));
}

const inch = (v: number) => v * 25.4;
/** `code`: the number the machine knows the mat by */
export const MATS: Record<Exclude<MatKind, 'none'>, { w: number; h: number; code: number; name: string }> = {
  '12x12': { w: inch(12), h: inch(12), code: 1, name: '12 × 12″' },
  '12x24': { w: inch(12), h: inch(24), code: 2, name: '12 × 24″' },
  '8x12': { w: inch(8), h: inch(12), code: 3, name: '8 × 12″' },
  '8.5x12': { w: inch(8.5), h: inch(12), code: 11, name: '8,5 × 12″ (A4)' },
  '15x15': { w: inch(15), h: inch(15), code: 8, name: '15 × 15″' },
  '24x24': { w: inch(24), h: inch(24), code: 9, name: '24 × 24″' },
};
export const MAT_KINDS = ['12x12', '12x24', '8x12', '8.5x12', '15x15', '24x24', 'none'] as const satisfies readonly MatKind[];
export const matSize = (mat: MatKind, m: Plotter = DEFAULT_PLOTTER): { w: number; h: number } => (mat === 'none' ? { w: m.width, h: 3000 } : { w: MATS[mat].w, h: MATS[mat].h });
/** A mat by its name: the inches that stand on it, or the same size in centimetres. `cm`: the sizes in centimetres, `dot`: 30.5 instead of 30,5 */
export const matLabel = (mat: MatKind, cm = false, dot = true): string => {
  if (mat === 'none') return '';
  const m = MATS[mat], n = (v: number) => (v / 10).toFixed(1).replace(/\.0$/, '').replace('.', dot ? '.' : ',');
  return cm ? `${n(m.w)} × ${n(m.h)} cm${m.name.replace(/^.*″/, '')}` : m.name;
};
/** What the blade can reach: a mat may be a little wider than that. */
export const reach = (mat: MatKind, m: Plotter = DEFAULT_PLOTTER) => { const s = matSize(mat, m); return { w: Math.min(s.w, m.width), h: s.h }; };
/** Sizes worth offering as a sheet: on a wide machine the small mat adds nothing to A4 */
export const fullMats = (m: Plotter) => m.mats.filter((k) => k !== SMALL_MAT || m.width < 300);
/** Cameos knew the small mat of the Portrait long before number 11 came with the Portrait 4. */
export const matCode = (mat: MatKind, m: Plotter) => (mat === 'none' ? 0 : mat === SMALL_MAT && m.width > 300 ? MATS['8x12'].code : MATS[mat].code);
/** How far a sheet may stick out past the grid of its mat, in mm: to the right it soon meets the rollers, at the end it only hangs over */
const OVERHANG = { w: 16, h: 50 };
/** The largest sheet that can be used, sticking out of the mat a little. The blade still stays within `reach`. */
export const sheetMost = (mat: MatKind, m: Plotter = DEFAULT_PLOTTER) => { const s = sheetLimit(mat, m); return mat === 'none' ? s : { w: Math.max(s.w, MATS[mat].w + OVERHANG.w), h: s.h + OVERHANG.h }; };
/** Keeps what may stick out and cuts anything larger down to the mat. */
export const fitSheet = ({ w, h }: { w: number; h: number }, mat: MatKind, m: Plotter) => { const s = sheetLimit(mat, m), most = sheetMost(mat, m); return { w: w <= most.w + 0.01 ? w : s.w, h: h <= most.h + 0.01 ? h : s.h }; };
/** The sheet after a change of mat: a full mat stays full, anything else shrinks only if it has to. */
export function mediaFor(mat: MatKind, job: { mat: MatKind; media: { w: number; h: number } }, m: Plotter) {
  const old = matSize(job.mat, m), { w, h } = job.media;
  if (mat !== 'none' && job.mat !== 'none' && Math.abs(w - old.w) < 0.1 && Math.abs(h - old.h) < 0.1) return matSize(mat, m);
  return fitSheet(job.media, mat, m);
}
export const canUse = (mat: MatKind, m: Plotter) => mat === 'none' || m.mats.includes(mat);
/** The largest sheet that can be loaded; on a small machine A4 is wider than the mat */
export const sheetLimit = (mat: MatKind, m: Plotter = DEFAULT_PLOTTER) => { const s = matSize(mat, m); return { w: Math.max(s.w, m.feed === m.width ? 0 : m.feed), h: s.h }; };
