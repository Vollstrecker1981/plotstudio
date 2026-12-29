import type { Box, Doc, JobSetup, Matrix } from './types';
import { emptyDoc, newId } from './commands';
import { mul, transformContours, translate } from './geometry';
import { tr, type Lang } from './i18n';
import { BLEED } from './pattern';
import { REG } from './plan';
import { shapeContours } from './shapes';

/** Cards with pictures: printed on both sides if wanted, then cut out along registration marks. */
export interface CardSize { w: number; h: number; /** Radius of the corners */ radius: number }
/** `fill`: the picture covers the card, what is too much gets cut off. `whole`: all of it with a white edge. */
export type CardFit = 'fill' | 'whole';
export const CARD_SIZES: (CardSize & { id: string; name: { de: string; en: string }; /** Copies of each picture */ copies: number })[] = [
  { id: 'play', name: { de: 'Spielkarte', en: 'Playing card' }, w: 63, h: 88, radius: 3, copies: 1 },
  { id: 'memo', name: { de: 'Memo', en: 'Matching pairs' }, w: 60, h: 60, radius: 4, copies: 2 },
  { id: 'business', name: { de: 'Visitenkarte', en: 'Business card' }, w: 85, h: 55, radius: 0, copies: 8 },
];
/** Squares of the sheet for measuring the back, to each side */
export const DUPLEX = 10;
export const MAX_CARD_SHEETS = 12, MIN_CARD = 25, MAX_CARD = 280;
/** White edge around a picture that is shown whole */
const EDGE = 3;
/** Free room between the marks and the print, and between two prints */
const CLEAR = 1, GAP = 2 * BLEED;

/** Places on one sheet. The matrix leads from the card to the sheet; cards may lie turned by a quarter. */
export function cardPlaces(c: CardSize, sheet: { w: number; h: number }, inset: number): Matrix[] {
  const lo = inset + CLEAR + BLEED, keep = inset + REG.arm + CLEAR + BLEED;
  // Three corners belong to the marks, the last one is free.
  const taken = (x: number, y: number, w: number, h: number) => { const l = x < keep, r = x + w > sheet.w - keep, o = y < keep, u = y + h > sheet.h - keep; return (l && o) || (r && o) || (l && u); };
  let best: Matrix[] = [];
  for (const turn of [false, true]) {
    const w = turn ? c.h : c.w, h = turn ? c.w : c.h, cols = Math.floor((sheet.w - 2 * lo + GAP + 1e-6) / (w + GAP)), rows = Math.floor((sheet.h - 2 * lo + GAP + 1e-6) / (h + GAP));
    for (let n = cols; n > 0; n--) for (let m = rows; m > 0; m--) {
      if (n * m <= best.length) break;
      const W = n * (w + GAP) - GAP, H = m * (h + GAP) - GAP, mid = (sheet.w - W) / 2, top = (sheet.h - H) / 2;
      // In the middle if possible, otherwise right behind the marks.
      for (const [x0, y0] of [[mid, top], [mid, Math.min(keep, sheet.h - lo - H)], [Math.min(keep, sheet.w - lo - W), top], [sheet.w - lo - W, sheet.h - lo - H]]) {
        const at: Matrix[] = [];
        for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
          const x = x0 + i * (w + GAP), y = y0 + j * (h + GAP);
          if (!taken(x, y, w, h)) at.push(turn ? [0, 1, -1, 0, x + w, y] : [1, 0, 0, 1, x, y]);
        }
        if (at.length > best.length) best = at;
      }
    }
  }
  return best;
}
/** The card with everything that is printed for it */
export const printBox = (c: CardSize): Box => ({ x: -BLEED, y: -BLEED, w: c.w + 2 * BLEED, h: c.h + 2 * BLEED });
/** Where a picture lies on the card. It is never squeezed. */
export function pictureBox(c: CardSize, pic: { w: number; h: number }, fit: CardFit): Box {
  const e = fit === 'whole' ? EDGE : 0, W = c.w - 2 * e, H = c.h - 2 * e, k = (fit === 'whole' ? Math.min : Math.max)(W / pic.w, H / pic.h);
  return { x: (c.w - pic.w * k) / 2, y: (c.h - pic.h * k) / 2, w: pic.w * k, h: pic.h * k };
}
/**
 * The picture and its reflections past the edges of the card. That way the print goes over the cut without
 * losing anything of a picture that has exactly the shape of the card.
 */
