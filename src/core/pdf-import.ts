import type { Box, Contour, Matrix, Pt } from './types';
import { applyPt, boxOfContours, closeContour, fitContour, flatten, mul, polyLength, translate } from './geometry';
import { clipLinesOutside, commonRings, plainRings, refit, ringsArea } from './boolean';
import { chain } from './dxf-import';
import type { ImportedItem } from './svg-import';

/** What pdf.js hands over for a page. This file only interprets it, so it needs neither pdf.js nor a canvas. */
export interface PageSource {
  ops: { fnArray: number[]; argsArray: unknown[][] };
  /** Names of the drawing operators to their numbers */
  codes: Record<string, number>;
  /** PDF units to millimetres, y down, page rotation included */
  matrix: Matrix;
  width: number;
  height: number;
  /** Fonts, glyphs, shadings and pictures by their id; undefined if missing */
  get: (id: string) => unknown;
  /** Whether a layer of the PDF is switched on */
  visible: (layer: unknown) => boolean;
}
export interface PageItem extends ImportedItem { fill?: string; stroke?: string; text?: boolean }
export interface Bitmap { width: number; height: number; kind: number; data: Uint8Array | Uint8ClampedArray }
/** `matrix` maps the unit square to millimetres; `ink` is the colour of a stencil picture. */
export interface Picture { bitmap: Bitmap; matrix: Matrix; box: Box; ink?: string }
export interface PageContent { items: PageItem[]; pictures: Picture[]; warnings: string[]; width: number; height: number }

const MAX_ITEMS = 20000, MAX_NODES = 1_000_000, MAX_OPS = 3_000_000, MAX_NEST = 8, FAR = 1e5;
/** Lines may stick out of the page a little before they are cut off there. */
const EDGE = 0.5;
const OTHER = '#808080';

interface Clip { box: Box; /** Set if the clip is not just a rectangle; `contours` is its original outline if it consists of only one */ rings?: Pt[][]; contours?: Contour[] }
interface Font { isType3Font?: boolean; vertical?: boolean; fontMatrix?: number[]; loadedName?: string; charProcOperatorList?: Map<string, PageSource['ops']> }
interface Glyph { fontChar: string; unicode?: string; width: number; isSpace?: boolean; isInFont?: boolean; vmetric?: number[]; accent?: { fontChar: string; offset: { x: number; y: number } }; operatorListId?: string }
interface State {
  m: Matrix; clip: Clip | null; fill: string; stroke: string; fillAlpha: number; strokeAlpha: number;
  font: Font | null; size: number; dir: number; fm: number[]; charGap: number; wordGap: number; hScale: number; leading: number; mode: number; rise: number;
  tm: Matrix; x: number; y: number; lx: number; ly: number;
}

/** Path in the packed form of pdf.js: 0 move, 1 line, 2 cubic, 3 quadratic, 4 close. */
function unpack(d: ArrayLike<number>, m: Matrix): Contour[] {
  const out: Contour[] = [];
  let cur: Contour | null = null, start: Pt = [0, 0], at: Pt = [0, 0], i = 0;
  const pt = (): Pt => applyPt(m, d[i++], d[i++]);
  const open = () => { if (!cur) { cur = { closed: false, nodes: [{ x: at[0], y: at[1] }] }; out.push(cur); } return cur; };
  while (i < d.length) {
    const op = d[i++];
    if (op === 0) { at = start = pt(); cur = null; }
    else if (op === 1) { const c = open(); at = pt(); c.nodes.push({ x: at[0], y: at[1] }); }
    else if (op === 2 || op === 3) {
      const c = open(), from = at;
      let a = pt(), b = op === 2 ? pt() : a;
      at = pt();
      if (op === 3) { const q = a; a = [from[0] + (2 / 3) * (q[0] - from[0]), from[1] + (2 / 3) * (q[1] - from[1])]; b = [at[0] + (2 / 3) * (q[0] - at[0]), at[1] + (2 / 3) * (q[1] - at[1])]; }
      c.nodes[c.nodes.length - 1].ho = a;
      c.nodes.push({ x: at[0], y: at[1], hi: b });
    } else if (op === 4) { if (cur) closeContour(cur); at = start; cur = null; }
    else break;
  }
  // Single points and segments without any length cannot be cut.
  return out.filter((c) => c.nodes.length > 1 && c.nodes.every((n) => Math.abs(n.x) < FAR && Math.abs(n.y) < FAR) && c.nodes.some((n) => Math.hypot(n.x - c.nodes[0].x, n.y - c.nodes[0].y) > 1e-3 || n.ho || n.hi));
}

