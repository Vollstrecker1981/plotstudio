import type { Contour, PathNode } from './types';
import type { ImportedItem, ImportResult } from './svg-import';

/**
 * Outlines from Silhouette Studio documents (.studio3 and the older .studio).
 * Written from the format notes of studio3svg (Zayd Mulani, MIT) and craft-silhouette-studio (MIT or Apache-2.0).
 * A document is a tree of blocks: 0x01, u32 size (counts itself), content. Every object stores its finished
 * outline on the page in mm. Nothing outside such a block with matching lengths is ever taken for an outline,
 * and protected designs from the store are refused, never decoded.
 */
const MAGIC = 13, HEADER = 0x400, SIZES = 0x10, MAX_BYTES = 64 << 20, MAX_SHAPES = 20000, MAX_NODES = 2_000_000, FAR = 1e5;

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
  /** Colours of the last style before an outline: the line stands ahead of the word "cut", the fill behind the shape of line ends and corners */
  const style = (from: number, to: number) => {
    let line: string | null = null, fill: string | null = null;
    for (let p = from; p + 4 < to; p++) {
      if (b[p] === 99 && b[p + 1] === 117 && b[p + 2] === 116 && p >= from + 34 && b[p - 9] === 1 && b[p - 34] === 1) { const n = v.getUint32(p - 4, true); if (n >= 3 && n <= 32) line = hex(p - 33) ?? line; }
      if (b[p + 1] || b[p + 2] || b[p + 3] || b[p] < 3 || b[p] > 16) continue;
      const a = name(p, to), z = a && b[a] === 1 ? name(a + 1, to) : 0;
      if (z && b[z] === 0) fill = null; else if (z && b[z] === 1 && z + 17 <= to) fill = hex(z + 1) ?? fill;
    }
    return { line, fill };
  };

  const found: { contours: Contour[]; line: string | null; fill: string | null }[] = [];
  let nodes = 0, last = d + MAGIC + 5;
  for (let p = last; p < root; p++) {
    const to = block(p, root), all = to ? outline(p, to) : null;
    if (!all) continue;
    const contours = all.filter((c) => c.nodes.length > 1);
    // An empty outline belongs to a layer or a container and has nothing to cut.
    if (contours.length) {
      nodes += contours.reduce((s, c) => s + c.nodes.length, 0);
      if (found.length >= MAX_SHAPES || nodes > MAX_NODES) throw new Error('Die Datei enthält zu viele Konturen / too many outlines');
      found.push({ contours, ...style(last, p) });
    }
    last = to; p = to - 1;
  }
  // Many people leave all lines red and tell the vinyls apart by the filling.
  const byFill = new Set(found.map((f) => f.line)).size < 2 && new Set(found.map((f) => f.fill)).size > 1;
  const items: ImportedItem[] = found.map((f) => ({ contours: f.contours, name: '', color: (byFill ? f.fill ?? f.line : f.line ?? f.fill) ?? '#000000' }));
  const page = () => { const a = block(d + MAGIC + 5, root), z = a && block(a, root), at = a + 5 + 0x29; if (!z || at + 8 > z) return null; const w = num(at), h = num(at + 4); return w > 1 && h > 1 && w < 1e4 && h < 1e4 ? { w, h } : null; };
  const size = page();
  return { items, width: size?.w ?? 0, height: size?.h ?? 0, warnings: pictures ? ['image'] : [] };
}
