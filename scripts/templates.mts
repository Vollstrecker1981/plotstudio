/**
 * Draws the label templates and writes assets/templates.json: npx tsx scripts/templates.mts [preview.png]
 * Each motif becomes one black area for any black and white printer, a coloured picture, one cut line and one field for the name.
 */
import { writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { parsePath, transformContours as T, translate, rotateAbout, scaleAbout, boxOfContours, polyArea, polyToContour, contoursToPath, flatten } from '../src/core/geometry';
import { booleanOp, booleanRings, offsetContours, offsetRings, closedRings, weldNonZero } from '../src/core/boolean';
import { shapeContours } from '../src/core/shapes';
import { FontLibrary } from '../src/engine/fonts';
import { fitName, type Template } from '../src/core/labels';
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
/** A colour together with what a black and white printer makes of it: 'k#…' black, 'w#…' paper white, without a letter it is guessed. */
const k = (c: string) => `k${c}`, w = (c: string) => `w${c}`, hue = (c: string) => (c === BLACK ? INK : c.slice(-7));
/** One black toner: every colour becomes solid black or paper white. */
const bw = (c: string) => { if (c[0] !== '#') return c[0] === 'k' ? BLACK : WHITE; if (force[c]) return force[c]; const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255); return .299 * r + .587 * g + .114 * b > .5 ? WHITE : BLACK; };
type O = { s?: string; w?: number; op?: number; clip?: R; free?: boolean };
/** Two decimals are 10 µm, finer than any printer. */
const num = (d: string) => d.replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n) * 100) / 100));
interface Slot { font: string; x: number; y: number; w: number; h: number; white: boolean }
type Group = Exclude<Template['group'], 'vinyl'>;
class Art {
  colour: string[] = [];
  ink: R = []; sil: R = []; hole: R = []; slot!: Slot; margin = 1.8;
  constructor(public id: string, public de: string, public en: string, public group: Group) {}
  grad(a: string, _b: string, _k = '') { return a; }
  /** Paints over what is already there: black adds to the ink, white takes away from it. */
  private paint(r: R, c: string) { if (!r.length) return; const f = (x: R) => booleanRings(c === BLACK ? 'union' : 'subtract', x, [r]).map((p) => polyToContour(p, true)); this.ink = this.ink.length ? f(this.ink) : c === BLACK ? r : []; }
  add(r: R, fill: string, o: O = {}) {
    if (!r.length) return this;
    const seen = o.clip ? booleanOp('intersect', r, [o.clip]) : r;
    this.colour.push(`<path d="${num(contoursToPath(seen))}" fill="${hue(fill)}"${o.s === '' ? '' : ` stroke="${o.s ? hue(o.s) : INK}" stroke-width="${o.w ?? 0.8}"`}/>`);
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
const arts: Art[] = [], N = (id: string, de: string, en: string, group: Group = 'xmas') => { const a = new Art(id, de, en, group); arts.push(a); return a; };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (l: string[]) => l[Math.floor(rnd() * l.length)];
/** Pixel picture: letters pick a palette of shades */
const pixels = (a: Art, rows: string[], u: number, x: number, y: number, pal: Record<string, string[]>) => {
  const mask = px(rows.map((r) => r.replace(/[^.]/g, '#')), u, x, y); a.add(mask, INK, { w: 1.1, s: BLACK });
  rows.forEach((r, j) => [...r].forEach((c, i) => { if (c !== '.') a.add(box(x + i * u - .02, y + j * u - .02, u + .04, u + .04), pick(pal[c]), { s: '', free: true }); }));
};
const mir = (r: R) => T(r, scaleAbout(-1, 1, 0, 0)), K = BLACK, W0 = WHITE, F = { s: '' }, bend = 'M-22 9.5C-12 6.5 12 6.5 22 9.5V20C12 17 -12 17 -22 20Z';
const plate = (a: Art, y: number) => { a.add(box(-22.5, y, 45, 12), k('#7b4e2d'), { w: 1.1, s: BLACK }); a.slot = { font: 'Bebas Neue', x: 0, y: y + 6, w: 40, h: 8.4, white: true }; };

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
    a.add(m(line('M17.4 -9.6L15.6 6', .9)), K, { w: .4 }).add(m(rot(el(17.4, -10, 11.6, 2.8), 12, 17.4, -10)), GOLD).add(m(circ(17.4, -10.9, .9)), K, { w: .3 });
    a.add(m(line('M13 16V21M21 16V21', 1.1)), K, { w: .3 }).add(m(box(11.4, 4.6, 11, 13, 1.2)), k('#c9283b')).add(m(box(11, 3.8, 11.8, 2.4, .8)), W0, { w: .6 }).add(m(box(11, 15.8, 11.8, 2.2, .8)), W0, { w: .6 }); for (const x of [14, 19.8]) a.add(m(box(x - .4, 8, .8, 6, .3)), W0, F);
    a.add(m(rot(box(1, -12.4, 11.4, 8.6, 1.2), 6, 6, -8)), k('#c9283b')).add(m(rot(box(.7, -13.2, 12, 2.3, .8), 6, 6, -8)), W0, { w: .6 }).add(m(rot(star(6.8, -7.2, 2), 6, 6, -8)), GOLD, F); }
  a.add(circ(0, 7.6, 13.6), k('#a51c30'), { w: 1 }).add(S(circ(0, 7.6, 12.6), circ(0, 7.6, 11.6)), W0, F); for (let i = 0; i < 8; i++) a.add(rot(box(-.7, -7.3, 1.4, 2.6, .4), i * 45 + 22.5, 0, 7.6), K, { w: .3 });
  a.word('Paul', 'Pacifico', 18.5, 0, 7.6).add(flake(0, 15, 2.9, .7), W0, F).holly(0, -.4, .8).hat(11.5, -6.8, -13.6, -8, -1);
  for (const d of [-1, 1]) a.add(mv(rot(U(box(-.6, -23, 1.2, 11.5, .5), el(0, -23, 2.2, 2.8)), d * 38, 0, -17.4), 8.6, 0), k('#a86b3c'), { w: .5 });
  a.sil = U(a.sil, box(2, -21, 13, 10)); }
{ const a = N('dj', 'Schneemann-DJ', 'Snowman DJ');
  a.add(circ(0, 0, 10), W0).add(circ(0, -10.6, 7.6), W0).add(line('M-14.6 4C-13.4 -1 -11.4 -2.6 -8.6 -3.4M14.6 4C13.4 -1 11.4 -2.6 8.6 -3.4', 1.6), K);
  a.add(line('M-8.4 -11C-9 -21.5 9 -21.5 8.4 -11', 1.9), k('#14857b')).add(box(-10.6, -14.6, 4.2, 7.6, 2), k('#14857b')).add(box(6.4, -14.6, 4.2, 7.6, 2), k('#14857b'));
  for (const f of [-1, 1]) a.add(circ(f * 2.7, -12.4, .95), K, F).shine(circ(f * 2.7 - .3, -12.7, .3), 1); a.add(P('M-.6 -10.8L6 -9.4L-.4 -8.6Z'), k('#ee7a1b'), F).add(line('M-3 -7.4C-1.4 -6 1.4 -6 3 -7.4', .7), K, F);
  a.add(P('M-7 -4.6C-3 -2.4 3 -2.4 7 -4.6L7.6 -2C3 .4 -3 .4 -7.6 -2Z'), k('#d9263c')).add(circ(0, 2, .7), K, F);
  a.add(box(-22.2, 5, 44.4, 16.6, 2), k('#3b3478')); for (const x of [-15.6, 15.6]) { a.add(circ(x, 13.4, 5.2), W0, F).add(circ(x, 13.4, 4.4), K, F).add(S(circ(x, 13.4, 3.4), circ(x, 13.4, 2.9)), W0, F).add(circ(x, 13.4, 1.5), GOLD, F).add(circ(x, 13.4, .4), K, F); }
  a.word('Paul', 'Pacifico', 17.5, 0, 13.4); for (let i = 0; i < 7; i++) a.add(circ(-18 + i * 6, 6.9, .6), GOLD, F); a.add(notes(-16, -8, .8), k('#d9263c'), { w: .9 }).add(note(15, -7, .9), k('#2f8f4b'), { w: .9 }); }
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
  for (const f of [1, -1]) { const m = (r: R) => (f < 0 ? mir(r) : r); a.add(m(line('M6 -12C7.6 -16 7.6 -18.6 6.4 -22.4M7.4 -16.6C11 -16.8 13.4 -18.8 14 -22M12 -17.8C14.6 -17.2 16.6 -17.8 18 -19.4', 2)), k('#6e4526')); }
  a.add(box(-12, -13.6, 24, 22, 4.6), w('#c98d5a')); a.add(P('M-11.4 -8.4H11.4V-6.6L10 -6.2C9.6 -2.4 8 -1.2 5.4 -1.2S1.6 -2.6 1.2 -5.4H-1.2C-1.6 -2.6 -2.8 -1.2 -5.4 -1.2S-9.6 -2.4 -10 -6.2L-11.4 -6.6Z'), K, F);
  for (const x of [-7.6, 3.4]) a.shine(P(`M${x} -3L${x + 2.8} -7H${x + 4.2}L${x + 1.4} -3Z`), 1); a.add(circ(0, 1, 2.6), k('#e03131'), F).shine(circ(-.9, .1, .7), 1).add(P('M-5 4.4H5C4 7.8 -4 7.8 -5 4.4Z'), K, F).add(box(-3.6, 4.6, 7.2, 1.1), W0, F);
  a.holly(-8.6, -13, .8).add(box(-22.4, 8.6, 44.8, 12.6, 4), k('#1f7a43')).word('Laurenz', 'Fredoka', 37, 0, 14.9, WHITE, { bold: .3 }).add(flake(-17.4, -4, 3.2, .8), k('#5b9bd5'), F).add(flake(17.4, -4, 3.2, .8), k('#5b9bd5'), F); a.sil = U(a.sil, box(-18, -7, 36, 16)); }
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
    a.add(m(P('M3 9.6C4 8 8 8 9 9.6Z')), k('#ee7a1b')).add(m(P('M9 9.6C10 8 14 8 15 9.6Z')), k('#ee7a1b'));
    a.add(m(P('M9.4 -15.4C13.6 -15.4 16 -12.6 15.6 -8.6C18.4 -5 18.8 6 15.6 8.6C13 10.2 6 10.2 3.6 8.6C.8 6 1 -4 3.4 -8.6C3 -12.6 5.4 -15.4 9.4 -15.4Z')), K, { w: 1 });
    a.add(m(P('M8.8 -4.2C12.6 -4.2 14 7.4 9 7.8C3.8 7.8 3.4 -4.2 8.8 -4.2Z')), W0, F).add(m(P('M6.6 -12.6C9.6 -13.8 11.8 -10.4 9.6 -8C8 -6.2 4.6 -7 4.4 -9.4C4.4 -11 5.4 -12.2 6.6 -12.6Z')), W0, F);
    a.add(m(circ(7, -10.2, .85)), K, F).add(m(P('M4.8 -9.6L.4 -8.2L5 -7.4Z')), w('#ffb03a'), { w: .6 }).add(m(P('M3.2 -6C7 -4 12 -4 15.8 -6.2L16.2 -3.8C12 -1.8 7 -1.8 3 -3.6Z')), w(f > 0 ? '#7ec8f2' : '#ff8fa3'), { w: .6 }).add(m(P('M13 -4L15.6 -4.8L16.6 1.6L14 2.2Z')), w(f > 0 ? '#7ec8f2' : '#ff8fa3'), { w: .6 }); };
  pen(1); pen(-1); a.hat(9.5, -9.4, -14.8, -8, -1); a.add(circ(9.6, -17.6, 1.9), W0).add(P('M4 -12.6C4 -18 15 -18 15.2 -12.6Z'), w('#7ec8f2')).add(line('M7 -13V-15.4M9.6 -13V-16.2M12.2 -13V-15.4', .6), K, F);
  a.add(heart(0, -18, 7), k('#e03a4b')).add(P(bend), k('#c9283b')).word('Karen', 'Pacifico', 22, 0, 13).add(heart(-16.4, 13.6, 4), W0, F).add(heart(16.4, 13.6, 4), W0, F); a.sil = U(a.sil, box(-17, -6, 34, 16)); }
{ const a = N('kakao', 'Kakaotasse', 'Cocoa mug');
  a.add(S(P('M14 -3H17.6C23 -3 23 12 15 13H12V9.4H14.6C18.4 8.8 18.6 1 16.6 1H14Z')), k('#c9283b'));
  a.add(rot(line('M9 -4V-17C9 -22 15.4 -22 15.4 -17.4', 2.6), 8, 9, -4), W0); for (const y of [-7, -11, -15]) a.add(rot(P(`M7.7 ${y}L10.3 ${y - 1.6}V${y - 3.4}L7.7 ${y - 1.8}Z`), 8, 9, -4), k('#e03131'), F);
  a.add(P('M-15 -5C-19 -9 -14 -13 -10.6 -11.4C-9.6 -15.6 -3.4 -16 -1.6 -12.6C1 -15 5.6 -13.6 5.8 -10.4C9.6 -12.4 15.6 -9.6 14.6 -5Z'), W0).add(heart(-6, -8.6, 3.6), k('#e8588f'), F).add(circ(1.6, -8.6, .6), K, F).add(circ(6, -7, .6), K, F).add(circ(-11, -7.4, .6), K, F);
  a.add(P('M-16.6 -5.4H15.6V13C15.6 18.6 12 21.4 7 21.4H-8C-13 21.4 -16.6 18.6 -16.6 13Z'), k('#c9283b')).word('Karen', 'Pacifico', 26, -.6, 4.2).add(flake(-.5, 14.6, 4, .8), W0, F).add(heart(-9, 14, 3.4), W0, F).add(heart(8, 14, 3.4), W0, F);
  a.add(heart(-9, -18.4, 5), k('#e03a4b')).add(heart(-1, -20.4, 3.8), k('#e03a4b')); a.sil = U(a.sil, box(-11, -20, 12, 10)); }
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
  for (let i = -3; i <= 3; i++) for (const q of [0, 90, 180, 270]) a.add(rot(box(i * 5 - 1.1, -21.6, 2.2, 6, .6), q), k('#c79a2e'), { w: .4 });
  a.add(box(-18, -18, 36, 36, 2.6), k('#17603f'), { w: 1 }).add(S(box(-16.2, -16.2, 32.4, 32.4, 1.6), box(-15.7, -15.7, 31.4, 31.4, 1.3)), W0, F).add(circ(-13.2, -13.2, 1), W0, F);
  a.add(star(0, -12.4, 2.2), GOLD, F).add(line('M0 -10V6M0 -7.4L-3.4 -4.6M0 -7.4L3.4 -4.6M0 -4L-5.8 .2M0 -4L5.8 .2M0 -.6L-8.4 4.8M0 -.6L8.4 4.8', .8), w('#8ce99a'), F);
  for (const [x, y] of [[3.4, 4.6], [5.8, -.2], [8.4, -4.8]]) for (const f of [-1, 1]) { a.add(circ(f * x, -y, 1.35), GOLD, F).add(circ(f * x, -y, .6), K, F); }
  a.add(text('AI', M, 4.4, 12, -12, .12), W0, F).word('Peter', M, 25, 0, 10.4); }
{ const a = N('laptop', 'Laptop', 'Laptop'), M = 'JetBrains Mono';
  a.add(box(-17.4, -12.4, 34.8, 23, 2.2), w('#d9dee4'), { w: 1 }).add(box(-15.4, -10.4, 30.8, 18.8, 1), k('#141a33'), F);
  a.add(text('$ git commit', M, 21, -3.2, -7.4, .05), w('#8ce99a'), F).add(text('-m "Frohes Fest"', M, 26, -.7, -3.6, .05), W0, F).add(text('[OK] 24 Geschenke', M, 27, -.2, .2, .05), w('#8ce99a'), F).add(text('$ _', M, 5, -11.2, 4.4, .08), W0, F).add(px(['...w...', '..www..', '.wwwww.', '..www..', '.wwwww.', 'wwwwwww', '...w...'], .8, 8.4, 2.1), w('#69db7c'), F);
  a.add(P('M-17.6 10.6H17.6L22.4 19.4A1.6 1.6 0 0 1 21 21.6H-21A1.6 1.6 0 0 1 -22.4 19.4Z'), k('#46506b')).word('Peter', M, 21, 0, 16, WHITE, { bold: .28 }).hat(17, -10.5, -12.2, -12, -1).add(star(6, -17, 2.2), GOLD, { w: .6 }).add(flake(13.6, -17.4, 3, .8), k('#5b9bd5'), F); a.sil = U(a.sil, box(-4, -17, 18, 8)); }

