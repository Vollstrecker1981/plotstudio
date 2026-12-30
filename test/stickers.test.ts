import { describe, expect, it } from 'vitest';
import { emptyDoc } from '../src/core/commands';
import { boxOfContours, flatten, insideRings, polyArea } from '../src/core/geometry';
import { motifSheet } from '../src/core/motifsheet';
import { nest } from '../src/core/nest';
import { REG } from '../src/core/plan';
import { preflight } from '../src/core/preflight';
import { cutOut, mendCutOut, planStickers, stickerDocs, stickerForm, stickerOutline, type StickerLook } from '../src/core/stickers';
import type { Raster } from '../src/core/trace';
import type { Pt } from '../src/core/types';

type Dot = [number, number, number, number];
const paint = (w: number, h: number, at: (x: number, y: number) => Dot) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(at(x, y), (y * w + x) * 4); return { width: w, height: h, data }; };
const RED: Dot = [210, 30, 40, 255], WHITE: Dot = [255, 255, 255, 255], BLUE: Dot = [40, 90, 200, 255], NONE: Dot = [0, 0, 0, 0];
const disc = (x: number, y: number, cx: number, cy: number, r: number) => Math.hypot(x - cx, y - cy) < r;
const look = (img: ReturnType<typeof paint>): StickerLook => { const c = cutOut(img); return { w: img.width, h: img.height, outline: c ? stickerOutline(c.img) : undefined, bare: c?.bare }; };
const photo = paint(200, 150, (x, y) => [(x * 7 + y * 3) % 256, (y * 5) % 256, (x * y) % 256, 255]);

