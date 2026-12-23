import { describe, expect, it } from 'vitest';
import { convex, findPieces, flattenPhoto, perspective } from '../src/core/matphoto';
import { boxOfPts, insideRings } from '../src/core/geometry';
import type { Pt } from '../src/core/types';

const MAT = 304.8, CORNERS: Pt[] = [[212, 150], [1010, 118], [1120, 930], [90, 960]];
type Foil = { ring: Pt[]; rgb: number[] };
/** A slanted photo with uneven light, printed grid and noise */
function photo(foils: Foil[], mat = [150, 196, 190]) {
  const W = 1200, H = 1050, data = new Uint8ClampedArray(W * H * 4).fill(255);
  const p = perspective(CORNERS, MAT, MAT);
  // Inverse by walking the mat finely enough to hit every picture point
  data.fill(70);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 14;
  for (let y = 0; y < MAT; y += 0.16) for (let x = 0; x < MAT; x += 0.16) {
    const [u, v] = p(x, y), i = (Math.floor(v) * W + Math.floor(u)) * 4, foil = foils.find((f) => insideRings(x, y, [f.ring]));
    const line = x % 10 < 0.5 || y % 10 < 0.5, light = 0.78 + 0.3 * (x / MAT) - 0.12 * (y / MAT);
    for (let c = 0; c < 3; c++) data[i + c] = (foil ? foil.rgb[c] : line ? 240 : mat[c]) * light + rnd();
    data[i + 3] = 255;
  }
  return { width: W, height: H, data };
}
const box = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const find = (foils: Foil[], mat?: number[]) => findPieces(flattenPhoto(photo(foils, mat), CORNERS, MAT, MAT, 2), 2);

describe('photo of the mat', () => {
  it('maps the corners', () => {
    const p = perspective(CORNERS, 10, 20);
    [[0, 0], [10, 0], [10, 20], [0, 20]].forEach(([x, y], i) => { const q = p(x, y); expect(q[0]).toBeCloseTo(CORNERS[i][0]); expect(q[1]).toBeCloseTo(CORNERS[i][1]); });
    expect(convex(CORNERS)).toBe(true);
    expect(convex([CORNERS[1], CORNERS[0], CORNERS[2], CORNERS[3]])).toBe(false);
  });
  it('finds pieces of several colours and stays inside them', () => {
    const foils = [{ ring: box(20, 30, 100, 80), rgb: [200, 30, 40] }, { ring: box(160, 40, 90, 60), rgb: [30, 60, 170] }, { ring: box(40, 170, 60, 90), rgb: [25, 25, 28] }, { ring: box(150, 180, 80, 70), rgb: [245, 200, 40] }];
    const got = find(foils);
    expect(got).toHaveLength(4);
    for (const f of foils) {
      const [x, y] = f.ring[0], [X, Y] = f.ring[2], g = got.find((b) => b.x >= x && b.y >= y && b.x + b.w <= X && b.y + b.h <= Y)!;
      expect(g).toBeTruthy();
      expect(g.w).toBeGreaterThan(X - x - 11); expect(g.h).toBeGreaterThan(Y - y - 11);
    }
  });
  it('fits an upright rectangle into a crooked piece', () => {
    const a = 0.3, ring = box(0, 0, 100, 70).map(([x, y]): Pt => [120 + x * Math.cos(a) - y * Math.sin(a), 90 + x * Math.sin(a) + y * Math.cos(a)]), [g] = find([{ ring, rgb: [190, 40, 120] }]);
    for (const [x, y] of box(g.x, g.y, g.w, g.h)) expect(insideRings(x, y, [ring])).toBe(true);
    expect(g.w * g.h).toBeGreaterThan(2000);
  });
  it('follows the outline of an odd piece and keeps its distance', () => {
    const ring: Pt[] = [[60, 60], [150, 95], [95, 120], [70, 170], [60, 60]], [g] = find([{ ring, rgb: [220, 225, 230] }], [170, 140, 110]);
    expect(g.shape).toHaveLength(1);
    for (const [x, y] of g.shape![0]) expect(insideRings(x, y, [ring])).toBe(true);
    const all = boxOfPts(g.shape!)!;
    expect(all.w * all.h).toBeGreaterThan(g.w * g.h * 1.5);
  });
  it('leaves out a hole from an earlier cut', () => {
    const [g] = find([{ ring: box(130, 80, 30, 30), rgb: [150, 196, 190] }, { ring: box(80, 40, 130, 110), rgb: [200, 30, 40] }]);
    expect(g.shape).toHaveLength(2);
    expect(insideRings(145, 95, g.shape!)).toBe(false);
    expect(insideRings(90, 60, g.shape!)).toBe(true);
  });
  it('finds white material on a coloured mat and nothing on an empty one', () => {
    expect(find([{ ring: box(60, 60, 120, 100), rgb: [250, 250, 248] }], [90, 160, 150])).toHaveLength(1);
    expect(find([])).toEqual([]);
  });
});
