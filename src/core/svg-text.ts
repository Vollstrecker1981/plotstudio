import type { Element } from '@xmldom/xmldom';
import type { Contour, Matrix, TextParams } from './types';
import { matrixScale, mul, transformContours, translate } from './geometry';

/** What the import needs to know about the fonts of this computer */
export interface TextShaper {
  /** The best font there is for a CSS list of families. `exact`: it is one of those asked for */
  match(families: string[], bold: boolean, italic: boolean): { name: string; exact: boolean };
  advance(t: TextParams): number;
  layout(t: TextParams): Contour[];
}
export interface TextStyle { fill?: string; stroke?: string; display?: string; visibility?: string; family?: string; size: number; bold: boolean; italic: boolean; anchor: string; spacing: string; baseline: string }
export interface TextPiece { text: TextParams; matrix: Matrix; contours: Contour[]; style: TextStyle; exact: boolean }

interface Run { text: string; style: TextStyle; dx: number; dy: number }
/** Text that is aligned as one. Without a position of its own it goes on where the one before ended. */
interface Chunk { x: number | null; y: number | null; runs: Run[] }
const MAX_CHARS = 5000;
/** Joining the letters of a whole page would take minutes. */
const MAX_WELD = 200;

/** Length in user units; em and ex refer to the font, as text often uses them for its lines. */
const length = (value: string, ref: number, size: number) => {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(value), unit: Record<string, number> = { '': 1, px: 1, mm: 96 / 25.4, cm: 960 / 25.4, in: 96, pt: 96 / 72, pc: 16, em: size, rem: 16, ex: size / 2, '%': ref / 100 };
  const v = m ? Number(m[1]) * (unit[m[2].toLowerCase()] ?? NaN) : NaN;
  return Number.isFinite(v) ? v : 0;
};
export function fontSize(value: string, parent: number): number {
  const named: Record<string, number> = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, smaller: parent / 1.2, larger: parent * 1.2 };
  return named[value] ?? (length(value, parent, parent) || parent);
}
const list = (value: string, ref: number, size: number) => value.split(/[\s,]+/).filter(Boolean).map((v) => length(v, ref, size));
const families = (css: string) => css.split(',').map((f) => f.trim().replace(/^(['"])(.*)\1$/, '$2').trim()).filter(Boolean);

/** Reads a <text> with its lines and turns every stretch of one style into a text that can still be edited. */
export function readText(root: Element, matrix: Matrix, vw: number, vh: number, styleOf: (el: Element, parent: TextStyle) => TextStyle, first: TextStyle, shaper: TextShaper): { pieces: TextPiece[]; skipped: boolean } {
  const chunks: Chunk[] = [{ x: 0, y: 0, runs: [] }];
  let space = true, chars = 0, skipped = false;
  const walk = (el: Element, style: TextStyle, depth: number, keep: boolean) => {
    if (style.display === 'none' || depth > 50) return;
    const at = (name: string, ref: number) => list(el.getAttribute(name) ?? '', ref, style.size), xs = at('x', vw), ys = at('y', vh);
    let dx = at('dx', vw)[0] ?? 0, dy = at('dy', vh)[0] ?? 0, letter = 0;
    const pre = el.getAttribute('xml:space') === 'preserve' || (keep && el.getAttribute('xml:space') !== 'default');
    const begin = (i: number) => {
      // Some programs place every letter on its own.
      if (xs[i] === undefined && ys[i] === undefined) return;
      const last = chunks[chunks.length - 1];
      if (last.runs.length) { chunks.push({ x: null, y: null, runs: [] }); space = true; }
      const c = chunks[chunks.length - 1];
      if (xs[i] !== undefined) c.x = xs[i];
      if (ys[i] !== undefined) c.y = ys[i];
    };
    begin(0);
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 1) {
        const child = node as Element;
        if (child.localName === 'tspan' || child.localName === 'a') walk(child, styleOf(child, style), depth + 1, pre);
        else if (child.localName === 'textPath') skipped = true;
        continue;
      }
      if (node.nodeType !== 3 && node.nodeType !== 4) continue;
      for (const raw of (node.nodeValue ?? '').replace(/[\r\n\t]/g, ' ')) {
        if (raw === ' ' && space && !pre) continue;
        if (++chars > MAX_CHARS) { skipped = true; return; }
        space = raw === ' ';
        if (letter) begin(letter);
        letter++;
        if (style.visibility === 'hidden' || style.visibility === 'collapse') continue;
        const { runs } = chunks[chunks.length - 1], run = runs[runs.length - 1];
        if (run && run.style === style && !dx && !dy) run.text += raw;
        else runs.push({ text: raw, style, dx, dy });
        dx = dy = 0;
      }
    }
  };
  walk(root, first, 0, false);

  const pieces: TextPiece[] = [], k = matrixScale(matrix);
  if (!(k > 0) || !Number.isFinite(k)) return { pieces, skipped };
  let x = 0, y = 0;
  for (const c of chunks) {
    if (c.x !== null) x = c.x;
    if (c.y !== null) y = c.y;
    const end = c.runs[c.runs.length - 1];
    if (end) end.text = end.text.trimEnd();
    const set = c.runs.filter((r) => r.text || r.dx || r.dy).map((r) => {
      const font = shaper.match(families(r.style.family ?? ''), r.style.bold, r.style.italic);
      // The size is in mm on the sheet, so that the field in the window shows the true one.
      const text: TextParams = { text: r.text, font: font.name, size: r.style.size * k, letterSpacing: r.style.spacing === 'normal' ? 0 : length(r.style.spacing, 0, r.style.size) * k, lineHeight: 1.2, align: 'left', weld: r.text.length <= MAX_WELD, bend: 0 };
      return { ...r, text, exact: font.exact, width: r.text ? shaper.advance(text) / k : 0 };
    });
    const total = set.reduce((s, r) => s + r.dx + r.width, 0), anchor = set[0]?.style.anchor, part = anchor === 'middle' ? 0.5 : anchor === 'end' ? 1 : 0;
    x -= total * part;
    for (const r of set) {
      x += r.dx; y += r.dy;
      const { size, baseline } = r.style, down = /^(middle|central)$/.test(baseline) ? size * 0.33 : /^(hanging|text-before-edge|text-top)$/.test(baseline) ? size * 0.78 : 0;
      if (r.text.text.trim()) {
        // A line of its own keeps its alignment when somebody changes the words.
        const align = set.length > 1 || !part ? 'left' : part === 1 ? 'right' : 'center', text: TextParams = { ...r.text, align };
        const m = mul(mul(matrix, translate(x + (align === 'left' ? 0 : r.width * part), y + down)), [1 / k, 0, 0, 1 / k, 0, 0]);
        const contours = transformContours(shaper.layout(text), m);
        if (contours.length) pieces.push({ text, matrix: m, contours, style: r.style, exact: r.exact });
      }
      x += r.width;
    }
  }
  return { pieces, skipped };
}
