import { beforeAll, describe, expect, it } from 'vitest';
import type { Pt } from '../src/core/types';
import { bannerDocs, BANNER_FONTS, BANNERS, bannerSheets, planBanner, type BannerItem, type BannerSpec } from '../src/core/banner';
import { pieces } from '../src/core/boolean';
import { boxOfPts, polyArea } from '../src/core/geometry';
import { emptyDoc, objectBox } from '../src/core/commands';
import { preflight } from '../src/core/preflight';
import { FontLibrary } from '../src/engine/fonts';

const fonts = new FontLibrary(), A4 = { w: 210, h: 297 };
beforeAll(() => fonts.ready);
const base: BannerSpec = { kind: 'letters', text: 'HAPPY', font: 'Titan One', height: 100, hang: 'holes', colors: ['#d4202f', '#ffc629'], shape: 'triangle', ink: '#ffffff', count: 5 };
const plan = (q: Partial<BannerSpec>) => planBanner({ ...base, ...q }, fonts.layout);
/** Middle of every punched hole */
const holes = (i: BannerItem, d: number): Pt[] => i.rings.map((r) => ({ b: boxOfPts([r])!, a: Math.abs(polyArea(r)) })).filter(({ b, a }) => Math.abs(b.w - d) < 0.1 && Math.abs(b.h - d) < 0.1 && Math.abs(a - (Math.PI * d * d) / 4) < 0.5).map(({ b }): Pt => [b.x + b.w / 2, b.y + b.h / 2]);

describe('banner', () => {
  it('hangs every capital on the string, in one piece', () => {
    for (const font of BANNER_FONTS) for (const text of ['ABCDEFGHIJKLM', 'NOPQRSTUVWXYZ', '0123456789', 'ÄÖÜÉ!?&♥★']) {
      const p = plan({ font, text });
      expect(p.items).toHaveLength([...text].length);
      for (const i of p.items) {
        const h = holes(i, p.hole);
        expect(h.length, `${font} ${i.ch}`).toBeGreaterThan(0);
        expect(h.every(([, y]) => Math.abs(y) < 0.05), `${font} ${i.ch}`).toBe(true);
        expect(pieces(i.rings), `${font} ${i.ch}`).toHaveLength(1);
        // The larger part hangs below the string.
        const b = boxOfPts(i.rings)!;
        expect(b.y + b.h, `${font} ${i.ch}`).toBeGreaterThan(-b.y);
      }
    }
  });
  it('gives small marks a sign, because they cannot hang on their own', () => {
    const [, dash, , dot] = plan({ text: 'A-B.' }).items;
    for (const i of [dash, dot]) { expect(boxOfPts(i.rings)!.h).toBeCloseTo(100, 0); expect(i.rings.length).toBe(4); }
  });
  it('folds the flap exactly on the string', () => {
    for (const i of plan({ text: 'HATÖ', hang: 'tab' }).items) {
      const b = boxOfPts(i.rings)!;
      expect(b.y).toBeCloseTo(-18, 0); expect(i.folds.length).toBeGreaterThan(0);
      expect(i.folds.flat().every(([, y]) => y === 0)).toBe(true); expect(pieces(i.rings)).toHaveLength(1);
    }
  });
  it('takes the colours in turn and leaves gaps between words', () => {
    const p = plan({ text: 'AB  CD' });
    expect(p.items.map((i) => i.color)).toEqual(['#d4202f', '#ffc629', '#d4202f', '#ffc629']);
    expect(p.items[2].x - p.items[1].x - p.items[1].w).toBeGreaterThan(40);
  });
  it('keeps letters on their pennants, clear of the holes', () => {
    for (const shape of ['triangle', 'swallow', 'square', 'round'] as const) for (const hang of ['holes', 'tab'] as const) {
      const p = plan({ kind: 'pennants', shape, hang, text: 'MÄW I' });
      expect(p.items).toHaveLength(5); expect(p.items[3].ink).toBeUndefined();
      for (const i of p.items) if (i.ink) {
        const a = boxOfPts(i.rings)!, b = boxOfPts(i.ink.rings)!;
        expect(b.x > a.x && b.x + b.w < a.x + a.w && b.y + b.h < a.y + a.h, `${shape} ${hang} ${i.ch}`).toBe(true);
        expect(b.y, `${shape} ${hang} ${i.ch}`).toBeGreaterThan(hang === 'holes' ? p.hole / 2 : 0);
      }
    }
    expect(plan({ kind: 'pennants', text: ' ', count: 7 }).items).toHaveLength(7);
  });
  it('sorts the sheets by colour and keeps corners sharp', () => {
    const p = plan({ kind: 'pennants', shape: 'square', hang: 'tab', text: 'HALLO' }), sheets = bannerSheets(p, A4), docs = bannerDocs(sheets, { ...emptyDoc().job, media: A4, materialId: 'cardstock' }, 'T', 'en');
    expect(new Set(sheets.map((s) => s.color))).toEqual(new Set(['#d4202f', '#ffc629', '#ffffff']));
    expect(docs[0].name).toMatch(/^Red/);
    for (const d of docs) {
      for (const o of d.objects) { const b = objectBox(o)!; expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= 210 && b.y + b.h <= 297).toBe(true); }
      expect(preflight(d).filter((i) => i.level !== 'info')).toEqual([]);
    }
    const flag = docs[0].objects.find((o) => o.layerId === 'cut')!;
    expect(flag.contours[0].nodes.every((n) => !n.hi && !n.ho)).toBe(true);
  });
  it('works with every template in both languages', () => {
    for (const b of BANNERS) for (const l of ['de', 'en'] as const) for (const hang of ['holes', 'tab'] as const) expect(bannerSheets(plan({ ...b, text: b.text[l], shape: b.shape ?? 'triangle', ink: b.ink ?? '#ffffff', hang }), A4).length).toBeGreaterThan(0);
  });
  it('explains what does not work and advises capitals', () => {
    expect(() => plan({ text: ' ' })).toThrow('Text'); expect(() => plan({ height: 900 })).toThrow('Höhe');
    expect(() => plan({ font: 'Bebas Neue', height: 30, hole: 12, edge: 8 })).toThrow('kein Platz für ein Loch');
    expect(() => plan({ font: 'Bebas Neue', height: 30, hole: 12, edge: 8 })).toThrow(/Bei „[^“”„]+“ ist.*in “[^“”„]+”/);
    expect(() => bannerSheets(plan({ height: 280, text: 'W' }), { w: 150, h: 150 })).toThrow('passt nicht');
    expect(plan({ text: 'Hallo', font: 'Bebas Neue' }).notes).toHaveLength(0); expect(plan({ text: 'Hallo', font: 'Alfa Slab One' }).notes).toHaveLength(1); expect(plan({ text: 'HALLO' }).notes).toHaveLength(0);
  });
});
