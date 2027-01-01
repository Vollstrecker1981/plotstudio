import { DOMParser, type Element, type Node } from '@xmldom/xmldom';
import type { Contour, Matrix, TextParams } from './types';
import { IDENTITY, boxOfContours, closeContour, mul, parsePath, rotateAbout, transformContours, translate } from './geometry';
import { shapeContours } from './shapes';
import { fontSize, readText, type TextShaper, type TextStyle } from './svg-text';
import { problem } from './i18n/message';

export interface ImportedItem {
  contours: Contour[]; color: string; name: string;
  /** Not to be cut: "print" is shown and printed, "off" is only kept on a hidden layer. Missing = cut */
  action?: 'print' | 'off';
  /** Still a text that can be edited; `contours` are its outlines moved by `matrix` */
  words?: { params: TextParams; matrix: Matrix };
  /** Embroidery: the number of the thread, which names its layer */
  thread?: number;
}
export interface ImportResult { items: ImportedItem[]; width: number; height: number; warnings: string[] }

const PX = 25.4 / 96;
const UNIT_PX: Record<string, number> = { '': 1, px: 1, mm: 96 / 25.4, cm: 960 / 25.4, in: 96, pt: 96 / 72, pc: 16, q: 24 / 25.4, em: 16, ex: 8 };
const NAMED: Record<string, string> = {
  black: '000000', white: 'ffffff', red: 'ff0000', lime: '00ff00', green: '008000', blue: '0000ff', yellow: 'ffff00',
  cyan: '00ffff', aqua: '00ffff', magenta: 'ff00ff', fuchsia: 'ff00ff', gray: '808080', grey: '808080', silver: 'c0c0c0',
  maroon: '800000', olive: '808000', navy: '000080', purple: '800080', teal: '008080', orange: 'ffa500', pink: 'ffc0cb',
  brown: 'a52a2a', gold: 'ffd700', indigo: '4b0082', violet: 'ee82ee', crimson: 'dc143c', coral: 'ff7f50',
  salmon: 'fa8072', turquoise: '40e0d0', beige: 'f5f5dc', ivory: 'fffff0', khaki: 'f0e68c', lavender: 'e6e6fa',
  darkred: '8b0000', darkgreen: '006400', darkblue: '00008b', darkgray: 'a9a9a9', lightgray: 'd3d3d3', lightblue: 'add8e6',
};

const MAX_ITEMS = 20000, MAX_USE_DEPTH = 20, MAX_DEPTH = 400, MAX_VISITS = 200000, MAX_NODES = 2_000_000, MAX_RULES = 5000;
const SKIP = new Set(['defs', 'clipPath', 'mask', 'pattern', 'marker', 'symbol', 'style', 'metadata', 'title', 'desc', 'script']);
const SVG_NS = 'http://www.w3.org/2000/svg';

const PROPS = ['fill', 'stroke', 'visibility', 'display', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'letter-spacing', 'dominant-baseline'] as const;
type Style = Partial<Record<(typeof PROPS)[number], string>>;
interface Rule { tag: string; ids: string[]; classes: string[]; spec: number; order: number; style: Style }
interface Ctx { matrix: Matrix; style: Style; vw: number; vh: number; depth: number; uses: Set<Element>; label: string }

const attr = (el: Element, name: string) => el.getAttribute(name) ?? '';
const elementChildren = (el: Element) => Array.from(el.childNodes).filter((n: Node): n is Element => n.nodeType === 1);

/** Length in user units (CSS px); percentages refer to `ref`. */
function len(value: string, ref: number, fallback = 0): number {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(value);
  if (!m) return fallback;
  const unit = m[2].toLowerCase();
  const v = unit === '%' ? (Number(m[1]) * ref) / 100 : Number(m[1]) * (UNIT_PX[unit] ?? NaN);
  return Number.isFinite(v) ? v : fallback;
}

function parseColor(value: string): string {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})\b/.exec(v)?.[1];
  if (hex) {
    if (hex.length === 3 || hex.length === 4) return '#' + [...hex.slice(0, 3)].map((c) => c + c).join('');
    if (hex.length >= 6) return '#' + hex.slice(0, 6);
  }
  const rgb = /^rgba?\(([^)]*)\)/.exec(v);
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map((p) => {
      const n = parseFloat(p) * (p.endsWith('%') ? 2.55 : 1);
      return Math.round(Math.max(0, Math.min(255, n || 0))).toString(16).padStart(2, '0');
    });
    if (parts.length === 3) return '#' + parts.join('');
  }
  return '#' + (Object.hasOwn(NAMED, v) ? NAMED[v] : '000000');
}

