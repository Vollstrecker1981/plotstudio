import type { Box, DesignObject, Doc, Pt } from './types';
import { objectBox, selectionContours, units } from './commands';
import { flatten, insideRings } from './geometry';
import { within } from './region';

export function marquee([x, y]: Pt, [u, v]: Pt) {
  return { x: Math.min(x, u), y: Math.min(y, v), w: Math.abs(u - x), h: Math.abs(v - y), crossing: u < x };
}

/** Clip the segment's parameter interval to both axes, including contact at the edge. */
function touches(a: Pt, b: Pt, r: Box): boolean {
  let lo = 0, hi = 1;
  for (let i = 0; i < 2; i++) {
    const min = i ? r.y : r.x, max = min + (i ? r.h : r.w), d = b[i] - a[i];
    if (d === 0) {
      if (a[i] < min || a[i] > max) return false;
      continue;
    }
    const t0 = (min - a[i]) / d, t1 = (max - a[i]) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
    if (lo > hi) return false;
  }
  return true;
}

function crosses(o: DesignObject, r: Box): boolean {
  const rings: Pt[][] = [];
  for (const c of selectionContours(o)) {
    const line = flatten(c);
    if (line.some((p, i) => touches(line[i - 1] ?? p, p, r))) return true;
    if (c.closed) rings.push(line);
  }
  return insideRings(r.x, r.y, rings);
}

/** Drag right to enclose a whole group, left to touch any of its paths. */
export function marqueeIds(doc: Doc, r: ReturnType<typeof marquee>): string[] {
  const allowed = new Set(doc.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));
  const enclosed = (o: DesignObject) => { const b = objectBox(o); return b && within(b, r, 0); };
  return units(doc.objects).filter((group) => group.every((o) => allowed.has(o.layerId)) &&
    (r.crossing ? group.some((o) => crosses(o, r)) : group.every(enclosed))).flat().map((o) => o.id);
}