// For the whole year
{ const a = N('etikett', 'Etikett', 'Label', 'plain'); a.add(box(-24, -13, 48, 26, 4), k('#2f6fd6')).add(box(-22.8, -11.8, 45.6, 23.6, 3), W0, F).add(S(box(-22, -11, 44, 22, 2.4), box(-21.5, -10.5, 43, 21, 2)), k('#2f6fd6'), F); a.slot = { font: 'Fredoka', x: 0, y: 0, w: 36, h: 13, white: false }; }
{ const a = N('banner', 'Banner mit Sternen', 'Banner with stars', 'plain'); a.add(P('M-14 -7H-26L-22.4 1L-26 9H-14Z'), k('#8f1a2c')).add(P('M14 -7H26L22.4 1L26 9H14Z'), k('#8f1a2c')).add(box(-18.5, -10, 37, 16, 1), k('#c9283b'), { w: 1.1 }).add(S(box(-17.3, -8.8, 34.6, 13.6, .6), box(-16.9, -8.4, 33.8, 12.8, .4)), W0, F).add(star(0, -13.6, 2.6), k('#ffc63d')).add(star(-6.4, -12.8, 1.8), k('#ffc63d')).add(star(6.4, -12.8, 1.8), k('#ffc63d')); a.slot = { font: 'Lobster', x: 0, y: -2, w: 30, h: 9.6, white: true }; }
{ const a = N('siegel', 'Siegel', 'Badge', 'plain'); a.add(star(0, 0, 22, .92, 24), k('#1f4f8f')).add(S(circ(0, 0, 18.6), circ(0, 0, 18.1)), W0, F).add(star(0, -12, 2.6), GOLD, F).add(star(-6, -10.6, 1.7), W0, F).add(star(6, -10.6, 1.7), W0, F).add(line('M-9 10.4C-4 13.6 4 13.6 9 10.4', .6), W0, F); a.slot = { font: 'Pacifico', x: 0, y: .4, w: 31, h: 12.5, white: true }; }
{ const a = N('herz', 'Herz', 'Heart', 'plain'); a.add(heart(0, 0, 46), k('#d9263c')).add(S(heart(0, 0, 43), heart(0, 0, 42)), W0, F).add(heart(0, 11, 4.6), W0, F); a.slot = { font: 'Pacifico', x: 0, y: -3.4, w: 32, h: 13, white: true }; }
{ const a = N('anhaenger', 'Anhänger mit Loch', 'Gift tag with hole', 'plain'); a.add(P('M-17 -12H22A2.5 2.5 0 0 1 24.5 -9.5V9.5A2.5 2.5 0 0 1 22 12H-17L-26 4.6V-4.6Z'), k('#a86b3c')).add(circ(-19, 0, 3.6), W0, F).add(S(P('M-15.6 -10.4H21.2A1.8 1.8 0 0 1 23 -8.6V8.6A1.8 1.8 0 0 1 21.2 10.4H-15.6Z'), P('M-15.1 -9.9H21A1.5 1.5 0 0 1 22.5 -8.4V8.4A1.5 1.5 0 0 1 21 9.9H-15.1Z')), W0, F); a.hole = circ(-19, 0, 2.2); a.slot = { font: 'Pacifico', x: 3.8, y: 0, w: 32, h: 13, white: true }; }
{ const a = N('stift', 'Bleistift', 'Pencil', 'hobby'); a.add(box(-26, -7, 8, 14, 3), w('#ff9fb2')).add(box(-20.4, -7, 5, 14, .4), k('#8a94a3')).add(P('M15 -7L27 0L15 7Z'), w('#ffe0b5')).add(P('M22.4 -2.7L27 0L22.4 2.7Z'), K, F).add(box(-15.4, -7, 31, 14, .4), k('#e8791a')); for (const x of [-19, -17]) a.add(box(x, -6, .6, 12), W0, F); for (const y of [-5.6, 5]) a.add(box(-14, y, 28, .5), W0, F); a.slot = { font: 'Fredoka', x: 0, y: 0, w: 26, h: 8.4, white: true }; }
{ const a = N('torte', 'Geburtstagstorte', 'Birthday cake', 'party'); for (const x of [-7, 0, 7]) a.add(box(x - 1, -13, 2, 8), w('#a5dcff')).add(P(`M${x} -19.4C${x + 2.6} -16.6 ${x + 1.7} -14 ${x} -14S${x - 2.6} -16.6 ${x} -19.4Z`), k('#ff9f1c'), F).add(line(`M${x - 1} -8L${x + 1} -9.6M${x - 1} -10.4L${x + 1} -12`, .5), K, F);
  a.add(box(-13, -6, 26, 10, 1.6), k('#8a5a36')).add(P('M-13 -6H13V-2.4C11.6 .4 9.6 .4 8.6 -2C7.4 1.4 4.8 1.4 3.6 -2C2.6 .8 -.6 .8 -1.6 -2C-3 1.6 -5.6 1.4 -6.6 -2C-7.8 .6 -11.8 .6 -13 -2.4Z'), W0).add(box(-22, 3, 44, 16, 2), k('#d6457f')).add(box(-24, 18.6, 48, 2.6, 1.3), W0); for (let x = -19; x < 20; x += 4.75) a.add(circ(x, 5.4, .7), GOLD, F); a.slot = { font: 'Fredoka', x: 0, y: 12, w: 36, h: 9, white: true }; }
{ const a = N('wolke', 'Wolke', 'Cloud', 'plain'); a.add(P('M-16 10C-24 10 -26 -1 -17.6 -3C-18 -11 -7.6 -14 -3.6 -8.6C1 -16 13.4 -13.4 13.2 -4.6C22 -5.4 25 9 15.6 10Z'), k('#2f7fd0')).add(star(17.6, -11, 2.6), k('#ffb81f')).add(star(-16.6, -10.6, 1.9), k('#ffb81f')); a.sil = U(a.sil, box(-17, -10, 34, 8)); a.slot = { font: 'Fredoka', x: -.6, y: 1.6, w: 30, h: 9.6, white: true }; }

