import type { Contour, DesignObject, Doc, JobSetup, Pt, TextParams } from './types';
import { boxOfContours, boxOfPts, contoursToPath, fitContour, polyArea, polyToContour, transformContours, translate } from './geometry';
import { booleanRings, clipLinesOutside, closedRings, offsetRings, pieces } from './boolean';
import { shapeContours } from './shapes';
import { DEFAULT_TEXT, emptyDoc, newId } from './commands';
import { FOLD_COLOR, layoutPieces, type Piece, type Placed } from './boxes';
import { nearestFilm } from './films';
import { pick, tr, type Lang } from './i18n';

export type BannerKind = 'letters' | 'pennants';
export type Hang = 'holes' | 'tab';
export type PennantShape = 'triangle' | 'swallow' | 'square' | 'round';
export interface BannerSpec {
  kind: BannerKind; text: string; font: string;
  /** Height of a capital letter, or of a whole pennant, in mm */
  height: number;
  hang: Hang;
  /** Colours of the card, taken in turn */
  colors: string[];
  shape: PennantShape;
  /** Colour of the letters on the pennants */
  ink: string;
  /** Pennants without text */
  count: number;
  /** Diameter of the holes and the card left around them, in mm; set from the height if missing */
  hole?: number; edge?: number;
}
type Text = { de: string; en: string };
type Layout = (t: TextParams) => Contour[];
export const BANNER_FONTS = ['Titan One', 'Lilita One', 'Alfa Slab One', 'Bangers', 'Bebas Neue'];
export const PENNANTS: { id: PennantShape; name: Text }[] = [{ id: 'triangle', name: { de: 'Dreieck', en: 'Triangle' } }, { id: 'swallow', name: { de: 'Schwalbenschwanz', en: 'Swallowtail' } }, { id: 'square', name: { de: 'Rechteck', en: 'Rectangle' } }, { id: 'round', name: { de: 'Rund', en: 'Round' } }];
export const MAX_LETTERS = 60;
export const BANNER_HEIGHT = { min: 30, max: 280 } as const;
export interface BannerTemplate { id: string; name: Text; text: Text; kind: BannerKind; font: string; colors: string[]; shape?: PennantShape; ink?: string }
export const BANNERS: BannerTemplate[] = [
  { id: 'birthday', name: { de: 'Geburtstag', en: 'Birthday' }, text: { de: 'HAPPY BIRTHDAY', en: 'HAPPY BIRTHDAY' }, kind: 'letters', font: 'Titan One', colors: ['#d4202f', '#ffc629', '#1f62c4'] },
  { id: 'wedding', name: { de: 'Hochzeit', en: 'Wedding' }, text: { de: 'ANNA ♥ PAUL', en: 'ANNA ♥ PAUL' }, kind: 'letters', font: 'Alfa Slab One', colors: ['#c39a3b'] },
  { id: 'baby', name: { de: 'Baby', en: 'Baby' }, text: { de: 'HALLO BABY', en: 'HELLO BABY' }, kind: 'pennants', shape: 'round', font: 'Lilita One', colors: ['#6cbbea', '#ffffff'], ink: '#1b2c50' },
  { id: 'school', name: { de: 'Einschulung', en: 'First day of school' }, text: { de: 'SCHULKIND', en: 'SCHOOL DAY' }, kind: 'pennants', shape: 'square', font: 'Lilita One', colors: ['#ffc629', '#7bc043', '#f07a1c'], ink: '#111111' },
  { id: 'xmas', name: { de: 'Weihnachten', en: 'Christmas' }, text: { de: 'FROHES FEST ★', en: 'MERRY XMAS ★' }, kind: 'pennants', shape: 'swallow', font: 'Alfa Slab One', colors: ['#7c1d2e', '#1f7a45'], ink: '#ecd2ab' },
  { id: 'summer', name: { de: 'Wimpelkette', en: 'Bunting' }, text: { de: '', en: '' }, kind: 'pennants', shape: 'triangle', font: 'Titan One', colors: ['#1ba7a6', '#ffc629', '#e0287d', '#f07a1c'], ink: '#ffffff' },
];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), half = (v: number) => Math.round(v * 2) / 2;
/** Holes that suit the height: large enough for ribbon, with enough card around them not to tear */
export const holeOf = (q: Pick<BannerSpec, 'height' | 'hole' | 'edge'>) => ({ hole: q.hole ?? half(clamp(q.height * 0.04, 3, 6)), edge: q.edge ?? half(clamp(q.height * 0.035, 2.5, 6)) });
export const tabOf = (height: number) => half(clamp(height * 0.18, 12, 22));