/** The rectangle that a path describes, if it is one with upright sides. */
function asRect(cs: Contour[]): Box | null {
  if (cs.length !== 1) return null;
  const n = cs[0].nodes, e = 0.01;
  if (n.length < 4 || n.length > 5 || n.some((p) => p.hi || p.ho)) return null;
  for (let i = 0; i < n.length; i++) { const a = n[i], b = n[(i + 1) % n.length]; if (Math.abs(a.x - b.x) > e && Math.abs(a.y - b.y) > e) return null; }
  const b = boxOfContours(cs)!, corner = (x: number, y: number) => n.some((p) => Math.abs(p.x - x) <= e && Math.abs(p.y - y) <= e);
  return corner(b.x, b.y) && corner(b.x + b.w, b.y) && corner(b.x, b.y + b.h) && corner(b.x + b.w, b.y + b.h) ? b : null;
}
function overlap(a: Box, b: Box): Box | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w >= -1e-6 && h >= -1e-6 ? { x, y, w: Math.max(0, w), h: Math.max(0, h) } : null;
}
const holds = (a: Box, b: Box, e = 0.05) => b.x >= a.x - e && b.y >= a.y - e && b.x + b.w <= a.x + a.w + e && b.y + b.h <= a.y + a.h + e;
const ringOf = (b: Box): Pt[] => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
const outline = (b: Box): Contour[] => [{ closed: true, nodes: ringOf(b).map(([x, y]) => ({ x, y })) }];
const same = (a: number, b: number) => Math.abs(a - b) <= 0.01 + 0.002 * Math.max(a, b);

/** What is left of a clip after another path narrows it; null once nothing can be seen any more. */
function narrow(clip: Clip | null, cs: Contour[], evenOdd: boolean): Clip | null {
  if (!clip) return null;
  for (const c of cs) if (!c.closed) closeContour(c);
  const all = boxOfContours(cs), box = all && overlap(clip.box, all), rect = asRect(cs);
  if (!box) return null;
  if (rect) return { ...clip, box };
  const mine = plainRings(cs, evenOdd);
  if (clip.rings) return { box, rings: commonRings(clip.rings, mine) };
  return { box, rings: mine, contours: cs };
}

/** The visible part. Outlines stay as they were drawn wherever that is possible, so that curves remain curves. */
function clipped(cs: Contour[], clip: Clip | null, filled: boolean, evenOdd: boolean): Contour[] {
  const box = boxOfContours(cs);
  if (!clip || !box || !overlap(clip.box, box)) return [];
  const inBox = holds(clip.box, box);
  if (inBox && !clip.rings) return cs;
  if (filled) {
    const mine = plainRings(cs, evenOdd), area = ringsArea(mine);
    if (area < 1e-3) return inBox ? cs : [];
    let left = inBox ? mine : commonRings(mine, [ringOf(clip.box)]);
    if (clip.rings) left = commonRings(left, clip.rings);
    const rest = ringsArea(left);
    if (same(rest, area)) return cs;
    // A plain area behind a stencil shows the shape of the stencil.
    if (clip.contours && same(rest, ringsArea(clip.rings!)) && holds(clip.box, boxOfContours(clip.contours)!)) return clip.contours;
    return refit(left);
  }
  const lines = cs.map((c) => flatten(c, 0.004)), long = (l: Pt[][]) => l.reduce((s, p) => s + polyLength(p), 0);
  let left = inBox ? lines : clipLinesOutside(lines, [ringOf(clip.box)], true);
  if (clip.rings) left = clipLinesOutside(left, clip.rings, true);
  return same(long(left), long(lines)) ? cs : left.filter((p) => p.length > 1).map((p) => fitContour(p, false, 0.012));
}