export function pictureTiles(c: CardSize, pic: { w: number; h: number }, fit: CardFit): { box: Box; m: Matrix }[] {
  const box = pictureBox(c, pic, fit), out: { box: Box; m: Matrix }[] = [{ box, m: [1, 0, 0, 1, 0, 0] }], area = printBox(c);
  if (fit === 'whole') return out;
  // Mirrored at the left or right, and at the upper or lower edge of the picture
  const xs: [number, number][] = [[1, 0], ...(box.x > area.x + 1e-6 ? [[-1, 2 * box.x], [-1, 2 * (box.x + box.w)]] as [number, number][] : [])], ys: [number, number][] = [[1, 0], ...(box.y > area.y + 1e-6 ? [[-1, 2 * box.y], [-1, 2 * (box.y + box.h)]] as [number, number][] : [])];
  for (const [sx, x] of xs) for (const [sy, y] of ys) if (sx < 0 || sy < 0) out.push({ box, m: [sx, 0, 0, sy, x, y] });
  return out;
}

export interface CardPlan { places: Matrix[]; sheets: number }
export function planCards(c: CardSize, total: number, sheet: { w: number; h: number }, inset = 10): CardPlan {
  if (![c.w, c.h].every((v) => v >= MIN_CARD && v <= MAX_CARD)) throw new Error(`Eine Karte muss zwischen ${MIN_CARD} und ${MAX_CARD} mm groß sein. / a card has to measure between ${MIN_CARD} and ${MAX_CARD} mm`);
  if (!(c.radius >= 0 && c.radius <= Math.min(c.w, c.h) / 2)) throw new Error('Die Ecken sind zu rund für diese Karte. / the corners are too round for this card');
  const places = cardPlaces(c, sheet, inset);
  if (!places.length) throw new Error('Diese Karte passt nicht auf das Blatt, weil die Passermarken Platz brauchen. / this card does not fit the sheet, because the registration marks need room');
  const sheets = Math.ceil(total / places.length);
  if (sheets > MAX_CARD_SHEETS) throw new Error(`Das wären ${sheets} Bögen, höchstens ${MAX_CARD_SHEETS} gehen auf einmal. Nimm weniger Karten oder ein größeres Blatt. / that would be ${sheets} sheets, at most ${MAX_CARD_SHEETS} are possible at once`);
  return { places, sheets };
}

export interface CardFace { front: string; back?: string; name?: string }
/** One project per sheet. Pictures come ready painted, as large as `printBox`. */
export function cardDocs(c: CardSize, faces: CardFace[], plan: CardPlan, setup: JobSetup, title: string, lang: Lang = 'de'): Doc[] {
  const base = emptyDoc(title), box = printBox(c), backs = faces.some((f) => f.back), per = plan.places.length;
  const layer = (id: string, name: string, color: string, action: 'cut' | 'print') => ({ id, name, color, action, visible: true, locked: false }), outline = transformContours(shapeContours({ kind: 'rect', w: c.w, h: c.h, radius: c.radius }), translate(c.w / 2, c.h / 2));
  return Array.from({ length: plan.sheets }, (_, n): Doc => ({
    ...base, name: plan.sheets > 1 ? `${title} ${n + 1}/${plan.sheets}` : title, job: { ...setup, regmarks: true, mirror: false, scrap: null },
    layers: [layer('rim', 'Kartenrand', '#d6006d', 'cut'), layer('front', 'Vorderseite', '#5b6470', 'print'), ...(backs ? [{ ...layer('back', 'Rückseite', '#5b6470', 'print'), side: 'back' as const }] : [])],
    objects: faces.slice(n * per, (n + 1) * per).flatMap((f, i) => {
      const m = plan.places[i], groupId = newId('g'), pic = (href: string, layerId: string, name: string, matrix: Matrix) => ({ id: newId('o'), type: 'image' as const, name, layerId, groupId, matrix, contours: [], image: { href, w: box.w, h: box.h } });
      return [
        // Seen through the paper, the way the back really lies behind the front. The printed page turns it round again.
        ...(f.back ? [pic(f.back, 'back', tr(lang, 'Rückseite', 'Back'), mul(m, mul([-1, 0, 0, 1, c.w, 0], translate(box.x, box.y))))] : []),
        pic(f.front, 'front', f.name || tr(lang, 'Vorderseite', 'Front'), mul(m, translate(box.x, box.y))),
        { id: newId('o'), type: 'path' as const, name: tr(lang, 'Kartenrand', 'Card edge'), layerId: 'rim', groupId, matrix: m, contours: outline },
      ];
    }),
  }));
}
