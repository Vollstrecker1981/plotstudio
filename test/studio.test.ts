import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxOfContours, flatten, polyLength } from '../src/core/geometry';
import { importStudio } from '../src/core/studio-import';
import { file, full, line, bent, path, puncher, square, style, word, u32 } from './studio-file';

const cards = readFileSync(new URL('files/karten-a4.studio3', import.meta.url));

describe('Silhouette Studio files', () => {
  it('reads a real document: eight cards of 63 × 88 mm with round corners on A4', () => {
    const r = importStudio(cards);
    expect([Math.round(r.width), Math.round(r.height)]).toEqual([297, 210]);
    expect(r.items).toHaveLength(8);
    for (const i of r.items) {
      const b = boxOfContours(i.contours)!;
      expect(b.w).toBeCloseTo(63, 2); expect(b.h).toBeCloseTo(88, 2);
      expect(i.contours[0].closed).toBe(true);
      expect(i.contours[0].nodes.some((n) => n.hi || n.ho)).toBe(true);
    }
  });
  it('tells vinyls apart by line colour, or by filling where all lines are the same', () => {
    expect(importStudio(file(style([1, 0, 0]), square(0), style([0, 0, 1]), square(20))).items.map((i) => i.color)).toEqual(['#ff0000', '#0000ff']);
    expect(importStudio(file(style([1, 0, 0], [0, 1, 0]), square(0), style([1, 0, 0], [0, 0, 1]), square(20))).items.map((i) => i.color)).toEqual(['#00ff00', '#0000ff']);
  });
  it('keeps open lines open and leaves out empty outlines', () => {
    const r = importStudio(file(path([], true), path([[0, 0], [5, 5]], false)));
    expect(r.items.map((i) => i.contours[0].closed)).toEqual([false]);
  });
  it('cuts a dashed line as its dashes, on straight, bent and closed lines', () => {
    const [i] = importStudio(file(full({ cut: 'cut', dashes: [2.5, 2.5] }), line(20))).items;
    expect(i.action).toBeUndefined();
    expect(i.contours.map((c) => c.nodes.map((n) => n.x))).toEqual([[0, 2.5], [5, 7.5], [10, 12.5], [15, 17.5]]);
    const mixed = importStudio(file(full({ cut: 'cut', dashes: [4, 1, 1, 1] }), line(14))).items[0];
    expect(mixed.contours.map((c) => c.nodes.map((n) => n.x))).toEqual([[0, 4], [5, 6], [7, 11], [12, 13]]);
    // Around a corner a dash keeps its length, and the closing side has dashes as well.
    const ring = importStudio(file(full({ cut: 'cut', dashes: [3, 1] }), square(0))).items[0];
    expect(ring.contours).toHaveLength(10);
    for (const c of ring.contours) { expect(c.closed).toBe(false); expect(polyLength(flatten(c))).toBeCloseTo(3, 4); }
  });
  it('keeps lines whole whose gaps are zero', () => {
    const r = importStudio(file(full({ cut: 'cut', dashes: [10, 0] }), line(50)));
    expect(r.items[0].contours).toHaveLength(1);
    expect(r.items[0].contours[0].nodes).toHaveLength(2);
  });
  it('punches holes along a line instead of cutting it', () => {
    const [i] = importStudio(file(full({ cut: 'cut', dashes: [10, 0], effect: puncher(1.3, 6.8) }), line(100))).items;
    expect(i.contours).toHaveLength(15);
    const at = i.contours.map((c) => boxOfContours([c])!);
    for (const [k, b] of at.entries()) {
      expect(i.contours[k].closed).toBe(true);
      expect(b.w).toBeCloseTo(2.6, 1); expect(b.h).toBeCloseTo(2.6, 1); expect(b.y + b.h / 2).toBeCloseTo(0, 2);
      expect(b.x + b.w / 2).toBeCloseTo(k * (6.8 - (0.773 * 6.8 ** 2 - 3.83 * 1.3 ** 2) / 100), 2);
    }
    // Wide holes stay on the line, and those of a closed line do not meet at its start.
    const wide = boxOfContours(importStudio(file(full({ cut: 'cut', effect: puncher(2.7, 3.5) }), line(68))).items[0].contours)!;
    expect(wide.x + wide.w).toBeLessThan(68 + 2.8);
    const ring = importStudio(file(full({ cut: 'cut', effect: puncher(0.5, 4) }), square(0))).items[0].contours.map((c) => boxOfContours([c])!);
    expect(Math.hypot(ring[0].x - ring.at(-1)!.x, ring[0].y - ring.at(-1)!.y)).toBeGreaterThan(2);
  });
  it('leaves a shape to print whole, whatever effect its line has', () => {
    const [i] = importStudio(file(full({ fill: [0, 1, 0], dashes: [1, 1], effect: puncher(1, 5) }), square(0))).items;
    expect(i.action).toBe('print'); expect(i.contours).toHaveLength(1);
  });
  it('leaves the line alone with other kinds of punching, as Silhouette Studio does', () => {
    expect(importStudio(file(full({ cut: 'cut', effect: puncher(1.3, 6.8, 'mid') }), line(100))).items[0].contours[0].nodes).toHaveLength(2);
  });
  it('marks what is not cut: filled shapes to print, bare lines to hide', () => {
    const r = importStudio(file(full(), square(0), full({ fill: [0, 1, 0] }), square(20), full({ cut: 'cut' }), square(40), full({ cut: 'cutunion' }), square(60), full({ dashes: [1, 1] }), line(9)));
    expect(r.items.map((i) => i.action)).toEqual(['off', 'print', undefined, undefined, 'off']);
    expect(r.items[1].color).toBe('#00ff00');
    expect(r.items[4].contours).toHaveLength(1);
  });
  it('reads the style of an object also where the line ends are joined by a zero', () => {
    const joint = 0 as const;
    const r = importStudio(file(full({ joint }), square(0), full({ joint, fill: [0, 1, 0] }), square(20), full({ joint, cut: 'cut', dashes: [2, 2] }), line(20)));
    expect(r.items.map((i) => [i.action, i.contours.length])).toEqual([['off', 1], ['print', 1], [undefined, 5]]);
    // The style of a container ahead of the object says nothing about the object.
    for (const outer of [full(), full({ fill: 'picture' }), full({ fill: [1, 0, 0] })]) expect(importStudio(file(outer, full({ joint, cut: 'cut' }), square(0))).items).toMatchObject([{ color: '#ff0000' }]);
    expect(importStudio(file(full({ cut: 'cut' }), full({ joint }), square(0))).items[0].action).toBe('off');
  });
  it('cuts when the cut setting is there but looks unfamiliar', () => {
    for (const cut of ['Cut', 'cut_2', 'a'.repeat(300)]) expect(importStudio(file(full({ cut }), square(0))).items[0].action).toBeUndefined();
  });
  it('reads hole sizes with a decimal comma', () => {
    const b = boxOfContours([importStudio(file(full({ cut: 'cut', effect: puncher(1.3, 6.8).replaceAll('.', ',') }), line(100))).items[0].contours[0]])!;
    expect(b.w).toBeCloseTo(2.6, 1);
  });
  it('never turns dots into a solid cut, but keeps the line hidden', () => {
    for (const dashes of [[0.04, 1], [0, 2]]) {
      const [i] = importStudio(file(full({ cut: 'cut', dashes }), line(50))).items;
      expect(i.action).toBe('off'); expect(i.contours[0].nodes).toHaveLength(2);
    }
  });
  it('leaves out pictures, but not a cut line around one', () => {
    const r = importStudio(file(full({ fill: 'picture' }), square(-500), full({ cut: 'cut' }), square(0), full({ cut: 'cut', fill: 'picture' }), square(20)));
    expect(r.items.map((i) => boxOfContours(i.contours)!.x)).toEqual([0, 20]);
    expect(r.items.every((i) => !i.action)).toBe(true);
    expect(r.warnings).toEqual(['image']);
  });
  it('tells when a shape to cut has a pattern that gets lost', () => {
    const warn = (o: Parameters<typeof full>[0]) => importStudio(file(full(o), square(0))).warnings;
    for (const kind of ['zigzag', 'concentric', 'merge']) expect(warn({ cut: 'cut', effect: `requires_emboss=false;effect=none;order=10;spacing=0.889;effect=${kind};order=20` })).toEqual(['pattern']);
    expect(warn({ cut: 'cut', effect: 'requires_emboss=false;effect=none;order=10' })).toEqual([]);
    expect(warn({ cut: 'cut', effect: puncher(1, 5) })).toEqual([]);
    expect(warn({ effect: 'effect=zigzag;order=20' })).toEqual([]);
    for (const kind of ['Zigzag', '3d', 'none-other', 'none.other', 'puncher.other']) expect(warn({ cut: 'cut', effect: `effect=${kind};order=20` })).toEqual(['pattern']);
    expect(warn({ cut: 'cut', effect: 'puncher_gap=5;puncher_style=edge;effect=puncher' })).toEqual(['pattern']);
    expect(warn({ cut: 'cut', effect: 'puncher_radius=1;puncher_gap=5;effect=puncher' })).toEqual(['pattern']);
    for (const effect of ['effect=zigzag\0', 'name=Pr\xe4ge;effect=zigzag', 'a=1;\r\neffect=zigzag', 'a=1; effect=zigzag']) expect(importStudio(file(full({ cut: 'cut' }), u32(effect.length), Buffer.from(effect, 'latin1'), square(0))).warnings).toEqual(['pattern']);
    // The length of the next name follows at once, here 65 = "A".
    for (const effect of ['effect=none', puncher(1, 5)]) expect(importStudio(file(full({ cut: 'cut', effect }).subarray(0, -12), word('x'.repeat(65)), square(0))).warnings).toEqual([]);
    // Too short to cut at all, so nothing is cut along its outline.
    expect(warn({ cut: 'cut', dashes: [0.01, 5], effect: 'effect=zigzag;order=20' })).toEqual([]);
  });
  it('stops at absurd distances of dashes and holes', () => {
    expect(() => importStudio(file(full({ cut: 'cut', dashes: [1e-4, 1e-4] }), line(9e4)))).toThrow(/zu viele/);
    expect(() => importStudio(file(full({ cut: 'cut', effect: puncher(0.001, 0.0001) }), line(9e4)))).toThrow(/zu viele/);
    const short = Array.from({ length: 5001 }, () => [full({ cut: 'cut', dashes: [1, 1] }), line(0.1)]).flat();
    expect(() => importStudio(file(...short))).toThrow(/zu viele/);
    // Curves are refused before they are followed, straight lines may have any number of points.
    expect(() => importStudio(file(full({ cut: 'cut', dashes: [9e4, 1] }), bent(2600)))).toThrow(/zu viele/);
    expect(() => importStudio(file(full({ cut: 'cut', dashes: [9e4, 1] }), bent(4000, true)))).toThrow(/zu viele/);
    expect(importStudio(file(full({ cut: 'cut', dashes: [9e4, 1] }), bent(2400))).items).toHaveLength(1);
    const straight = path(Array.from({ length: 20_001 }, (_, k): [number, number] => [k / 200, 0]), false);
    expect(importStudio(file(full({ cut: 'cut', dashes: [2.5, 2.5] }), straight)).items[0].contours).toHaveLength(20);
    // Together they count as well: planning the way of the blade takes minutes with too many pieces.
    const many = Array.from({ length: 30 }, () => [full({ cut: 'cut', dashes: [0.5, 0.5] }), line(195)]).flat();
    expect(() => importStudio(file(...many))).toThrow(/zu viele/);
  });
  it('does not hang on thousands of effects in one style', () => {
    const many = Buffer.concat(Array.from({ length: 64_000 }, () => word('effect=puncher')));
    expect(importStudio(file(full({ cut: 'cut', effect: puncher(1, 5) }), many, square(0))).items[0].contours.length).toBeGreaterThan(1);
  }, 5000);
  it('refuses protected and foreign files', () => {
    const locked = Buffer.from(cards);
    locked.fill(0x5a, 0x400, 0x500);
    expect(() => importStudio(locked)).toThrow(/geschützt/);
    expect(() => importStudio(Buffer.from('silhouette03;abc'))).toThrow(/Version/);
    expect(() => importStudio(Buffer.from('%PDF-1.4 something'))).toThrow(/keine Datei/);
    expect(() => importStudio(cards.subarray(0, 5000))).toThrow(/beschädigt/);
  });
  it('survives damaged bytes without crashing or hanging', () => {
    let s = 42;
    const rnd = (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return s % n; };
    for (let i = 0; i < 300; i++) {
      const b = Buffer.from(cards);
      for (let k = 0; k < 8; k++) b[0x400 + rnd(30000)] = rnd(256);
      try { for (const x of importStudio(b).items) for (const c of x.contours) for (const n of c.nodes) expect(Number.isFinite(n.x + n.y)).toBe(true); } catch (e) { expect((e as Error).message).toMatch(/beschädigt|geschützt|keine Datei|Version/); }
    }
  }, 30000);
});