const colour = (c: unknown): string => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : c === 'transparent' ? '' : OTHER);
const white = (c?: string) => !!c && [1, 3, 5].every((i) => parseInt(c.slice(i, i + 2), 16) >= 250);
/** Black printing ink is a very dark grey on screen. On vinyl both are simply black. */
const snap = (c: string) => { if (!c) return c; const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) <= 56 && Math.max(...v) - Math.min(...v) <= 16 ? '#000000' : c; };

function print(cs: Contour[]): string {
  let a = 0x811c9dc5, b = 5381, n = 0;
  const add = (v: number) => { const k = Math.round(v * 50) | 0; a = Math.imul(a ^ k, 0x01000193); b = (Math.imul(b, 33) + k) | 0; n++; };
  for (const c of cs) { add(c.closed ? 1 : 2); for (const p of c.nodes) { add(p.x); add(p.y); if (p.hi) { add(p.hi[0]); add(p.hi[1]); } if (p.ho) { add(p.ho[0]); add(p.ho[1]); } } }
  return `${a}:${b}:${n}`;
}

export function readPage(src: PageSource): PageContent {
  const { codes: O, width, height } = src;
  const pictures: Picture[] = [], warnings = new Set<string>();
  let items: PageItem[] = [], nodes = 0, count = 0, full = false;
  const seen = new Map<string, PageItem>();

  const page: Box = { x: -EDGE, y: -EDGE, w: width + 2 * EDGE, h: height + 2 * EDGE };
  let s: State = {
    m: src.matrix, clip: { box: page }, fill: '#000000', stroke: '#000000', fillAlpha: 1, strokeAlpha: 1,
    font: null, size: 0, dir: 1, fm: [0.001, 0, 0, 0.001, 0, 0], charGap: 0, wordGap: 0, hScale: 1, leading: 0, mode: 0, rise: 0,
    tm: [1, 0, 0, 1, 0, 0], x: 0, y: 0, lx: 0, ly: 0,
  };
  const stack: State[] = [], layers: boolean[] = [];
  let hidden = 0, mask = 0, pending: 0 | 1 | 2 = 0, textClip: Contour[] | null = null;
  const groups: boolean[] = [];
  const shown = () => !hidden && !mask;

  function emit(cs: Contour[], fill: string, stroke: string, evenOdd: boolean, name = '') {
    if (!cs.length || !(fill || stroke) || !shown()) return;
    if (items.length >= MAX_ITEMS || nodes > MAX_NODES) { full = true; warnings.add('limit'); return; }
    if (fill) for (const c of cs) if (!c.closed) closeContour(c);
    const contours = clipped(cs, s.clip, !!fill, evenOdd);
    if (!contours.length) return;
    // Programs often paint an outline twice, first the area and then its edge. It must be cut only once.
    const key = print(contours), twin = seen.get(key);
    if (twin) { if (stroke) twin.stroke = stroke; else twin.fill = fill; twin.color = twin.stroke || twin.fill!; return; }
    for (const c of contours) nodes += c.nodes.length;
    const item: PageItem = { contours, color: stroke || fill, name, ...(fill && { fill }), ...(stroke && { stroke }) };
    seen.set(key, item);
    items.push(item);
  }

  const picture = (raw: unknown, m: Matrix, ink?: string) => {
    if (!shown()) return;
    const bitmap = raw as Bitmap | undefined, matrix = mul(s.m, m);
    const box = s.clip && overlap(s.clip.box, boxOfContours([{ closed: true, nodes: ([[0, 0], [1, 0], [1, 1], [0, 1]] as Pt[]).map(([x, y]) => { const p = applyPt(matrix, x, y); return { x: p[0], y: p[1] }; }) }])!);
    warnings.add('image');
    if (box && bitmap?.data && bitmap.width > 0 && bitmap.height > 0) pictures.push({ bitmap, matrix, box, ink });
  };
  const stencil = (img: { data: unknown }): unknown => (typeof img.data === 'string' ? src.get(img.data) : img);
  const UNIT: Matrix = [1, 0, 0, 1, 0, 0];

  /** Colour of a shading: the one in its middle */
  const shade = (id: unknown): string => {
    const ir = src.get(String(id)) as { getIR?: () => unknown[] } | unknown[] | undefined;
    try { const l = ir && 'getIR' in ir && ir.getIR ? ir.getIR() : (ir as unknown[]), stops = l?.[0] === 'RadialAxial' ? (l[3] as [number, string][]) : null; return stops?.length ? colour(stops[stops.length >> 1][1]) : OTHER; } catch { return OTHER; }
  };
  const pattern = (a: unknown[]) => (a[0] === 'Shading' ? shade(a[1]) : colour(a[1] ?? OTHER) || OTHER);

  function text(glyphs: (Glyph | number)[], depth: number) {
    const f = s.font;
    if (!f || !s.size || !Array.isArray(glyphs)) return;
    const h = s.hScale * s.dir, step = s.size * s.fm[0], vert = !!f.vertical, base = mul(mul(s.m, s.tm), translate(s.x, s.y + s.rise)), before = items.length;
    const line = mul(base, [h, 0, 0, s.dir, 0, 0]), run: Contour[] = [], keep = s;
    let x = 0, name = '';
    for (const g of glyphs) {
      if (typeof g === 'number') { x += ((vert ? 1 : -1) * g * s.size) / 1000; continue; }
      if (full) break;
      name += g.unicode ?? '';
      const gap = (g.isSpace ? s.wordGap : 0) + s.charGap;
      let w = g.width;
      if (f.isType3Font) {
        const list = f.charProcOperatorList?.get(g.operatorListId ?? '');
        if (list && shown() && s.mode !== 3 && depth < MAX_NEST) {
          s = { ...keep, m: mul(mul(line, [s.size, 0, 0, s.size, x, 0]), s.fm as Matrix) };
          const level = stack.length;
          play(list, depth + 1);
          stack.length = level;
          s = keep;
        }
        x += w * s.fm[0] * s.size + gap * s.dir;
        continue;
      }
      let ox = x, oy = 0;
      if (vert && g.vmetric) { w = -g.vmetric[0]; ox = -g.vmetric[1] * step; oy = -x - g.vmetric[2] * step; }
      const draw = (char: string, dx: number, dy: number) => {
        const id = `${f.loadedName}_path_${char}`, d = src.get(id) as { path?: ArrayLike<number> } | undefined;
        if (d?.path) run.push(...unpack(d.path, mul(line, [s.size, 0, 0, s.size, ox + dx, oy + dy])));
        else if (!g.isSpace && g.unicode?.trim() && shown() && s.mode !== 3) warnings.add('text');
      };
      draw(g.fontChar, 0, 0);
      if (g.accent) draw(g.accent.fontChar, s.size * g.accent.offset.x, s.size * g.accent.offset.y);
      x += vert ? w * step - gap * s.dir : w * step + gap * s.dir;
    }
    const mode = s.mode & 3, label = name.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (f.isType3Font) {
      // One object per word is easier to handle than one per letter.
      const made = items.slice(before), plain = made.length > 1 && made.every((i) => i.fill && !i.stroke && i.fill === made[0].fill);
      if (plain) items = [...items.slice(0, before), { ...made[0], contours: made.flatMap((i) => i.contours), name: label }];
      else for (const i of made) i.name ||= label;
      for (const i of items.slice(before)) i.text = true;
    } else if (run.length) {
      if (s.mode >= 4) (textClip ??= []).push(...structuredClone(run));
      if (mode !== 3) emit(run, mode !== 1 && s.fillAlpha ? s.fill : '', mode !== 0 && s.strokeAlpha ? s.stroke : '', false, label);
      for (const i of items.slice(before)) i.text = true;
    }
    if (vert) s.y -= x; else s.x += x * h;
  }

  const move = (x: number, y: number) => { s.x = s.lx += x; s.y = s.ly += y; };
  const pop = () => { const p = stack.pop(); if (p) s = p; };
  const at = (a: unknown[]) => a as number[];
  const frame = (b: unknown, m: Matrix) => { if (b) { const [x0, y0, x1, y1] = b as number[]; s.clip = narrow(s.clip, unpack([0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4], m), false); } };

  function play(ops: PageSource['ops'], depth: number) {
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (++count > MAX_OPS) { full = true; warnings.add('limit'); }
      if (full) return;
      const a = (ops.argsArray[i] ?? []) as unknown[];
      switch (ops.fnArray[i]) {
        case O.save: if (stack.length < 10000) stack.push({ ...s }); break;
        case O.restore: pop(); break;
        case O.transform: s.m = mul(s.m, at(a) as Matrix); break;
        case O.setGState: for (const [k, v] of a[0] as [string, unknown][]) {
          if (k === 'ca') s.fillAlpha = v as number; else if (k === 'CA') s.strokeAlpha = v as number;
          else if (k === 'Font') setFont((v as unknown[])[0], (v as number[])[1]);
        } break;
        case O.setFillRGBColor: case O.setFillTransparent: s.fill = a.length ? snap(colour(a[0])) : ''; break;
        case O.setStrokeRGBColor: case O.setStrokeTransparent: s.stroke = a.length ? snap(colour(a[0])) : ''; break;
        case O.setFillColorN: s.fill = pattern(a); break;
        case O.setStrokeColorN: s.stroke = pattern(a); break;
        case O.clip: pending = 1; break;
        case O.eoClip: pending = 2; break;
        case O.constructPath: {
          const op = a[0] as number, d = (a[1] as (ArrayLike<number> | null)[])[0], cs = d ? unpack(d, s.m) : [];
          const area = [O.fill, O.eoFill, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke, O.rawFillPath].includes(op), line = [O.stroke, O.closeStroke, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke].includes(op);
          const odd = [O.eoFill, O.eoFillStroke, O.closeEOFillStroke].includes(op), stencil = pending ? structuredClone(cs) : null;
          if (area || line) emit(cs, area && s.fillAlpha ? s.fill : '', line && s.strokeAlpha ? s.stroke : '', odd);
          if (stencil) s.clip = narrow(s.clip, stencil, pending === 2);
          pending = 0;
          break;
        }
        case O.shadingFill: if (s.clip && s.fillAlpha) emit(structuredClone(s.clip.contours ?? (s.clip.rings ? refit(s.clip.rings) : outline(s.clip.box))), shade(a[0]), '', true); break;
        case O.beginText: s.tm = UNIT; s.x = s.y = s.lx = s.ly = 0; break;
        case O.endText: if (textClip) { s.clip = narrow(s.clip, textClip, false); textClip = null; } break;
        case O.setCharSpacing: s.charGap = at(a)[0]; break;
        case O.setWordSpacing: s.wordGap = at(a)[0]; break;
        case O.setHScale: s.hScale = at(a)[0] / 100; break;
        case O.setLeading: s.leading = -at(a)[0]; break;
        case O.setTextRenderingMode: s.mode = at(a)[0]; break;
        case O.setTextRise: s.rise = at(a)[0]; break;
        case O.setFont: setFont(a[0], at(a)[1]); break;
        case O.moveText: move(at(a)[0], at(a)[1]); break;
        case O.setLeadingMoveText: s.leading = at(a)[1]; move(at(a)[0], at(a)[1]); break;
        case O.setTextMatrix: s.tm = [...(a[0] as ArrayLike<number> as number[])] as Matrix; s.x = s.y = s.lx = s.ly = 0; break;
        case O.nextLine: move(0, s.leading); break;
        case O.showText: text(a[0] as (Glyph | number)[], depth); break;
        case O.paintFormXObjectBegin: stack.push({ ...s }); if (a[0]) s.m = mul(s.m, [...(a[0] as number[])] as Matrix); frame(a[1], s.m); break;
        case O.paintFormXObjectEnd: pop(); break;
        // The drawing inside a soft mask only controls transparency.
        case O.beginGroup: {
          const g = a[0] as { smask?: unknown; matrix?: number[]; bbox?: unknown } | undefined;
          stack.push({ ...s }); groups.push(!!g?.smask);
          if (g?.smask) mask++;
          // The matrix itself follows with the form that is drawn in this group.
          frame(g?.bbox, g?.matrix ? mul(s.m, [...g.matrix] as Matrix) : s.m);
          break;
        }
        case O.endGroup: if (groups.pop()) mask--; pop(); break;
        case O.beginMarkedContent: layers.push(false); break;
        case O.beginMarkedContentProps: { const off = a[0] === 'OC' && !src.visible(a[1]); layers.push(off); if (off) hidden++; break; }
        case O.endMarkedContent: if (layers.pop()) hidden--; break;
        case O.paintImageXObject: picture(src.get(String(a[0])), UNIT); break;
        case O.paintInlineImageXObject: picture(a[0], UNIT); break;
        case O.paintImageXObjectRepeat: { const [id, sx, sy, p] = a as [string, number, number, ArrayLike<number>]; for (let k = 0; k + 1 < p.length; k += 2) picture(src.get(id), [sx, 0, 0, sy, p[k], p[k + 1]]); break; }
        case O.paintInlineImageXObjectGroup: warnings.add('image'); break;
        case O.paintImageMaskXObject: picture(stencil(a[0] as { data: unknown }), UNIT, s.fill || '#000000'); break;
        case O.paintImageMaskXObjectGroup: for (const g of a[0] as { data: unknown; transform: number[] }[]) picture(stencil(g), g.transform as Matrix, s.fill || '#000000'); break;
        case O.paintImageMaskXObjectRepeat: { const [img, x0, x1, y0, y1, p] = a as [{ data: unknown }, number, number, number, number, ArrayLike<number>]; for (let k = 0; k + 1 < p.length; k += 2) picture(stencil(img), [x0, x1 ?? 0, y0 ?? 0, y1, p[k], p[k + 1]], s.fill || '#000000'); break; }
        // One black dot stretched over an area is a filled rectangle.
        case O.paintSolidColorImageMask: emit(unpack([0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 4], s.m), s.fillAlpha ? s.fill : '', '', false); break;
      }
    }
  }
  function setFont(id: unknown, size: number) {
    s.font = (src.get(String(id)) as Font | undefined) ?? null;
    s.fm = s.font?.fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0];
    s.size = Math.abs(size); s.dir = size < 0 ? -1 : 1;
  }
  play(src.ops, 0);

  // The paper itself is no motif: a white area over the whole page never counts, a coloured one only if there is nothing else.
  const paper = (i: PageItem) => { if (i.stroke || !i.fill) return false; const r = asRect(i.contours); return !!r && r.x <= 1 && r.y <= 1 && r.x + r.w >= width - 1 && r.y + r.h >= height - 1; };
  items = items.filter((i) => !(paper(i) && white(i.fill)));
  const motif = items.filter((i) => !paper(i));
  if (motif.length) items = motif;
  return { items: joined(items), pictures, warnings: [...warnings], width, height };
}