function declarations(text: string): Style {
  const out: Style = {};
  for (const part of text.split(';')) {
    const i = part.indexOf(':');
    const key = part.slice(0, i).trim().toLowerCase() as (typeof PROPS)[number], value = part.slice(i + 1).replace(/!\s*important/i, '').trim();
    if (i > 0 && PROPS.includes(key)) out[key] = value;
    // "italic bold 12px/1.5 Arial, sans-serif"
    const short = i > 0 && String(key) === 'font' ? /^([a-z0-9\s-]*?)\s*((?:\d+\.?\d*|\.\d+)(?:px|pt|em|mm|cm|in|pc|rem|%))(?:\/\S+)?\s+(\S.*)$/i.exec(value) : null;
    if (short) Object.assign(out, { 'font-size': short[2], 'font-family': short[3], 'font-weight': /\b(bold|[6-9]00)\b/i.exec(short[1])?.[1] ?? 'normal', 'font-style': /\b(italic|oblique)\b/i.exec(short[1])?.[1] ?? 'normal' });
  }
  return out;
}

function parseCss(css: string): Rule[] {
  const rules: Rule[] = [];
  const clean = css.replace(/\/\*[\s\S]*?(\*\/|$)/g, '').replace(/<!--|-->/g, '').replace(/@[^;{}]*;/g, '');
  // split instead of a global regex: no quadratic backtracking on brace-less garbage
  for (const block of clean.split('}')) {
    const open = block.lastIndexOf('{');
    if (open < 0) continue;
    const style = declarations(block.slice(open + 1));
    for (const sel of block.slice(0, open).split(',')) {
      const m = /^(\*|[a-zA-Z][\w-]*)?((?:[.#][\w-]+)*)$/.exec(sel.trim());
      if (!m || !(m[1] || m[2]) || rules.length >= MAX_RULES) continue;
      const parts = m[2].match(/[.#][\w-]+/g) ?? [];
      const ids = parts.filter((p) => p[0] === '#').map((p) => p.slice(1));
      const classes = parts.filter((p) => p[0] === '.').map((p) => p.slice(1));
      const tag = m[1] && m[1] !== '*' ? m[1] : '';
      rules.push({ tag, ids, classes, spec: ids.length * 10000 + classes.length * 100 + (tag ? 1 : 0), order: rules.length, style });
    }
  }
  return rules.sort((a, b) => a.spec - b.spec || a.order - b.order);
}

function parseTransform(value: string): Matrix {
  let m: Matrix = IDENTITY;
  for (const [, fn, args] of value.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const a = (args.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);
    if (!a.length || !a.every(Number.isFinite)) continue;
    let t: Matrix | null = null;
    if (fn === 'matrix' && a.length === 6) t = a as Matrix;
    else if (fn === 'translate') t = translate(a[0], a[1] ?? 0);
    else if (fn === 'scale') t = [a[0], 0, 0, a[1] ?? a[0], 0, 0];
    else if (fn === 'rotate') t = rotateAbout(a[0], a[1] ?? 0, a[2] ?? 0);
    else if (fn === 'skewX') t = [1, 0, Math.tan((a[0] * Math.PI) / 180), 1, 0, 0];
    else if (fn === 'skewY') t = [1, Math.tan((a[0] * Math.PI) / 180), 0, 1, 0, 0];
    if (t) m = mul(m, t);
  }
  return m;
}

const parseViewBox = (el: Element): [number, number, number, number] | null => {
  const v = attr(el, 'viewBox').split(/[\s,]+/).filter(Boolean).map(Number);
  return v.length === 4 && v.every(Number.isFinite) && v[2] > 0 && v[3] > 0 ? (v as [number, number, number, number]) : null;
};

/** Maps the viewBox into a w x h viewport according to preserveAspectRatio. */
function viewBoxMatrix(vb: [number, number, number, number], w: number, h: number, par: string): Matrix {
  let sx = w / vb[2], sy = h / vb[3];
  if (!/\bnone\b/.test(par)) sx = sy = /\bslice\b/.test(par) ? Math.max(sx, sy) : Math.min(sx, sy);
  const align = (axis: 'x' | 'Y', free: number) => {
    const key = new RegExp(`${axis}(Min|Mid|Max)`).exec(par)?.[1] ?? 'Mid';
    return key === 'Min' ? 0 : key === 'Max' ? free : free / 2;
  };
  return [sx, 0, 0, sy, align('x', w - vb[2] * sx) - vb[0] * sx, align('Y', h - vb[3] * sy) - vb[1] * sy];
}

function rectContours(el: Element, c: Ctx): Contour[] {
  const x = len(attr(el, 'x'), c.vw), y = len(attr(el, 'y'), c.vh);
  const w = len(attr(el, 'width'), c.vw), h = len(attr(el, 'height'), c.vh);
  if (!(w > 0 && h > 0)) return [];
  let rx = len(attr(el, 'rx'), c.vw, NaN), ry = len(attr(el, 'ry'), c.vh, NaN);
  rx = Number.isNaN(rx) ? ry : rx;
  ry = Number.isNaN(ry) ? rx : ry;
  rx = Math.min(rx || 0, w / 2); ry = Math.min(ry || 0, h / 2);
  if (!(rx > 0 && ry > 0)) return parsePath(`M${x} ${y}H${x + w}V${y + h}H${x}Z`);
  const arc = (ex: number, ey: number) => `A${rx} ${ry} 0 0 1 ${ex} ${ey}`;
  // Fully rounded sides have no straight part; emitting one would leave zero length segments
  const hor = (to: number) => (w - 2 * rx > 1e-9 ? `H${to}` : ''), ver = (to: number) => (h - 2 * ry > 1e-9 ? `V${to}` : '');
  return parsePath(`M${x + rx} ${y}${hor(x + w - rx)}${arc(x + w, y + ry)}${ver(y + h - ry)}${arc(x + w - rx, y + h)}${hor(x + rx)}${arc(x, y + h - ry)}${ver(y + ry)}${arc(x + rx, y)}Z`);
}

/** Geometry of a basic element in user units, or null if the element is not a shape. */
function geometry(tag: string, el: Element, c: Ctx): Contour[] | null {
  const X = (n: string) => len(attr(el, n), c.vw), Y = (n: string) => len(attr(el, n), c.vh);
  const R = (n: string) => len(attr(el, n), Math.hypot(c.vw, c.vh) / Math.SQRT2);
  const ellipse = (rx: number, ry: number) =>
    rx > 0 && ry > 0 ? transformContours(shapeContours({ kind: 'ellipse', w: 2 * rx, h: 2 * ry }), translate(X('cx'), Y('cy'))) : [];
  switch (tag) {
    case 'path': return parsePath(attr(el, 'd'));
    case 'rect': return rectContours(el, c);
    case 'circle': return ellipse(R('r'), R('r'));
    case 'ellipse': {
      const rx = len(attr(el, 'rx'), c.vw, NaN), ry = len(attr(el, 'ry'), c.vh, NaN);
      return ellipse(Number.isNaN(rx) ? ry : rx, Number.isNaN(ry) ? rx : ry);
    }
    case 'line': return parsePath(`M${X('x1')} ${Y('y1')}L${X('x2')} ${Y('y2')}`);
    case 'polyline': case 'polygon': {
      const p = (attr(el, 'points').match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);
      const nodes = Array.from({ length: Math.floor(p.length / 2) }, (_, i) => ({ x: p[2 * i], y: p[2 * i + 1] }));
      if (nodes.length < 2 || !p.every(Number.isFinite)) return [];
      const contour: Contour = { closed: false, nodes };
      if (tag === 'polygon') closeContour(contour);
      return [contour];
    }
    default: return null;
  }
}

/** Without `shaper` texts are left out. */
export function importSvg(source: string, shaper?: TextShaper): ImportResult {
  let root: Element | null;
  try {
    const parser = new DOMParser({ onError: () => {} });
    root = parser.parseFromString(source.replace(/^\uFEFF?\s+/, ''), 'image/svg+xml').documentElement;
  } catch (e) {
    throw problem('import.svgBroken', { why: (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 160) });
  }
  if (!root || root.localName !== 'svg') throw problem('import.notSvg');

  const items: ImportedItem[] = [];
  const warnings = new Set<string>();
  const ids = new Map<string, Element>();
  let css = '';
  // Iterative walk: hostile nesting depth must not overflow the stack
  const stack: Element[] = [root];
  while (stack.length) {
    const el = stack.pop()!;
    const id = attr(el, 'id');
    if (id && !ids.has(id)) ids.set(id, el);
    if (el.localName === 'style') css += `${el.textContent ?? ''}\n`;
    const children = elementChildren(el);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  const rules = parseCss(css);
  let visits = 0, nodes = 0;

  const styleOf = (el: Element, parent: Style): Style => {
    const own: Style = {};
    for (const p of PROPS) if (el.hasAttribute(p)) own[p] = attr(el, p).trim();
    if (rules.length) {
      const classes = new Set(attr(el, 'class').split(/\s+/)), id = attr(el, 'id');
      for (const r of rules) {
        if ((!r.tag || r.tag === el.localName) && r.ids.every((i) => i === id) && r.classes.every((k) => classes.has(k))) Object.assign(own, r.style);
      }
    }
    Object.assign(own, declarations(attr(el, 'style')));
    const out: Style = { ...parent, display: undefined };
    for (const p of PROPS) if (own[p] && own[p] !== 'inherit') out[p] = own[p];
    // Sizes such as 1.5em refer to the parent, so the true one is handed on.
    if (own['font-size'] && own['font-size'] !== 'inherit') out['font-size'] = String(fontSize(own['font-size'], Number(parent['font-size'] ?? 16)));
    return out;
  };

  const viewport = (el: Element, c: Ctx, x: number, y: number, w: number, h: number): Ctx => {
    const vb = parseViewBox(el);
    let m = mul(c.matrix, translate(x, y));
    if (vb) m = mul(m, viewBoxMatrix(vb, w, h, attr(el, 'preserveAspectRatio')));
    return { ...c, matrix: m, vw: vb ? vb[2] : w, vh: vb ? vb[3] : h };
  };

  const written = (s: Style): TextStyle => ({ fill: s.fill, stroke: s.stroke, display: s.display, visibility: s.visibility, family: s['font-family'], size: Number(s['font-size'] ?? 16), bold: /^(bold|bolder|[6-9]00)$/i.test(s['font-weight'] ?? ''), italic: /^(italic|oblique)/i.test(s['font-style'] ?? ''), anchor: s['text-anchor'] ?? 'start', spacing: s['letter-spacing'] ?? 'normal', baseline: s['dominant-baseline'] ?? '' });
  function text(el: Element, c: Ctx, label: string) {
    const styles = new Map<TextStyle, Style>(), known = (s: Style) => { const t = written(s); styles.set(t, s); return t; };
    try {
      const { pieces, skipped } = readText(el, c.matrix, c.vw, c.vh, (child, parent) => known(styleOf(child, styles.get(parent)!)), known(c.style), shaper!);
      if (skipped) warnings.add('text');
      for (const p of pieces) {
        const fill = p.style.fill ?? 'black', stroke = p.style.stroke ?? 'none', none = (v: string) => v === 'none' || v === 'transparent';
        if ((none(fill) && none(stroke)) || !p.contours.every((k) => k.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)))) continue;
        for (const k of p.contours) nodes += k.nodes.length;
        if (!p.exact) warnings.add('font');
        items.push({ contours: p.contours, color: parseColor(none(fill) ? stroke : fill), name: label || p.text.text.slice(0, 40), words: { params: p.text, matrix: p.matrix } });
      }
    } catch { warnings.add('text'); }
  }

  const children = (el: Element, c: Ctx) => { for (const child of elementChildren(el)) visit(child, c); };

  function visit(el: Element, parent: Ctx, referenced = false): void {
    const tag = el.localName ?? '';
    if (el.namespaceURI && el.namespaceURI !== SVG_NS) return;
    if (SKIP.has(tag) && !(referenced && tag === 'symbol')) return;
    if (items.length >= MAX_ITEMS || ++visits > MAX_VISITS || parent.depth > MAX_DEPTH || nodes > MAX_NODES) {
      warnings.add('limit');
      return;
    }
    const style = styleOf(el, parent.style);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return;
    if (tag === 'image' || (tag === 'text' && !shaper)) { warnings.add(tag); return; }
    const label = attr(el, 'inkscape:label') || attr(el, 'id');
    let c: Ctx = { ...parent, style, depth: parent.depth + 1 };
    if (el.hasAttribute('transform')) c.matrix = mul(c.matrix, parseTransform(attr(el, 'transform')));

    if (tag === 'text') return text(el, c, label);
    if (tag === 'g' || tag === 'a') return children(el, c);
    if (tag === 'switch') {
      const first = elementChildren(el)[0];
      if (first) visit(first, c);
      return;
    }
    if (tag === 'svg' || tag === 'symbol') {
      // For referenced elements vw/vh already carry the size requested by <use>
      const w = referenced ? c.vw : len(attr(el, 'width'), c.vw, c.vw), h = referenced ? c.vh : len(attr(el, 'height'), c.vh, c.vh);
      c = viewport(el, c, len(attr(el, 'x'), parent.vw), len(attr(el, 'y'), parent.vh), w, h);
      return children(el, c);
    }
    if (tag === 'use') {
      const href = (attr(el, 'href') || attr(el, 'xlink:href')).trim();
      const target = href.startsWith('#') ? ids.get(href.slice(1)) : undefined;
      if (!target) return;
      if (c.uses.has(target) || c.uses.size >= MAX_USE_DEPTH) { warnings.add('limit'); return; }
      const matrix = mul(c.matrix, translate(len(attr(el, 'x'), c.vw), len(attr(el, 'y'), c.vh)));
      const size = (name: 'width' | 'height', ref: number) => len(attr(el, name) || attr(target, name), ref, ref);
      visit(target, { ...c, matrix, vw: size('width', c.vw), vh: size('height', c.vh), uses: new Set(c.uses).add(target), label: label || parent.label }, true);
      return;
    }

    let contours: Contour[] | null;
    try {
      contours = geometry(tag, el, c);
    } catch {
      warnings.add('path');
      return;
    }
    if (!contours?.length) return;
    const fill = style.fill ?? 'black', stroke = style.stroke ?? 'none';
    const filled = tag !== 'line' && fill !== 'none' && fill !== 'transparent';
    const stroked = stroke !== 'none' && stroke !== 'transparent';
    if (!filled && !stroked) return;
    if (filled) for (const k of contours) if (!k.closed) closeContour(k);
    for (const k of contours) nodes += k.nodes.length;
    const out = transformContours(contours, c.matrix);
    if (!out.every((k) => k.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)))) return;
    items.push({ contours: out, color: parseColor(stroked ? stroke : fill), name: (referenced && parent.label) || label });
  }

  // Physical size of the page, in px
  const vb = parseViewBox(root);
  const dim = (name: 'width' | 'height') => {
    const v = attr(root, name);
    return v.includes('%') ? NaN : len(v, 0, NaN);
  };
  let w = dim('width'), h = dim('height');
  if (vb) {
    if (!(w > 0)) w = h > 0 ? (h * vb[2]) / vb[3] : vb[2];
    if (!(h > 0)) h = (w * vb[3]) / vb[2];
  }
  const scale: Matrix = [PX, 0, 0, PX, 0, 0];
  const base: Ctx = {
    matrix: vb ? mul(scale, viewBoxMatrix(vb, w, h, attr(root, 'preserveAspectRatio'))) : scale,
    style: {}, vw: vb ? vb[2] : w > 0 ? w : 0, vh: vb ? vb[3] : h > 0 ? h : 0, depth: 0, uses: new Set(), label: '',
  };
  const rootStyle = styleOf(root, {});
  if (rootStyle.display !== 'none') {
    base.style = rootStyle;
    if (root.hasAttribute('transform')) base.matrix = mul(base.matrix, parseTransform(attr(root, 'transform')));
    children(root, base);
  }

  let width = w * PX, height = h * PX;
  if (!(width > 0 && height > 0)) {
    const box = boxOfContours(items.flatMap((i) => i.contours));
    if (!(width > 0)) width = box ? Math.max(0, box.x + box.w) : 0;
    if (!(height > 0)) height = box ? Math.max(0, box.y + box.h) : 0;
  }
  return { items, width, height, warnings: [...warnings] };
}