const C = (r: Pt[][]) => r.map((p) => polyToContour(p, true));
/** Pennants and flaps have corners so blunt that they would otherwise be taken for curves. */
const smooth = (r: Pt[][]) => r.map((p) => fitContour(p, true, 0.012, 8));
const shift = (r: Pt[][], x: number, y: number) => r.map((p) => p.map(([a, b]): Pt => [a + x, b + y]));
const circle = (x: number, y: number, r: number): Pt[] => closedRings(transformContours(shapeContours({ kind: 'ellipse', w: 2 * r, h: 2 * r }), translate(x, y)), 0.01)[0];
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** Parts of a horizontal line that lie on the card */
const spans = (rings: Pt[][], y: number): [number, number][] => clipLinesOutside([[[-1e4, y], [1e4, y]]], rings, true).map((p): [number, number] => { const x = p.map((q) => q[0]); return [Math.min(...x), Math.max(...x)]; }).filter(([a, b]) => b - a > 0.02).sort((a, b) => a[0] - b[0]);
const centre = (r: Pt[][]) => { let a = 0, m = 0; for (const p of r) for (let i = 0; i < p.length; i++) { const [x, y] = p[i], [u, v] = p[(i + 1) % p.length], c = x * v - u * y; a += c; m += (x + u) * c; } return a ? m / (3 * a) : 0; };

/** Dots of an Ä, an i or a question mark would fall off, so a strip of card ties them to the letter. */
export function tieDots(rings: Pt[][], width: number): { all: Pt[][]; main: Pt[][] } {
  const list = pieces(rings).sort((a, b) => Math.abs(polyArea(b[0])) - Math.abs(polyArea(a[0]))), [main, ...rest] = list;
  if (!rest.length) return { all: rings, main: main ?? [] };
  const strips: Pt[][] = [], dense = (r: Pt[]) => r.flatMap(([x, y], i): Pt[] => { const [u, v] = r[(i + 1) % r.length], n = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / 1.5)); return Array.from({ length: n }, (_, k) => [x + ((u - x) * k) / n, y + ((v - y) * k) / n]); }), M = dense(main[0]);
  for (const p of rest) {
    const D = dense(p[0]), w = Math.min(width, boxOfPts([p[0]])!.w * 0.8);
    let best: [Pt, Pt] = [D[0], M[0]], d = Infinity;
    for (const a of D) for (const b of M) { const l = Math.hypot(a[0] - b[0], a[1] - b[1]); if (l < d) { d = l; best = [a, b]; } }
    // Straight above or below each other: tie them in the middle of what they share.
    const db = boxOfPts([p[0]])!, near = M.filter((m) => Math.abs(m[1] - best[1][1]) < 1), x0 = Math.max(db.x, Math.min(...near.map((m) => m[0]))), x1 = Math.min(db.x + db.w, Math.max(...near.map((m) => m[0]))), upright = Math.abs(best[0][0] - best[1][0]) < 0.6 * d && x1 - x0 > w;
    const [a, b]: [Pt, Pt] = upright ? [[(x0 + x1) / 2, best[0][1]], [(x0 + x1) / 2, best[1][1]]] : best, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n: Pt = [(-u[1] * w) / 2, (u[0] * w) / 2], e = w * 0.6;
    strips.push([[a[0] - u[0] * e + n[0], a[1] - u[1] * e + n[1]], [b[0] + u[0] * e + n[0], b[1] + u[1] * e + n[1]], [b[0] + u[0] * e - n[0], b[1] + u[1] * e - n[1]], [a[0] - u[0] * e - n[0], a[1] - u[1] * e - n[1]]]);
  }
  return { all: booleanRings('union', C(rings), strips.map((s) => C([s]))), main };
}