/** CAD programs draw outlines as loose strokes. Joined, the blade can follow them in one go. */
function joined(items: PageItem[]): PageItem[] {
  const out: PageItem[] = [], loose: (PageItem & { contour: Contour })[] = [];
  for (const i of items) {
    if (i.fill || i.contours.every((c) => c.closed)) { out.push(i); continue; }
    const contours = i.contours.length > 1 ? chain(i.contours.map((contour) => ({ contour, color: i.color, name: '' }))).map((c) => c.contour) : i.contours;
    if (contours.length === 1 && !contours[0].closed) loose.push({ ...i, contours, contour: contours[0] }); else out.push({ ...i, contours });
  }
  return [...out, ...chain(loose).map(({ contour, ...i }) => ({ ...i, contours: [contour] }))];
}

const PREVIEW = 1000, PREVIEW_CHARS = 250000;
export interface PageShape { d: string; fill?: string; stroke?: string }
/** Small drawing of a page, 1000 units along its longer side. */
export function previewShapes(p: PageContent): PageShape[] {
  const k = PREVIEW / Math.max(p.width, p.height), r = (v: number) => Math.round(v * k), out: PageShape[] = [];
  let left = PREVIEW_CHARS;
  for (const i of p.items) {
    if (left <= 0) break;
    let d = '';
    for (const c of i.contours) {
      const pts = c.nodes, n = pts.length, go = (a: (typeof pts)[0], b: (typeof pts)[0]) => {
        const end = `${r(b.x)} ${r(b.y)}`;
        if (`${r(a.x)} ${r(a.y)}` === end && !a.ho && !b.hi) return;
        d += a.ho || b.hi ? `C${r((a.ho ?? [a.x, a.y])[0])} ${r((a.ho ?? [a.x, a.y])[1])} ${r((b.hi ?? [b.x, b.y])[0])} ${r((b.hi ?? [b.x, b.y])[1])} ${end}` : `L${end}`;
      };
      d += `M${r(pts[0].x)} ${r(pts[0].y)}`;
      for (let j = 1; j < n; j++) go(pts[j - 1], pts[j]);
      if (c.closed) { go(pts[n - 1], pts[0]); d += 'Z'; }
    }
    left -= d.length;
    const last = out[out.length - 1];
    if (last && !i.fill && !last.fill && last.stroke === i.stroke) last.d += d;
    else out.push({ d, fill: i.fill, stroke: i.stroke });
  }
  return out;
}

