import type { Contour, Pt } from './types';
import { parsePath, polyArea, polyToContour, scaleAbout, transformContours } from './geometry';
import { booleanRings, offsetRings, refit } from './boolean';
import { colorGap, nearestFilm } from './films';
import { pick, type Lang } from './i18n';

/** One picture of the collection (Microsoft Fluent Emoji, MIT). `d` is the version in one colour, `s` the parts of the coloured one from bottom to top, both on a square of 1000. */
export interface MotifData { id: string; g: MotifGroup; de: string; en: string; /** Words to find it by */ k: string; d: string; s?: [string, string][] }
export type MotifGroup = 'faces' | 'people' | 'nature' | 'food' | 'travel' | 'fun' | 'things' | 'signs';
export const MOTIF_GROUPS: Record<MotifGroup, { de: string; en: string }> = {
  nature: { de: 'Tiere und Pflanzen', en: 'Animals and plants' }, fun: { de: 'Sport und Feste', en: 'Sports and parties' }, food: { de: 'Essen und Trinken', en: 'Food and drink' }, travel: { de: 'Unterwegs', en: 'Travel' },
  things: { de: 'Dinge', en: 'Things' }, people: { de: 'Menschen', en: 'People' }, faces: { de: 'Gesichter', en: 'Faces' }, signs: { de: 'Zeichen', en: 'Signs' },
};
/** Motifs are handled in this size: a square of 100 */
export const MOTIF_SIZE = 100;
const small = scaleAbout(0.1, 0.1, 0, 0);
export const motifOutline = (m: MotifData): Contour[] => transformContours(parsePath(m.d), small);

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
/** All words have to match. Hits in the name come before hits in the keywords. */
export function searchMotifs(list: MotifData[], query: string, group?: MotifGroup | null, lang?: Lang): MotifData[] {
  const words = plain(query).split(/\s+/).filter(Boolean), inGroup = group ? list.filter((m) => m.g === group) : list;
  if (!words.length) return inGroup;
  const rank = (m: MotifData) => {
    const names = plain(`${m.de} ${m.en} ${lang ? pick(lang, m) : ''}`), all = `${names} ${plain(m.k)}`;
    let r = 0;
    for (const w of words) { if (!all.includes(w)) return 0; r += [plain(m.de), plain(m.en)].includes(w) ? 9 : names.split(/[^a-z0-9]+/).includes(w) ? 4 : names.includes(w) ? 3 : all.split(/[^a-z0-9]+/).includes(w) ? 2 : 1; }
    // Hits in the other language are welcome, but later: "Hund" is not a hundred.
    if (lang && words.every((w) => plain(pick(lang, m)).includes(w))) r += 6;
    return r;
  };
  // Somebody who types a word wants to find it, whatever topic is open.
  return list.map((m) => ({ m, r: rank(m) })).filter((x) => x.r).sort((a, b) => b.r - a.r).map((x) => x.m);
}

const contours = (r: Pt[][]) => r.map((p) => polyToContour(p, true));
const area = (r: Pt[][]) => Math.abs(r.reduce((s, p) => s + polyArea(p), 0));
/** How far a lower film reaches under the one above it, in units of the motif */
const UNDER = 0.8, SLIVER = 0.25, SPECK = 1.5;
export interface Film { color: string; contours: Contour[] }
const done = new Map<string, Film[]>();
/**
 * The coloured motif as a few films, the top one first. Shades of one colour become one film. Each film is a full area:
 * what lies on top of it covers it completely, so that small misalignments never show the shirt.
 */
export function motifFilms(m: MotifData, max = 3): Film[] {
  const key = `${m.id}|${max}`, known = done.get(key);
  if (known) return known;
  let groups: { color: string; rings: Pt[][] }[] = [], above: Contour[] = [];
  for (const [c, d] of [...(m.s ?? [])].reverse()) {
    const shape = transformContours(parsePath(d), small), seen = above.length ? booleanRings('subtract', shape, [above]) : booleanRings('union', shape, []), color = nearestFilm(c).hex;
    above = contours(booleanRings('union', above, [shape]));
    if (!seen.length) continue;
    const g = groups.find((x) => x.color === color);
    if (g) g.rings = booleanRings('union', contours(g.rings), [contours(seen)]); else groups.push({ color, rings: seen });
  }
  while (groups.length > max) {
    // Leaves out the colour that is missed least: little area, close to another one
    let best = Infinity, from = groups[0], to = groups[1];
    for (const a of groups) for (const b of groups) if (a !== b) { const cost = Math.min(area(a.rings), 900) ** 0.5 * colorGap(a.color, b.color); if (area(a.rings) <= area(b.rings) && cost < best) { best = cost; from = a; to = b; } }
    to.rings = booleanRings('union', contours(to.rings), [contours(from.rings)]);
    groups = groups.filter((g) => g !== from);
  }
  // A film for a tiny patch in nearly the same colour is not worth the trouble. Dark eyes stay.
  const all = groups.reduce((s, g) => s + area(g.rings), 0);
  for (const g of [...groups].sort((a, b) => area(a.rings) - area(b.rings))) {
    const to = groups.filter((x) => x !== g).sort((a, b) => colorGap(a.color, g.color) - colorGap(b.color, g.color))[0];
    if (!to || area(g.rings) > 0.08 * all || colorGap(to.color, g.color) > 220) continue;
    to.rings = booleanRings('union', contours(to.rings), [contours(g.rings)]);
    groups = groups.filter((x) => x !== g);
  }
  // Threads and specks cannot be weeded.
  groups = groups.map((g) => ({ ...g, rings: offsetRings(contours(offsetRings(contours(g.rings), -SLIVER)), SLIVER).filter((p) => polyArea(p) < 0 || polyArea(p) > SPECK) })).filter((g) => area(g.rings) > SPECK).sort((a, b) => area(a.rings) - area(b.rings));
  const out = groups.map((g, i): Film => {
    const upper = groups.slice(0, i).flatMap((x) => [contours(x.rings)]);
    if (!upper.length) return { color: g.color, contours: refit(g.rings, 0.2) };
    const own = contours(g.rings), over = contours(booleanRings('union', upper[0], upper.slice(1))), solid = contours(g.rings.filter((p) => polyArea(p) > 0));
    const under = booleanRings('intersect', contours(booleanRings('union', solid, [contours(offsetRings(own, UNDER))])), [contours(offsetRings(over, 0.05))]);
    return { color: g.color, contours: refit(booleanRings('union', own, [contours(under)]), 0.4) };
  });
  if (done.size > 200) done.clear();
  done.set(key, out);
  return out;
}
