/**
 * Draws the label templates and writes assets/templates.json: npx tsx scripts/templates.mts [preview.png]
 * Each motif becomes one black area for any black and white printer, one cut line and one field for the name.
 */
import { writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { parsePath, transformContours as T, translate, rotateAbout, scaleAbout, boxOfContours, polyArea, polyToContour, contoursToPath, flatten } from '../src/core/geometry';
import { booleanOp, booleanRings, offsetContours, offsetRings, closedRings, weldNonZero } from '../src/core/boolean';
import { shapeContours } from '../src/core/shapes';
import { FontLibrary } from '../src/engine/fonts';
import { fitName } from '../src/core/labels';
import type { Contour } from '../src/core/types';

type R = Contour[];
const fonts = new FontLibrary(); await fonts.ready;
const U = (...a: R[]): R => booleanOp('union', a[0], a.slice(1)), S = (a: R, ...b: R[]): R => booleanOp('subtract', a, b);
const mv = (r: R, x: number, y: number) => T(r, translate(x, y)), rot = (r: R, d: number, x = 0, y = 0) => T(r, rotateAbout(d, x, y));
const P = (d: string) => parsePath(d);
const box = (x: number, y: number, w: number, h: number, r = 0) => mv(centred(shapeContours({ kind: 'rect', w, h, radius: r })), x + w / 2, y + h / 2);
function centred(r: R) { const b = boxOfContours(r)!; return mv(r, -b.x - b.w / 2, -b.y - b.h / 2); }
const circ = (x: number, y: number, r: number) => mv(centred(shapeContours({ kind: 'ellipse', w: 2 * r, h: 2 * r })), x, y);
const star = (x: number, y: number, r: number, inner = 0.45, points = 5) => mv(shapeContours({ kind: 'star', points, r, inner }).length ? centred(shapeContours({ kind: 'star', points, r, inner })) : [], x, y);
const heart = (x: number, y: number, w: number) => mv(centred(shapeContours({ kind: 'heart', w, h: w * 0.92 })), x, y);
const line = (d: string, w: number) => offsetContours(P(d), w / 2);
const text = (s: string, font: string, w: number, x: number, y: number, bold = 0) => {
  let r = weldNonZero(fonts.layout({ text: s, font, size: 20, letterSpacing: 0, lineHeight: 1.2, align: 'center', weld: true, bend: 0 }));
  const b = boxOfContours(r)!; r = centred(T(r, scaleAbout(w / b.w, w / b.w, 0, 0)));
  return mv(bold ? offsetContours(r, bold) : r, x, y);
};
const flake = (x: number, y: number, r: number, w = 1.1) => { const arms: R[] = []; for (let i = 0; i < 6; i++) arms.push(rot(line(r < 4 ? `M0 0V${-r}` : `M0 0V${-r}M${-r * .3} ${-r * .88}L0 ${-r * .58}L${r * .3} ${-r * .88}`, w), i * 60)); return mv(U(arms[0], ...arms.slice(1)), x, y); };
const note = (x: number, y: number, k: number) => mv(T(U(rot(P('M-2.1 0A2.1 1.55 0 1 0 2.1 0A2.1 1.55 0 1 0 -2.1 0Z'), -20), P('M1 0V-9H2.1C2.4 -6.8 5 -6.4 4.4 -3.2C4 -4.6 3.2 -5.1 2.1 -5.4V0Z')), scaleAbout(k, k, 0, 0)), x, y);
const notes = (x: number, y: number, k: number) => { const h = rot(P('M-2.1 0A2.1 1.55 0 1 0 2.1 0A2.1 1.55 0 1 0 -2.1 0Z'), -20); return mv(T(U(mv(h, -4, 4), mv(h, 4, 3), P('M-3 4V-6L6 -7.5V3H4.9V-4.3L-1.9 -3.2V4Z')), scaleAbout(k, k, 0, 0)), x, y); };
const px = (rows: string[], u: number, x: number, y: number, grow = 0.02): R => { const cells: R[] = []; rows.forEach((r, j) => [...r].forEach((c, i) => { if (c !== '.' && c !== ' ') cells.push(box(x + i * u - grow, y + j * u - grow, u + 2 * grow, u + 2 * grow)); })); return booleanRings('union', cells[0], cells.slice(1)).map((p) => polyToContour(p.map(([a, b]) => [Math.round(a * 20) / 20, Math.round(b * 20) / 20]), true)); };

const INK = '#2a2140', RED = '#d9263c', GOLD = '#ffc63d', WHITE = '#ffffff', SNOW = '#f7fbff';
const BLACK = '#000000', force: Record<string, string> = {};
for (const c of ['#38b45c', '#18b3a7', '#2fd4c6', '#c98544', '#4f7cff', '#1f3f8f', '#2f9e4f', '#268343', '#ff922b', '#ff6a6a', '#c9dbea', '#ff5c7c', '#ff5364', '#2f9e44', '#2b8a3e', '#37b24d', '#237a36', '#f03e3e', '#7ed957', '#6cc644', '#5bb236']) force[c] = BLACK;
for (const c of ['#4a5488', '#8f0f22', '#c2834f', '#ff6b81']) force[c] = WHITE;
force['#45a03b'] = '#d0d0d0';
/** One black toner: every colour becomes solid black or paper white. */
const bw = (c: string) => { if (force[c]) return force[c]; const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255); return .299 * r + .587 * g + .114 * b > .5 ? WHITE : BLACK; };
type O = { s?: string; w?: number; op?: number; clip?: R; free?: boolean };
interface Slot { font: string; x: number; y: number; w: number; h: number; white: boolean }
class Art {
  ink: R = []; sil: R = []; hole: R = []; slot!: Slot; margin = 1.8;
  constructor(public id: string, public de: string, public en: string, public group: 'xmas' | 'all') {}
  grad(a: string, _b: string, _k = '') { return a; }
  /** Paints over what is already there: black adds to the ink, white takes away from it. */
  private paint(r: R, c: string) { if (!r.length) return; const f = (x: R) => booleanRings(c === BLACK ? 'union' : 'subtract', x, [r]).map((p) => polyToContour(p, true)); this.ink = this.ink.length ? f(this.ink) : c === BLACK ? r : []; }
  add(r: R, fill: string, o: O = {}) {
    if (!r.length) return this;
    fill = bw(fill); const w = o.w ?? 0.8, edge = o.s ? bw(o.s) : fill === BLACK ? WHITE : BLACK, clip = (x: R) => (o.clip ? booleanOp('intersect', x, [o.clip]) : x), big = offsetRings(r, w / 2).map((p) => polyToContour(p, true));
    if (o.s !== '') this.paint(clip(big), edge);
    this.paint(clip(r), fill);
    if (!o.clip && !o.free) { const g = o.s === '' ? r : big; this.sil = this.sil.length ? U(this.sil, g) : g; }
    return this;
  }
  shine(r: R, _op = 0.45) { return this.add(r, WHITE, { s: '', free: true }); }
  /** The name goes here. The sample only sets the size of the field. */
  word(s: string, font: string, w: number, x: number, y: number, fill = WHITE, _o: O & { bold?: number } = {}) { const b = boxOfContours(text(s, font, w, x, y))!; this.slot = { font: font === 'JetBrains Mono' ? 'Fredoka' : font, x, y, w, h: b.h * 1.05, white: bw(fill) === WHITE }; return this; }
  hat(w: number, x: number, y: number, deg = 0, flip = 1) {
    const k = w / 24, f = (r: R) => mv(rot(T(r, scaleAbout(k * flip, k, 0, 0)), deg), x, y);
    this.add(f(P('M-9.8 0C-8.6 -8.5 -4 -17 4.5 -17.2C11 -17.3 16.4 -13.5 17.6 -7L13.6 -6.4C12.6 -9.4 10.4 -10.6 8 -10.4C9.2 -7 9.8 -4 9.8 0Z')), this.grad('#f0404f', '#b9162c'));
    this.add(f(line('M4 -13.6C6.2 -13.4 7.6 -12.2 8.4 -10.3', .7)), '#8f0f22', { s: '', free: true }).shine(f(line('M-4 -9C-2 -12.4 .6 -13.9 3.4 -14.2', .9)), 1);
    this.add(f(circ(16, -5.2, 3)), SNOW).add(f(box(-12, -2.7, 24, 5.4, 2.7)), SNOW);
    return this.add(f(line('M-8 1H-4M1 1.2H7', .7)), '#c9dbea', { s: '', free: true });
  }
  holly(x: number, y: number, k = 1) {
    const leaf = P('M0 0C1.4 -2.4 2.6 -1.4 3.4 -2.6C4.6 -1.6 5.6 -2.4 7.4 -.4C5.6 1.4 4.6 .8 3.4 2C2.6 .8 1.4 2 0 0Z'), f = (r: R) => mv(T(r, scaleAbout(k, k, 0, 0)), x, y);
    this.add(f(rot(leaf, -20)), '#2f9e4f', { w: .5 }).add(f(rot(leaf, 200)), '#268343', { w: .5 });
    for (const [a, b] of [[-1.1, .2], [1.1, .2], [0, -1.4]]) this.add(f(circ(a, b, 1.25)), RED, { w: .45 }); return this;
  }
}
const arts: Art[] = [], N = (id: string, de: string, en: string, group: 'xmas' | 'all' = 'xmas') => { const a = new Art(id, de, en, group); arts.push(a); return a; };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (l: string[]) => l[Math.floor(rnd() * l.length)];
/** Pixel picture: letters pick a palette of shades */
const pixels = (a: Art, rows: string[], u: number, x: number, y: number, pal: Record<string, string[]>) => {
  const mask = px(rows.map((r) => r.replace(/[^.]/g, '#')), u, x, y); a.add(mask, INK, { w: 1.1, s: BLACK });
  rows.forEach((r, j) => [...r].forEach((c, i) => { if (c !== '.') a.add(box(x + i * u - .02, y + j * u - .02, u + .04, u + .04), pick(pal[c]), { s: '', free: true }); }));
};
const mir = (r: R) => T(r, scaleAbout(-1, 1, 0, 0)), K = BLACK, W0 = WHITE, F = { s: '' }, bend = 'M-22 9.5C-12 6.5 12 6.5 22 9.5V20C12 17 -12 17 -22 20Z';
const plate = (a: Art, y: number) => { a.add(box(-22.5, y, 45, 12), BLACK, { w: 1.1, s: BLACK }); a.slot = { font: 'Bebas Neue', x: 0, y: y + 6, w: 40, h: 8.4, white: true }; };