// Building blocks for the motifs below. k(…) is black and w(…) is white on a black and white printer.
const E = (x: number, y: number, ww: number, h: number) => mv(centred(shapeContours({ kind: 'ellipse', w: ww, h })), x, y);
const RD = k('#e03a4b'), BL = k('#2f6fd6'), GN = k('#2f8f4b'), PU = k('#7a4fd0'), OR = k('#ee7a1b'), PK = k('#e0528a'), TE = k('#14857b'), BR = k('#8a5a36'), NV = k('#1f2f5c'), DK = k('#2a2140');
const YE = w('#ffd54a'), SK = w('#bfe3ff'), LP = w('#ffb8cc'), GR = w('#d9dee4'), CR = w('#fff0d2'), LG = w('#a8e08a'), LO = w('#ffc78a');
const field = (a: Art, x: number, y: number, ww: number, h: number, font = 'Fredoka', white = true) => { a.slot = { font, x, y, w: ww, h, white }; };
/** Name plate under a picture */
const band = (a: Art, hue: string, y = 9.4, font = 'Fredoka') => { a.add(box(-22.4, y, 44.8, 12.2, 4), hue); field(a, 0, y + 6.1, 38, 8.6, font); };
const ribbon = (a: Art, hue: string) => { a.add(P(bend), hue); field(a, 0, 13.1, 33, 8.4, 'Lobster'); a.add(star(-19, 13.9, 1.6), YE, F).add(star(19, 13.9, 1.6), YE, F); };
const eyes = (a: Art, x: number, dx: number, y: number, r: number) => { for (const f of [-1, 1]) a.add(circ(x + f * dx, y, r), DK, F).shine(circ(x + f * dx - r * .3, y - r * .35, r * .34)); };
const smile = (a: Art, x: number, y: number, ww: number, t = .7) => a.add(line(`M${x - ww} ${y}C${x - ww * .5} ${y + ww * .55} ${x + ww * .5} ${y + ww * .55} ${x + ww} ${y}`, t), DK, F);
const both = (f: (m: (r: R) => R, s: number) => void) => { f((r) => r, 1); f(mir, -1); };
const petals = (x: number, y: number, n: number, r: number, d: number) => { const l = Array.from({ length: n }, (_, i) => circ(x + d * Math.sin((i / n) * 2 * Math.PI), y - d * Math.cos((i / n) * 2 * Math.PI), r)); return U(l[0], ...l.slice(1)); };

