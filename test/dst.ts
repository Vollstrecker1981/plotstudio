import type { Pt } from '../src/core/types';
/** Writes a DST file. Each thread is a list of seams in mm, y downwards as on the mat. */
export function makeDst(threads: Pt[][][]): Uint8Array {
  const out: number[] = [], at = [0, 0];
  const rec = (x: number, y: number, flags: number) => {
    const b = [0, 0, flags], set = (v: number, on: Record<number, [number, number, number]>) => {
      for (const w of [81, 27, 9, 3, 1]) { const rest = (w - 1) / 2, s = v > rest ? 1 : v < -rest ? -1 : 0; if (!s) continue; const [i, plus, minus] = on[w]; b[i] |= 1 << (s > 0 ? plus : minus); v -= s * w; }
      if (v) throw new Error('Too far for one stitch');
    };
    set(x, { 1: [0, 0, 1], 9: [0, 2, 3], 3: [1, 0, 1], 27: [1, 2, 3], 81: [2, 2, 3] });
    set(y, { 1: [0, 7, 6], 9: [0, 5, 4], 3: [1, 7, 6], 27: [1, 5, 4], 81: [2, 5, 4] });
    out.push(...b);
  };
  const go = (p: Pt, flags: number) => {
    const to = [Math.round(p[0] * 10), Math.round(-p[1] * 10)];
    do { const d = [0, 1].map((i) => Math.max(-121, Math.min(121, to[i] - at[i]))); rec(d[0], d[1], flags); at[0] += d[0]; at[1] += d[1]; } while (at[0] !== to[0] || at[1] !== to[1]);
  };
  threads.forEach((seams, n) => { if (n) out.push(0, 0, 0xc3); for (const s of seams) { go(s[0], 0x83); for (const p of s.slice(1)) go(p, 3); } });
  const head = new Uint8Array(512).fill(32); head.set(new TextEncoder().encode('LA:test            \rST:0\r'));
  return Uint8Array.from([...head, ...out, 0, 0, 0xf3]);
}
export const circle = (x: number, y: number, r: number, step = 2, turns = 1): Pt[] => { const n = Math.round((2 * Math.PI * r) / step); return Array.from({ length: Math.round(n * turns) + 1 }, (_, i): Pt => { const a = (2 * Math.PI * i) / n; return [x + r * Math.cos(a), y + r * Math.sin(a)]; }); };
/** To and fro across a ring, as zigzag and satin are sewn */
export const across = (x: number, y: number, r: number, w: number, step: number): Pt[] => circle(x, y, r, step).map(([a, b], i): Pt => { const k = 1 + ((i % 2 ? 1 : -1) * w) / 2 / r; return [x + (a - x) * k, y + (b - y) * k]; });
/** An appliqué letter O: position line with the thread running on into the hole, zigzag, satin */
export const applique = () => makeDst([[[...circle(50, 50, 20), ...circle(50, 50, 10)]], [across(50, 50, 20, 1, 1.5), across(50, 50, 10, 1, 1.5)], [across(50, 50, 20, 3, 0.2), across(50, 50, 10, 3, 0.2)]]);
