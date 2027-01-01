import { describe, expect, it } from 'vitest';
import { importDst, readStitches } from '../src/core/dst-import';
import { boxOfContours } from '../src/core/geometry';
import { applyCommand, emptyDoc, objectBox, type Command } from '../src/core/commands';
import type { Doc, Matrix } from '../src/core/types';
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

  const ctx = { layoutText: () => [] }, go = (d: Doc, c: Command) => applyCommand(d, c, ctx).doc;
  const seam = importDst(applique()).items[1].contours, start = go(emptyDoc(), { type: 'add', objects: [{ type: 'path', contours: seam, seam: { contours: seam, by: 0 } }] }), ids = [start.objects[0].id];
  const sizes = (d: Doc) => d.objects[0].contours.map((c) => box([c]).w * d.objects[0].matrix[0]).sort((a, b) => a - b).map((w) => Math.round(w * 2) / 2);
  it('cuts smaller or larger than the seam, always counted from the seam, with its holes', () => {
    const less = go(start, { type: 'seam', ids, by: -1 }), more = go(less, { type: 'seam', ids, by: 1 });
    expect(sizes(less)).toEqual([22, 38]);
    expect(sizes(more)).toEqual([18, 42]);
    expect(go(more, { type: 'seam', ids, by: 0 }).objects[0].contours).toEqual(seam);
  });
  it('keeps the distance in mm when the object is resized', () => {
    const half: Matrix = [0.5, 0, 0, 0.5, 0, 0], d = go(go(start, { type: 'seam', ids, by: -1 }), { type: 'transform', ids, matrix: half });
    expect(sizes(d)).toEqual([12, 18]);
    expect(objectBox(d.objects[0])!.w).toBeCloseTo(18, 1);
  });
  it('refuses what would leave nothing or has no seam, and forgets the seam once the line is edited', () => {
    expect(() => go(start, { type: 'seam', ids, by: -12 })).toThrow();
    expect(() => go(go(emptyDoc(), { type: 'add', objects: [{ type: 'path', contours: seam }] }), { type: 'seam', ids: [], by: 1 })).toThrow();
    expect(go(start, { type: 'contours', id: ids[0], contours: seam }).objects[0].seam).toBeUndefined();
  });
});
