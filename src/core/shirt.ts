import type { Box, Doc, ShirtPlace } from './types';
import { boxOfContours, unionBox } from './geometry';
import { objectContours } from './shapes';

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
/** Everything of the design that ends up on the shirt */
export function pressBox(doc: Doc): Box | null {
  const on = new Set(doc.layers.filter((l) => l.visible).map((l) => l.id));
  return unionBox(doc.objects.filter((o) => on.has(o.layerId) && o.type !== 'image').map((o) => boxOfContours(objectContours(o))));
}
