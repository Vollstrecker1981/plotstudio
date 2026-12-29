import type { Pt, Scrap } from './types';
import { insideRings } from './geometry';
import { largestRect } from './matphoto';

const side = (a: Pt, b: Pt, c: Pt) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const crossing = (p: Pt[]) => p.some((a, i) => p.some((c, j) => {
  const b = p[(i + 1) % p.length], d = p[(j + 1) % p.length];
  return j > i + 1 && !(i === 0 && j === p.length - 1) && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}));

const onEdge = (x: number, y: number, p: Pt[]) => p.some(([ax, ay], i) => {
  const [bx, by] = p[(i + 1) % p.length], dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + k * dx - x, ay + k * dy - y) < 0.01;
});

/**
 * The leftover piece whose corners somebody pointed at with the cutter. Two corners are opposite ones of a rectangle, more
 * are its outline in the order they were shown; a row that crosses itself is taken as going around once.
 * Null while the corners do not yet make a piece of 1 × 1 cm.
 */
export function pieceFrom(corners: Pt[]): Scrap | null {
  if (corners.length < 2) return null;
  const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  if (corners.length === 2) return w >= 10 && h >= 10 ? { x, y, w, h } : null;
  const cx = xs.reduce((a, b) => a + b) / xs.length, cy = ys.reduce((a, b) => a + b) / ys.length;
  const ring = crossing(corners) ? [...corners].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)) : corners;
  // The largest upright rectangle inside, on a grid of 1 mm: a cell counts if all its corners lie on the piece.
  const x0 = Math.ceil(x - 1e-6), y0 = Math.ceil(y - 1e-6), W = Math.floor(x + w + 1e-6) - x0, H = Math.floor(y + h + 1e-6) - y0;
  if (W < 10 || H < 10) return null;
  const node = Array.from({ length: (W + 1) * (H + 1) }, (_, i) => { const px = x0 + (i % (W + 1)), py = y0 + Math.floor(i / (W + 1)); return onEdge(px, py, ring) || insideRings(px, py, [ring]); });
  const cell = (i: number) => { const a = Math.floor(i / W) * (W + 1) + (i % W); return node[a] && node[a + 1] && node[a + W + 1] && node[a + W + 2]; };
  const r = largestRect(cell, W, { x0: 0, y0: 0, x1: W - 1, y1: H - 1 });
  return r.w >= 10 && r.h >= 10 ? { x: x0 + r.x, y: y0 + r.y, w: r.w, h: r.h, shape: [ring] } : null;
}