// Plain ones
{ const a = N('kreis', 'Kreis', 'Circle', 'plain'); a.add(circ(0, 0, 21), TE).add(S(circ(0, 0, 19.4), circ(0, 0, 18.8)), W0, F); field(a, 0, 0, 33, 14, 'Pacifico'); }
{ const a = N('rund-loch', 'Runder Anhänger mit Loch', 'Round tag with hole', 'plain'); a.add(circ(0, 0, 21), W0).add(S(circ(0, 0, 19.6), circ(0, 0, 19)), PK, F).add(circ(0, -15, 3.4), PK, F).add(circ(0, -15, 2.1), W0, F); a.hole = circ(0, -15, 2.1); a.add(heart(0, 12.4, 4.4), PK, F); field(a, 0, 0, 32, 13, 'Pacifico', false); }
{ const a = N('sechseck', 'Sechseck', 'Hexagon', 'plain'); const h = (r: number) => rot(mv(shapeContours({ kind: 'polygon', sides: 6, r }), 0, 0), 30); a.add(h(23), BL).add(S(h(21.4), h(20.8)), W0, F); field(a, 0, 0, 34, 14); }
{ const a = N('wellenrand', 'Wellenrand', 'Scalloped edge', 'plain'); a.add(U(circ(0, 0, 19), petals(0, 0, 16, 4.1, 18.4)), PU).add(circ(0, 0, 17.2), W0, F).add(S(circ(0, 0, 16.2), circ(0, 0, 15.8)), PU, F); field(a, 0, 0, 27, 12.5, 'Pacifico', false); }
{ const a = N('wellen-loch', 'Wellenrand mit Loch', 'Scalloped tag with hole', 'plain'); a.add(U(circ(0, 0, 19), petals(0, 0, 12, 5.4, 17.6)), GN).add(circ(0, -14.6, 3.4), W0, F); a.hole = circ(0, -14.6, 2.1); a.add(heart(0, 13, 4.2), W0, F); field(a, 0, 0, 33, 13, 'Pacifico'); }
{ const a = N('ticket', 'Eintrittskarte', 'Ticket', 'plain'); a.add(S(box(-25, -12, 50, 24, 2.4), circ(-25, 0, 3.4), circ(25, 0, 3.4)), OR); for (let y = -9; y < 10; y += 3.4) { a.add(box(-18.6, y, .7, 1.8), W0, F).add(box(17.9, y, .7, 1.8), W0, F); } a.add(S(box(-16, -9.6, 32, 19.2, 1), box(-15.5, -9.1, 31, 18.2, .6)), W0, F); field(a, 0, 0, 27, 11, 'Bebas Neue'); }
{ const a = N('sprechblase', 'Sprechblase', 'Speech bubble', 'plain'); a.add(P('M-19 -13H19A5 5 0 0 1 24 -8V5A5 5 0 0 1 19 10H-6L-14 17.4L-13 10H-19A5 5 0 0 1 -24 5V-8A5 5 0 0 1 -19 -13Z'), W0, { w: 1.6 }); field(a, 0, -1.5, 38, 14, 'Fredoka', false); }
{ const a = N('stern', 'Stern', 'Star', 'plain'); a.add(offsetContours(star(0, 0, 21, .6), 2.6), YE, { w: 1.6 }); field(a, 0, 1, 24, 10.5, 'Fredoka', false); }
{ const a = N('streifen', 'Schmaler Streifen', 'Slim strip', 'plain'); a.add(P('M-27 -6H27L24.4 -3L27 0L24.4 3L27 6H-27L-24.4 3L-27 0L-24.4 -3Z'), RD); for (const y of [-4.8, 4.4]) a.add(box(-22.6, y, 45.2, .45), W0, F); field(a, 0, 0, 40, 6.8); }
{ const a = N('holzschild', 'Holzschild', 'Wooden sign', 'plain'); a.add(line('M-13 -9L0 -18L13 -9', 1), DK, { w: .5 }).add(circ(0, -18, 1.7), YE).add(box(-24, -9, 48, 20, 1.6), BR); a.add(line('M-23 -4.6C-14 -6 -8 -3.4 -2 -4.8M6 -5.6C12 -4.2 17 -6 23 -5M-23 7.4C-15 6 -10 8.6 -4 7.2M4 7.8C12 6.4 17 8.8 23 7.4', .4), w('#e8bd8c'), F); for (const x of [-21.6, 21.6]) a.add(circ(x, 1, .9), w('#e8bd8c'), F); a.sil = U(a.sil, P('M-13 -9L0 -18L13 -9Z')); field(a, 0, 1.2, 37, 9.6, 'Lobster'); }
{ const a = N('ecken', 'Etikett mit Ecken', 'Label with corners', 'plain'); const o = (i: number) => S(box(-25 + i, -14 + i, 50 - 2 * i, 28 - 2 * i), ...[[-25, -14], [25, -14], [-25, 14], [25, 14]].map(([x, y]) => circ(x, y, 5 + i))); a.add(o(0), W0, { w: 1.2 }).add(S(o(1.6), o(2.2)), NV, F); for (const [x, y] of [[0, -9.4], [0, 9.4]]) a.add(U(star(x, y, 1.5, .4, 4), box(x - 7, y - .2, 5, .4), box(x + 2, y - .2, 5, .4)), NV, F); field(a, 0, 0, 38, 12, 'Lobster', false); }
{ const a = N('fahne', 'Fähnchen', 'Pennant', 'plain'); a.add(P('M-24 -9H20L25 0L20 9H-24L-19 0Z'), PK).add(S(P('M-21.6 -7.6H19.2L23.4 0L19.2 7.6H-21.6L-17.4 0Z'), P('M-20.8 -7.1H18.9L22.8 0L18.9 7.1H-20.8L-16.8 0Z')), W0, F); field(a, 1.8, 0, 32, 10.4, 'Lobster'); }

// Parties and holidays
{ const a = N('ballons', 'Luftballons', 'Balloons', 'party'); const B: [number, number, string][] = [[-9.6, -12, BL], [9.6, -12, GN], [0, -15, RD]]; for (const [x, y] of B) a.add(line(`M${x} ${y + 8}C${x * .8} ${y + 14} ${x * .2} 4 0 10`, .5), DK, F); for (const [x, y, c] of B) a.add(P(`M${x - 1.6} ${y + 9.6}L${x} ${y + 7}L${x + 1.6} ${y + 9.6}Z`), c, { w: .5 }).add(P(`M${x} ${y - 8}C${x + 9} ${y - 8} ${x + 8} ${y + 4} ${x} ${y + 8}C${x - 8} ${y + 4} ${x - 9} ${y - 8} ${x} ${y - 8}Z`), c, { w: 1 }).add(line(`M${x - 4.4} ${y - 1}C${x - 4.4} ${y - 4} ${x - 3} ${y - 5.4} ${x - 1.4} ${y - 5.8}`, .9), W0, F); a.sil = U(a.sil, box(-9, -8, 18, 18)); band(a, PU); }
{ const a = N('geschenk', 'Geschenk', 'Present', 'party'); a.add(P('M0 -10C-4 -20 -14 -19 -12 -13C-11 -10 -4 -10 0 -10Z'), RD).add(P('M0 -10C4 -20 14 -19 12 -13C11 -10 4 -10 0 -10Z'), RD).add(P('M-2.4 -11.6C-5 -16 -9.6 -16 -9 -13.4C-8.6 -12 -5 -11.6 -2.4 -11.6Z'), W0, F).add(P('M2.4 -11.6C5 -16 9.6 -16 9 -13.4C8.6 -12 5 -11.6 2.4 -11.6Z'), W0, F); a.add(box(-19, -5, 38, 25, 1), BL).add(box(-2.4, -5, 4.8, 25), YE, { w: .5 }).add(box(-21, -10, 42, 6.4, 1), BL).add(box(-2.8, -10, 5.6, 6.4), YE, { w: .5 }).add(box(-21.6, 1.8, 43.2, 11.6, 2), W0, { w: 1 }); field(a, 0, 7.6, 37, 8.4, 'Fredoka', false); }
{ const a = N('krone', 'Krone', 'Crown', 'party'); a.add(P('M-20 -14L-11 -3L0 -19L11 -3L20 -14L18 7H-18Z'), YE, { w: 1.2 }); for (const [x, y] of [[-20, -15], [0, -20], [20, -15]]) a.add(circ(x, y, 2.4), RD, { w: .6 }); a.add(P('M0 -8L2.6 -4L0 0L-2.6 -4Z'), RD, F).add(circ(-10, .4, 1.5), BL, F).add(circ(10, .4, 1.5), BL, F); band(a, PU, 5.4); }
{ const a = N('kuerbis', 'Kürbis', 'Pumpkin', 'party'); a.add(P('M-1.6 -12C-2 -16 -1 -19 3.4 -20L4.6 -17.4C2.4 -16.6 2 -14.6 2.4 -12Z'), GN).add(E(-10, -1, 17, 20), OR).add(E(10, -1, 17, 20), OR).add(E(0, -1, 16, 22), OR); for (const f of [-1, 1]) a.add(P(`M${f * 4} -3.4L${f * 7.4} -8.6L${f * 11} -3.4Z`), YE, F); a.add(P('M0 -2.4L1.6 .2H-1.6Z'), YE, F).add(P('M-11 1.4L-7.4 3L-5 1.8L-2 3.4L2 3.4L5 1.8L7.4 3L11 1.4C8.6 8.4 -8.6 8.4 -11 1.4Z'), YE, F); band(a, DK, 9.4, 'Bebas Neue'); }
{ const a = N('gespenst', 'Gespenst', 'Ghost', 'party'); a.add(P('M-14 18V-6C-14 -26 14 -26 14 -6V18L9.4 13.6L4.7 18L0 13.6L-4.7 18L-9.4 13.6Z'), W0, { w: 1.4 }); for (const f of [-1, 1]) a.add(E(f * 4.6, -9.6, 4, 5.6), DK, F).shine(circ(f * 4.6 - .7, -11, .8)).add(E(f * 8.8, -4.6, 2.8, 1.6), LP, F); a.add(E(0, -3.8, 3.4, 4), DK, F); both((m) => a.add(m(P('M13.4 -5C18 -8 20.4 -6 20 -3.6C19.6 -1 16 1.4 13.4 1Z')), W0, { w: 1.1 })); a.add(box(-20, 1.8, 40, 9.8, 3), PU); field(a, 0, 6.7, 35, 7.2, 'Bebas Neue'); }
{ const a = N('osterei', 'Osterei', 'Easter egg', 'party'); const egg = P('M0 -23C10 -23 17.6 -8 17.6 3C17.6 14 10 21 0 21S-17.6 14 -17.6 3C-17.6 -8 -10 -23 0 -23Z'); a.add(egg, PK).add(line('M-20 -10L-15 -13.6L-10 -10L-5 -13.6L0 -10L5 -13.6L10 -10L15 -13.6L20 -10', 1.1), YE, { s: '', clip: offsetContours(egg, -.6) }); for (const x of [-9, -3, 3, 9]) a.add(circ(x, -6.4, 1.1), W0, F); a.add(booleanOp('intersect', box(-20, -3.6, 40, 13.2), [offsetContours(egg, -.7)]), W0, F).add(line('M-20 14.4C-16 11.6 -14 11.6 -10 14.4S-4 17.2 0 14.4S6 11.6 10 14.4S16 17.2 20 14.4', 1.1), YE, { s: '', clip: offsetContours(egg, -.6) }); field(a, 0, 3, 30, 9.6, 'Pacifico', false); }
{ const a = N('hase', 'Osterhase', 'Easter bunny', 'party'); both((m) => a.add(m(rot(E(5.4, -16.4, 6.6, 17), 10, 5.4, -10)), GR).add(m(rot(E(5.4, -15.8, 3, 11.6), 10, 5.4, -10)), LP, F)); a.add(E(0, -1, 24, 21), GR); eyes(a, 0, 5, -3, 1.5); a.add(P('M-1.7 .4H1.7L0 2.4Z'), PK, F).add(line('M0 2.4V3.8M0 3.8C-1 5.2 -2.6 5 -3 4M0 3.8C1 5.2 2.6 5 3 4', .6), DK, F).add(line('M7 1L12.6 -.2M7 2.4L12.4 3.4M-7 1L-12.6 -.2M-7 2.4L-12.4 3.4', .45), DK, F); band(a, GN); a.add(P('M-20 9.6L-18.6 5L-17 9.6L-15.6 6L-14 9.6Z'), GN, F).add(P('M20 9.6L18.6 5L17 9.6L15.6 6L14 9.6Z'), GN, F); }
{ const a = N('pokal', 'Pokal', 'Trophy', 'party'); both((m) => a.add(m(S(P('M9 -17H18C18 -8 14 -3 8 -2.4V-5.4C12 -6 14.6 -9 14.8 -14H9Z'))), YE)); a.add(P('M-11 -20H11C11 -8 8 0 2.4 2.4V6H-2.4V2.4C-8 0 -11 -8 -11 -20Z'), YE, { w: 1 }).add(box(-8, 5, 16, 4.6, 1), YE).add(star(0, -11, 5), RD, F); band(a, NV); }
{ const a = N('ringe', 'Eheringe', 'Wedding rings', 'party'); a.add(S(circ(-6, -4, 10), circ(-6, -4, 7.4)), YE).add(S(circ(6, -4, 10), circ(6, -4, 7.4)), YE).add(P('M-9 -16.4H-3L-1.4 -18.6L-6 -23L-10.6 -18.6Z'), SK).add(heart(6, -18, 5), RD, F).add(heart(14.6, -15, 3.4), RD, F); a.sil = U(a.sil, box(-6, -20, 21, 14), box(-15, -4, 30, 14)); ribbon(a, RD); }
{ const a = N('kleeblatt', 'Glücksklee', 'Lucky clover', 'party'); a.add(line('M0 -4C1 4 4 7 8 10', 1.6), GN); for (const q of [0, 90, 180, 270]) a.add(rot(heart(0, -13, 13.4), q, 0, -5).map((c) => c), GN, { w: .9 }).add(rot(line('M0 -7V-13', .5), q, 0, -5), LG, F); band(a, RD); }
{ const a = N('sekt', 'Prosit', 'Cheers', 'party'); both((m) => a.add(m(rot(P('M3 -20H12L10.6 -7C10.4 -4.4 4.6 -4.4 4.4 -7Z'), 14, 7.5, -6)), W0).add(m(rot(P('M3.7 -14.4H11.3L10.6 -7.4C10.2 -5.2 4.8 -5.2 4.4 -7.4Z'), 14, 7.5, -6)), YE, F).add(m(rot(U(box(6.9, -5.6, 1.2, 9), box(4, 3, 7, 1.4, .7)), 14, 7.5, -6)), DK, { w: .5 })); a.add(star(0, -20.6, 2.6), YE, { w: .6 }).add(star(-15.6, -18, 1.7), YE, { w: .6 }).add(star(15.6, -18, 1.7), YE, { w: .6 }); a.sil = U(a.sil, box(-13, -19, 26, 26)); band(a, NV); }

