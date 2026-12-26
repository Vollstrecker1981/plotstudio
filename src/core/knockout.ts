import type { Contour, DesignObject, Doc } from './types';
import { boxOfContours, IDENTITY, polyToContour } from './geometry';
import { booleanRings, offsetRings, refit } from './boolean';
import { objectContours } from './shapes';

/** Films that lie on each other are safe from gaps with this much of the lower one underneath. */
export const OVERLAP = 1;
const cache = new WeakMap<Doc, Doc>();
/** Layers that count: each is a film of its own, the first one lies on top */
export const filmLayers = (doc: Doc) => doc.layers.filter((l) => l.visible && l.action === 'cut' && doc.objects.some((o) => o.layerId === l.id && o.type !== 'image' && o.contours.some((c) => c.closed)));
type Area = { cs: Contour[]; b: { x: number; y: number; w: number; h: number } };
const areaOf = (o: DesignObject): Area | null => { const cs = objectContours(o).filter((c) => c.closed), b = boxOfContours(cs); return b && { cs, b }; };
const touch = (a: Area['b'], b: Area['b']) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Whether films overlap at all, which is when the switch is worth showing */
export function overlaps(doc: Doc): boolean {
  const films = filmLayers(doc).map((l) => doc.objects.filter((o) => o.layerId === l.id && o.type !== 'image').map(areaOf).filter((x) => x !== null));
  return films.some((lower, i) => lower.some((a) => films.slice(0, i).flat().some((b) => touch(a.b, b.b) && booleanRings('intersect', a.cs, [b.cs]).length > 0)));
}
/** The document as it is cut: lower films without the area that is hidden under others, but for a narrow edge. The design itself stays whole. */
export function knockOut(doc: Doc): Doc {
  if (!doc.job.separate || !doc.job.knockout) return doc;
  const known = cache.get(doc);
  if (known) return known;
  const edge = doc.job.knockout, films = filmLayers(doc), changed = new Map<string, DesignObject | null>();
  let above: Area[] = [];
  for (const l of films) {
    const own = doc.objects.filter((o) => o.layerId === l.id && o.type !== 'image'), areas = own.map(areaOf);
    if (above.length) own.forEach((o, i) => {
      const a = areas[i], over = a && above.filter((x) => touch(a.b, x.b));
      if (!a || !over?.length) return;
      const hole = offsetRings(booleanRings('union', over[0].cs, over.slice(1).map((x) => x.cs)).map((p) => polyToContour(p, true)), -edge).map((p) => polyToContour(p, true));
      if (!hole.length || !booleanRings('intersect', a.cs, [hole]).length) return;
      const rest = refit(booleanRings('subtract', a.cs, [hole]), 0.3), lines = objectContours(o).filter((c) => !c.closed);
      const { id, name, layerId, groupId, fill } = o;
      changed.set(o.id, rest.length + lines.length ? { id, name, layerId, groupId, ...(fill ? { fill } : {}), type: 'path', matrix: IDENTITY, contours: [...rest, ...lines] } : null);
    });
    above = [...above, ...areas.filter((x) => x !== null)];
  }
  const out = changed.size ? { ...doc, objects: doc.objects.flatMap((o) => { const c = changed.get(o.id); return c === undefined ? [o] : c ? [c] : []; }) } : doc;
  cache.set(doc, out);
  return out;
}
