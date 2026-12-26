import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxOfContours } from '../src/core/geometry';
import { importStudio } from '../src/core/studio-import';

const cards = readFileSync(new URL('files/karten-a4.studio3', import.meta.url));
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const f32 = (...v: number[]) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeFloatLE(x, 4 * i)); return b; };
const block = (...p: Uint8Array[]) => { const c = Buffer.concat(p); return Buffer.concat([Buffer.from([1]), u32(c.length + 4), c]); };
const word = (s: string) => Buffer.concat([u32(s.length), Buffer.from(s)]);
const style = (line: number[], fill?: number[]) => Buffer.concat([Buffer.from([1]), f32(...line, 1), Buffer.alloc(8), Buffer.from([1]), u32(0x29), word('cut'), word('rounded'), Buffer.from([1]), word('rounded'), fill ? Buffer.concat([Buffer.from([1]), f32(...fill, 1)]) : Buffer.from([0])]);
const path = (pts: [number, number][], closed = true) => { const body = Buffer.concat([Buffer.from([closed ? 1 : 0]), u32(pts.length - 1), ...pts.map((p) => Buffer.concat([f32(...p), Buffer.from([0, 0])]))]); return block(u32(0), u32(body.length + 4), body); };
const square = (x: number) => path([[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]]);
const file = (...p: Uint8Array[]) => Buffer.concat([Buffer.from('silhouette04;'), block(...p)]);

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