// Animals
{ const a = N('katze', 'Katze', 'Cat', 'animals'); both((m) => a.add(m(P('M3 -14L13.4 -21.4L13 -6Z')), OR).add(m(P('M7.4 -14.4L11.4 -17.4L11.2 -10.6Z')), LP, F)); a.add(E(0, -4.4, 27, 23), OR).add(E(0, 1, 12, 9), CR, F); eyes(a, 0, 5.6, -5.4, 2); a.add(P('M-1.8 -1.6H1.8L0 .4Z'), PK, F).add(line('M0 .4V1.4M0 1.4C-1 3 -3 2.8 -3.4 1.6M0 1.4C1 3 3 2.8 3.4 1.6', .6), DK, F).add(line('M8 .2L16.6 -1.4M8 2L16.4 3M-8 .2L-16.6 -1.4M-8 2L-16.4 3', .5), DK, { ...F, free: true }).add(line('M0 -14.6V-11M-3.4 -14V-11.4M3.4 -14V-11.4', .9), CR, F); band(a, TE); a.sil = U(a.sil, box(-17, -2, 34, 14)); }
{ const a = N('hund', 'Hund', 'Dog', 'animals'); a.add(E(0, -6, 24, 25), CR).add(E(5.4, -8, 9, 10), BR, F); eyes(a, 0, 5, -7.6, 1.7); a.shine(circ(5, -7.6, 2.4)); a.add(circ(5, -7.6, 1.7), DK, F).shine(circ(4.5, -8.2, .55)); both((m) => a.add(m(P('M8 -17C15 -19 18.4 -12 17 -4C16.4 0 12.4 0 11.4 -4C10.6 -9 9.6 -13 8 -17Z')), BR)); a.add(E(0, -2.4, 5, 3.6), DK, F).shine(E(-1, -3.2, 1.4, .8)).add(P('M-2 2.6H2V5.4C2 7.6 -2 7.6 -2 5.4Z'), PK, F).add(line('M0 -1V2M0 2C-1.6 3.6 -4.4 3 -4.8 1.4M0 2C1.6 3.6 4.4 3 4.8 1.4', .6), DK, F); band(a, BL); }
{ const a = N('baer', 'Bär', 'Bear', 'animals'); both((m) => a.add(m(circ(9.4, -16, 5)), BR).add(m(circ(9.4, -16, 2.6)), CR, F)); a.add(E(0, -5.4, 27, 25), BR).add(E(0, -.6, 13, 10.4), CR, F); for (const f of [-1, 1]) a.add(circ(f * 5.4, -8.4, 1.8), W0, F).add(circ(f * 5.4, -8.2, 1.2), DK, F); a.add(E(0, -3.4, 5, 3.4), DK, F).add(line('M0 -2V.6M0 .6C-1.4 2.4 -3.6 2 -4 .6M0 .6C1.4 2.4 3.6 2 4 .6', .6), DK, F); band(a, RD); }
{ const a = N('fuchs', 'Fuchs', 'Fox', 'animals'); both((m) => a.add(m(P('M2 -12L14.4 -22L15 -5Z')), OR).add(m(P('M8.4 -14.4L12.6 -17.8L12.8 -10.6Z')), DK, F)); a.add(P('M0 -15C9 -15 16 -9 17.4 -1C11 1.4 6 5 0 8.6C-6 5 -11 1.4 -17.4 -1C-16 -9 -9 -15 0 -15Z'), OR); both((m) => a.add(m(P('M16.2 -1.4C10.6 .6 5.6 4 .6 7.4C2 1.6 6 -4 11.4 -5.4C14 -5.6 15.6 -3.6 16.2 -1.4Z')), W0, F)); eyes(a, 0, 5.6, -5.6, 1.6); a.add(E(0, 6.4, 4, 3), DK, F); band(a, GN, 10); }
{ const a = N('eule', 'Eule', 'Owl', 'animals'); a.add(P('M-14 -20C-10 -17 -6 -18 0 -18S10 -17 14 -20C15.4 -12 16 0 13 8H-13C-16 0 -15.4 -12 -14 -20Z'), BR); for (const f of [-1, 1]) a.add(circ(f * 6, -9, 5.6), W0, { w: .7 }).add(circ(f * 5.4, -8.8, 2.9), DK, F).shine(circ(f * 5.4 - .9, -9.8, 1)); a.add(P('M-2 -7H2L0 -2.6Z'), YE, { w: .5 }); for (const [y, l] of [[0, [-5, 0, 5]], [3.6, [-7.5, -2.5, 2.5, 7.5]]] as const) for (const x of l) a.add(line(`M${x - 1.8} ${y}C${x - 1.4} ${y + 2} ${x + 1.4} ${y + 2} ${x + 1.8} ${y}`, .7), CR, F); band(a, PU, 8.4); }
{ const a = N('fisch', 'Fisch', 'Fish', 'animals'); a.add(P('M14 0L25 -10C24 -4 24 4 25 10Z'), BL).add(P('M-6 -12C-2 -18 6 -18 9 -14L6 -9Z'), BL).add(P('M-24 0C-18 -13 4 -17 17 0C4 17 -18 13 -24 0Z'), BL).add(circ(-16.6, -3, 2.3), W0, F).add(circ(-17, -3, 1.2), DK, F).add(line('M-21 3.4C-19.6 4.6 -18 4.6 -17 3.6', .7), W0, F); for (const [x, y] of [[-24, -10], [-26, -14.4]]) a.add(circ(x, y, 1.4), SK, { w: .5 }); a.sil = U(a.sil, box(-26, -14, 14, 12)); field(a, 0, .6, 22, 9.6); }
{ const a = N('schmetterling', 'Schmetterling', 'Butterfly', 'animals'); both((m) => a.add(m(P('M1 -6C4 -20 20 -24 22 -14C23 -6 14 -1 2 0Z')), PU).add(m(P('M2 0C12 0 18 4 15 9C12 13 4 9 1 3Z')), PK).add(m(circ(14.6, -13.4, 3)), YE, F).add(m(circ(8.4, -8, 1.7)), W0, F).add(m(circ(10.4, 5, 1.6)), W0, F).add(m(line('M.6 -9C2 -14 4 -16 6.4 -17.4', .6)), DK, F)); a.add(E(0, -1.4, 3.4, 17), DK, { w: .6 }); band(a, TE, 9.8, 'Pacifico'); a.sil = U(a.sil, box(-7, -16, 14, 10)); }
{ const a = N('dino', 'Dinosaurier', 'Dinosaur', 'animals'); a.add(P('M-9 -12L-11.6 -8L-13.4 -11L-14.8 -5.6L-17.4 -7L-17.4 -1.4L-20 -1.4L-18 3L0 0Z'), OR).add(P('M-24 8C-20 4 -19 -1 -14 -5C-9 -9 -6 -9 -3.6 -13C-2 -20 3 -22 9 -21.4C15.6 -21 18.6 -17.6 18 -13.4C17.6 -10 13 -9 7 -9.4C7.6 -5.6 9.6 -3 9 2C8.8 5 8 7 8 11H-10C-16 11 -20 10.4 -24 8Z'), GN).add(circ(7.4, -16.8, 2), W0, F).add(circ(7.8, -16.8, 1.1), DK, F).add(circ(15.6, -16.6, .6), DK, F).add(line('M9.4 -12.2C12 -11.4 15 -11.6 16.6 -13', .6), W0, F).add(line('M4 -3.4C6.6 -2.6 9 -3 11.6 -4.4', 1.6), GN); for (const [x, y] of [[-9, 0], [-4, -4], [-14, 3.6], [-3, 3]]) a.add(circ(x, y, 1.1), LG, F); band(a, OR, 8.4); }
{ const a = N('biene', 'Biene', 'Bee', 'animals'); a.add(rot(E(-3.4, -14, 9, 14), -22, -3.4, -14), SK).add(rot(E(5.4, -14, 9, 14), 18, 5.4, -14), SK); const b = E(0, -2.4, 32, 19); a.add(b, YE, { w: 1 }); for (const x of [-3.6, 3, 9.6]) a.add(booleanOp('intersect', box(x, -13, 3.4, 22), [offsetContours(b, -.3)]), DK, F); a.add(P('M15.6 -3.4L20 -2.4L15.6 -1.2Z'), DK, F); a.add(circ(-10, -4.4, 1.5), DK, F).shine(circ(-10.4, -4.9, .5)); smile(a, -10, -.8, 2.4); a.add(line('M-10 -10.6C-11 -14 -13 -15.4 -15 -15.6M-7 -11C-7.6 -14.6 -9 -16.4 -10.6 -17', .6), DK, F).add(circ(-15, -15.6, 1), DK, F).add(circ(-10.6, -17, 1), DK, F); band(a, OR); a.sil = U(a.sil, box(-15, -15, 15, 12)); }
{ const a = N('kaefer', 'Marienkäfer', 'Ladybird', 'animals'); a.add(line('M-4 -16C-5 -19 -7 -20.6 -9 -21M4 -16C5 -19 7 -20.6 9 -21', .7), DK, F).add(circ(0, -11.6, 7), DK); for (const f of [-1, 1]) a.add(circ(f * 3, -14, 1.7), W0, F).add(circ(f * 2.8, -14, .8), DK, F); a.add(P('M-17 8C-17 -5 -10 -11 0 -11S17 -5 17 8Z'), RD, { w: 1 }).add(line('M0 -10.6V8', .8), DK, F).add(line('M0 -10.6V8', .3), W0, F); for (const [x, y, r] of [[6, -5, 2.2], [11.6, 1.6, 2.2], [5.4, 3, 1.9]]) for (const f of [-1, 1]) a.add(circ(f * x, y, r), w('#2a2140'), F); band(a, GN, 7.6); a.sil = U(a.sil, box(-9, -20.6, 18, 10)); }

