import { describe, expect, it } from 'vitest';
import { importDst, readStitches } from '../src/core/dst-import';
import { boxOfContours } from '../src/core/geometry';
import { applique, across, circle, makeDst } from './dst';

const box = (c: Parameters<typeof boxOfContours>[0]) => boxOfContours(c)!;
describe('dst', () => {
  it('reads stitches, jumps and threads in mm with y downwards', () => {
    const t = readStitches(makeDst([[[[1, 2], [3, 2], [3, 9.7]], [[40, 40], [42, 40]]], [[[5, 5], [6, 5]]]]));
    expect(t).toEqual([[[[1, 2], [3, 2], [3, 9.7]], [[40, 40], [42, 40]]], [[[5, 5], [6, 5]]]]);
  });
  it('cuts along the first seam of an appliqué and drops the thread that runs across', () => {
    const r = importDst(applique()), [shown, cut] = r.items;
    expect(r.warnings).toEqual(['stitched']);
    expect(r.items).toHaveLength(2);
    expect(cut.action).toBeUndefined();
    expect(cut.contours.map((c) => c.closed)).toEqual([true, true]);
    expect(cut.contours.map((c) => box([c]).w).sort((a, b) => a - b).map(Math.round)).toEqual([20, 40]);
    // The zigzag below the satin is not seen and stays away.
    expect(shown).toMatchObject({ action: 'print', thread: 3 });
    expect(box(shown.contours).w).toBeCloseTo(43.4, 0);
    expect(shown.contours.length).toBe(4);
  });
  it('takes a second seam on the same line and a double one only once', () => {
    const r = importDst(makeDst([[circle(30, 30, 15, 2, 2)], [circle(30, 30, 15.5)], [across(30, 30, 15, 3, 0.2)]]));
    expect(r.items.filter((i) => !i.action).map((i) => i.contours.length)).toEqual([1]);
  });
  it('has nothing to cut in plain embroidery', () => {
    const r = importDst(makeDst([[across(30, 30, 15, 3, 0.2)], [across(60, 30, 10, 3, 0.2)]]));
    expect(r.items.map((i) => i.action)).toEqual(['print', 'print']);
    expect(r.warnings).toEqual(['onlyStitches']);
  });
  it('refuses what is not embroidery', () => {
    expect(() => importDst(new Uint8Array(900))).toThrow();
    expect(() => importDst(makeDst([[]]))).toThrow();
  });
});
