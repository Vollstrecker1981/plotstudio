import type { Contour, DesignObject, ShapeParams } from './types';
import { parsePath, transformContours } from './geometry';
import { stoneHoles } from './stones';

/** Shapes are built around the origin so that rotating and scaling feel natural. */
export function shapeContours(s: ShapeParams): Contour[] {
  switch (s.kind) {
    case 'rect': {
      const w = s.w / 2, h = s.h / 2, r = Math.max(0, Math.min(s.radius, w, h));
      if (!r) return parsePath(`M${-w} ${-h}H${w}V${h}H${-w}Z`);
      return parsePath(`M${-w + r} ${-h}H${w - r}A${r} ${r} 0 0 1 ${w} ${-h + r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${-w + r}A${r} ${r} 0 0 1 ${-w} ${h - r}V${-h + r}A${r} ${r} 0 0 1 ${-w + r} ${-h}Z`);
    }
    case 'ellipse': {
      const a = s.w / 2, b = s.h / 2;
      return parsePath(`M${-a} 0A${a} ${b} 0 0 1 ${a} 0A${a} ${b} 0 0 1 ${-a} 0Z`);
    }
    case 'polygon': return [ring(Math.max(3, Math.round(s.sides)), () => s.r)];
    case 'star': return [ring(Math.max(3, Math.round(s.points)) * 2, (i) => (i % 2 ? s.r * s.inner : s.r))];
    case 'heart':
      // Drawn in a 2x1.8 box, then stretched
      return transformContours(parsePath('M0 -0.5C-0.25 -1 -1 -1 -1 -0.35C-1 0.2 -0.45 0.5 0 0.9C0.45 0.5 1 0.2 1 -0.35C1 -1 0.25 -1 0 -0.5Z'), [s.w / 2, 0, 0, s.h / 1.8, 0, 0]);
    case 'line': return parsePath(`M${-s.length / 2} 0H${s.length / 2}`);
  }
}
function ring(n: number, r: (i: number) => number): Contour {
  return {
    closed: true,
    nodes: Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 2 * Math.PI - Math.PI / 2;
      return { x: Math.cos(a) * r(i), y: Math.sin(a) * r(i) };
    }),
  };
}
/** Consists of lines only, like writing in a single-line font: nothing to cut out, nothing to print as an area */
export const onlyLines = (o: DesignObject) => o.type !== 'image' && o.contours.length > 0 && o.contours.every((c) => !c.closed);
/** The outline of an object on the sheet, as it was drawn or written */
export const ownContours = (o: DesignObject): Contour[] => transformContours(o.contours, o.matrix);
/** What the machine follows: the outline, or the holes for the stones that take its place */
export const objectContours = (o: DesignObject): Contour[] => (o.stones ? stoneHoles(o) : ownContours(o));