// On the road
{ const a = N('rakete', 'Rakete', 'Rocket', 'travel'); a.add(P('M-4 13C-5 19 -1 20 0 25C1 20 5 19 4 13Z'), OR); both((m) => a.add(m(P('M7 1C13 4 15 9 14 15L6 11Z')), RD)); a.add(P('M0 -25C8 -19 10 -8 7.4 12H-7.4C-10 -8 -8 -19 0 -25Z'), W0, { w: 1.2 }).add(P('M0 -24.4C3.6 -21.6 5.8 -18 6.9 -14H-6.9C-5.8 -18 -3.6 -21.6 0 -24.4Z'), RD, F).add(circ(0, -8.4, 3.8), BL, { w: .8 }).shine(circ(-1.2, -9.6, 1)); a.add(box(-22, -1.4, 44, 11, 3.4), NV); field(a, 0, 4.1, 38, 7.8); for (const [x, y, r] of [[-15, -14, 2.2], [15.4, -17, 1.8], [16, 17, 1.6], [-15, 17, 1.8]]) a.add(star(x, y, r), YE, { w: .6 }); a.sil = U(a.sil, circ(0, 1, 20)); }
{ const a = N('auto', 'Auto', 'Car', 'travel'); a.add(P('M-14 -4C-11 -13 -8 -15 -2 -15H5C10 -15 13 -11 16 -4Z'), RD).add(P('M-10.6 -5C-8.6 -11 -7 -12.4 -2.4 -12.4H-.6V-5Z'), SK, F).add(P('M1.4 -12.4H4.6C8.4 -12.4 10.4 -9.6 12.6 -5H1.4Z'), SK, F).add(P('M-24 -1C-24 -4 -21 -5 -16 -5H18C22 -5 24.4 -2 24.4 2V9H-24Z'), RD); for (const x of [-13.4, 14]) a.add(circ(x, 9.4, 5.2), DK, { w: 1 }).add(circ(x, 9.4, 2.3), GR, F); a.add(box(22.4, -1, 1.8, 3, .8), YE, F).add(box(-23.8, -1, 1.6, 3, .7), YE, F); field(a, 0, 1.4, 39, 6.6); }
{ const a = N('traktor', 'Traktor', 'Tractor', 'travel'); a.add(box(13, -17, 2.4, 11, .6), DK).add(P('M-15 -20H3V-17.6H1L2.6 -5H-13V-17.6H-15Z'), GN).add(P('M-10.6 -17H-1L.2 -6.6H-10.6Z'), SK, F).add(P('M-16 -7H19C21 -7 22 -6 22 -4V9H-16Z'), GN).add(circ(-10, 7, 11.4), DK, { w: 1 }).add(circ(-10, 7, 6), YE, F).add(circ(-10, 7, 2.2), DK, F).add(circ(15, 11.4, 7), DK, { w: 1 }).add(circ(15, 11.4, 3.4), YE, F).add(circ(15, 11.4, 1.2), DK, F); a.add(box(-23, 17, 46, 10.6, 3.4), RD); field(a, 0, 22.3, 39, 7.6); }
{ const a = N('flugzeug', 'Flugzeug', 'Plane', 'travel'); a.add(P('M-20 -14L-13 -14L-9 -5L-18 -4Z'), BL).add(P('M-21 -4C-10 -8 8 -9 18 -6C24 -4 24 1 18 2C8 4 -8 3.4 -16 1C-20 0 -22 -2 -21 -4Z'), W0, { w: 1.1 }).add(P('M2 -1.6H9L-3 11H-8.4Z'), BL).add(P('M14.6 -6C18 -5.4 20.4 -4.2 21.4 -2.6H14Z'), SK, F); for (let x = -11; x < 11; x += 4) a.add(circ(x, -3.6, 1), BL, F); a.add(P('M-24 -10C-26 -14 -21 -17 -19 -14Z').length ? P('M8 -17C6 -20 10 -23 13 -21C15 -24 21 -23 20.6 -19C23 -18.6 23 -15 20 -15H10C8 -15 7 -16 8 -17Z') : [], w('#ffffff'), { w: .7 }); a.sil = U(a.sil, box(-12, -16, 26, 12)); band(a, NV, 8.6); }
{ const a = N('schiff', 'Segelschiff', 'Sailing boat', 'travel'); a.add(box(-.7, -22, 1.4, 25), BR, { w: .5 }).add(P('M2 -20C10 -14 14 -6 15 0H2Z'), RD).add(P('M-2 -17C-8 -12 -11 -5 -12 0H-2Z'), W0).add(P('M0 -23.6L7 -21.8L0 -20Z'), YE, { w: .5 }); a.add(P('M-24 3H24L18.4 16H-17Z'), BR); field(a, 0, 9, 31, 7.6); a.add(P('M-24 15C-21 12.6 -19 12.6 -16 15S-11 17.4 -8 15S-3 12.6 0 15S5 17.4 8 15S13 12.6 16 15S21 17.4 24 15V20H-24Z'), BL); }
{ const a = N('ufo', 'Ufo', 'UFO', 'travel'); a.add(P('M-10 -7C-10 -22 10 -22 10 -7Z'), SK, { w: 1 }).add(E(0, -10, 9, 10), LG, { w: .6 }).add(E(-2, -11, 2.4, 3.4), DK, F).add(E(2, -11, 2.4, 3.4), DK, F); smile(a, 0, -7.6, 1.5, .5); a.add(E(0, 1.6, 50, 19), PU); for (const [x, y] of [[-19, -1], [-13, -4], [13, -4], [19, -1], [-7, -5.8], [0, -6.3], [7, -5.8]]) a.add(circ(x, y, 1.1), YE, F); field(a, 0, 2.6, 34, 8.4); for (const [x, y] of [[-18, -15], [17.6, -17]]) a.add(star(x, y, 2), YE, { w: .6 }); a.sil = U(a.sil, box(-18, -15, 36, 12)); }
{ const a = N('regenbogen', 'Regenbogen', 'Rainbow', 'travel'); [[20, '#e03a4b', 1], [17, '#ffa53a', 0], [14, '#ffd54a', 1], [11, '#3fae5a', 0], [8, '#2f6fd6', 1], [5, '#ffffff', 0]].forEach(([r, c, dark], i) => a.add(booleanOp('intersect', circ(0, 4, r as number), [box(-24, -20, 48, 24)]), (dark ? k : w)(c as string), i ? F : { w: 1 })); both((m) => a.add(m(P('M8 7C5 7 5 2.4 8.4 2.4C9 -1 14 -1.4 15.4 1C18 -.6 21.4 .8 21 3.4C24 3.6 24 7 21 7Z')), W0)); band(a, BL, 6.4); }