{ const a = N('kugel', 'Christbaumkugel', 'Bauble');
  a.add(S(circ(0, -20.3, 2.7), circ(0, -20.5, 1.4)), GOLD).add(circ(0, 3.2, 19), a.grad('#ff5364', '#a40f2b', 'r')).add(box(-4.2, -19, 8.4, 4.6, 1), a.grad('#ffe07a', '#e09a1c'));
  const ball = circ(0, 3.2, 18.6); for (const d of [-2.4, 0, 2.4]) a.add(line(`M-20 ${-6 + d}C-10 ${-12 + d} -4 ${-1 + d} 6 ${-7 + d}S16 ${-9 + d} 21 ${-7 + d}`, .45), GOLD, { s: '', clip: ball });
  a.add(notes(-7.5, -6.2, .85), GOLD, { w: .9 }).add(note(4, -3.8, .85), GOLD, { w: .9 }).add(note(11.2, -4, .7), WHITE, { w: .9 });
  a.word('Paul', 'Pacifico', 30, 0, 7.5, WHITE, { w: 1.8, s: '#6f0a20' }).add(star(-8.5, 16.3, 2), GOLD, { s: '' }).add(star(8.5, 16.3, 2), GOLD, { s: '' }).add(circ(0, 18.4, .8), WHITE, { s: '' });
  a.holly(0, -14.4, .85); }
{ const a = N('rentier', 'Rentier mit Kopfhörern', 'Reindeer with headphones'), H = '#a86b3c';
  for (const f of [1, -1]) { const m = (r: R) => T(r, scaleAbout(f, 1, 0, 0)); a.add(m(line('M6 -15.4C7 -17 7 -19 6.4 -22M6.8 -16C9.5 -16.6 11 -18.6 11.4 -21.4', 1.9)), '#6e4526'); a.add(m(rot(P('M-3.4 0C-3 -2.6 3 -3 5.6 0C3 2.6 -2.6 2.6 -3.4 0Z'), -28, 0, 0).map((c) => c)).map((c) => c).length ? mv(m(rot(P('M-3.4 0C-3 -2.6 3 -3 5.6 0C3 2.6 -2.6 2.6 -3.4 0Z'), -28)), f * 13, -8.6) : [], H); }
  a.add(P('M0 -13.5C8 -13.5 11.5 -8.5 11 -2C10.6 5 7 9.5 0 9.5S-10.6 5 -11 -2C-11.5 -8.5 -8 -13.5 0 -13.5Z'), a.grad('#c2834f', '#99592d')).add(P('M0 -1.2C5 -1.2 7.4 1.4 7 4.4C6.6 7.8 4 9 0 9S-6.6 7.8 -7 4.4C-7.4 1.4 -5 -1.2 0 -1.2Z'), '#f0d0a8', { s: '' });
  a.add(line('M-12 -3.5C-13 -11 -8.5 -16.4 0 -16.4S13 -11 12 -3.5', 2), '#18b3a7').add(box(-15, -6, 5, 9.4, 2.4), a.grad('#2fd4c6', '#0f857c')).add(box(10, -6, 5, 9.4, 2.4), a.grad('#2fd4c6', '#0f857c'));
  for (const f of [-1, 1]) a.add(circ(f * 4.4, -5, 1.9), WHITE, { w: .5 }).add(circ(f * 4.1, -4.7, 1.05), INK, { s: '' }).shine(circ(f * 4.4, -5.2, .4), 1);
  a.add(circ(0, 1.6, 2.7), a.grad('#ff6a6a', '#c5132c', 'r')).shine(circ(-.9, .7, .7), .8).add(line('M-3 6C-1.4 7.4 1.4 7.4 3 6', .6), '#6e4526', { s: '' });
  a.add(notes(-18.6, -14, .72), RED, { w: 1 }).add(note(18, -12.2, .85), '#2f9e4f', { w: 1 });
  a.add(P('M-22 9.5C-12 6.5 12 6.5 22 9.5V20C12 17 -12 17 -22 20Z'), a.grad('#ef4052', '#b3142b')).word('Paul', 'Lobster', 18, 0, 13.2, WHITE, { s: '#6f0a20', w: 1.5 }).add(star(-16.4, 13.7, 2.3), GOLD, { w: .4 }).add(star(16.4, 13.7, 2.3), GOLD, { w: .4 }); }
{ const a = N('schlagzeug', 'Schlagzeug', 'Drum kit'), el = (x: number, y: number, w: number, h: number) => mv(centred(shapeContours({ kind: 'ellipse', w, h })), x, y);
  for (const f of [1, -1]) { const m = (r: R) => (f < 0 ? mir(r) : r);
    a.add(m(line('M17.4 -9.6L15.6 6', .9)), K, { w: .4 }).add(m(rot(el(17.4, -10, 11.6, 2.8), 12, 17.4, -10)), W0).add(m(circ(17.4, -10.9, .9)), K, { w: .3 });
    a.add(m(line('M13 16V21M21 16V21', 1.1)), K, { w: .3 }).add(m(box(11.4, 4.6, 11, 13, 1.2)), K).add(m(box(11, 3.8, 11.8, 2.4, .8)), W0, { w: .6 }).add(m(box(11, 15.8, 11.8, 2.2, .8)), W0, { w: .6 }); for (const x of [14, 19.8]) a.add(m(box(x - .4, 8, .8, 6, .3)), W0, F);
    a.add(m(rot(box(1, -12.4, 11.4, 8.6, 1.2), 6, 6, -8)), K).add(m(rot(box(.7, -13.2, 12, 2.3, .8), 6, 6, -8)), W0, { w: .6 }).add(m(rot(star(6.8, -7.2, 2), 6, 6, -8)), W0, F); }
  a.add(circ(0, 7.6, 13.6), K, { w: 1 }).add(S(circ(0, 7.6, 12.6), circ(0, 7.6, 11.6)), W0, F); for (let i = 0; i < 8; i++) a.add(rot(box(-.7, -7.3, 1.4, 2.6, .4), i * 45 + 22.5, 0, 7.6), K, { w: .3 });
  a.word('Paul', 'Pacifico', 18.5, 0, 7.6).add(flake(0, 15, 2.9, .7), W0, F).holly(0, -.4, .8).hat(11.5, -6.8, -13.6, -8, -1);
  for (const d of [-1, 1]) a.add(mv(rot(U(box(-.6, -23, 1.2, 11.5, .5), el(0, -23, 2.2, 2.8)), d * 38, 0, -17.4), 8.6, 0), K, { w: .5 });
  a.sil = U(a.sil, box(2, -21, 13, 10)); }
{ const a = N('dj', 'Schneemann-DJ', 'Snowman DJ');
  a.add(circ(0, 0, 10), W0).add(circ(0, -10.6, 7.6), W0).add(line('M-14.6 4C-13.4 -1 -11.4 -2.6 -8.6 -3.4M14.6 4C13.4 -1 11.4 -2.6 8.6 -3.4', 1.6), K);
  a.add(line('M-8.4 -11C-9 -21.5 9 -21.5 8.4 -11', 1.9), K).add(box(-10.6, -14.6, 4.2, 7.6, 2), K).add(box(6.4, -14.6, 4.2, 7.6, 2), K);
  for (const f of [-1, 1]) a.add(circ(f * 2.7, -12.4, .95), K, F).shine(circ(f * 2.7 - .3, -12.7, .3), 1); a.add(P('M-.6 -10.8L6 -9.4L-.4 -8.6Z'), K, F).add(line('M-3 -7.4C-1.4 -6 1.4 -6 3 -7.4', .7), K, F);
  a.add(P('M-7 -4.6C-3 -2.4 3 -2.4 7 -4.6L7.6 -2C3 .4 -3 .4 -7.6 -2Z'), K).add(circ(0, 2, .7), K, F);
  a.add(box(-22.2, 5, 44.4, 16.6, 2), K); for (const x of [-15.6, 15.6]) { a.add(circ(x, 13.4, 5.2), W0, F).add(circ(x, 13.4, 4.4), K, F).add(S(circ(x, 13.4, 3.4), circ(x, 13.4, 2.9)), W0, F).add(circ(x, 13.4, 1.5), W0, F).add(circ(x, 13.4, .4), K, F); }
  a.word('Paul', 'Pacifico', 17.5, 0, 13.4); for (let i = 0; i < 7; i++) a.add(circ(-18 + i * 6, 6.9, .6), W0, F); a.add(notes(-16, -8, .8), K, { w: .9 }).add(note(15, -7, .9), K, { w: .9 }); }
{ const a = N('tanne', 'Pixel-Tanne', 'Pixel tree'), w = [1, 3, 5, 3, 5, 7, 5, 7, 9, 7, 9, 11], rows = w.map((n) => 'g'.repeat(n).padStart((11 + n) / 2, '.').padEnd(11, '.'));
  const put = (i: number, j: number, c: string) => { rows[j] = rows[j].slice(0, i) + c + rows[j].slice(i + 1); };
  for (const [i, j, c] of [[5, 2, 'r'], [4, 4, 'b'], [7, 5, 'y'], [5, 6, 'r'], [3, 8, 'y'], [7, 8, 'r'], [5, 9, 'b'], [2, 11, 'r'], [6, 11, 'y'], [9, 11, 'b'], [6, 3, 's'], [2, 5, 's'], [8, 10, 's'], [1, 11, 's'], [1, 8, 's']] as const) put(i, j, c);
  rows.push('....ttt....');
  pixels(a, ['..y..', 'yyyyy', '.yyy.'], 1.7, -4.25, -25, { y: ['#ffd54a', '#ffc21f'] });
  pixels(a, rows, 2.45, -5.5 * 2.45, -20.5, { g: ['#2f9e44', '#2b8a3e', '#37b24d', '#237a36'], y: ['#ffd43b'], r: ['#f03e3e'], b: ['#4dabf7'], s: [SNOW], t: ['#7b4e2d', '#8a5a36'] });
  plate(a, 10.4); }
{ const a = N('gamepad', 'Gamepad', 'Gamepad'), body = P('M-13 -8H13C19 -8 21.6 -3 22.4 6C23 14.5 22 20 18 20C14 20 12.6 15 9.5 14H-9.5C-12.6 15 -14 20 -18 20C-22 20 -23 14.5 -22.4 6C-21.6 -3 -19 -8 -13 -8Z');
  a.add(body, a.grad('#4f7cff', '#2743b8')).add(P('M-14 -8.4C-15 -10.6 -11 -11.4 -10 -9.8C-8.6 -12 -4 -11.8 -3 -9.6C-1.4 -11.6 3 -11.4 4 -9.6C6 -11.8 10 -11.4 11 -9.4C13 -11 17.4 -9.6 17.6 -6.4C17.6 -3.8 15 -4 14.6 -5.6C13.6 -3.6 11 -3.8 10.4 -5.6C9.4 -2.4 6 -2.6 5.4 -5.4C4 -3.8 1.6 -4 .8 -5.6C-.6 -2.6 -4 -3 -4.8 -5.4C-6 -3.6 -9 -3.8 -9.8 -5.4C-11.4 -3 -14.6 -4.6 -14 -8.4Z'), SNOW, { w: .5 });
  a.add(U(box(-16.6, -.2, 7.8, 2.6, .5), box(-14, -2.8, 2.6, 7.8, .5)), WHITE, { s: '' }); for (const [x, y, c] of [[13, -2, '#ffd43b'], [13, 4, '#51cf66'], [10, 1, '#ff6b6b'], [16, 1, '#74c0fc']] as const) a.add(circ(x, y, 1.45), c, { w: .45 });
  a.add(star(0, 1, 3), GOLD, { w: .45 }).word('Laurenz', 'Fredoka', 33, 0, 9.4, WHITE, { bold: .3, s: '#14246e' }).add(star(-18, 15, 1.8, .3, 6), WHITE, { s: '' }).add(star(18, 15, 1.8, .3, 6), WHITE, { s: '' }).hat(17, -10.5, -9, -10, -1); }
{ const a = N('cool', 'Cooles Rentier', 'Cool reindeer');
  for (const f of [1, -1]) { const m = (r: R) => (f < 0 ? mir(r) : r); a.add(m(line('M6 -12C7.6 -16 7.6 -18.6 6.4 -22.4M7.4 -16.6C11 -16.8 13.4 -18.8 14 -22M12 -17.8C14.6 -17.2 16.6 -17.8 18 -19.4', 2)), K); }
  a.add(box(-12, -13.6, 24, 22, 4.6), W0); a.add(P('M-11.4 -8.4H11.4V-6.6L10 -6.2C9.6 -2.4 8 -1.2 5.4 -1.2S1.6 -2.6 1.2 -5.4H-1.2C-1.6 -2.6 -2.8 -1.2 -5.4 -1.2S-9.6 -2.4 -10 -6.2L-11.4 -6.6Z'), K, F);
  for (const x of [-7.6, 3.4]) a.shine(P(`M${x} -3L${x + 2.8} -7H${x + 4.2}L${x + 1.4} -3Z`), 1); a.add(circ(0, 1, 2.6), K, F).shine(circ(-.9, .1, .7), 1).add(P('M-5 4.4H5C4 7.8 -4 7.8 -5 4.4Z'), K, F).add(box(-3.6, 4.6, 7.2, 1.1), W0, F);
  a.holly(-8.6, -13, .8).add(box(-22.4, 8.6, 44.8, 12.6, 4), K).word('Laurenz', 'Fredoka', 37, 0, 14.9, WHITE, { bold: .3 }).add(flake(-17.4, -4, 3.2, .8), K, F).add(flake(17.4, -4, 3.2, .8), K, F); a.sil = U(a.sil, box(-18, -7, 36, 16)); }
{ const a = N('winterherz', 'Verschneites Herz', 'Snowy heart'), h = heart(0, 0, 45);
  a.add(h, a.grad('#ff5c7c', '#b80f3a', 'r')).add(P('M-23 -30H23V-9C21 -5.6 18.6 -7 18 -10C16 -5 12.6 -5.6 12 -10.6C10 -8 7.6 -8.4 7 -11C5 -5.8 1.6 -4.6 0 -10C-2 -6.6 -5 -7.4 -6 -11.4C-8 -7 -11 -7.4 -12 -11C-14 -5.6 -17.4 -6 -18 -10C-19.4 -6.6 -22 -6.4 -23 -9Z'), SNOW, { s: '#cfe3f3', w: .5, clip: offsetContours(h, -.3) });
  a.word('Karen', 'Pacifico', 32.5, 0, .4, WHITE, { s: '#7d0a2a', w: 1.8 }).add(flake(0, 12.6, 4, .75), WHITE, { s: '' }).add(heart(-8, 9.6, 3.2), '#ffd0dc', { s: '' }).add(heart(8, 9.6, 3.2), '#ffd0dc', { s: '' }); a.holly(0, -12.6, .95);
  for (const x of [-12, 12]) a.add(flake(x, -14.6, 3.6, .7), INK, { s: '' }); }
{ const a = N('schneekugel', 'Schneekugel', 'Snow globe'), d = circ(0, -4.5, 18.6);
  a.add(d, a.grad('#1f3f8f', '#7fb4ef')).add(P('M-20 6C-12 2 -6 5 0 4S14 1.6 20 6V20H-20Z'), SNOW, { s: '', clip: d });
  for (const [x, y, r] of [[-12, -10, .7], [-8, -16, .6], [8, -17, .7], [12.6, -10, .6], [-14.6, -2, .6], [14.6, -3, .7], [3.6, -20, .5], [-3, -19.4, .6], [0, -4, .5]]) a.add(circ(x, y, r), WHITE, { s: '' });
  const man = (x: number, f: number, sc: string, hatc: string) => { a.add(circ(x, 6, 4.9), SNOW, { w: .5, free: true }).add(circ(x + f * .7, -1.2, 3.6), SNOW, { w: .5, free: true }).add(line(`M${x - 2.4 + f * .5} 1.6C${x} 2.8 ${x + 1} 2.8 ${x + 2.6 + f * .5} 1.6M${x - f * 1.6} 2.2V5.4`, 1.4), sc, { w: .4 }).add(U(box(x + f * .7 - 2.2, -8.4, 4.4, 4.2, .4), box(x + f * .7 - 3.6, -5, 7.2, 1.2, .5)), hatc, { w: .4 });
    a.add(circ(x + f * .7 - 1.2, -1.8, .42), INK, { s: '' }).add(circ(x + f * .7 + 1.2, -1.8, .42), INK, { s: '' }).add(P(`M${x + f * .7} -1.2L${x + f * 3.4} -.4L${x + f * .7} -.2Z`), '#ff922b', { s: '' }).add(circ(x, 5.6, .45), INK, { s: '' }).add(circ(x, 7.6, .45), INK, { s: '' }); };
  man(-6, 1, '#e8344a', INK); man(6, -1, '#2f9e4f', '#b3142b'); a.add(heart(0, -11.6, 6.4), a.grad('#ff6b81', '#d11d3f'), { w: .5 }); a.shine(line('M-15 -8C-13.6 -13.4 -10.4 -17 -6 -18.8', 1.4), .55);
  a.add(P('M-15.4 9.6H15.4L18.8 20A1.8 1.8 0 0 1 17 22.4H-17A1.8 1.8 0 0 1 -18.8 20Z'), a.grad('#c98544', '#8a5226')).add(box(-16.6, 8.4, 33.2, 2.6, 1.3), GOLD, { w: .5 }).word('Karen', 'Pacifico', 24, 0, 16.8, WHITE, { s: '#4d2a10', w: 1.5 }); }
{ const a = N('pinguine', 'Pinguin-Paar', 'Penguin couple');
  const pen = (f: number) => { const m = (r: R) => (f < 0 ? mir(r) : r);
    a.add(m(P('M3 9.6C4 8 8 8 9 9.6Z')), K).add(m(P('M9 9.6C10 8 14 8 15 9.6Z')), K);
    a.add(m(P('M9.4 -15.4C13.6 -15.4 16 -12.6 15.6 -8.6C18.4 -5 18.8 6 15.6 8.6C13 10.2 6 10.2 3.6 8.6C.8 6 1 -4 3.4 -8.6C3 -12.6 5.4 -15.4 9.4 -15.4Z')), K, { w: 1 });
    a.add(m(P('M8.8 -4.2C12.6 -4.2 14 7.4 9 7.8C3.8 7.8 3.4 -4.2 8.8 -4.2Z')), W0, F).add(m(P('M6.6 -12.6C9.6 -13.8 11.8 -10.4 9.6 -8C8 -6.2 4.6 -7 4.4 -9.4C4.4 -11 5.4 -12.2 6.6 -12.6Z')), W0, F);
    a.add(m(circ(7, -10.2, .85)), K, F).add(m(P('M4.8 -9.6L.4 -8.2L5 -7.4Z')), W0, { w: .6 }).add(m(P('M3.2 -6C7 -4 12 -4 15.8 -6.2L16.2 -3.8C12 -1.8 7 -1.8 3 -3.6Z')), W0, { w: .6 }).add(m(P('M13 -4L15.6 -4.8L16.6 1.6L14 2.2Z')), W0, { w: .6 }); };
  pen(1); pen(-1); a.hat(9.5, -9.4, -14.8, -8, -1); a.add(circ(9.6, -17.6, 1.9), W0).add(P('M4 -12.6C4 -18 15 -18 15.2 -12.6Z'), W0).add(line('M7 -13V-15.4M9.6 -13V-16.2M12.2 -13V-15.4', .6), K, F);
  a.add(heart(0, -18, 7), K).add(P(bend), K).word('Karen', 'Pacifico', 22, 0, 13).add(heart(-16.4, 13.6, 4), W0, F).add(heart(16.4, 13.6, 4), W0, F); a.sil = U(a.sil, box(-17, -6, 34, 16)); }
{ const a = N('kakao', 'Kakaotasse', 'Cocoa mug');
  a.add(S(P('M14 -3H17.6C23 -3 23 12 15 13H12V9.4H14.6C18.4 8.8 18.6 1 16.6 1H14Z')), K);
  a.add(rot(line('M9 -4V-17C9 -22 15.4 -22 15.4 -17.4', 2.6), 8, 9, -4), W0); for (const y of [-7, -11, -15]) a.add(rot(P(`M7.7 ${y}L10.3 ${y - 1.6}V${y - 3.4}L7.7 ${y - 1.8}Z`), 8, 9, -4), K, F);
  a.add(P('M-15 -5C-19 -9 -14 -13 -10.6 -11.4C-9.6 -15.6 -3.4 -16 -1.6 -12.6C1 -15 5.6 -13.6 5.8 -10.4C9.6 -12.4 15.6 -9.6 14.6 -5Z'), W0).add(heart(-6, -8.6, 3.6), K, F).add(circ(1.6, -8.6, .6), K, F).add(circ(6, -7, .6), K, F).add(circ(-11, -7.4, .6), K, F);
  a.add(P('M-16.6 -5.4H15.6V13C15.6 18.6 12 21.4 7 21.4H-8C-13 21.4 -16.6 18.6 -16.6 13Z'), K).word('Karen', 'Pacifico', 26, -.6, 4.2).add(flake(-.5, 14.6, 4, .8), W0, F).add(heart(-9, 14, 3.4), W0, F).add(heart(8, 14, 3.4), W0, F);
  a.add(heart(-9, -18.4, 5), K).add(heart(-1, -20.4, 3.8), K); a.sil = U(a.sil, box(-11, -20, 12, 10)); }
{ const a = N('roboter', 'Roboter', 'Robot'), M = 'JetBrains Mono';
  a.add(box(-4, 3, 8, 8), '#8fa3b5').add(box(-16, -8, 5, 9, 1.6), '#ffa94d').add(box(11, -8, 5, 9, 1.6), '#ffa94d').add(box(-13, -14, 26, 20.5, 5), a.grad('#e4f1fb', '#9dbbd3')).add(box(-10, -9.6, 20, 9.4, 4), '#16213e');
  for (const f of [-1, 1]) a.add(circ(f * 4.8, -5, 2.5), '#4be1ff', { s: '' }).add(circ(f * 4.8 + .3, -5.2, 1.1), '#0b3a5e', { s: '' }).shine(circ(f * 4.8 - .5, -5.8, .55), 1);
  a.add(line('M-3.6 2.4C-1.6 4.4 1.6 4.4 3.6 2.4', .9), INK, { s: '' }).add(circ(-8.4, 2, 1.2), '#ffb3bd', { s: '' }).add(circ(8.4, 2, 1.2), '#ffb3bd', { s: '' }).hat(20, 0, -13.2);
  a.add(box(-22.4, 9.2, 44.8, 12.4, 3), '#16213e').word('Peter', M, 24.5, 0, 15.6).add(line('M-16.4 12.4L-19.6 15.6L-16.4 18.8', 1), WHITE, { s: '' }).add(line('M17 12.4L14.6 18.8', 1), WHITE, { s: '' }).add(line('M18.2 12.4L20.4 15.6L18.2 18.8', 1), WHITE, { s: '' });
  [-18, -12, -6, 0, 6, 12, 18].forEach((x, i) => a.add(circ(x, 9.2 + (i % 2 ? .5 : 0), 1.25), ['#ff6b6b', '#ffd43b', '#74c0fc', '#69db7c'][i % 4], { w: .4 })); }
{ const a = N('code', 'Code-Fenster', 'Code window'), M = 'JetBrains Mono', C = ['#69f0a0', '#4be1ff', '#69f0a0', '#c792ea', '#69f0a0'];
  a.add(box(-22.3, -21.4, 44.6, 43, 4), a.grad('#232a4d', '#141a33')).add(line('M-22 -15.4H22', .4), '#4a5488', { s: '' });
  [['#ff6b6b', -18.6], ['#ffd43b', -14.8], ['#69db7c', -11]].forEach(([c, x]) => a.add(circ(x as number, -18.3, 1.2), c as string, { s: '' })); a.add(text('frohes-fest', M, 21, 6.6, -18.3), '#aab4e8', { s: '' });
  const rows = ['</>', 'if(xmas)', 'gift += 1;', 'while(snow){}']; rows.forEach((r, i) => a.add(text(r, M, [5, 11.5, 15.5, 21][i], 0, -8.2 + i * 3.9, .06), C[i], { s: '' }));
  a.add(star(0, -12.4, 1.9), GOLD, { s: '' }).add(box(-1.4, 6.2, 2.8, 2.6, .3), '#c98544', { s: '' }).add(text('{', M, 4.4, -16.4, -2, .15), WHITE, { s: '' }).add(text('}', M, 4.4, 16.4, -2, .15), WHITE, { s: '' });
  for (const [x, y] of [[-11, -10.6], [11, -11.4], [-12.4, 5.4], [12.6, 4.6], [-19.6, 6.6], [19.4, 7]]) a.add(star(x, y, 1.1, .3, 6), WHITE, { s: '', op: .8 });
  a.word('Peter', M, 25.5, .2, 14.4).add(line('M-18.6 11L-15.4 14.4L-18.6 17.8', 1.2), WHITE, { s: '' }).add(box(15.4, 17, 4.4, 1.2), WHITE, { s: '' }); }
{ const a = N('chip', 'Mikrochip', 'Microchip'), M = 'JetBrains Mono';
  for (let i = -3; i <= 3; i++) for (const q of [0, 90, 180, 270]) a.add(rot(box(i * 5 - 1.1, -21.6, 2.2, 6, .6), q), K, { w: .4 });
  a.add(box(-18, -18, 36, 36, 2.6), K, { w: 1 }).add(S(box(-16.2, -16.2, 32.4, 32.4, 1.6), box(-15.7, -15.7, 31.4, 31.4, 1.3)), W0, F).add(circ(-13.2, -13.2, 1), W0, F);
  a.add(star(0, -12.4, 2.2), W0, F).add(line('M0 -10V6M0 -7.4L-3.4 -4.6M0 -7.4L3.4 -4.6M0 -4L-5.8 .2M0 -4L5.8 .2M0 -.6L-8.4 4.8M0 -.6L8.4 4.8', .8), W0, F);
  for (const [x, y] of [[3.4, 4.6], [5.8, -.2], [8.4, -4.8]]) for (const f of [-1, 1]) { a.add(circ(f * x, -y, 1.35), W0, F).add(circ(f * x, -y, .6), K, F); }
  a.add(text('AI', M, 4.4, 12, -12, .12), W0, F).word('Peter', M, 25, 0, 10.4); }
{ const a = N('laptop', 'Laptop', 'Laptop'), M = 'JetBrains Mono';
  a.add(box(-17.4, -12.4, 34.8, 23, 2.2), W0, { w: 1 }).add(box(-15.4, -10.4, 30.8, 18.8, 1), K, F);
  a.add(text('$ git commit', M, 21, -3.2, -7.4, .05), W0, F).add(text('-m "Frohes Fest"', M, 26, -.7, -3.6, .05), W0, F).add(text('[OK] 24 Geschenke', M, 27, -.2, .2, .05), W0, F).add(text('$ _', M, 5, -11.2, 4.4, .08), W0, F).add(px(['...w...', '..www..', '.wwwww.', '..www..', '.wwwww.', 'wwwwwww', '...w...'], .8, 8.4, 2.1), W0, F);
  a.add(P('M-17.6 10.6H17.6L22.4 19.4A1.6 1.6 0 0 1 21 21.6H-21A1.6 1.6 0 0 1 -22.4 19.4Z'), K).word('Peter', M, 21, 0, 16, WHITE, { bold: .28 }).hat(17, -10.5, -12.2, -12, -1).add(star(6, -17, 2.2), W0, { w: .6 }).add(flake(13.6, -17.4, 3, .8), K, F); a.sil = U(a.sil, box(-4, -17, 18, 8)); }

