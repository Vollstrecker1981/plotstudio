import { describe, expect, it } from 'vitest';
import { pieceFrom } from '../src/core/locate';
import { insideRings } from '../src/core/geometry';
import type { Pt } from '../src/core/types';

describe('a piece from the corners shown with the cutter', () => {
  it('takes two corners as a rectangle, in any order', () => {
    expect(pieceFrom([[30, 40], [130, 120]])).toEqual({ x: 30, y: 40, w: 100, h: 80 });
    expect(pieceFrom([[130, 40], [30, 120]])).toEqual({ x: 30, y: 40, w: 100, h: 80 });
  });
  it('waits until there is a piece to speak of', () => {
    for (const l of [[], [[5, 5]], [[5, 5], [12, 80]], [[5, 5], [50, 5], [90, 5]]] as Pt[][]) expect(pieceFrom(l)).toBeNull();
  });
  it('follows more corners and finds the largest rectangle inside', () => {
    const four: Pt[] = [[20, 20], [120, 20], [120, 90], [20, 90]];
    expect(pieceFrom(four)).toEqual({ x: 20, y: 20, w: 100, h: 70, shape: [four] });
    const l = pieceFrom([[0, 0], [100, 0], [100, 40], [40, 40], [40, 100], [0, 100]])!;
    expect(l.w * l.h).toBe(4000);
    const tri: Pt[] = [[20.5, 60], [140, 60.3], [20, 160]], p = pieceFrom(tri)!;
    for (const [x, y] of [[p.x, p.y], [p.x + p.w, p.y], [p.x, p.y + p.h], [p.x + p.w, p.y + p.h]]) expect(insideRings(x + (55 - x) * 0.01, y + (90 - y) * 0.01, [tri])).toBe(true);
    expect(p.w * p.h).toBeGreaterThan(2700);
  });
  it('goes around once when the corners were shown crosswise', () => {
    const p = pieceFrom([[20, 20], [120, 90], [120, 20], [20, 90]])!;
    expect([p.x, p.y, p.w, p.h]).toEqual([20, 20, 100, 70]);
  });
});
