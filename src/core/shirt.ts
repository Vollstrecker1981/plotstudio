import { glitters } from './films';
import type { Box, DesignObject, Doc, Matrix, Pt, ShirtPlace } from './types';
import { applyPt, boxOfContours, boxOfPts, contoursToPath, mul, transformContours, translate, unionBox } from './geometry';
import { objectContours } from './shapes';
import { circle, findStone, stoneColors } from './stones';

/** Typical measures of a T-shirt lying flat, in mm: width under the arms and length from the collar seam */
export interface ShirtSize { id: string; kids: boolean; w: number; h: number }
const s = (id: string, kids: boolean, w: number, h: number): ShirtSize => ({ id, kids, w, h });
export const SHIRTS: ShirtSize[] = [
  s('98/104', true, 340, 440), s('110/116', true, 365, 480), s('122/128', true, 390, 520), s('134/140', true, 420, 560), s('146/152', true, 450, 600), s('158/164', true, 480, 640),
  s('XS', false, 470, 670), s('S', false, 490, 700), s('M', false, 520, 720), s('L', false, 550, 740), s('XL', false, 580, 760), s('XXL', false, 610, 780), s('3XL', false, 640, 800),
];
export const DEFAULT_SHIRT = 'M';
/** Finds "l", "XXL", "2XL" or a single child size such as 128. */
export function findShirt(id: string): ShirtSize | undefined {
  const v = id.trim().toUpperCase().replace(/^2XL$/, 'XXL').replace(/^XXXL$/, '3XL');
  return SHIRTS.find((x) => x.id === v) ?? (/^\d{2,3}$/.test(v) ? SHIRTS.find((x) => x.kids && x.id.split('/').some((n) => Math.abs(Number(n) - Number(v)) <= 2)) : undefined);
}
export const PLACES: Record<ShirtPlace, { de: string; en: string }> = {
  chest: { de: 'Brust', en: 'Chest' }, left: { de: 'Linke Brust', en: 'Left chest' }, back: { de: 'Rücken', en: 'Back' }, neck: { de: 'Nacken', en: 'Neck' }, sleeve: { de: 'Ärmel', en: 'Sleeve' },
};
export const isBack = (p: ShirtPlace) => p === 'back' || p === 'neck';
const r5 = (v: number) => Math.round(v / 5) * 5;
/** How wide a design usually is at this place */
export const usualWidth = (z: ShirtSize, p: ShirtPlace) => r5({ chest: 0.54 * z.w, back: 0.56 * z.w, left: 0.17 * z.w, neck: 0.15 * z.w, sleeve: 0.15 * z.w }[p]);
/** Depth of the collar in front and behind, from its highest point at the shoulder */
export const collar = (z: ShirtSize, back: boolean) => (back ? 0.04 : 0.185) * z.w;
/** Usual distance from the collar to the upper edge of the design */
export const usualTop = (z: ShirtSize, p: ShirtPlace) => r5(({ chest: 0.14, back: 0.18, left: 0.17, neck: 0.05, sleeve: 0 } as const)[p] * z.w);