/** One thing on the string. The string runs along y = 0. */
export interface BannerItem { ch: string; color: string; rings: Pt[][]; folds: Pt[][]; /** Second layer glued on top */ ink?: { color: string; rings: Pt[][] }; x: number; w: number }
export interface BannerPlan { items: BannerItem[]; /** Length of the banner in mm */ length: number; hole: number; edge: number; notes: Text[] }

export function planBanner(q: BannerSpec, layout: Layout): BannerPlan {
  const H = q.height, { hole, edge } = holeOf(q), r = hole / 2, flap = tabOf(H), notes: Text[] = [], colors = q.colors.length ? q.colors : ['#d4202f'];
  if (!(H >= BANNER_HEIGHT.min && H <= BANNER_HEIGHT.max)) throw new Error(`Die Höhe muss zwischen ${BANNER_HEIGHT.min} und ${BANNER_HEIGHT.max} mm liegen / the height has to be between ${BANNER_HEIGHT.min} and ${BANNER_HEIGHT.max} mm`);
  const text = [...q.text.replace(/[❤♡💗]/gu, '♥').replace(/[☆⭐]/gu, '★').replace(/\uFE0F/g, '').replace(/\s+/g, ' ').trim()], plain = q.kind === 'pennants' && !text.length;
  if (!text.length && !plain) throw new Error('Trag zuerst einen Text ein / enter a text first');
  if (text.length > MAX_LETTERS || (plain && !(q.count >= 1 && q.count <= MAX_LETTERS))) throw new Error(`Höchstens ${MAX_LETTERS} auf einmal / at most ${MAX_LETTERS} at once`);
  const cap = boxOfContours(layout({ ...DEFAULT_TEXT, font: q.font, size: 100, text: 'H' }));
  if (!cap) throw new Error('Mit dieser Schrift geht es nicht / this font does not work');
  /** Outline of a letter with the top of the capitals at 0 and their feet at `h` */
  const glyph = (ch: string, h: number): Pt[][] | null => {
    if (ch === '♥' || ch === '★') { const cs = ch === '♥' ? shapeContours({ kind: 'heart', w: h * 0.95, h: h * 0.86 }) : shapeContours({ kind: 'star', points: 5, r: h * 0.54, inner: 0.5 }), b = boxOfContours(cs)!; return closedRings(transformContours(cs, translate(-b.x, (h - b.h) / 2 - b.y)), 0.01); }
    const k = h / cap.h, cs = layout({ ...DEFAULT_TEXT, font: q.font, size: 100 * k, text: ch }), b = boxOfContours(cs);
    return b && b.w > 0.1 ? closedRings(transformContours(cs, translate(-b.x, -cap.y * k)), 0.01) : null;
  };
  const items: BannerItem[] = [], missing: string[] = [];
  let x = 0, n = 0;
  const next = () => colors[n++ % colors.length];
  if (q.kind === 'pennants') {
    const base = pennant(q.shape, H), w = boxOfPts([base])!.w, D = r + edge, tri = q.shape === 'triangle', sheet = q.hang === 'tab' ? booleanRings('union', C([base]), [C([[[flap * 0.35, -flap], [w - flap * 0.35, -flap], [w, 0], [w, 1], [0, 1], [0, 0]]])]) : [base, circle(tri ? D * 1.9 : D * 1.2, D, r), circle(w - (tri ? D * 1.9 : D * 1.2), D, r)];
    const top = q.hang === 'holes' ? 2 * D + 1 : H * 0.08, list = plain ? Array<string>(q.count).fill(' ') : text;
    // One size for all letters, as large as the widest of them allows
    const tall = H * (tri ? 0.42 : q.shape === 'swallow' ? 0.5 : 0.54), rise = (h: number) => Math.max(0, ...list.map((c) => { const g = c === ' ' ? null : glyph(c, h); return g ? -boxOfPts(g)!.y : 0; })), room = (h: number) => (tri ? w * (1 - (top + rise(h) + h) / H) * 0.98 : w * 0.8), y = tri ? top : Math.max(top, (H * (q.shape === 'swallow' ? 0.84 : q.shape === 'round' ? 0.94 : 1) - tall) / 2);
    let h = tall;
    for (let i = 0; i < 40; i++) { const wide = Math.max(0, ...list.map((c) => { const g = c === ' ' ? null : glyph(c, h); return g ? boxOfPts(g)!.w : 0; })); if (wide <= room(h)) break; h *= 0.95; }
    const high = rise(h);
    for (const ch of list) {
      const g = ch === ' ' ? null : glyph(ch, h);
      if (ch !== ' ' && !g) { missing.push(ch); continue; }
      let ink: BannerItem['ink'];
      if (g) { const t = tieDots(g, Math.max(2.5, h * 0.09)).all, b = boxOfPts(t)!, down = Math.max(0, (q.hang === 'holes' ? 2 * D : 2) - (y + (tri ? high : (tall - h) / 2) + b.y)); ink = { color: q.ink, rings: shift(t, w / 2 - b.x - b.w / 2, y + (tri ? high : (tall - h) / 2) + down) }; }
      items.push({ ch, color: next(), rings: shift(sheet, 0, q.hang === 'holes' ? -D : 0), folds: q.hang === 'tab' ? [[[0, 0], [w, 0]]] : [], ink: ink && { ...ink, rings: shift(ink.rings, 0, q.hang === 'holes' ? -D : 0) }, x, w });
      x += w + H * 0.08;
    }
    x -= H * 0.08;
  } else {
    interface Raw { ch: string; all: Pt[][]; main: Pt[][]; at?: { y: number; two: boolean } }
    const raws: (Raw | null)[] = [], D = r + edge;
    for (const ch of text) {
      if (ch === ' ') { raws.push(null); continue; }
      const g = glyph(ch, H);
      if (!g) { missing.push(ch); continue; }
      const t = tieDots(g, Math.max(3, H * 0.09)), b = boxOfPts(t.all)!, m = boxOfPts(t.main)!;
      if (b.h > 0.48 * H && m.h > 0.36 * H && b.y < 0.45 * H) { raws.push({ ch, ...t }); continue; }
      // A dot or a dash cannot hang on its own: it gets cut out of a small sign.
      const w = Math.max(H * 0.4, b.w + H * 0.24), y = clamp(b.y, q.hang === 'holes' ? 2 * D + 3 : H * 0.08, H * 0.92 - b.h) - b.y, plate = closedRings(transformContours(shapeContours({ kind: 'rect', w, h: H, radius: H * 0.05 }), translate(w / 2, H / 2)), 0.01);
      raws.push({ ch, all: [...plate, ...shift(g, w / 2 - b.x - b.w / 2, y)], main: plate });
    }
    const real = raws.filter((x) => x !== null);
    if (q.hang === 'holes') {
      const zone = (l: Raw, e: number) => offsetRings(C(l.main), -(r + e)), want = (l: Raw) => Math.max(2.2 * hole, 0.22 * boxOfPts(l.main)!.w);
      const zones = new Map(real.map((l) => { let z = zone(l, edge); for (const e of [edge * 0.75, 1.5]) if (!z.length && e < edge) z = zone(l, e); return [l, z] as const; }));
      const wide = (l: Raw, y: number) => { const s = spans(zones.get(l)!, y); return s.length ? s[s.length - 1][1] - s[0][0] : -1; };
      for (const l of real) {
        const z = boxOfPts(zones.get(l)!), top = boxOfPts(l.main)!.y;
        if (!z) continue;
        for (let y = z.y + 0.05; y <= Math.min(z.y + z.h, top + 0.36 * H); y += 0.5) if (wide(l, y) >= want(l)) { l.at = { y, two: true }; break; }
        if (!l.at) { let best = -1; for (let y = z.y + 0.05; y <= Math.min(z.y + z.h, top + 0.2 * H); y += 0.5) { const v = wide(l, y); if (v > best + 0.5) { best = v; l.at = { y, two: v > 2.2 * hole }; } } }
      }
      const thin = real.filter((l) => !l.at).map((l) => l.ch);
      if (thin.length) throw new Error(`Bei „${[...new Set(thin)].join('“, „')}“ ist kein Platz für ein Loch. Nimm größere Buchstaben, ein kleineres Loch, eine dickere Schrift oder die Lasche. / there is no room for a hole in “${[...new Set(thin)].join('”, “')}”, use larger letters, a smaller hole, a bolder font or the flap`);
      // The same height for as many as possible: then the letters stand in line.
      const line = Math.max(0, ...real.filter((l) => l.at!.y < 0.24 * H).map((l) => l.at!.y));
      for (const l of real) { const v = wide(l, line); if (l.at!.two ? v >= 0.8 * want(l) : v >= 0) l.at!.y = line; }
      if (/\p{Ll}/u.test(q.text) && real.some((l) => Math.abs(l.at!.y - line) > 0.12 * H)) notes.push({ de: 'Kleinbuchstaben hängen tiefer als große. In Großbuchstaben wird die Girlande ruhiger.', en: 'Small letters hang lower than capitals. In capitals the banner looks calmer.' });
      for (const l of real) {
        const y = l.at!.y, s = spans(zones.get(l)!, y), a = s[0][0], b = s[s.length - 1][1], m = centre(l.all);
        // One hole goes above the centre of gravity, so that the letter hangs straight.
        const xs = l.at!.two ? [a, b] : [s.map(([u, v]) => clamp(m, u, v)).reduce((p, c) => (Math.abs(c - m) < Math.abs(p - m) ? c : p))];
        l.all = shift([...l.all, ...xs.map((c) => circle(c, y, r))], 0, -y);
      }
    }
    const folds = new Map<Raw, Pt[][]>();
    if (q.hang === 'tab') for (const l of real) {
      const b = boxOfPts(l.all)!, least = Math.max(8, 0.12 * H), solid = l.all;
      let d = 0.02 * H, s = spans(solid, b.y + d);
      while (d < 0.25 * H && !s.some(([u, v]) => v - u >= least)) { d += 0.01 * H; s = spans(solid, b.y + d); }
      const good = s.filter(([u, v]) => v - u >= 0.6 * least), use = good.length > 1 ? [good[0], good[good.length - 1]] : good.length ? good : [s[0] ?? [b.x, b.x + b.w]];
      const tabs = use.map(([u, v]) => { const w = clamp((v - u) * 0.9, 6, 0.5 * H), c = (u + v) / 2; return [c - w / 2, c + w / 2] as const; });
      l.all = shift(booleanRings('union', C(l.all), tabs.map(([u, v]) => C([[[u + 1.5, b.y - flap], [v - 1.5, b.y - flap], [v, b.y - flap + 3], [v, b.y + d + 0.3], [u, b.y + d + 0.3], [u, b.y - flap + 3]]]))), 0, -b.y);
      folds.set(l, tabs.map(([u, v]) => [[u, 0], [v, 0]]));
    }
    for (const l of raws) {
      if (!l) { x += 0.4 * H; continue; }
      const b = boxOfPts(l.all)!;
      items.push({ ch: l.ch, color: next(), rings: shift(l.all, -b.x, 0), folds: shift(folds.get(l) ?? [], -b.x, 0), x, w: b.w });
      x += b.w + 0.1 * H;
    }
    x -= 0.1 * H;
  }
  if (missing.length) notes.push({ de: `„${[...new Set(missing)].join(' ')}“ gibt es in dieser Schrift nicht.`, en: `This font has no “${[...new Set(missing)].join(' ')}”.` });
  if (!items.length) throw new Error('In dieser Schrift fehlen diese Zeichen / this font lacks these characters');
  return { items, length: Math.max(0, x), hole, edge, notes };
}
/** Pennant with its upper edge at 0, height and width in good proportion */
function pennant(shape: PennantShape, H: number): Pt[] {
  if (shape === 'triangle') return [[0, 0], [H * 0.86, 0], [H * 0.43, H]];
  const w = H * 0.74;
  if (shape === 'swallow') return [[0, 0], [w, 0], [w, H], [w / 2, H * 0.8], [0, H]];
  if (shape === 'square') return rect(0, 0, w, H);
  const arc = closedRings(transformContours(shapeContours({ kind: 'ellipse', w, h: w }), translate(w / 2, H - w / 2)), 0.01)[0].filter(([, y]) => y > H - w / 2 + 0.05).sort((a, b) => b[0] - a[0]);
  return [[0, 0], [w, 0], [w, H - w / 2], ...arc, [0, H - w / 2]];
}

