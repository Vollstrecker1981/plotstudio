import { describe, expect, it } from 'vitest';
import type { Contour, Doc } from '../src/core/types';
import { parsePath } from '../src/core/geometry';
import { othersOf, snapLines, snapPoint } from '../src/core/snap';

const square = parsePath('M10 10H50V50H10Z');

describe('snapping points to paths', () => {
  it('prefers a corner, then takes the line, and leaves everything else alone', () => {
    expect(snapPoint([12, 11], square, 3)).toEqual({ p: [10, 10], on: 'node' });
    expect(snapPoint([30, 11.5], square, 3)).toEqual({ p: [30, 10], on: 'line' });
    expect(snapPoint([8, 30], square, 3)).toEqual({ p: [10, 30], on: 'line' }); // the closing side counts too
    expect(snapPoint([30, 30], square, 3)).toBeNull();
    expect(snapPoint([30, 5], square, 3)).toBeNull();
    expect(snapPoint([0, 0], [], 3)).toBeNull();
  });
  it('does not close an open path', () => {
    expect(snapPoint([10.5, 30], parsePath('M10 10H50V50H10'), 3)).toBeNull();
  });
  it('lands exactly on a curve', () => {
    const k = 20 * 0.5522847498, arc = parsePath(`M20 0C20 ${k} ${k} 20 0 20`);
    for (const deg of [5, 20, 45, 71, 85]) {
      const r = (deg * Math.PI) / 180, s = snapPoint([21 * Math.cos(r), 21 * Math.sin(r)], arc, 1.7)!;
      expect(s.on).toBe('line');
      expect(Math.hypot(...s.p)).toBeCloseTo(20, 1);
      expect(Math.atan2(s.p[1], s.p[0])).toBeCloseTo(r, 2);
    }
  });
  it('survives two nodes on the same spot', () => {
    const c: Contour = { closed: true, nodes: [{ x: 5, y: 5 }, { x: 5, y: 5 }] };
    expect(snapPoint([5.5, 5], [c], 1)).toEqual({ p: [5, 5], on: 'node' });
  });
  it('a dragged node does not catch on its own neighbours', () => {
    const own = othersOf(square[0], 0, [10, 10], 5);
    expect(snapPoint([30, 10.5], own, 3)).toBeNull(); // this side moves along
    expect(snapPoint([49, 30], own, 3)).toEqual({ p: [50, 30], on: 'line' }); // this one stays
    expect(snapPoint([49, 49], own, 3)).toEqual({ p: [50, 50], on: 'node' });
    // Finely traced: a millimetre between nodes, all of them within reach
    const fine: Contour = { closed: false, nodes: Array.from({ length: 41 }, (_, i) => ({ x: i, y: 0 })) };
    expect(snapPoint([21, 0.5], othersOf(fine, 20, [20, 0], 6), 3)).toBeNull();
    expect(snapPoint([30, 0.5], othersOf(fine, 20, [20, 0], 6), 3)).toEqual({ p: [30, 0], on: 'node' });
    // The ends of an open path can meet
    expect(snapPoint([0.4, 1], othersOf(fine, 40, [40, 0], 6), 3)).toEqual({ p: [0, 0], on: 'node' });
  });
  it('knows where objects lie, and ignores hidden layers and pictures', () => {
    const o = { id: 'a', type: 'path', layerId: 'l', matrix: [2, 0, 0, 2, 100, 0], contours: square }, doc = (visible: boolean) => ({ layers: [{ id: 'l', visible, locked: true }], objects: [o, { ...o, id: 'b', type: 'image' }] }) as unknown as Doc;
    expect(snapPoint([121, 19], snapLines(doc(true)), 3)).toEqual({ p: [120, 20], on: 'node' });
    expect(snapLines(doc(true))).toHaveLength(1);
    expect(snapLines(doc(false))).toEqual([]);
    expect(snapLines(doc(true), 'a')).toEqual([]);
  });
});