/** Puts the pictures of a page together the way they lie on it. */
export function composePictures(pictures: Picture[], box: Box, longest: number): { width: number; height: number; data: Uint8Array } {
  const k = longest / Math.max(box.w, box.h), W = Math.max(1, Math.round(box.w * k)), H = Math.max(1, Math.round(box.h * k));
  const data = new Uint8Array(W * H * 4).fill(255);
  for (const p of pictures) {
    const { width: iw, height: ih, kind, data: src } = p.bitmap, [a, b, c, d, e, f] = p.matrix, det = a * d - b * c, row = (iw + 7) >> 3;
    if (!det || src.length < (kind === 1 ? row * ih : iw * ih * (kind === 2 ? 3 : 4))) continue;
    const ink = p.ink ? [1, 3, 5].map((i) => parseInt(p.ink!.slice(i, i + 2), 16)) : null;
    const x0 = Math.max(0, Math.floor((p.box.x - box.x) * k)), x1 = Math.min(W, Math.ceil((p.box.x + p.box.w - box.x) * k)), y0 = Math.max(0, Math.floor((p.box.y - box.y) * k)), y1 = Math.min(H, Math.ceil((p.box.y + p.box.h - box.y) * k));
    const n = Math.max(1, Math.min(4, Math.ceil(Math.sqrt((iw * ih) / (Math.abs(det) * k * k)))));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) {
        const px = box.x + (x + (u + 0.5) / n) / k - e, py = box.y + (y + (v + 0.5) / n) / k - f;
        const ix = Math.floor(((d * px - c * py) / det) * iw), iy = Math.floor((1 - (a * py - b * px) / det) * ih);
        if (ix < 0 || iy < 0 || ix >= iw || iy >= ih) continue;
        if (kind === 1) {
          const on = (src[iy * row + (ix >> 3)] >> (7 - (ix & 7))) & 1;
          if (ink) { if (!on) { R += ink[0]; G += ink[1]; B += ink[2]; A++; } } else { R += on * 255; G += on * 255; B += on * 255; A++; }
        } else if (kind === 2) { const j = (iy * iw + ix) * 3; R += src[j]; G += src[j + 1]; B += src[j + 2]; A++; }
        else { const j = (iy * iw + ix) * 4, o = src[j + 3] / 255; R += src[j] * o; G += src[j + 1] * o; B += src[j + 2] * o; A += o; }
      }
      if (!A) continue;
      const j = (y * W + x) * 4, q = n * n, rest = 1 - A / q;
      data[j] = R / q + data[j] * rest; data[j + 1] = G / q + data[j + 1] * rest; data[j + 2] = B / q + data[j + 2] * rest;
    }
  }
  return { width: W, height: H, data };
}
