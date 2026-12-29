import { readFileSync } from 'node:fs';
import { boxOfContours, fitContour, parsePath, transformContours } from '../core/geometry';
import type { Contour, Matrix, Pt } from '../core/types';

/** All sizes are parts of the em, y points down like everywhere else. */
export interface PenGlyph { adv: number; contours: Contour[] }
export type PenFont = (char: string) => PenGlyph;

const entity = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d))).replace(/&(quot|apos|lt|gt|amp);/g, (_, n: string) => ({ quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' })[n]!);
/** Accents that the fonts lack, drawn above (or below) the letter: x from its middle, y from its edge */
const MARKS: Record<string, [string, 'over' | 'under']> = {
  '\u0300': ['M-.06 -.13L.04 -.05', 'over'], '\u0301': ['M.06 -.13L-.04 -.05', 'over'], '\u0302': ['M-.07 -.05L0 -.12L.07 -.05', 'over'], '\u0303': ['M-.09 -.06C-.04 -.14 .04 -.02 .09 -.1', 'over'],
  '\u0304': ['M-.08 -.08H.08', 'over'], '\u0306': ['M-.08 -.12C-.05 -.04 .05 -.04 .08 -.12', 'over'], '\u0307': ['M-.004 -.09L.004 -.07', 'over'], '\u0308': ['M-.07 -.09L-.065 -.07M.065 -.09L.07 -.07', 'over'],
  '\u030a': ['M0 -.05C-.06 -.05 -.06 -.13 0 -.13C.06 -.13 .06 -.05 0 -.05', 'over'], '\u030b': ['M-.02 -.13L-.07 -.05M.08 -.13L.03 -.05', 'over'], '\u030c': ['M-.07 -.12L0 -.05L.07 -.12', 'over'],
  '\u0323': ['M-.004 .06L.004 .08', 'under'], '\u0326': ['M.02 .05L-.03 .13', 'under'], '\u0327': ['M.01 0L-.01 .04C.05 .04 .05 .12 -.03 .11', 'under'], '\u0328': ['M.06 0C0 .05 .02 .12 .09 .09', 'under'],
};
const SAME: Record<string, string> = { '\u00a0': ' ', '\u202f': ' ', '\u2009': ' ', '\t': ' ', '\u2010': '-', '\u2011': '-', '\u2212': '–', '—': '–', '′': "'", '″': '"', '\u2022': '·' };
const STROKED: Record<string, [string, string]> = { ł: ['l', 'M-.09 .06L.09 -.06'], Ł: ['L', 'M-.2 .08L0 -.08'], đ: ['d', 'M0 -.16H.16'], ħ: ['h', 'M-.16 -.16H0'] };
/** The files hold short straight pieces, which show as corners in large writing. */
const smooth = (c: Contour): Contour => {
  if (c.nodes.some((n) => n.hi || n.ho)) return { ...c, closed: false };
  const p = c.nodes.map((n): Pt => [n.x * 40, n.y * 40]);
  return transformContours([fitContour(c.closed ? [...p, p[0]] : p, false, SMOOTH, 62)], [1 / 40, 0, 0, 1 / 40, 0, 0])[0];
};
/** Some fonts set their dots as a speck that shows neither on the screen nor on paper. */
const visible = (c: Contour): Contour => {
  const b = boxOfContours([c]), long = b ? Math.hypot(b.w, b.h) : 0;
  if (!b || long >= DOT) return c;
  const x = b.x + b.w / 2, y = b.y + b.h / 2, k = long ? DOT / long : 0;
  return k ? transformContours([c], [k, 0, 0, k, x - k * x, y - k * y])[0] : { closed: false, nodes: [{ x: x - DOT / 2, y }, { x: x + DOT / 2, y }] };
};
const DOT = 0.05;
const SMOOTH = 0.12;
const EMPTY: PenGlyph = { adv: 0.3, contours: [] };

/** Reads an SVG font whose letters are single strokes. Characters it lacks are put together from those it has. */
export function readPenFont(file: string): PenFont {
  const svg = readFileSync(file, 'utf8'), em = Number(/units-per-em="([\d.]+)"/.exec(svg)?.[1] ?? 1000), raw = new Map<string, { adv: number; d: string }>(), done = new Map<string, PenGlyph>();
  for (const [tag] of svg.matchAll(/<glyph\s[^>]*>/g)) {
    const at = (n: string) => new RegExp(`\\s${n}="([^"]*)"`).exec(tag)?.[1], char = at('unicode');
    if (char) raw.set(entity(char), { adv: Number(at('horiz-adv-x') ?? 0), d: at('d') ?? '' });
  }
  const put = (g: PenGlyph, m: Matrix) => transformContours(g.contours, m), box = (g: PenGlyph) => boxOfContours(g.contours) ?? { x: 0, y: 0, w: g.adv, h: 0 };
  const glyph = (c: string): PenGlyph => {
    let g = done.get(c);
    if (!g) { g = make(c); done.set(c, g); }
    return g;
  };
  const make = (c: string): PenGlyph => {
    const own = raw.get(c), k = 1 / em;
    if (own) return { adv: own.adv * k, contours: own.d ? transformContours(parsePath(own.d), [k, 0, 0, -k, 0, 0]).map(smooth).map(visible) : [] };
    if (SAME[c]) return glyph(SAME[c]);
    const comma = () => { const g = glyph(','), b = box(g); return { g, b, up: box(glyph('H')).y - b.y }; };
    switch (c) {
      case '…': { const g = glyph('.'); return { adv: g.adv * 3, contours: [0, 1, 2].flatMap((i) => put(g, [1, 0, 0, 1, i * g.adv, 0])) }; }
      case '‚': return glyph(',');
      case '’': { const { g, up } = comma(); return { adv: g.adv, contours: put(g, [1, 0, 0, 1, 0, up]) }; }
      case '‘': { const { g, b, up } = comma(); return { adv: g.adv, contours: put(g, [-1, 0, 0, -1, 2 * b.x + b.w, 2 * b.y + b.h + up]) }; }
      case '„': case '”': { const g = glyph(c === '„' ? ',' : '’'), gap = box(g).w + 0.05; return { adv: g.adv + gap, contours: [...g.contours, ...put(g, [1, 0, 0, 1, gap, 0])] }; }
      case '“': { const g = glyph('‘'), gap = box(g).w + 0.05; return { adv: g.adv + gap, contours: [...g.contours, ...put(g, [1, 0, 0, 1, gap, 0])] }; }
      case '§': { const g = glyph('s'), b = box(g), up = b.h * 0.55; return { adv: g.adv, contours: [...put(g, [1, 0, 0, 1, 0, -up + b.h * 0.1]), ...put(g, [1, 0, 0, 1, 0, up * 0.4 - b.h * 0.1])] }; }
      // Turkish i: the dot is the highest stroke
      case 'ı': { const g = glyph('i'), top = (i: number) => boxOfContours([g.contours[i]])!.y, dot = g.contours.map((_, i) => i).sort((a, b) => top(a) - top(b))[0]; return g.contours.length > 1 ? { adv: g.adv, contours: g.contours.filter((_, i) => i !== dot) } : g; }
    }
    if (STROKED[c]) { const [base, d] = STROKED[c], g = glyph(base), b = box(g); return { adv: g.adv, contours: [...g.contours, ...transformContours(parsePath(d), [1, 0, 0, 1, b.x + b.w / 2, b.y + b.h / 2])] }; }
    const [letter, ...marks] = c.normalize('NFD');
    if (marks.length && raw.has(letter)) {
      const g = glyph(letter === 'i' ? 'ı' : letter), b = box(g), out = [...g.contours];
      for (const m of marks) if (MARKS[m]) { const [d, side] = MARKS[m]; out.push(...transformContours(parsePath(d), [1, 0, 0, 1, b.x + b.w / 2, side === 'over' ? b.y : b.y + b.h])); }
      return { adv: g.adv, contours: out };
    }
    // An empty box shows that something is missing; combining marks and the like just disappear.
    return /[\p{M}\p{C}\p{Z}\ufe0f]/u.test(c) ? { ...EMPTY, adv: /\p{Z}/u.test(c) ? EMPTY.adv : 0 } : { adv: 0.6, contours: [{ closed: false, nodes: [[0.08, 0], [0.08, -0.6], [0.5, -0.6], [0.5, 0], [0.08, 0]].map(([x, y]) => ({ x, y })) }] };
  };
  return glyph;
}
