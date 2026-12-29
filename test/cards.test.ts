import { describe, expect, it } from 'vitest';
import { CARD_SIZES, cardDocs, cardPlaces, pictureTiles, planCards, printBox, type CardSize } from '../src/core/cards';
import { emptyDoc, objectBox } from '../src/core/commands';
import { applyPt } from '../src/core/geometry';
import { hasBack, REG } from '../src/core/plan';
import { backShift, backSvg, duplexSheets, printSvg } from '../src/engine/render';
import type { Matrix } from '../src/core/types';

const A4 = { w: 210, h: 297 }, A3 = { w: 297, h: 420 }, play: CardSize = CARD_SIZES[0], setup = { ...emptyDoc('x').job, media: A4 };
const area = (m: Matrix, c: CardSize, over = 0) => { const p = [[-over, -over], [c.w + over, c.h + over]].map(([x, y]) => applyPt(m, x, y)), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) }; };

describe('cards', () => {
  it('fills the sheet without touching marks, edges or each other', () => {
    for (const sheet of [A4, A3]) for (const c of [...CARD_SIZES, { w: 148, h: 105, radius: 0 }, { w: 40, h: 60, radius: 2 }, { w: 105, h: 70, radius: 5 }]) {
      const all = cardPlaces(c, sheet, 10).map((m) => area(m, c, 1.5)), k = 10 + REG.arm;
      expect(all.length).toBeGreaterThan(0);
      all.forEach((a, i) => {
        expect(Math.min(a.l, a.t, sheet.w - a.r, sheet.h - a.b)).toBeGreaterThanOrEqual(10);
        for (const [x0, y0, x1, y1] of [[0, 0, k, k], [sheet.w - k, 0, sheet.w, k], [0, sheet.h - k, k, sheet.h]]) expect(a.l < x1 && a.r > x0 && a.t < y1 && a.b > y0).toBe(false);
        for (const b of all.slice(i + 1)) expect(a.l < b.r - 1e-6 && b.l < a.r - 1e-6 && a.t < b.b - 1e-6 && b.t < a.b - 1e-6).toBe(false);
      });
    }
    expect(cardPlaces(play, A4, 10)).toHaveLength(6);
    expect(cardPlaces(CARD_SIZES[2], A4, 10)).toHaveLength(8);
  });
  it('counts sheets and explains what does not work', () => {
    expect(planCards(play, 13, A4).sheets).toBe(3);
    expect(() => planCards(play, 1000, A4)).toThrow('167');
    expect(() => planCards({ w: 250, h: 270, radius: 0 }, 1, A4)).toThrow('fit');
    expect(() => planCards({ w: 60, h: 60, radius: 40 }, 1, A4)).toThrow('round');
    expect(() => planCards({ w: NaN, h: 60, radius: 0 }, 1, A4)).toThrow('between');
  });
  it('covers the whole print with the picture and keeps its proportions', () => {
    for (const [pic, fit, n] of [[{ w: 630, h: 880 }, 'fill', 9], [{ w: 1200, h: 800 }, 'fill', 3], [{ w: 1200, h: 800 }, 'whole', 1]] as const) {
      const tiles = pictureTiles(play, pic, fit), { box } = tiles[0];
      expect(tiles).toHaveLength(n); expect(box.w / box.h).toBeCloseTo(pic.w / pic.h);
      if (fit === 'whole') { expect(Math.min(box.x, box.y)).toBeCloseTo(3); continue; }
      const p = printBox(play), at = tiles.map(({ box: b, m }) => { const [a, z] = [applyPt(m, b.x, b.y), applyPt(m, b.x + b.w, b.y + b.h)]; return [Math.min(a[0], z[0]), Math.min(a[1], z[1]), Math.max(a[0], z[0]), Math.max(a[1], z[1])]; });
      for (const x of [p.x, 0, 30, play.w, p.x + p.w]) for (const y of [p.y, 0, 30, play.h, p.y + p.h]) expect(at.some(([l, t, r, b]) => x >= l - 1e-6 && x <= r + 1e-6 && y >= t - 1e-6 && y <= b + 1e-6)).toBe(true);
    }
  });
  it('puts every back behind its front, upright on the second page', () => {
    for (const c of [play, CARD_SIZES[2]]) {
      const plan = planCards(c, 3, A4), [doc] = cardDocs(c, ['A', 'B', 'C'].map((n) => ({ front: `data:F${n}`, back: `data:B${n}` })), plan, setup, 'Cards'), of = (l: string) => doc.objects.filter((o) => o.layerId === l);
      expect(hasBack(doc)).toBe(true); expect(of('rim')).toHaveLength(3);
      of('front').forEach((f, i) => {
        const b = of('back')[i], r = of('rim')[i], x = objectBox(f)!, y = objectBox(b)!, z = objectBox(r)!;
        for (const k of ['x', 'y', 'w', 'h'] as const) { expect(y[k]).toBeCloseTo(x[k]); expect(z[k]).toBeCloseTo(x[k] + (k === 'x' || k === 'y' ? 1.5 : -3)); }
        expect(b.groupId).toBe(f.groupId); expect(r.groupId).toBe(f.groupId);
        // Turned over, the picture is no longer mirrored.
        const m = b.matrix; expect(-(m[0] * m[3] - m[1] * m[2])).toBeCloseTo(1);
      });
      const front = printSvg(doc), back = backSvg(doc, backShift({ x: 1, y: 2 }));
      expect(front).toContain('data:FA'); expect(front).not.toContain('data:B');
      expect(back).toContain('data:BA'); expect(back).not.toContain('data:F'); expect(back).toContain('translate(1 -2) matrix(-1 0 0 1 210 0)');
    }
    expect(hasBack(cardDocs(play, [{ front: 'data:F' }], planCards(play, 1, A4), setup, 'Cards')[0])).toBe(false);
  });
  it('measures the back with a grid and a cross', () => {
    const [grid, cross] = duplexSheets(210, 297, [0, 0]);
    expect(grid.match(/M\d/g)!.length).toBeGreaterThan(40); expect(cross).toContain('translate(0 0)'); expect(duplexSheets(210, 297, backShift({ x: 0.5, y: -1 }))[1]).toContain('translate(0.5 1)');
  });
});
