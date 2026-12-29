import { describe, expect, it } from 'vitest';
import { emptyDoc } from '../src/core/commands';
import { IDENTITY, parsePath, translate } from '../src/core/geometry';
import { marquee, marqueeIds } from '../src/core/marquee';
import { shapeContours } from '../src/core/shapes';
import type { DesignObject } from '../src/core/types';

const path = (id: string, d: string): DesignObject => ({
  id, name: id, type: 'path', layerId: 'cut', contours: parsePath(d), matrix: IDENTITY,
});
const square = path('square', 'M10 10H30V30H10Z');
const other = { ...square, id: 'other', matrix: translate(15, 0) };
const doc = { ...emptyDoc(), objects: [square, other] };

describe('directional selection', () => {
  it('uses the horizontal direction, includes the boundary and respects transforms', () => {
    for (const [y, v] of [[10, 30], [30, 10]]) {
      expect(marqueeIds(doc, marquee([10, y], [30, v]))).toEqual(['square']);
      expect(marqueeIds(doc, marquee([30, y], [10, v]))).toEqual(['square', 'other']);
    }
  });

  it('encloses groups as a whole and can touch just one member', () => {
    const group = { ...doc, objects: doc.objects.map((o) => ({ ...o, groupId: 'g' })) };
    expect(marqueeIds(group, marquee([0, 0], [31, 31]))).toEqual([]);
    expect(marqueeIds(group, marquee([0, 0], [45, 31]))).toEqual(['square', 'other']);
    expect(marqueeIds(group, marquee([10, 20], [0, 0]))).toEqual(['square', 'other']);
  });

  it('hits a segment between nodes without closing open paths or selecting empty corners', () => {
    const line = path('line', 'M0 0L100 100H0');
    const drawing = { ...doc, objects: [line] };
    expect(marqueeIds(drawing, marquee([52, 48], [48, 52]))).toEqual(['line']);
    expect(marqueeIds(drawing, marquee([52, 0], [48, 20]))).toEqual([]);
    expect(marqueeIds(drawing, marquee([5, 48], [-5, 52]))).toEqual([]);
  });

  it('tests the actual curves and holes of a compound path', () => {
    const ring = { ...square, contours: [20, 10].flatMap((w) => shapeContours({ kind: 'ellipse', w, h: w })) };
    const drawing = { ...doc, objects: [ring] };
    expect(marqueeIds(drawing, marquee([11, 9], [9, 11]))).toEqual([]);
    expect(marqueeIds(drawing, marquee([1, 1], [-1, -1]))).toEqual([]);
    expect(marqueeIds(drawing, marquee([9, 6], [6, 9]))).toEqual(['square']);
    expect(marqueeIds(drawing, marquee([8, 1], [6, -1]))).toEqual(['square']);
  });

  it('uses the rotated image, even though it has no cutting path', () => {
    const image: DesignObject = { ...square, type: 'image', contours: [], image: { href: '', w: 10, h: 10 }, matrix: [1, 1, -1, 1, 10, 0] };
    const drawing = { ...doc, objects: [image] };
    expect(marqueeIds(drawing, marquee([3, 0], [0, 3]))).toEqual([]);
    expect(marqueeIds(drawing, marquee([3, 7], [0, 12]))).toEqual([image.id]);
    expect(marqueeIds(drawing, marquee([0, 0], [20, 20]))).toEqual([image.id]);
  });

  it('skips locked or hidden layers in both directions', () => {
    for (const patch of [{ visible: false }, { locked: true }]) {
      const drawing = { ...doc, layers: [{ ...doc.layers[0], ...patch }] };
      expect(marqueeIds(drawing, marquee([0, 0], [50, 50]))).toEqual([]);
      expect(marqueeIds(drawing, marquee([50, 50], [0, 0]))).toEqual([]);
    }
  });
});