/** Outline of the shirt with the middle of the shoulders at 0 / 0, and the opening at the collar */
export function shirtShape(z: ShirtSize, back: boolean) {
  const { w, h } = z, f = (...v: number[]) => v.map((x) => Math.round(x * w * 10) / 10).join(' '), n = 0.17, c = collar(z, back) / w, L = h / w;
  const half = (k: 1 | -1) => ({ neck: [k * n, 0], tip: [k * 0.43, 0.085], cuff: [k * 0.695, 0.4], under: [k * 0.548, 0.575], arm: [k * 0.5, 0.46], hem: [k * 0.505, L] });
  const r = half(1), l = half(-1), p = (a: number[]) => f(a[0], a[1]);
  const body = `M${p(r.neck)}L${p(r.tip)}C${f(0.5, 0.115, 0.545, 0.16)} ${p(r.cuff)}L${p(r.under)}L${p(r.arm)}C${f(0.492, 0.8, 0.492, 1)} ${p(r.hem)}Q${f(0, L + 0.02)} ${p(l.hem)}C${f(-0.492, 1, -0.492, 0.8)} ${p(l.arm)}L${p(l.under)}L${p(l.cuff)}C${f(-0.545, 0.16, -0.5, 0.115)} ${p(l.tip)}L${p(l.neck)}`;
  const curve = (depth: number, from: number) => `C${f(from * 0.95, depth * 0.75, from * 0.55, depth)} ${f(0, depth)}S${f(-from * 0.95, depth * 0.75)} ${f(-from, 0)}`;
  const seams = [r, l].map((x) => `M${p(x.tip)}Q${f(x.tip[0] * 1.0, 0.28)} ${p(x.arm)}`).join('');
  const band = `M${f(-n, 0)}C${f(-n * 0.95, c * 0.75, -n * 0.55, c)} ${f(0, c)}S${f(n * 0.95, c * 0.75)} ${f(n, 0)}L${f(n + 0.035, 0.013)}C${f(n * 1.1, c * 0.85 + 0.02, n * 0.65, c + 0.036)} ${f(0, c + 0.036)}S${f(-n * 1.1, c * 0.85 + 0.02)} ${f(-n - 0.035, 0.013)}Z`;
  return {
    outline: `${body}C${f(-n * 0.95, c * 0.75, -n * 0.55, c)} ${f(0, c)}S${f(n * 0.95, c * 0.75)} ${f(n, 0)}Z`, band, seams,
    /** The inside of the back that shows through the collar in front */
    inside: back ? '' : `M${f(n, 0)}${curve(0.04, n)}C${f(-n * 0.95, c * 0.75, -n * 0.55, c)} ${f(0, c)}S${f(n * 0.95, c * 0.75)} ${f(n, 0)}Z`,
    hem: `M${f(-0.503, L - 0.045)}Q${f(0, L - 0.025)} ${f(0.503, L - 0.045)}`,
    box: { x: -0.74 * w, y: -0.03 * w, w: 1.48 * w, h: h + 0.06 * w } as Box,
  };
}
/** Where a design of this size goes: moves its centre there and turns it (sleeve) */
export function shirtSpot(z: ShirtSize, place: ShirtPlace, d: { w: number; h: number }, top = usualTop(z, place)): { x: number; y: number; angle: number } {
  if (place === 'sleeve') return { x: 0.55 * z.w, y: 0.355 * z.w, angle: -40 };
  return { x: place === 'left' ? 0.2 * z.w : 0, y: collar(z, isBack(place)) + top + d.h / 2, angle: 0 };
}
/** A cap from the front in mm, with the button at 0 / 0 */
export const CAP = {
  crown: 'M-94 122C-98 62-66 4 0 4S98 62 94 122C62 110-62 110-94 122Z',
  brim: 'M-94 122C-62 110 62 110 94 122C106 130 113 144 112 157C74 134-74 134-112 157C-113 144-106 130-94 122Z',
  /** Seams of the panels, eyelets, and the stitching of the brim */
  seams: 'M0 4V113M0 4C-34 18-56 62-58 115M0 4C34 18 56 62 58 115M-101 134C-66 118 66 118 101 134M-107 144C-70 125 70 125 107 144',
  holes: [[-34, 38], [34, 38]] as Pt[], button: { rx: 9, ry: 4.5 },
  box: { x: -122, y: -8, w: 244, h: 174 } as Box,
};
/** The front of a cap takes about 110 × 55 mm. */
export const capWidth = (d: { w: number; h: number }) => r5(Math.min(110, (55 * d.w) / d.h));
/** The design stands a little above the brim. */
export const capSpot = (d: { w: number; h: number }) => ({ x: 0, y: 101 - Math.max(d.h, 40) / 2, angle: 0 });
/** Everything of the design that ends up on a shirt */
export function pressed(doc: Doc): DesignObject[] {
  const on = new Set(doc.layers.filter((l) => l.visible).map((l) => l.id));
  return doc.objects.filter((o) => on.has(o.layerId) && o.type !== 'image');
}
/** What is seen on the shirt, the top one first. `d` or `image`, in mm from the corner of the design. */
export interface Film { color: string; d: string; glitter?: boolean; /** Rhinestones: their centres and radius. `d` holds the same as plain circles. */ stones?: { at: Pt[]; r: number }; /** Ink that only darkens what lies under it */ ink?: boolean; image?: { href: string; w: number; h: number; matrix: Matrix; /** Cut out along this line */ clip?: string } }
/**
 * The design on the shirt with everything that is printed. Sublimation ink colours the fabric itself, on film for it the colours lie
 * on white. The paper is never seen, so a cut line only shows where the picture ends.
 */