export interface BannerSheet { color: string; list: Placed[] }
/** Every colour gets sheets of its own. */
export function bannerSheets(plan: BannerPlan, sheet: { w: number; h: number }): BannerSheet[] {
  const by = new Map<string, Piece[]>(), add = (color: string, ch: string, rings: Pt[][], folds: Pt[][]) => {
    const b = boxOfPts(rings)!, name = ch === ' ' ? { de: 'Wimpel', en: 'Pennant' } : { de: ch, en: ch };
    by.set(color, [...(by.get(color) ?? []), { name, cut: shift(rings, -b.x, -b.y), folds: shift(folds, -b.x, -b.y), w: b.w, h: b.h }]);
  };
  for (const i of plan.items) add(i.color, i.ink ? ' ' : i.ch, i.rings, i.folds);
  for (const i of plan.items) if (i.ink) add(i.ink.color, i.ch, i.ink.rings, []);
  return [...by].flatMap(([color, list]) => {
    const r = layoutPieces(list, sheet);
    if (!Array.isArray(r)) throw new Error(`„${r.name.de}“ ist ${Math.ceil(r.w)} × ${Math.ceil(r.h)} mm groß und passt nicht auf dieses Blatt. Nimm ein größeres Blatt oder weniger Höhe. / “${r.name.en}” is ${Math.ceil(r.w)} × ${Math.ceil(r.h)} mm and does not fit this sheet, use a larger sheet or less height`);
    return r.map((l) => ({ color, list: l }));
  });
}
/** Finished projects, one per sheet of card */
export function bannerDocs(sheets: BannerSheet[], job: JobSetup, title: string, lang: Lang = 'de'): Doc[] {
  const base = emptyDoc(title), of = new Map<string, number>(), all = (c: string) => sheets.filter((s) => s.color === c).length;
  return sheets.map(({ color, list }): Doc => {
    const film = nearestFilm(color), k = (of.get(color) ?? 0) + 1; of.set(color, k);
    return {
      ...base, // The colour comes first, because a tab only shows the beginning.
      name: `${pick(lang, film)}${all(color) > 1 ? ` ${k}/${all(color)}` : ''}, ${title}`, job: { ...job, regmarks: false, scrap: null },
      layers: [...(list.some((p) => p.piece.folds.length) ? [{ id: 'fold', name: 'Falzen', color: FOLD_COLOR, action: 'perforate' as const, visible: true, locked: false }] : []), { id: 'cut', name: film.de, color, action: 'cut', visible: true, locked: false }],
      objects: list.flatMap(({ piece, x, y }): DesignObject[] => {
        const groupId = piece.folds.length ? newId('g') : undefined, head = { type: 'path' as const, groupId, matrix: translate(x, y) }, name = pick(lang, piece.name);
        return [{ ...head, id: newId('o'), name, layerId: 'cut', contours: smooth(piece.cut) }, ...(piece.folds.length ? [{ ...head, id: newId('o'), name: `${name} ${tr(lang, 'Falze', 'folds')}`, layerId: 'fold', contours: piece.folds.map((f) => polyToContour(f, false)) }] : [])];
      }),
    };
  });
}
/** What the preview needs */
export interface BannerPicture { items: { ch: string; color: string; d: string; fold: string; ink?: { color: string; d: string }; x: number; w: number }[]; length: number; hole: number; edge: number; notes: Text[]; sheets: { color: string; d: string }[] }
export function bannerPicture(plan: BannerPlan, sheets: BannerSheet[]): BannerPicture {
  const d = (r: Pt[][]) => contoursToPath(C(r));
  return {
    length: plan.length, hole: plan.hole, edge: plan.edge, notes: plan.notes,
    items: plan.items.map((i) => ({ ch: i.ch, color: i.color, d: d(i.rings), fold: contoursToPath(i.folds.map((f) => polyToContour(f, false))), ...(i.ink ? { ink: { color: i.ink.color, d: d(i.ink.rings) } } : {}), x: i.x, w: i.w })),
    sheets: sheets.map((s) => ({ color: s.color, d: s.list.map((p) => d(shift(p.piece.cut, p.x, p.y))).join('') })),
  };
}
