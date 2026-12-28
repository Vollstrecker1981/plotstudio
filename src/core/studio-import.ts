import type { Contour, PathNode } from './types';
import type { ImportedItem, ImportResult } from './svg-import';
import { flatten, polyLength, segments, polyToContour, transformContours } from './geometry';
import { dash } from './plan';
import { shapeContours } from './shapes';

/**
 * Outlines from Silhouette Studio documents (.studio3 and the older .studio).
 * Written from the format notes of studio3svg (Zayd Mulani, MIT) and craft-silhouette-studio (MIT or Apache-2.0).
 * Cut setting, dashes and holes are not in those: they come from sample files, compared with what Silhouette Studio 5 shows for them, and from studying the program itself.
 * A document is a tree of blocks: 0x01, u32 size (counts itself), content. Every object stores its finished
 * outline on the page in mm, and ahead of it the style: line, cut setting, filling, dashes, effect.
 * Nothing outside such a block with matching lengths is ever taken for an outline, and protected designs from the store are refused, never decoded.
 */
const MAGIC = 13, HEADER = 0x400, SIZES = 0x10, MAX_BYTES = 64 << 20, MAX_SHAPES = 20000, MAX_NODES = 2_000_000, MAX_PIECES = 5000, MAX_BENDS = 2500, FAR = 1e5;

const tooMany = () => new Error('Die Datei enthält zu viele Konturen / too many outlines');
interface Style {
  line: string | null; fill: string | null;
  /** False only if the style says so; what is not understood gets cut */
  cut: boolean;
  /** 0 = none, 1 = colour, 5 = picture */
  filling: number;
  /** Cut, gap, cut, gap ... in mm */
  dashes: number[] | null;
  /** The line stands for a row of holes */
  holes: { radius: number; gap: number } | null;
  /** A pattern that gets lost: sketch, emboss, engrave, or holes of unknown size */
  pattern: boolean;
}

/**
 * The holes that Silhouette Studio punches along a line. The first one sits on its start. The number was right in all
 * 15 designs measured there, the distance is a formula fitted to them and off by 0.1 mm per hole at most.
 */
function punch(c: Contour, { radius, gap }: { radius: number; gap: number }, take: (n: number) => void): Contour[] {
  const p = flatten(c), length = polyLength(p), n = Math.floor(length / gap) + 1;
  take(n);
  const room = c.closed ? length / n : length / Math.max(1, n - 1);
  const step = Math.min(room, Math.max(0.5 * gap, gap - (0.773 * gap * gap - 3.83 * radius * radius) / length));
  const circle = shapeContours({ kind: 'ellipse', w: 2 * radius, h: 2 * radius }), out: Contour[] = [];
  let i = 1, before = 0;
  for (let k = 0; k < n; k++) {
    const seg = () => Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    while (i < p.length - 1 && before + seg() < k * step) before += seg(), i++;
    const l = seg(), t = l ? Math.min(1, (k * step - before) / l) : 0, [ax, ay] = p[i - 1], [bx, by] = p[i];
    out.push(...transformContours(circle, [1, 0, 0, 1, ax + (bx - ax) * t, ay + (by - ay) * t]));
  }
  return out;
}
/** A line with gaps as its single cuts, as long as the file says. Dots and dashes too short for a blade are left out. */
function dashed(c: Contour, pattern: number[], take: (n: number) => void): Contour[] {
  const p = flatten(c), sum = pattern.reduce((s, v) => s + v, 0);
  take(Math.ceil(polyLength(p) / sum) * (pattern.length / 2));
  return pattern.some((v, i) => i % 2 === 0 && v > 0) ? dash(p, ...pattern).filter((l) => polyLength(l) > 0.05).map((l) => polyToContour(l, false)) : [];
}