// For the whole year
{ const a = N('etikett', 'Etikett', 'Label', 'all'); a.add(box(-24, -13, 48, 26, 4), K).add(box(-22.8, -11.8, 45.6, 23.6, 3), W0, F).add(S(box(-22, -11, 44, 22, 2.4), box(-21.5, -10.5, 43, 21, 2)), K, F); a.slot = { font: 'Fredoka', x: 0, y: 0, w: 36, h: 13, white: false }; }
{ const a = N('banner', 'Banner mit Sternen', 'Banner with stars', 'all'); a.add(P('M-14 -7H-26L-22.4 1L-26 9H-14Z'), K).add(P('M14 -7H26L22.4 1L26 9H14Z'), K).add(box(-18.5, -10, 37, 16, 1), K, { w: 1.1 }).add(S(box(-17.3, -8.8, 34.6, 13.6, .6), box(-16.9, -8.4, 33.8, 12.8, .4)), W0, F).add(star(0, -13.6, 2.6), K).add(star(-6.4, -12.8, 1.8), K).add(star(6.4, -12.8, 1.8), K); a.slot = { font: 'Lobster', x: 0, y: -2, w: 30, h: 9.6, white: true }; }
{ const a = N('siegel', 'Siegel', 'Badge', 'all'); a.add(star(0, 0, 22, .92, 24), K).add(S(circ(0, 0, 18.6), circ(0, 0, 18.1)), W0, F).add(star(0, -12, 2.6), W0, F).add(star(-6, -10.6, 1.7), W0, F).add(star(6, -10.6, 1.7), W0, F).add(line('M-9 10.4C-4 13.6 4 13.6 9 10.4', .6), W0, F); a.slot = { font: 'Pacifico', x: 0, y: .4, w: 31, h: 12.5, white: true }; }
{ const a = N('herz', 'Herz', 'Heart', 'all'); a.add(heart(0, 0, 46), K).add(S(heart(0, 0, 43), heart(0, 0, 42)), W0, F).add(heart(0, 11, 4.6), W0, F); a.slot = { font: 'Pacifico', x: 0, y: -3.4, w: 32, h: 13, white: true }; }
{ const a = N('anhaenger', 'Anhänger mit Loch', 'Gift tag with hole', 'all'); a.add(P('M-17 -12H22A2.5 2.5 0 0 1 24.5 -9.5V9.5A2.5 2.5 0 0 1 22 12H-17L-26 4.6V-4.6Z'), K).add(circ(-19, 0, 3.6), W0, F).add(S(P('M-15.6 -10.4H21.2A1.8 1.8 0 0 1 23 -8.6V8.6A1.8 1.8 0 0 1 21.2 10.4H-15.6Z'), P('M-15.1 -9.9H21A1.5 1.5 0 0 1 22.5 -8.4V8.4A1.5 1.5 0 0 1 21 9.9H-15.1Z')), W0, F); a.hole = circ(-19, 0, 2.2); a.slot = { font: 'Pacifico', x: 3.8, y: 0, w: 32, h: 13, white: true }; }
{ const a = N('stift', 'Bleistift', 'Pencil', 'all'); a.add(box(-26, -7, 8, 14, 3), W0).add(box(-20.4, -7, 5, 14, .4), K).add(P('M15 -7L27 0L15 7Z'), W0).add(P('M22.4 -2.7L27 0L22.4 2.7Z'), K, F).add(box(-15.4, -7, 31, 14, .4), K); for (const x of [-19, -17]) a.add(box(x, -6, .6, 12), W0, F); for (const y of [-5.6, 5]) a.add(box(-14, y, 28, .5), W0, F); a.slot = { font: 'Fredoka', x: 0, y: 0, w: 26, h: 8.4, white: true }; }
{ const a = N('torte', 'Geburtstagstorte', 'Birthday cake', 'all'); for (const x of [-7, 0, 7]) a.add(box(x - 1, -13, 2, 8), W0).add(P(`M${x} -19.4C${x + 2.6} -16.6 ${x + 1.7} -14 ${x} -14S${x - 2.6} -16.6 ${x} -19.4Z`), K, F).add(line(`M${x - 1} -8L${x + 1} -9.6M${x - 1} -10.4L${x + 1} -12`, .5), K, F);
  a.add(box(-13, -6, 26, 10, 1.6), K).add(P('M-13 -6H13V-2.4C11.6 .4 9.6 .4 8.6 -2C7.4 1.4 4.8 1.4 3.6 -2C2.6 .8 -.6 .8 -1.6 -2C-3 1.6 -5.6 1.4 -6.6 -2C-7.8 .6 -11.8 .6 -13 -2.4Z'), W0).add(box(-22, 3, 44, 16, 2), K).add(box(-24, 18.6, 48, 2.6, 1.3), W0); for (let x = -19; x < 20; x += 4.75) a.add(circ(x, 5.4, .7), W0, F); a.slot = { font: 'Fredoka', x: 0, y: 12, w: 36, h: 9, white: true }; }
{ const a = N('wolke', 'Wolke', 'Cloud', 'all'); a.add(P('M-16 10C-24 10 -26 -1 -17.6 -3C-18 -11 -7.6 -14 -3.6 -8.6C1 -16 13.4 -13.4 13.2 -4.6C22 -5.4 25 9 15.6 10Z'), K).add(star(17.6, -11, 2.6), K).add(star(-16.6, -10.6, 1.9), K); a.sil = U(a.sil, box(-17, -10, 34, 8)); a.slot = { font: 'Fredoka', x: -.6, y: 1.6, w: 30, h: 9.6, white: true }; }

