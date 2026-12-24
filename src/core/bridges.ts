import type { Contour, Pt } from './types';
import { boxOfPts, insideRings, polyArea, polyToContour } from './geometry';
import { booleanRings, closedRings, refit } from './boolean';

/** Where a vertical line crosses the rings, from top to bottom */
function crossings(rings: Pt[][], x: number): number[] {
  const out: number[] = [];
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const [ax, ay] = r[i], [bx, by] = r[(i + 1) % r.length];
    if (ax > x !== bx > x) out.push(ay + ((x - ax) / (bx - ax)) * (by - ay));
  }
  return out.sort((a, b) => a - b);
}
const isHole = (r: Pt[], all: Pt[][]) => { const [x, y] = r[0]; return all.filter((q) => q !== r && insideRings(x, y, [q])).length % 2 === 1; };

/**
 * Stencil bridges: narrow gaps above and below every counter, as in stencil lettering. They tie the inside of an "a" or
 * "o" to the material around it, so it does not fall out. Counters smaller than a bridge could not be held and are closed.
 */
export function addBridges(cs: Contour[], width: number): Contour[] {
  if (!(width > 0)) return cs;
  const open = cs.filter((c) => !c.closed);
  let rings = booleanRings('union', cs, []);
  rings = rings.filter((r, _, all) => { const b = boxOfPts([r])!; return !((b.w < width || b.h < width * 0.6) && isHole(r, all)); });
  const start = rings;
  // A bridge may lead into the next counter (B, 8). What is still closed gets its turn in the next round.
  for (let round = 0; round < 5; round++) {
    const cuts: Contour[] = [];
    for (const hole of rings.filter((r, _, all) => isHole(r, all))) {
      const b = boxOfPts([hole])!, spots: { top: number; bottom: number; up: number; down: number; x: number; cost: number }[] = [];
      for (let i = -4; i <= 4; i++) {
        const x = b.x + b.w / 2 + (i / 4) * Math.max(0, b.w / 2 - width / 2) * 0.7 + 1e-6, own = crossings([hole], x), all = crossings(rings, x);
        if (own.length < 2) continue;
        // The tallest part of the counter on this line
        let k = 0;
        for (let j = 0; j + 1 < own.length; j += 2) if (own[j + 1] - own[j] > own[k + 1] - own[k]) k = j;
        const top = own[k], bottom = own[k + 1], above = all.filter((y) => y < top - 1e-6).pop(), below = all.find((y) => y > bottom + 1e-6);
        if (above === undefined || below === undefined) continue;
        const up = top - above, down = below - bottom;
        spots.push({ top, bottom, up, down, x, cost: up + down + Math.abs(i) * 0.12 * b.w });
      }
      const s = spots.sort((p, q) => p.cost - q.cost)[0];
      if (!s) continue;
      const mid = (s.top + s.bottom) / 2, l = s.x - width / 2, r = s.x + width / 2;
      // The edge outside is rarely level, so look at both sides of the bridge as well.
      const reach = (from: number, dir: 1 | -1, len: number) => Math.max(len, ...[l, r].map((x) => { const ys = crossings(rings, x).filter((y) => (y - from) * dir > 0).map((y) => (y - from) * dir).sort((p, q) => p - q), inner = crossings([hole], x).filter((y) => (y - mid) * dir > 0).map((y) => (y - from) * dir); const edge = ys.find((y) => y > Math.max(1e-6, ...inner) + 1e-6); return edge !== undefined && edge < len + width ? edge : 0; })) + 0.02;
      // One bridge is enough when the way to the other side is much longer, as in "A" or "4".
      const y0 = s.up <= s.down * 3 ? s.top - reach(s.top, -1, s.up) : mid, y1 = s.down <= s.up * 3 ? s.bottom + reach(s.bottom, 1, s.down) : mid;
      cuts.push(polyToContour([[l, y0], [r, y0], [r, y1], [l, y1]], true));
    }
    if (!cuts.length) break;
    rings = booleanRings('subtract', rings.map((r) => polyToContour(r, true)), cuts.map((c) => [c]));
  }
  // Slivers beside a bridge would only tear.
  return rings === start && start.length === closedRings(cs).length ? cs : [...refit(rings.filter((r) => Math.abs(polyArea(r)) > width * width * 0.15)), ...open];
}