describe('stickers', () => {
  it('finds a motif on white, on a colour and on nothing, but not in a photo', () => {
    for (const bg of [WHITE, BLUE, NONE]) {
      const img = paint(200, 200, (x, y) => (disc(x, y, 100, 100, 20) ? bg : disc(x, y, 100, 100, 60) ? RED : bg)), c = cutOut(img)!;
      expect(c.bare).toBe(bg !== BLUE);
      // The middle has the colour of the background and still belongs to the motif, unless it really is a hole.
      expect(c.img.data[(100 * 200 + 100) * 4 + 3]).toBe(bg === NONE ? 0 : 255);
      expect(c.img.data[3]).toBe(0);
      const o = stickerOutline(c.img), b = boxOfContours(o)!;
      expect(o).toHaveLength(1);
      expect(b.w).toBeCloseTo(120, -1); expect(b.x).toBeCloseTo(40, -1);
    }
    expect(cutOut(photo)).toBeNull();
    expect(cutOut(paint(50, 50, () => WHITE))).toBeNull();
  });
  it('does not run through a gap in the outline into dark parts of the motif', () => {
    // A light ring with a gap, inside it folds that are nearly as black as the background
    const img = paint(400, 400, (x, y) => (!disc(x, y, 200, 200, 120) ? [0, 0, 0, 255] : disc(x, y, 200, 200, 114) ? ((x + y) % 40 >= 20 ? [14, 14, 18, 255] : [40, 60, 120, 255]) : Math.abs(y - 200) < 2 && x > 200 ? [6, 6, 6, 255] : [240, 220, 180, 255]));
    const c = cutOut(img)!, there = (x: number, y: number) => c.img.data[(y * 400 + x) * 4 + 3] > 0;
    expect(there(10, 10)).toBe(false); expect(there(330, 100)).toBe(false);
    let holes = 0; for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x++) if (disc(x, y, 200, 200, 100) && !there(x, y)) holes++;
    expect(holes).toBe(0);
  });
  it('is corrected with one dot: brings back what is missing, up to the narrowest place, and takes away what is left', () => {
    // A black room in a red block, open to the right through a door, and a closed one
    const BLACK: Dot = [0, 0, 0, 255], img = paint(400, 400, (x, y) => (x < 60 || x > 340 || y < 60 || y > 340 ? BLACK : (x > 200 && x < 320 && y > 100 && y < 200) || (x >= 320 && y > 130 && y < 170) || disc(x, y, 130, 270, 30) ? BLACK : RED));
    const there = (r: Raster, x: number, y: number) => r.data[(y * 400 + x) * 4 + 3] > 0, c = cutOut(img)!.img;
    expect([there(c, 260, 150), there(c, 130, 270)]).toEqual([false, true]);
    const back = mendCutOut(img, c, [[250, 140]]);
    expect([there(back, 205, 105), there(back, 315, 195), there(back, 370, 150), there(back, 20, 20)]).toEqual([true, true, false, false]);
    const both = mendCutOut(img, back, [[130, 270]]);
    expect([there(both, 130, 270), there(both, 110, 285), there(both, 260, 150), there(both, 80, 80)]).toEqual([false, false, true, true]);
    expect(there(mendCutOut(img, c, [[200, 150]]), 260, 150)).toBe(true);
    expect(mendCutOut(img, both, [[80, 80]])).toBe(both);
  });
  it('clears narrow places between lines', () => {
    const img = paint(400, 400, (x, y) => (disc(x, y, 250, 200, 90) || (x > 60 && x < 200 && y > 180 && y < 220 && y % 10 < 5) ? [240, 200, 90, 255] : [0, 0, 0, 255]));
    const c = cutOut(img)!; expect(c.img.data[(197 * 400 + 130) * 4 + 3]).toBe(0);
  });
  it('keeps to the size with the white edge, in every shape', () => {
    const drawn = look(paint(300, 200, (x, y) => (disc(x, y, 80, 100, 40) || disc(x, y, 220, 100, 40) ? RED : WHITE)));
    for (const l of [drawn, look(photo)]) for (const shape of ['contour', 'rect', 'circle'] as const) for (const border of [0, 2, 5]) {
      const f = stickerForm(l, shape, 50, border), b = boxOfContours(f.cut)!;
      // Two spots lie apart, but a sticker is one piece.
      expect(f.cut).toHaveLength(1);
      expect(Math.max(b.w, b.h)).toBeGreaterThan(49.3); expect(Math.max(b.w, b.h)).toBeLessThan(50.7);
      if (border && !f.clip && shape !== 'circle') { expect(f.print.x - b.x).toBeCloseTo(border, 0); expect(f.print.y - b.y).toBeCloseTo(border, 0); }
    }
    expect(() => stickerForm(drawn, 'rect', 5, 0)).toThrow(/a sticker has to measure/);
    expect(() => stickerForm(drawn, 'rect', 20, 9)).toThrow(/white edge is too wide/);
  });
  it('lays them out without touching each other or the marks, on as many sheets as it takes', () => {
    const cuts = [stickerForm(look(photo), 'rect', 60, 2).cut, stickerForm(look(paint(200, 200, (x, y) => (disc(x, y, 100, 100, 60) ? RED : WHITE))), 'contour', 40, 2).cut], sheet = { w: 210, h: 297 };
    const some = planStickers(cuts, [3, 5], sheet), full = planStickers(cuts, 'fill', sheet), more = planStickers(cuts, [30, 30], sheet);
    expect(some.sheets).toHaveLength(1); expect(some.sheets[0]).toHaveLength(8);
    expect(full.sheets).toHaveLength(1); expect(full.sheets[0].length).toBeGreaterThan(16);
    expect(more.sheets.length).toBeGreaterThan(2); expect(more.sheets.flat().filter((x) => x.index === 0)).toHaveLength(30); expect(more.sheets.flat()).toHaveLength(60);
    for (const at of [full.sheets[0], ...more.sheets]) {
      const lines = at.map(({ index, m }) => cuts[index].flatMap((c) => flatten(c, 0.1)).map(([x, y]): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]));
      lines.forEach((p, i) => { for (const [x, y] of p) {
        expect(Math.min(x, y, 210 - x, 297 - y)).toBeGreaterThan(10);
        const k = 10 + REG.arm; expect((x < k && y < k) || (x > 210 - k && y < k) || (x < k && y > 297 - k)).toBe(false);
        lines.forEach((q, j) => { if (j !== i) expect(insideRings(x, y, [q])).toBe(false); });
      } });
    }
    expect(() => planStickers([stickerForm(look(photo), 'rect', 250, 2).cut], [1], sheet)).toThrow(/too large for the sheet/);
    expect(() => planStickers([cuts[0]], [500], sheet)).toThrow(/does not fit on 12 sheets/);
  });
  it('becomes a project that can be printed and cut right away', () => {
    const f = stickerForm(look(photo), 'rect', 60, 2), plan = planStickers([f.cut], 'fill', { w: 210, h: 297 });
    const [d] = stickerDocs([{ href: 'data:image/png;base64,x', print: f.print, cut: f.cut, name: 'Foto' }], plan, { ...emptyDoc().job, mat: '12x12', media: { w: 210, h: 297 }, materialId: 'sticker-paper' }, 'Sticker');
    expect(d.job.regmarks).toBe(true);
    expect(d.objects.filter((o) => o.type === 'image')).toHaveLength(plan.sheets[0].length);
    expect(preflight(d).filter((i) => i.level === 'error').map((i) => i.id)).toEqual([]);
  });
  it('leaves blocked places free and fills in turn', () => {
    const sq: Pt[] = [[0, 0], [10, 0], [10, 10], [0, 10]], r = nest([[sq], [sq]], { w: 100, h: 100 }, 1, 0, [0], { blocked: [{ x: 0, y: 0, w: 50, h: 100 }], fill: 9 });
    expect(r.placed.map((p) => p.index)).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0]);
    expect(r.placed.every((p) => p.dx >= 49.5)).toBe(true);
    expect(polyArea(sq)).toBe(100);
  });
  it('takes a sheet with printed cut lines apart, sparks stay with their motif', () => {
    const at = [[100, 100], [300, 100], [100, 300], [300, 300]], hit = (x: number, y: number) => at.findIndex(([cx, cy]) => disc(x, y, cx, cy, 50)), dashes = (x: number, y: number) => at.some(([cx, cy]) => Math.abs(Math.hypot(x - cx, y - cy) - 72) < 1.2 && Math.floor(Math.atan2(y - cy, x - cx) * 12) % 2 === 0);
    const img = paint(400, 400, (x, y) => (hit(x, y) >= 0 ? [200, 40 + 50 * hit(x, y), 30, 255] : disc(x, y, 162, 100, 5) ? [240, 200, 20, 255] : dashes(x, y) ? [150, 150, 155, 255] : WHITE));
    const m = motifSheet(cutOut(img)!.img);
    expect(m.sure).toBe(true); expect(m.parts).toHaveLength(4);
    // In reading order, the first one with its spark, and none with a dash
    expect(m.parts.map((p) => p.data[(Math.round(p.height / 2) * p.width + 50) * 4 + 1])).toEqual([40, 90, 140, 190]);
    expect(m.parts[0].width).toBeGreaterThan(115); expect(m.parts[1].width).toBeLessThan(110);
    expect(m.clean.data[(100 * 400 + 173) * 4 + 3] + m.clean.data[(28 * 400 + 100) * 4 + 3]).toBe(0);
    // Two spots may well belong together, so that is only an offer.
    const two = motifSheet(cutOut(paint(300, 200, (x, y) => (disc(x, y, 80, 100, 40) || disc(x, y, 220, 100, 40) ? RED : WHITE)))!.img);
    expect(two.sure).toBe(false); expect(two.parts).toHaveLength(2);
    expect(motifSheet(cutOut(paint(200, 200, (x, y) => (disc(x, y, 100, 100, 60) ? RED : WHITE)))!.img).parts).toEqual([]);
  });
  it('shows the part of a picture somebody picks, without moving the cut', () => {
    const l = look(photo), plain = stickerForm(l, 'circle', 80, 2), near = stickerForm(l, 'circle', 80, 2, { zoom: 2, x: 0.3, y: -0.2 });
    expect(near.cut).toEqual(plain.cut); expect(near.print).toEqual(plain.print);
    expect(near.at.w).toBeCloseTo(plain.at.w * 2); expect(near.at.x + near.at.w / 2).toBeCloseTo(0.3 * 76); expect(near.at.y + near.at.h / 2).toBeCloseTo(-0.2 * 76);
    // No gap opens however far it is pushed, and a round photo shrinks until all of it lies in the circle.
    const far = stickerForm(l, 'circle', 80, 2, { zoom: 1, x: 9, y: 9 });
    expect(far.at.x).toBeCloseTo(-38); expect(far.at.y).toBeCloseTo(-38);
    const small = stickerForm(l, 'circle', 80, 2, { zoom: 0.01, x: 0, y: 0 }); expect(Math.hypot(small.at.w, small.at.h)).toBeCloseTo(76);
    const square = stickerForm(l, 'rect', 80, 0, { zoom: 0.2, x: 1, y: 1 }); expect(square.at.w).toBeCloseTo(80.8); expect(square.at.x).toBeCloseTo(0);
    expect(stickerForm(l, 'rect', 80, 0, { zoom: 2, x: 0, y: 0 }).clip).toBeDefined();
    const drawn = look(paint(200, 200, (x, y) => (disc(x, y, 100, 100, 60) ? RED : WHITE)));
    expect(stickerForm(drawn, 'contour', 40, 2).frame).toBeUndefined(); expect(stickerForm(l, 'contour', 40, 2).frame).toBeDefined();
  });
});
