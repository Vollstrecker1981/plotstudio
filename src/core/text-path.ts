import type { Matrix, Pt, TextPath } from './types';
import { flatten, parsePath, polyLength } from './geometry';

/** Finds the place of a letter: `s` along the line, `up` away from it. The result turns the letter around the middle of its foot. */
export type Track = (s: number, up: number) => Matrix;

const place = (p: Pt, [dx, dy]: Pt, up: number): Matrix => { const l = Math.hypot(dx, dy) || 1, c = dx / l, s = dy / l; return [c, s, -s, c, p[0] + s * up, p[1] - c * up]; };

/** Position and direction on a polyline. Past the ends the line goes on straight, closed ones start over. */
function follow(line: Pt[], closed: boolean, soft: number) {
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = at[at.length - 1];
  const point = (s0: number): Pt => {
    const s = closed ? ((s0 % total) + total) % total : s0;
    let lo = 0, hi = line.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m; }
    const len = at[hi] - at[lo] || 1, f = (s - at[lo]) / len, [a, b] = [line[lo], line[hi]];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  // The direction is taken over the width of a letter, so that it does not jump at corners.
  return { total, at: (s: number): [Pt, Pt] => { const a = point(s - soft), b = point(s + soft); return [point(s), [b[0] - a[0], b[1] - a[1]]]; } };
}

/** Longest line of a drawing, running the way people read: left to right, closed ones clockwise from the top */
export function guideLine(d: string, flip = false): { line: Pt[]; closed: boolean } | null {
  let best: { line: Pt[]; closed: boolean } | null = null, max = 0;
  for (const c of parsePath(d)) { const line = flatten(c, 0.02).filter((p, i, l) => !i || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 1e-6), n = polyLength(line); if (n > max && line.length > 1) { max = n; best = { line, closed: c.closed }; } }
  if (!best || !(max > 0.5)) return null;
  let { line } = best;
  if (best.closed) {
    let area = 0;
    line.forEach(([x, y], i) => { const [u, v] = line[(i + 1) % line.length]; area += x * v - u * y; });
    if (area < 0) line = [...line].reverse();
    // The middle of the upper edge, not one of its corners
    const box = line.reduce((b, [x, y]) => [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], y)], [Infinity, -Infinity, Infinity]), cx = (box[0] + box[1]) / 2;
    const ring = line.slice(0, -1);
    let cut: { i: number; p: Pt } | null = null;
    ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; if ((a[0] - cx) * (b[0] - cx) <= 0 && a[0] !== b[0]) { const y = a[1] + ((b[1] - a[1]) * (cx - a[0])) / (b[0] - a[0]); if (!cut || y < cut.p[1]) cut = { i, p: [cx, y] }; } });
    const c = cut as { i: number; p: Pt } | null;
    if (c) line = [c.p, ...ring.slice(c.i + 1), ...ring.slice(0, c.i + 1), c.p];
  } else if (line[0][0] > line[line.length - 1][0]) line = [...line].reverse();
  return { line: flip ? [...line].reverse() : line, closed: best.closed };
}

/**
 * Where the letters of a text stand. `width` is the length of the text line; `s` runs from 0 to `width` along it.
 * Returns null if the line cannot be used, the text is straight then.
 */
export function trackOf(path: TextPath, align: 'left' | 'center' | 'right', size: number): ((width: number) => Track) | null {
  const shift = align === 'center' ? 0.5 : align === 'right' ? 1 : 0;
  if (path.kind === 'circle') {
    const r = path.d / 2;
    if (!(r > 0)) return null;
    // On the lower half the letters stand upright and look at the centre.
    return (width) => (s, up) => { const a = (s - width / 2) / r; return path.bottom ? place([Math.sin(a) * r, Math.cos(a) * r], [Math.cos(a), -Math.sin(a)], up) : place([Math.sin(a) * r, -Math.cos(a) * r], [Math.cos(a), Math.sin(a)], up); };
  }
  if (path.kind === 'wave') {
    const { height: h, length: len } = path;
    if (!(len > 0)) return null;
    return (width) => {
      const reach = width + len, line: Pt[] = [], n = Math.min(20000, Math.ceil((2 * reach) / (len / 48)));
      for (let i = 0; i <= n; i++) { const x = -reach + (2 * reach * i) / n; line.push([x, (-h / 2) * Math.sin((2 * Math.PI * x) / len)]); }
      const f = follow(line, false, size * 0.15);
      return (s, up) => { const [p, d] = f.at(f.total / 2 + s - width * shift); return place(p, d, up); };
    };
  }
  const g = guideLine(path.d, path.flip);
  if (!g) return null;
  const f = follow(g.line, g.closed, size * 0.2);
  return (width) => (s, up) => { const [p, d] = f.at((path.shift ?? 0) + s + (g.closed ? -width * shift : (f.total - width) * shift)); return place(p, d, up + (path.gap ?? 0)); };
}
