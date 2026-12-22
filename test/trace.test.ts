import { describe, expect, it } from 'vitest';
import { trace, type Raster } from '../src/core/trace';
import { flatten, polyArea, boxOfContours } from '../src/core/geometry';
import type { Contour } from '../src/core/types';

type Rgba = [number, number, number, number?];
const WHITE: Rgba = [255, 255, 255], BLACK: Rgba = [0, 0, 0];

/** 4x4 supersampled, so edges are anti-aliased like real artwork. */
function raster(w: number, h: number, at: (x: number, y: number) => Rgba, ss = 4): Raster {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sum = [0, 0, 0];
    let a = 0;
    for (let v = 0; v < ss; v++) for (let u = 0; u < ss; u++) {
      const c = at(x + (u + 0.5) / ss, y + (v + 0.5) / ss), al = c[3] ?? 255;
      for (let d = 0; d < 3; d++) sum[d] += c[d]! * al;
      a += al;
    }
    data.set([...sum.map((s) => (a ? Math.round(s / a) : 0)), Math.round(a / (ss * ss))], (y * w + x) * 4);
  }
  return { width: w, height: h, data };
}
const area = (c: Contour) => Math.abs(polyArea(flatten(c, 0.01)));
const disc = (x: number, y: number, cx: number, cy: number, r: number) => Math.hypot(x - cx, y - cy) <= r;