// Names on two lines would touch what is drawn below them.
for (const [id, h] of [['kugel', 13.4], ['schlagzeug', 8.2]] as const) { const { slot } = arts.find((x) => x.id === id)!; slot.h = h; }

const num = (d: string) => d.replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n) * 100) / 100));
const area = (c: Contour) => Math.abs(polyArea(flatten(c, .02)));
const out = arts.map((a) => {
  // Grow and shrink again: thin paper likes a calm line without narrow notches.
  const cut = [offsetContours(offsetContours(a.sil, 4.5, 'round', true), a.margin - 4.5, 'round', true).reduce((p, q) => (area(p) > area(q) ? p : q)), ...a.hole], b = boxOfContours(cut)!, m = translate(-b.x, -b.y);
  const r = (n: number) => Math.round(n * 100) / 100, s = a.slot;
  return { id: a.id, name: { de: a.de, en: a.en }, group: a.group, w: r(b.w), h: r(b.h), ink: num(contoursToPath(T(booleanOp('union', a.ink, []), m))), cut: num(contoursToPath(T(cut, m))), slot: { ...s, x: r(s.x - b.x), y: r(s.y - b.y), w: r(s.w), h: r(s.h) } };
});
writeFileSync(new URL('../assets/templates.json', import.meta.url), `[\n${out.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`);
console.log(out.map((x) => `${x.id} ${x.w}x${x.h} ${Math.round(x.ink.length / 1024)}K`).join('\n'));
if (process.argv[2]) {
  // Every motif with a normal, a short and a long name
  const cell = 58, names = ['Paul', 'Jo', 'Maximilian', 'Oma Jutta'];
  const g = out.flatMap((t, i) => names.map((n, j) => { const f = fitName(n, t.slot, fonts.layout)!; return `<g transform="translate(${((i % 4) * 4 + j) * cell + 4} ${Math.floor(i / 4) * cell + 4})"><path d="${t.cut}" fill="#fff" fill-rule="evenodd" stroke="#d6006d" stroke-width=".3"/><path d="${t.ink}" fill-rule="evenodd"/><path transform="matrix(${f.matrix.join(' ')})" d="${contoursToPath(f.contours)}" fill="${t.slot.white ? '#fff' : '#000'}" fill-rule="evenodd"/></g>`; })).join('');
  writeFileSync(process.argv[2], new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${16 * cell} ${Math.ceil(out.length / 4) * cell}"><rect width="100%" height="100%" fill="#dde4e1"/>${g}</svg>`, { fitTo: { mode: 'width', value: 3200 } }).render().asPng());
}
process.exit(0);