export function importStudio(b: Uint8Array): ImportResult {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const word = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  const damaged = () => new Error('Diese Silhouette-Studio-Datei ist beschädigt / damaged Silhouette Studio file');
  const magic = word(0, MAGIC);
  if (!/^silhouette\d\d;$/.test(magic)) throw new Error('Das ist keine Datei aus Silhouette Studio / not a Silhouette Studio file');
  if (!/0[45];$/.test(magic)) throw new Error('Diese Version von Silhouette Studio wird nicht unterstützt. Speichere die Datei dort als SVG. / this Silhouette Studio version is not supported');
  if (b.length > MAX_BYTES) throw new Error('Die Datei ist zu groß / file too large');
  let d = 0, end = b.length, pictures = false;
  if (magic[11] === '5' && b[MAGIC] !== 1) {
    if (b.length < HEADER) throw damaged();
    const size = Number(v.getBigUint64(SIZES, true));
    if (!size || HEADER + size > b.length) throw damaged();
    d = HEADER; end = HEADER + size;
    if (word(d, MAGIC) !== magic || b[d + MAGIC] !== 1) throw new Error('Dieses Motiv ist geschützt, zum Beispiel ein Kauf aus dem Design Store. Es lässt sich nur in Silhouette Studio öffnen. / this design is protected, for example a store purchase');
    pictures = Number(v.getBigUint64(SIZES + 8, true)) > 17;
  }
  /** End of the block that starts here, or 0 */
  const block = (at: number, limit = end) => { if (at + 5 > limit || b[at] !== 1) return 0; const n = v.getUint32(at + 1, true); return n >= 4 && at + 1 + n <= limit ? at + 1 + n : 0; };
  const root = block(d + MAGIC);
  if (!root) throw damaged();

  let budget = 4 * MAX_NODES;
  const num = (at: number) => { const x = v.getFloat32(at, true); return Math.abs(x) <= FAR ? x : NaN; };
  /** The outline in the block at..to, or null if a single length or number does not add up */
  const outline = (at: number, to: number): Contour[] | null => {
    let p = at + 9;
    if (p > to) return null;
    const count = v.getInt32(at + 5, true) + 1, out: Contour[] = [];
    if (count < 1 || count > (to - p) / 9) return null;
    for (let i = 0; i < count; i++) {
      if (p + 9 > to) return null;
      const stop = p + v.getUint32(p, true), closed = b[p + 4], n = v.getInt32(p + 5, true) + 1, nodes: PathNode[] = [];
      p += 9;
      if (stop > to || closed > 1 || n < 0 || n > (stop - p) / 10) return null;
      if ((budget -= n) < 0) throw damaged();
      for (let k = 0; k < n; k++) {
        if (p + 10 > stop) return null;
        const x = num(p), y = num(p + 4), node: PathNode = { x, y };
        p += 8;
        if (Number.isNaN(x) || Number.isNaN(y)) return null;
        for (const h of ['hi', 'ho'] as const) {
          const flag = b[p++];
          if (flag > 1 || p + (flag ? 8 : 0) > stop) return null;
          if (!flag) continue;
          const dx = num(p), dy = num(p + 4);
          p += 8;
          if (Number.isNaN(dx) || Number.isNaN(dy)) return null;
          if (dx || dy) node[h] = [x + dx, y + dy];
        }
        nodes.push(node);
      }
      if (p !== stop) return null;
      out.push({ closed: closed === 1, nodes });
    }
    return p === to ? out : null;
  };
  const hex = (at: number) => { let s = '#'; for (let i = 0; i < 3; i++) { const c = v.getFloat32(at + 4 * i, true); if (!(c >= 0 && c <= 1)) return null; s += Math.round(c * 255).toString(16).padStart(2, '0'); } return s; };
  /** Ends of a short lower case name such as "rounded", or 0 */
  const name = (at: number, to: number) => { if (at + 4 > to) return 0; const n = v.getUint32(at, true); return n >= 3 && n <= 16 && at + 4 + n < to && /^[a-z]+$/.test(word(at + 4, n)) ? at + 4 + n : 0; };
  /**
   * Whether the style whose line ends start at `at` is cut. Two optional parts stand ahead of them, and the first holds
   * the cut setting ("cut", "cutunion"). Only if both are missing nothing is cut; any block that ends there counts.
   */
  const isCut = (at: number, from: number) => {
    if (b[at - 1] || b[at - 2]) return true;
    for (let p = from; p < at - 5; p++) if (block(p, at) >= at - 1) return true;
    return false;
  };
  const dashesIn = (from: number, to: number) => {
    for (let p = from; p + 29 <= to; p++) {
      const z = block(p, to), n = z ? v.getUint32(p + 17, true) : 0;
      if (!n || n > 16 || z !== p + 21 + 8 * n) continue;
      const l = Array.from({ length: 2 * n }, (_, i) => num(p + 21 + 4 * i)), sum = l.reduce((s, x) => s + x, 0);
      if (sum > 0 && l.every((x) => x >= 0) && Math.abs(sum - num(p + 13)) < 1e-3) return l.some((x, i) => i % 2 && x > 0) ? l : null;
    }
    return null;
  };
  const holesIn = (from: number, to: number) => {
    const s = new TextDecoder('latin1').decode(b.subarray(from, to)), at = (k: string) => Number(new RegExp(`puncher_${k}=(\\d+(?:[.,]\\d+)?)`).exec(s)?.[1].replace(',', '.'));
    // With any other style than "edge" Silhouette Studio draws the bare line.
    if (!s.includes('effect=puncher') || !s.includes('puncher_style=edge')) return null;
    const radius = at('radius'), gap = at('gap');
    return radius > 0 && gap > 0 && radius < FAR && gap < FAR ? { radius, gap } : null;
  };
  /** Reads the effects by the length ahead of their text: the byte behind it belongs to the next field and may look like a letter. */
  const patternIn = (from: number, to: number, holes: Style['holes']) => {
    for (let p = from; p + 11 <= to; p++) {
      const n = v.getUint32(p, true);
      if (n < 7 || n > 4096 || p + 4 + n > to) continue;
      let q = p + 4;
      while (q < p + 4 + n && (b[q] >= 32 || b[q] === 9 || b[q] === 10 || b[q] === 13)) q++;
      // A zero may end the text.
      if (q < p + 3 + n || (q < p + 4 + n && b[q])) continue;
      const parts = word(p + 4, q - p - 4).split(';').map((x) => x.trim()), other = parts.some((x) => x.startsWith('puncher_style=') && x !== 'puncher_style=edge');
      if (parts.some((x) => x.startsWith('effect=') && x !== 'effect=none' && (x !== 'effect=puncher' || (!other && !holes)))) return true;
    }
    return false;
  };
  /** The last style before an outline: the line colour stands ahead of the word "cut", the fill behind the shape of line ends and corners */
  const style = (from: number, to: number): Style => {
    let line: string | null = null, fill: string | null = null, own = 0, ends = 0;
    for (let p = from; p + 4 < to; p++) {
      if (b[p] === 99 && b[p + 1] === 117 && b[p + 2] === 116 && p >= from + 34 && b[p - 9] === 1 && b[p - 34] === 1) { const n = v.getUint32(p - 4, true); if (n >= 3 && n <= 32) line = hex(p - 33) ?? line; }
      if (b[p + 1] || b[p + 2] || b[p + 3] || b[p] < 3 || b[p] > 16) continue;
      const a = name(p, to), z = a && b[a] <= 1 ? name(a + 1, to) : 0;
      if (!z) continue;
      own = p; ends = z;
      fill = b[z] === 1 && z + 17 <= to ? hex(z + 1) : null;
    }
    if (!own) return { line, fill, cut: true, filling: 0, dashes: null, holes: null, pattern: false };
    const holes = holesIn(ends, to);
    return { line, fill, cut: isCut(own, from), filling: b[ends], dashes: dashesIn(ends, to), holes, pattern: patternIn(ends, to, holes) };
  };

  const found: ({ contours: Contour[] } & Style)[] = [];
  let nodes = 0, pieces = 0, bends = 0, frames = false, patterns = false, last = d + MAGIC + 5;
  /** Counts holes and dashes before they are made: a tiny distance would yield millions */
  const take = (n: number) => { if (!((pieces += n) <= MAX_PIECES)) throw tooMany(); };
  for (let p = last; p < root; p++) {
    const to = block(p, root), all = to ? outline(p, to) : null;
    if (!all) continue;
    const contours = all.filter((c) => c.nodes.length > 1);
    // An empty outline belongs to a layer or a container and has nothing to cut.
    if (contours.length) {
      const s = style(last, p);
      // The frame of a picture is no line of the design, unless it is set to be cut.
      if (s.filling === 5 && !s.cut) frames = true;
      else {
        let lines = contours;
        if (s.cut && (s.holes || s.dashes)) {
          // Following a curve takes up to 400 points, so their number is limited before that. A straight line adds one.
          if ((bends += contours.reduce((n, c) => n + segments(c).filter(([a, z]) => a.ho || z.hi).length, 0)) > MAX_BENDS) throw tooMany();
          lines = contours.flatMap((c) => (s.holes ? punch(c, s.holes, take) : dashed(c, s.dashes!, take)));
          // Nothing a blade could cut: a solid cut would sever a fold, so the line is kept but not cut.
          if (!lines.length) { lines = contours; s.cut = false; s.filling = 0; }
        }
        if (s.cut && s.pattern) patterns = true;
        nodes += lines.reduce((n, c) => n + c.nodes.length, 0);
        if (found.length >= MAX_SHAPES || nodes > MAX_NODES) throw tooMany();
        found.push({ ...s, contours: lines });
      }
    }
    last = to; p = to - 1;
  }
  // Many people leave all lines red and tell the vinyls apart by the filling.
  const cut = found.filter((f) => f.cut), byFill = new Set(cut.map((f) => f.line)).size < 2 && new Set(cut.map((f) => f.fill)).size > 1;
  const items: ImportedItem[] = found.map((f) => ({ contours: f.contours, name: '', color: (byFill || !f.cut ? f.fill ?? f.line : f.line ?? f.fill) ?? '#000000', ...(f.cut ? {} : { action: f.filling ? 'print' as const : 'off' as const }) }));
  const page = () => { const a = block(d + MAGIC + 5, root), z = a && block(a, root), at = a + 5 + 0x29; if (!z || at + 8 > z) return null; const w = num(at), h = num(at + 4); return w > 1 && h > 1 && w < 1e4 && h < 1e4 ? { w, h } : null; };
  const size = page();
  return { items, width: size?.w ?? 0, height: size?.h ?? 0, warnings: [...(pictures || frames ? ['image'] : []), ...(patterns ? ['pattern'] : [])] };
}