describe('trace', () => {
  for (const [name, ss] of [['anti-aliased', 4], ['hard-edged', 1]] as const) {
    it(`${name} disc: round, accurate, few nodes`, () => {
      const [res] = trace(raster(200, 200, (x, y) => (disc(x, y, 100, 100, 70) ? BLACK : WHITE), ss), { mode: 'silhouette', width: 200 });
      expect(res.contours).toHaveLength(1);
      const c = res.contours[0];
      expect(c.closed).toBe(true);
      expect(Math.abs(area(c) / (Math.PI * 70 * 70) - 1)).toBeLessThan(0.015);
      expect(c.nodes.length).toBeLessThanOrEqual(16);
      for (const [x, y] of flatten(c)) expect(Math.abs(Math.hypot(x - 100, y - 100) - 70)).toBeLessThan(1);
    });
  }

  it('square keeps four corners, scaled to mm', () => {
    const img = raster(200, 100, (x, y) => (x >= 20 && x < 80 && y >= 20 && y < 80 ? BLACK : WHITE));
    const [res] = trace(img, { mode: 'silhouette', width: 100 });
    const c = res.contours[0];
    expect(c.nodes).toHaveLength(4);
    for (const [x, y] of [[10, 10], [40, 10], [40, 40], [10, 40]]) {
      expect(Math.min(...c.nodes.map((p) => Math.hypot(p.x - x, p.y - y)))).toBeLessThan(0.3);
    }
    expect(area(c)).toBeGreaterThan(895);
    expect(area(c)).toBeLessThan(905);
  });

  it('rotated square keeps its corners', () => {
    const img = raster(200, 200, (x, y) => (Math.abs(x - 100) + Math.abs(y - 100) <= 60 ? BLACK : WHITE));
    const [res] = trace(img, { mode: 'silhouette', width: 200 });
    expect(res.contours[0].nodes).toHaveLength(4);
    expect(Math.abs(area(res.contours[0]) / 7200 - 1)).toBeLessThan(0.01);
  });

  it('ring: hole in silhouette, none in outline; inverted still closes', () => {
    const img = raster(160, 160, (x, y) => (disc(x, y, 80, 80, 60) && !disc(x, y, 80, 80, 30) ? BLACK : WHITE));
    const sil = trace(img, { mode: 'silhouette', width: 160 })[0].contours;
    expect(sil).toHaveLength(2);
    const [big, small] = sil.map(area).sort((a, b) => b - a);
    expect(Math.abs(small / (Math.PI * 900) - 1)).toBeLessThan(0.02);
    expect(Math.abs(big / (Math.PI * 3600) - 1)).toBeLessThan(0.015);
    const out = trace(img, { mode: 'outline', width: 160 })[0].contours;
    expect(out).toHaveLength(1);
    expect(area(out[0])).toBeCloseTo(big, 0);
    expect(trace(img, { mode: 'silhouette', invert: true, width: 160 })[0].contours).toHaveLength(3);
  });

  it('shapes touching the border close', () => {
    const [res] = trace(raster(60, 40, (x) => (x < 30 ? BLACK : WHITE)), { mode: 'silhouette', width: 60 });
    expect(res.contours).toHaveLength(1);
    expect(Math.abs(area(res.contours[0]) / 1200 - 1)).toBeLessThan(0.02);
  });

  it('despeckle drops dirt', () => {
    const img = raster(100, 100, (x, y) => (disc(x, y, 50, 50, 25) || (x > 5 && x < 8 && y > 5 && y < 8) ? BLACK : WHITE));
    expect(trace(img, { mode: 'silhouette', width: 100, smooth: 0 })[0].contours).toHaveLength(1);
    expect(trace(img, { mode: 'silhouette', width: 100, smooth: 0, despeckle: 2 })[0].contours).toHaveLength(2);
  });

  it('separates three colours and drops the background', () => {
    const img = raster(240, 100, (x, y) => {
      if (y < 20 || y >= 80) return WHITE;
      if (x >= 10 && x < 70) return [220, 20, 30];
      if (x >= 90 && x < 150) return [20, 160, 60];
      if (x >= 170 && x < 230) return [30, 50, 200];
      return WHITE;
    });
    for (const colors of [4, 6]) {
      const res = trace(img, { mode: 'colors', colors, width: 240 });
      expect(res.map((r) => r.color).sort()).toEqual(['#14a03c', '#1e32c8', '#dc141e']);
      for (const r of res) {
        expect(r.contours).toHaveLength(1);
        expect(Math.abs(area(r.contours[0]) / 3600 - 1)).toBeLessThan(0.02);
      }
    }
  });

  it('uses the opaque area of a transparent logo, even when it is white', () => {
    const img = raster(120, 120, (x, y) => (disc(x, y, 60, 60, 40) ? [255, 255, 255, 255] : [0, 0, 0, 0]));
    const [res] = trace(img, { mode: 'silhouette', width: 120 });
    expect(res.contours).toHaveLength(1);
    expect(Math.abs(area(res.contours[0]) / (Math.PI * 1600) - 1)).toBeLessThan(0.015);
    const colour = trace(img, { mode: 'colors', width: 120 });
    expect(colour.map((r) => r.color)).toEqual(['#ffffff']);
  });

  it('blank, single-tone and fully transparent images give nothing', () => {
    for (const c of [WHITE, BLACK, [0, 0, 0, 0] as Rgba]) {
      const img = raster(50, 50, () => c, 1);
      expect(trace(img, { mode: 'silhouette', width: 50 })).toEqual([]);
      expect(trace(img, { mode: 'outline', width: 50 })).toEqual([]);
    }
    expect(trace(raster(50, 50, () => WHITE, 1), { mode: 'colors', width: 50 })).toEqual([]);
  });

  it('is fast on large images and downsamples huge ones', () => {
    const make = (s: number) => raster(s, s, (x, y) => (disc(x % (s / 3), y % (s / 3), s / 6, s / 6, s / 8) ? BLACK : WHITE), 1);
    const big = make(1500);
    for (const mode of ['silhouette', 'colors'] as const) {
      const t = performance.now();
      expect(trace(big, { mode, width: 300 })[0].contours).toHaveLength(9);
      expect(performance.now() - t).toBeLessThan(3000);
    }
    const huge = trace(make(2400), { mode: 'silhouette', width: 240 })[0].contours;
    const b = boxOfContours(huge)!;
    expect(b.x).toBeCloseTo(10, 0);
    expect(b.x + b.w).toBeCloseTo(230, 0);
  });
});