export function onShirt(doc: Doc, here: DesignObject[], sublimation: boolean): { films: Film[]; x: number; y: number; w: number; h: number } | null {
  const layers = doc.layers.filter((l) => l.visible), kind = new Map(layers.map((l) => [l.id, l.action])), solid = here.filter((o) => o.type !== 'image'), lines = solid.filter((o) => kind.get(o.layerId) !== 'print' && !o.stones);
  const corners = (o: DesignObject & { type: 'image' }) => ([[0, 0], [o.image.w, 0], [o.image.w, o.image.h], [0, o.image.h]] as Pt[]).map(([x, y]) => applyPt(o.matrix, x, y));
  const edge = new Map<string, DesignObject[]>(), rim = new Set<string>();
  for (const o of here) if (o.type === 'image' && kind.get(o.layerId) === 'print') {
    const b = boxOfPts([corners(o)])!, x = b.x + b.w / 2, y = b.y + b.h / 2, own = lines.filter((l) => l.groupId && l.groupId === o.groupId);
    const around = own.length ? own : lines.filter((l) => { const c = boxOfContours(objectContours(l)); return c && c.x < x && c.x + c.w > x && c.y < y && c.y + c.h > y && c.w > b.w / 3; });
    edge.set(o.id, around); for (const l of around) rim.add(l.id);
  }
  const printed = edge.size > 0 || solid.some((o) => kind.get(o.layerId) === 'print'), shown = (o: DesignObject) => o.type === 'image' ? edge.has(o.id) : !!o.stones || !(sublimation && printed && kind.get(o.layerId) !== 'print');
  const seen = here.filter(shown), box = unionBox(seen.map((o) => (o.type !== 'image' ? boxOfContours(objectContours(o)) : boxOfContours(edge.get(o.id)!.flatMap(objectContours)) ?? boxOfPts([corners(o)]))));
  if (!box) return null;
  const move: Matrix = translate(-box.x, -box.y), path = (l: DesignObject[]) => contoursToPath(transformContours(l.flatMap(objectContours), move)), prints: Film[] = [], films: Film[] = [], gems: Film[] = [];
  for (const l of layers) {
    const on = seen.filter((o) => o.layerId === l.id && !o.stones), set = seen.filter((o) => o.layerId === l.id && o.stones);
    // What is seen are the stones, a little smaller than the holes of the template.
    const all = set.flatMap(stoneColors);
    for (const color of new Set(all.map((c) => c.color))) {
      const same = all.filter((c) => c.color === color).flatMap((c) => c.stones);
      for (const size of new Set(same.map((q) => q.size))) {
        const r = findStone(size).d / 2, at = same.filter((q) => q.size === size).map((q) => applyPt(move, q.p[0], q.p[1]));
        gems.push({ color: color ?? l.color, d: contoursToPath(at.map((p) => circle(p, r))), stones: { at, r } });
      }
    }
    if (l.action === 'print') {
      for (const o of [...on].reverse()) {
        if (o.type === 'image') prints.push({ color: '#ffffff', d: '', ink: true, image: { ...o.image, matrix: mul(move, o.matrix), ...(edge.get(o.id)!.length ? { clip: path(edge.get(o.id)!) } : {}) } });
        else prints.push({ color: l.color, d: path([o]), ink: sublimation });
      }
    } else {
      const white = on.filter((o) => rim.has(o.id)), rest = on.filter((o) => !rim.has(o.id));
      if (rest.length) films.push({ color: l.color, d: path(rest), ...(glitters(doc, l) ? { glitter: true } : {}) });
      if (white.length) films.push({ color: '#ffffff', d: path(white) });
    }
  }
  return { films: [...gems, ...prints, ...films].filter((f) => f.d || f.image), ...box };
}
/** The cut of the stones as four paths to lay over their colour: facets towards the light, facets away from it, the flat top, and a few sparkles */
export function facets({ at, r }: { at: Pt[]; r: number }) {
  const n = (v: number) => v.toFixed(2), LIGHT = -2.2, fine = at.length <= 6000;
  let light = '', dark = '', top = '', spark = '';
  at.forEach(([x, y], i) => {
    // Every stone lies a little differently, that is what makes them glitter.
    const turn = ((i * 7919) % 97) / 97 * (Math.PI / 4), p = (k: number, f: number) => `${n(x + Math.cos(turn + k * Math.PI / 4) * r * f)} ${n(y + Math.sin(turn + k * Math.PI / 4) * r * f)}`;
    if (fine) {
      for (let k = 0; k < 8; k++) {
        const c = Math.cos(turn + (k + 0.5) * Math.PI / 4 - LIGHT), d = `M${p(k, 0.55)}L${p(k, 0.98)}L${p(k + 1, 0.98)}L${p(k + 1, 0.55)}Z`;
        if (c > 0.45) light += d; else if (c < -0.3) dark += d;
      }
      top += `M${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => p(k, 0.55)).join('L')}Z`;
    } else top += `M${p(0, 0.5)}L${p(2, 0.5)}L${p(4, 0.5)}L${p(6, 0.5)}Z`;
  });
  const stars = Math.min(5, Math.ceil(at.length / 30)), s = Math.max(6.5, r * 4.6), q = s * 0.09;
  for (let k = 0; k < stars; k++) {
    const [x, y] = at[Math.floor(((k + 0.5) / stars) * at.length)];
    spark += `M${n(x)} ${n(y - s)}L${n(x + q)} ${n(y - q)}L${n(x + s)} ${n(y)}L${n(x + q)} ${n(y + q)}L${n(x)} ${n(y + s)}L${n(x - q)} ${n(y + q)}L${n(x - s)} ${n(y)}L${n(x - q)} ${n(y - q)}Z`;
  }
  return { light, dark, top, spark };
}
export const pressBox = (l: DesignObject[]): Box | null => unionBox(l.map((o) => boxOfContours(objectContours(o))));
/** Names of the parts of a jersey end with the size they are made for, "Emma (XS)". That is how a sheet knows its shirts, also when it was made earlier or something was copied. */
export const withSize = (name: string, size: string) => `${name.replace(/ \([^()]*\)$/, '')} (${size})`;
const sizeIn = (name: string) => { const m = / \(([^()]+)\)$/.exec(name); return m && SHIRTS.some((x) => x.id === m[1]) ? m[1] : undefined; };
export interface Wearer { id: string; label: string; size: string; objects: DesignObject[] }
/** The shirts of a sheet with names and numbers. Empty when everything belongs on one shirt. */
export function wearers(doc: Doc): Wearer[] {
  const groups = new Map<string, Wearer>(), extra: DesignObject[] = [];
  for (const o of doc.objects) { const size = o.groupId && sizeIn(o.name); if (size && !groups.has(o.groupId!)) groups.set(o.groupId!, { id: o.groupId!, label: '', size, objects: [] }); }
  if (groups.size < 2) return [];
  for (const o of doc.objects) { const w = o.groupId && groups.get(o.groupId); if (w) w.objects.push(o); else extra.push(o); }
  const all = [...groups.values()], mid = (l: DesignObject[]) => { const b = pressBox(l); return b && { x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h }; }, spots = all.map((w) => mid(w.objects));
  // Something added later belongs to the shirt it lies on or next to.
  for (const o of extra) {
    const c = mid([o]), far = spots.map((s) => (s && c ? Math.max(0, Math.abs(s.x - c.x) - s.w / 2) + Math.max(0, Math.abs(s.y - c.y) - s.h / 2) : Infinity));
    all[far.indexOf(Math.min(...far))].objects.push(o);
  }
  for (const w of all) w.label = w.objects.flatMap((o) => (o.type === 'text' && o.groupId === w.id ? [o.text.text.replace(/\s+/g, ' ')] : [])).join(' ') || w.objects[0].name.replace(/ \([^()]*\)$/, '');
  return all;
}