// Kitchen and garden
{ const a = N('glas', 'Marmeladenglas', 'Jam jar', 'kitchen'); a.add(P('M-15 -14H15C18 -11 18.6 -9 18.6 -6V16C18.6 19.6 16.6 21 13 21H-13C-16.6 21 -18.6 19.6 -18.6 16V-6C-18.6 -9 -18 -11 -15 -14Z'), RD, { w: 1.2 }).add(box(-16.6, -22, 33.2, 8, 1.6), YE, { w: 1 }).add(line('M-12 -20V-16M-8 -20V-16M-4 -20V-16M0 -20V-16M4 -20V-16M8 -20V-16M12 -20V-16', .5), DK, F).add(box(-15.6, -6.6, 31.2, 18.6, 2), CR, { w: .8 }); field(a, 0, 3.6, 27, 9.6, 'Lobster', false); a.add(U(star(0, -4.2, 1.2, .4, 4), box(-7, -4.4, 5, .4), box(2, -4.4, 5, .4)), RD, F).add(line('M-15.6 15.6C-15 17.6 -14 18.4 -12 18.6', .8), W0, F); }
{ const a = N('kraeuter', 'Kräutertopf', 'Herb pot', 'kitchen'); const leaf = P('M0 0C-5 -3 -5 -9 0 -13C5 -9 5 -3 0 0Z'); for (const [x, y, q] of [[-4, 2, -58], [4, 2, 58], [-2.6, 0, -28], [2.6, 0, 28], [0, -3, 0]]) a.add(mv(rot(leaf, q), x, y), GN).add(mv(rot(line('M0 -1V-9', .5), q), x, y), LG, F); a.add(P('M-15 5H15L11.6 21.6H-11.6Z'), OR).add(box(-18, .6, 36, 6, 1.2), OR); a.add(box(-20, 8, 40, 9.6, 2), CR, { w: .9 }); field(a, 0, 12.8, 35, 7, 'Fredoka', false); }
{ const a = N('erdbeere', 'Erdbeere', 'Strawberry', 'kitchen'); a.add(P('M0 23C-10 17 -20 4 -18 -6C-16.4 -14 -6 -14 0 -11C6 -14 16.4 -14 18 -6C20 4 10 17 0 23Z'), RD).add(P('M0 -18L2 -13C6 -16.6 10 -16 13 -13.6C9.6 -12.6 8 -11 7.6 -7.6C4.6 -9 2 -8.6 0 -5.6C-2 -8.6 -4.6 -9 -7.6 -7.6C-8 -11 -9.6 -12.6 -13 -13.6C-10 -16 -6 -16.6 -2 -13Z'), GN).add(line('M0 -15V-21', 1.4), GN); for (const [x, y] of [[-12, -6], [12, -6], [-6, 11], [6, 11], [0, 16], [0, 10.6]]) a.add(E(x, y, 1.1, 1.9), YE, F); field(a, 0, 1.4, 28.5, 9.6, 'Pacifico'); }
{ const a = N('kochmuetze', 'Kochmütze', "Chef's hat", 'kitchen'); a.add(P('M-13 6V-3C-21 -4 -21 -16 -11.6 -16C-9 -23.6 9 -23.6 11.6 -16C21 -16 21 -4 13 -3V6Z'), W0, { w: 1.3 }).add(line('M-6 -2V-8M0 -1.4V-9M6 -2V-8', .7), DK, F); band(a, RD, 5, 'Lobster'); }
{ const a = N('apfel', 'Apfel', 'Apple', 'kitchen'); a.add(line('M0 -13C0 -17 1 -20 3 -22', 1.6), BR).add(P('M2 -16C5 -22 11 -23 15 -20C12 -15 7 -13.6 2 -16Z'), GN).add(P('M0 -12C6 -17 20 -15 20 -1C20 11 11 21 5 21C2.6 21 2 20 0 20S-2.6 21 -5 21C-11 21 -20 11 -20 -1C-20 -15 -6 -17 0 -12Z'), RD).add(line('M-15.4 -4C-15 -8 -13 -10 -10.4 -10.8', 1.2), W0, F); field(a, 0, 3.4, 32, 11.4, 'Pacifico'); }
{ const a = N('pilz', 'Glückspilz', 'Toadstool', 'kitchen'); a.add(P('M-7 0C-6 6 -7.6 10 -9 14H9C7.6 10 6 6 7 0Z'), CR).add(P('M-21 1C-21 -13 -10 -21 0 -21S21 -13 21 1C14 3.6 -14 3.6 -21 1Z'), RD, { w: 1 }); for (const [x, y, r] of [[-12, -5, 3], [0, -13, 3.4], [12, -5.4, 2.8], [1, -3, 2.4], [-7.4, -14.6, 1.6], [9.6, -13, 1.7]]) a.add(circ(x, y, r), W0, F); band(a, GN, 7.6); }
{ const a = N('blume', 'Blume', 'Flower', 'kitchen'); a.add(petals(0, 0, 8, 7.6, 14.4), PK, { w: 1.2 }).add(circ(0, 0, 14.4), YE, { w: .9 }).add(S(circ(0, 0, 13.4), circ(0, 0, 13)), DK, F); field(a, 0, 0, 23.5, 11, 'Pacifico', false); }
{ const a = N('kaktus', 'Kaktus', 'Cactus', 'kitchen'); both((m, f) => a.add(m(line(f > 0 ? 'M4 -4H11V-11' : 'M4 -1H11.6V-7', 5)), GN)); a.add(box(-5.4, -21, 10.8, 25, 5.4), GN).add(line('M-2 -16V-12M2 -13V-9M-2 -8V-4M2 -5V-1M11 -10V-8M-11.6 -6V-4', .7), LG, F).add(petals(0, -21.4, 5, 1.5, 1.7), PK, { w: .5 }); a.add(P('M-13 5H13L10.6 21H-10.6Z'), OR).add(box(-20, 3, 40, 10.4, 2), OR); field(a, 0, 8.2, 35, 7.4); }

