import type { Pt } from './types';
import { boxOfPts, insideRings, polyArea } from './geometry';
import { offsetRings } from './boolean';

export interface Placement { index: number; dx: number; dy: number; angle: number }
interface Mask { w: number; h: number; rows: Int32Array; minX: number; minY: number; angle: number }

const rot = (r: Pt[][], deg: number): Pt[][] => {
  const a = (deg * Math.PI) / 180, c = Math.round(Math.cos(a) * 1e12) / 1e12, s = Math.round(Math.sin(a) * 1e12) / 1e12;
  return r.map((p) => p.map(([x, y]) => [c * x - s * y, s * x + c * y] as Pt));
};

/**
 * True shape nesting on a bit grid: every part is grown by half the spacing, rasterised and
 * dropped into the first free spot from the top left. Not optimal, but fast and predictable.
 * Returned moves rotate about the origin first and translate afterwards.
 */
export function nest(parts: Pt[][][], sheet: { w: number; h: number }, spacing: number, margin: number, angles: number[]): { placed: Placement[]; failed: number[] } {
  const res = Math.max(0.5, Math.sqrt((sheet.w * sheet.h) / 200000));
  const W = Math.floor((sheet.w - 2 * margin + spacing) / res), H = Math.floor((sheet.h - 2 * margin + spacing) / res);
  const words = Math.ceil(Math.max(1, W) / 32) + 1, occ = new Int32Array(words * Math.max(1, H));
  const origin = margin - spacing / 2;
  const order = parts.map((p, i) => ({ i, a: (() => { const b = boxOfPts(p); return b ? b.w * b.h : 0; })() })).sort((a, b) => b.a - a.a);
  const placed: Placement[] = [], failed: number[] = [], cache = new Map<string, Mask[]>();

  const masks = (part: Pt[][]): Mask[] => {
    // Copies share their outline, so masks are only computed once per distinct shape.
    const b0 = boxOfPts(part)!;
    const key = part.map((p) => p.length + ':' + p.map(([x, y]) => (x - b0.x).toFixed(2) + ',' + (y - b0.y).toFixed(2)).join(' ')).join('|');
    const hit = cache.get(key);
    const base = hit ?? angles.flatMap((angle) => {
      const local = part.map((p) => p.map(([x, y]) => [x - b0.x, y - b0.y] as Pt));
      const grown = offsetRings(rot(local, angle).map((r) => ({ closed: r.length > 2, nodes: r.map(([x, y]) => ({ x, y })) })), spacing / 2 + res * 0.71).filter((r) => polyArea(r) > 0);
      const b = boxOfPts(grown);
      if (!b) return [];
      const w = Math.ceil(b.w / res), h = Math.ceil(b.h / res), mw = Math.ceil(w / 32), rows = new Int32Array(mw * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (insideRings(b.x + (x + 0.5) * res, b.y + (y + 0.5) * res, grown)) rows[y * mw + (x >> 5)] |= 1 << (x & 31);
      return { w, h, rows, minX: b.x, minY: b.y, angle };
    });
    if (!hit) cache.set(key, base);
    return base.map((m) => { const [ox, oy] = rot([[[b0.x, b0.y]]], m.angle)[0][0]; return { ...m, minX: m.minX + ox, minY: m.minY + oy }; });
  };
  const collides = (m: Mask, px: number, py: number) => {
    const mw = Math.ceil(m.w / 32), sh = px & 31, wo = px >> 5;
    for (let y = 0; y < m.h; y++) for (let k = 0; k < mw; k++) {
      const v = m.rows[y * mw + k];
      if (!v) continue;
      const at = (py + y) * words + wo + k;
      if (occ[at] & (v << sh) || (sh && occ[at + 1] & (v >>> (32 - sh)))) return true;
    }
    return false;
  };
  for (const { i } of order) {
    if (!boxOfPts(parts[i])) { failed.push(i); continue; }
    let best: { m: Mask; x: number; y: number; score: number } | null = null;
    for (const m of masks(parts[i])) {
      scan: for (let y = 0; y + m.h <= H; y++) {
        if (best && y + m.h > best.score) break;
        for (let x = 0; x + m.w <= W; x++) if (!collides(m, x, y)) { best = { m, x, y, score: y + m.h }; break scan; }
      }
    }
    if (!best) { failed.push(i); continue; }
    const { m, x, y } = best, mw = Math.ceil(m.w / 32), sh = x & 31;
    for (let r = 0; r < m.h; r++) for (let k = 0; k < mw; k++) {
      const v = m.rows[r * mw + k], at = (y + r) * words + (x >> 5) + k;
      occ[at] |= v << sh;
      if (sh) occ[at + 1] |= v >>> (32 - sh);
    }
    placed.push({ index: i, angle: m.angle, dx: origin + x * res - m.minX, dy: origin + y * res - m.minY });
  }
  return { placed, failed };
}
