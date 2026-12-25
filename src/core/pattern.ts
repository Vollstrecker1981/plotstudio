import type { Contour, Pt } from './types';
import { contoursToPath, polyToContour, transformContours, translate } from './geometry';
import { offsetRings } from './boolean';
import { shapeContours } from './shapes';

export type PatternId = 'dots' | 'stripes' | 'check' | 'hearts' | 'stars' | 'leaves' | 'snow';
export const PATTERNS: { id: PatternId; name: { de: string; en: string } }[] = [
  { id: 'dots', name: { de: 'Punkte', en: 'Dots' } }, { id: 'stripes', name: { de: 'Streifen', en: 'Stripes' } }, { id: 'check', name: { de: 'Karo', en: 'Gingham' } }, { id: 'hearts', name: { de: 'Herzen', en: 'Hearts' } },
  { id: 'stars', name: { de: 'Sterne', en: 'Stars' } }, { id: 'leaves', name: { de: 'Zweige', en: 'Leaves' } }, { id: 'snow', name: { de: 'Schneeflocken', en: 'Snowflakes' } },
];
/** Colours that print well. The last one is for black and white printers and leaves the paper white. */
export const INKS: { hex: string; name: { de: string; en: string } }[] = [
  { hex: '#c22f3d', name: { de: 'Rot', en: 'Red' } }, { hex: '#d0588f', name: { de: 'Rosa', en: 'Pink' } }, { hex: '#d9781f', name: { de: 'Orange', en: 'Orange' } }, { hex: '#3b7f4f', name: { de: 'Grün', en: 'Green' } },
  { hex: '#2b6ca8', name: { de: 'Blau', en: 'Blue' } }, { hex: '#7753a8', name: { de: 'Violett', en: 'Purple' } }, { hex: '#8a6234', name: { de: 'Braun', en: 'Brown' } }, { hex: '#222222', name: { de: 'Schwarz', en: 'Black' } },
];
export const isInk = (c: string) => /^#[0-9a-f]{6}$/i.test(c);
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** The colour of the paper behind the pattern: a light version of the ink. Grey tones look dirty, so black stays on white. */
export function tint(hex: string, k = 0.13): string {
  const c = rgb(hex);
  return Math.max(...c) - Math.min(...c) < 24 ? '#ffffff' : `#${c.map((v) => Math.round(255 - (255 - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const HEART = contoursToPath(shapeContours({ kind: 'heart', w: 4.6, h: 4.2 })), STAR = contoursToPath(shapeContours({ kind: 'star', points: 5, inner: 0.45, r: 2.7 }));
const TWIG = 'M0 4V-3.4' + [-2.2, 0, 2.2].map((y) => `M0 ${y + 1}q-2.6 -.4 -2.9 -2.6q2.5 .2 2.9 2.6M0 ${y + 1}q2.6 -.4 2.9 -2.6q-2.5 .2 -2.9 2.6`).join('');
const FLAKE = [0, 60, 120, 180, 240, 300].map((a) => { const at = (r: number, d = 0) => { const q = ((a + d) * Math.PI) / 180; return `${r2(r * Math.sin(q))} ${r2(-r * Math.cos(q))}`; }; return `M0 0L${at(3.2)}M${at(1.6)}L${at(2.9, 26)}M${at(1.6)}L${at(2.9, -26)}`; }).join('');
/** One figure of the pattern around the origin */
function figure(id: PatternId, c: string): string {
  if (id === 'hearts') return `<path d="${HEART}" fill="${c}"/>`;
  if (id === 'stars') return `<path d="${STAR}" fill="${c}"/>`;
  if (id === 'leaves') return `<path d="${TWIG}" fill="${c}" stroke="${c}" stroke-width=".35" stroke-linejoin="round"/>`;
  if (id === 'snow') return `<path d="${FLAKE}" fill="none" stroke="${c}" stroke-width=".55" stroke-linecap="round"/>`;
  return `<circle r="1.35" fill="${c}"/>`;
}
const STEP: Record<PatternId, [number, number]> = { dots: [7, 3.5], hearts: [12, 6], stars: [12, 6], leaves: [11, 7], snow: [11, 5.5], stripes: [6, 0], check: [6, 0] };
/** SVG elements that cover the circle of radius `r` around (x, y), turned by `tilt` degrees */
export function patternSvg(id: PatternId, color: string, x: number, y: number, r: number, tilt = 0): string {
  const [sx, sy] = STEP[id], n = Math.ceil(r / sx) + 1;
  let s = `<rect x="${r2(-r)}" y="${r2(-r)}" width="${r2(2 * r)}" height="${r2(2 * r)}" fill="${tint(color)}"/>`;
  if (id === 'stripes' || id === 'check') {
    const bars = Array.from({ length: 2 * n + 1 }, (_, i) => (i - n) * sx - sx / 4), k = id === 'check' ? ' fill-opacity=".42"' : '';
    s += `<path d="${bars.map((b) => `M${b} ${r2(-r)}h${sx / 2}V${r2(r)}h${-sx / 2}Z`).join('')}" fill="${color}"${k}/>`;
    if (id === 'check') s += `<path d="${bars.map((b) => `M${r2(-r)} ${b}V${b + sx / 2}H${r2(r)}V${b}Z`).join('')}" fill="${color}"${k}/>`;
  } else {
    const f = figure(id, color), rows = Math.ceil(r / sy) + 1;
    for (let j = -rows; j <= rows; j++) for (let i = -n; i <= n; i++) {
      const px = (i + (j % 2 ? 0.5 : 0)) * sx, py = j * sy;
      // Leaves look alive when they do not all point the same way.
      if (Math.hypot(px, py) <= r + 4) s += `<g transform="translate(${r2(px)} ${r2(py)})${id === 'leaves' ? ` rotate(${j % 2 ? 35 : -25})` : ''}">${f}</g>`;
    }
  }
  return `<g transform="translate(${r2(x)} ${r2(y)})${tilt ? ` rotate(${tilt})` : ''}">${s}</g>`;
}

/** How far the print goes over the cut, so that a cut slightly off shows no white edge */
export const BLEED = 1.5;
/** White sign behind the name: centre, inner size and angle */
export interface Plate { x: number; y: number; w: number; h: number; angle: number }
export const PLATE_PAD = 3.5;
/** The printed side of one piece of paper: the pattern inside its outline plus bleed. `uid` keeps several drawings on one page apart. */
export function artSvg(outline: Pt[][], w: number, h: number, id: PatternId, color: string, uid: string, plate?: Plate, tilt = 0): string {
  const ink = isInk(color) ? color : '#222222', big = outline.reduce((a, b) => (size(b) > size(a) ? b : a)), clip = contoursToPath(offsetRings([polyToContour(big, true)], BLEED).map((q) => polyToContour(q, true)));
  let sign = '';
  if (plate) {
    const pw = plate.w + 2 * PLATE_PAD, ph = plate.h + 2 * PLATE_PAD, box = (inset: number): Contour[] => transformContours(shapeContours({ kind: 'rect', w: pw - 2 * inset, h: ph - 2 * inset, radius: Math.min(ph / 2, 5) - inset }), translate(0, 0));
    sign = `<g transform="translate(${r2(plate.x)} ${r2(plate.y)}) rotate(${plate.angle})"><path d="${contoursToPath(box(0))}" fill="#fff"/><path d="${contoursToPath(box(1))}" fill="none" stroke="${ink}" stroke-width=".5"/></g>`;
  }
  return `<clipPath id="${uid}"><path d="${clip}"/></clipPath><g clip-path="url(#${uid})">${patternSvg(id, ink, w / 2, h / 2, Math.hypot(w, h) / 2 + BLEED, tilt)}${sign}</g>`;
}
const size = (p: Pt[]) => { let a = 0; p.forEach(([x, y], i) => { const [u, v] = p[(i + 1) % p.length]; a += x * v - u * y; }); return Math.abs(a); };