// School and hobbies
{ const a = N('buch', 'Buch', 'Book', 'hobby'); a.add(box(-20, -17, 41, 35, 2.6), w('#ffffff')).add(line('M-16 14.6H20.4M-16 16.2H20.4', .4), DK, F).add(P('M-18 -18H19A1.6 1.6 0 0 1 20.6 -16.4V13H-18C-20 13 -21 14 -21 15.6V-15A3 3 0 0 1 -18 -18Z'), BL).add(line('M-15.4 -17.6V12.6', .7), W0, F).add(P('M11 -17.6H16V-6L13.5 -8.6L11 -6Z'), YE, F); a.add(box(-12.4, -4.6, 30.4, 12, 1.4), W0, F); field(a, 2.8, 1.4, 27.5, 9, 'Fredoka', false); }
{ const a = N('fussball', 'Fußball', 'Football', 'hobby'); a.add(circ(0, -6, 15), W0, { w: 1.2 }); const pent = (x: number, y: number, r: number, q: number) => mv(rot(shapeContours({ kind: 'polygon', sides: 5, r }), q), x, y), c = circ(0, -6, 14.6); a.add(pent(0, -6, 5, 0), DK, F); for (let i = 0; i < 5; i++) { const t = (i * 72 - 90) * Math.PI / 180, x = Math.cos(t), y = Math.sin(t); a.add(line(`M${5 * x} ${-6 + 5 * y}L${10 * x} ${-6 + 10 * y}`, .8), DK, F).add(booleanOp('intersect', pent(14 * x, -6 + 14 * y, 5, i * 72 + 36), [c]), DK, F); const u = t + Math.PI / 5; a.add(line(`M${10.2 * Math.cos(t + .33)} ${-6 + 10.2 * Math.sin(t + .33)}L${9.4 * Math.cos(u)} ${-6 + 9.4 * Math.sin(u)}L${10.2 * Math.cos(t + .926)} ${-6 + 10.2 * Math.sin(t + .926)}`, .7), DK, F); } band(a, GN, 8.6, 'Bebas Neue'); }
{ const a = N('gitarre', 'Gitarre', 'Guitar', 'hobby'); const g = (r: R) => mv(rot(r, 34), -3, 0); a.add(g(box(-1.4, -23, 2.8, 20)), BR).add(g(P('M-2.6 -29H2.6L2 -22.6H-2Z')), DK).add(g(P('M0 -9C4.6 -10.4 7.4 -7 6.4 -3.6C5.8 -1.4 6.6 -.2 8.4 2.2C11.6 6.8 8 13 0 13S-11.6 6.8 -8.4 2.2C-6.6 -.2 -5.8 -1.4 -6.4 -3.6C-7.4 -7 -4.6 -10.4 0 -9Z')), OR, { w: 1 }).add(g(circ(0, -.6, 2.8)), W0, F).add(g(circ(0, -.6, 2)), DK, F).add(g(box(-3, 6, 6, 1.3, .4)), W0, F); a.add(notes(-16, -11, .85), RD, { w: .8 }).add(note(15, -2, .8), BL, { w: .8 }); a.sil = U(a.sil, box(-17, -9, 20, 14), box(6, -6, 10, 14)); band(a, RD, 9.4, 'Lobster'); }
{ const a = N('kamera', 'Kamera', 'Camera', 'hobby'); a.add(P('M-8 -13L-5.4 -18H5.4L8 -13Z'), DK).add(box(-21, -14, 42, 26, 3.4), DK).add(box(-20.6, -9, 41.2, 3, .1), RD, F).add(circ(0, -4, 8.6), W0, { w: .8 }).add(circ(0, -4, 6.6), BL, F).shine(circ(-2, -6, 1.7)).add(box(12.6, -12.4, 5, 2.4, .7), YE, F); a.add(box(-22.4, 6.4, 44.8, 11.6, 3), W0, { w: 1.1 }); field(a, 0, 12.2, 38, 8, 'Fredoka', false); }
{ const a = N('palette', 'Malpalette', 'Paint palette', 'hobby'); a.add(P('M-4 -18C12 -19 24 -11 24 0C24 6 19 7 14 6.4C9 6 7 8 9 11C11 15 6 18 -2 18C-15 18 -24 10 -24 0C-24 -10 -15 -17.4 -4 -18Z'), w('#e9c08f'), { w: 1.2 }); [[-14.6, -8, '#e03a4b'], [-6.4, -13, '#2f6fd6'], [3.4, -13.4, '#2f8f4b'], [12.4, -10, '#7a4fd0'], [18, -3.4, '#ee7a1b']].forEach(([x, y, c]) => a.add(circ(x as number, y as number, 2.7), k(c as string), F)); a.add(circ(1.6, 13, 2.2), W0, { w: .7 }); a.sil = U(a.sil, box(4, 4, 14, 8, 4)); field(a, -2.6, 1.6, 31, 11, 'Pacifico', false); }
{ const a = N('werkzeug', 'Werkstatt', 'Workshop', 'hobby'); a.add(mv(rot(U(box(-1.7, -10, 3.4, 26, 1.4), S(circ(0, -13, 5.6), box(-1.9, -20, 3.8, 7.4))), 45), 0, -2), GR).add(mv(rot(U(box(-1.5, -9, 3, 25, .8)), -45), 0, -2), BR).add(mv(rot(P('M-7 -15H5C7.6 -15 8 -12.6 8 -11H5V-9H-7Z'), -45), 0, -2), DK); band(a, OR, 6.4, 'Bebas Neue'); a.sil = U(a.sil, box(-7, -12, 14, 18)); }
{ const a = N('paw', 'Pfote', 'Paw print', 'animals'); a.add(P('M0 -6C8 -6 19 4 19 12C19 20 11 19.6 6 18.4C2 17.4 -2 17.4 -6 18.4C-11 19.6 -19 20 -19 12C-19 4 -8 -6 0 -6Z'), BR); both((m) => a.add(m(rot(E(6, -14, 8, 11.4), 8, 6, -14)), BR).add(m(rot(E(15.6, -7, 7.4, 10.4), 26, 15.6, -7)), BR)); field(a, 0, 9.4, 28, 8.4); }

// Names on two lines would touch what is drawn below them.
for (const [id, h] of [['kugel', 13.4], ['schlagzeug', 8.2]] as const) { const { slot } = arts.find((x) => x.id === id)!; slot.h = h; }

const area = (c: Contour) => Math.abs(polyArea(flatten(c, .02)));
const out = arts.map((a) => {
  // Grow and shrink again: thin paper likes a calm line without narrow notches.
  const cut = [offsetContours(offsetContours(a.sil, 4.5, 'round', true), a.margin - 4.5, 'round', true).reduce((p, q) => (area(p) > area(q) ? p : q)), ...a.hole], b = boxOfContours(cut)!, m = translate(-b.x, -b.y);
  const r = (n: number) => Math.round(n * 100) / 100, s = a.slot;
  return { id: a.id, name: { de: a.de, en: a.en }, group: a.group, w: r(b.w), h: r(b.h), ink: num(contoursToPath(T(booleanOp('union', a.ink, []), m))), art: `<g transform="translate(${r(-b.x)} ${r(-b.y)})" fill-rule="evenodd" stroke-linejoin="round" paint-order="stroke">${a.colour.join('')}</g>`, cut: num(contoursToPath(T(cut, m))), slot: { ...s, x: r(s.x - b.x), y: r(s.y - b.y), w: r(s.w), h: r(s.h) } };
});
writeFileSync(new URL('../assets/templates.json', import.meta.url), `[\n${out.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`);
console.log(out.map((x) => `${x.id} ${x.w}x${x.h} ${Math.round(x.ink.length / 1024)}K`).join('\n'));
if (process.argv[2]) {
  // Every motif in both versions, with names of different length
  const cell = 58, cols = 12, names = ['Paul', 'Maximilian', 'Jo', 'Oma Jutta', 'Karen'];
  const g = out.flatMap((t, i) => [0, 1].map((c) => { const f = fitName(names[(i + c) % names.length], t.slot, fonts.layout)!, n = i * 2 + c; return `<g transform="translate(${(n % cols) * cell + 3} ${Math.floor(n / cols) * cell + 3})"><path d="${t.cut}" fill="#fff" fill-rule="evenodd" stroke="#d6006d" stroke-width=".3"/>${c ? t.art : `<path d="${t.ink}" fill-rule="evenodd"/>`}<path transform="matrix(${f.matrix.join(' ')})" d="${contoursToPath(f.contours)}" fill="${t.slot.white ? '#fff' : '#111'}" fill-rule="evenodd"/></g>`; })).join('');
  writeFileSync(process.argv[2], new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cols * cell} ${Math.ceil(out.length * 2 / cols) * cell}"><rect width="100%" height="100%" fill="#dde4e1"/>${g}</svg>`, { fitTo: { mode: 'width', value: 2400 } }).render().asPng());
}
process.exit(0);
