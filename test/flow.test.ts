import { describe, expect, it } from 'vitest';
import { inCurve, packing, pathCommands } from '../src/core/gpgl';
import { Flow, Pace, Tracker } from '../src/core/progress';
import type { Pt } from '../src/core/types';

// The queue of the machine against a clock of its own, so that ten minutes of drawing take no time.
const random = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const ring = (x: number, y: number, r: number, n = Math.max(12, Math.round(r * 8))): Pt[] => Array.from({ length: n + 1 }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI)]);
const box = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const zig = (x: number, y: number, n: number, r: () => number): Pt[] => Array.from({ length: n }, (_, i) => [x + i * .7 + r() * .6, y + r() * 4]);
/** First large frames, then small details, then circles: each takes the machine a different time per mm. */
const floorPlan = (r: () => number): Pt[][] => [...Array.from({ length: 12 }, () => box(20 + r() * 40, 20 + r() * 40, 60 + r() * 80, 50 + r() * 100)), ...Array.from({ length: 120 }, () => zig(20 + r() * 150, 20 + r() * 200, 8, r)), ...Array.from({ length: 80 }, () => ring(30 + r() * 140, 30 + r() * 200, 1 + r() * 4))];
/** Seconds up to the end of each command for a machine with physics of its own, which PlotStudio does not know */
function truth(paths: Pt[][], speed: number, acc: number, corner: number, seg: number, lift: number) {
  const t: number[] = [0]; let at: Pt = [0, 0]; const d = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]), push = (s: number) => t.push(t[t.length - 1] + s);
  for (const p of paths) { push(d(at, p[0]) / 250 + lift); const v = speed * 10, n = p.length - 1, J = new Array(n + 1).fill(0);
    for (let i = 1; i < n; i++) { const l1 = d(p[i - 1], p[i]), l2 = d(p[i], p[i + 1]), c = ((p[i][0] - p[i - 1][0]) * (p[i + 1][0] - p[i][0]) + (p[i][1] - p[i - 1][1]) * (p[i + 1][1] - p[i][1])) / (l1 * l2 || 1), th = Math.acos(Math.max(-1, Math.min(1, c))); J[i] = Math.min(v, corner / (th + 1e-3)); }
    for (let i = 1; i <= n; i++) J[i] = Math.min(J[i], Math.sqrt(J[i - 1] ** 2 + 2 * acc * d(p[i - 1], p[i]))); for (let i = n - 1; i >= 0; i--) J[i] = Math.min(J[i], Math.sqrt(J[i + 1] ** 2 + 2 * acc * d(p[i], p[i + 1])));
    for (let i = 0; i < n; i++) { const l = d(p[i], p[i + 1]), top = Math.min(v, Math.sqrt(acc * l + (J[i] ** 2 + J[i + 1] ** 2) / 2)); push((2 * top - J[i] - J[i + 1]) / acc + Math.max(0, l - (2 * top * top - J[i] ** 2 - J[i + 1] ** 2) / 2 / acc) / (top || 1) + seg); }
    at = p[n]; }
  return t;
}
const count = (p: string) => (p.match(/(^|\x03)[MD]-?\d/g) ?? []).length;
const draw = (paths: Pt[][], machine: [number, number, number, number], pace = new Pace()) => {
  const speed = 10, cmds = pathCommands(paths), T = truth(paths, speed, ...machine), track = new Tracker();
  track.add({ settings: { speed } } as never, paths, (p) => pathCommands(p));
  let clock = 0, end = 0, sent = 0, stops = 0, far = 0, stock = 0;
  const flow = new Flow(track, pace, 1, () => clock), begun: [offset: number, from: number][] = [];
  const real = () => { if (clock >= end) return sent; const [offset] = begun.findLast(([o, n]) => o + T[n] * 1000 <= clock)!; return T.findLastIndex((x) => x * 1000 <= clock - offset); };
  const wait = (ms: number) => { for (let k = ms; k > 0; k -= 250) { clock += Math.min(250, k); far = Math.max(far, T[Math.floor(flow.done)] - T[real()]); stock = Math.max(stock, (end - clock) / 1000); } };
  const parts = packing(cmds, 3072, 1300, 2600, (i) => flow.time(i, i + 1));
  for (let part = parts.next(); !part.done;) {
    const p = part.value;
    part = parts.next();
    if (!flow.idle) { wait(flow.left() - 900); clock += 5; if (clock >= end) flow.settle(); }
    const n = count(p), start = Math.max(end, clock);
    if (clock >= end) stops++;
    flow.add(n); begun.push([start - T[sent] * 1000, sent]); end = start + (T[sent + n] - T[sent]) * 1000; sent += n;
    if (part.done || !flow.sure(part.value[0] !== 'D')) { wait(flow.left() * 0.7); while (clock < end) clock += 60; flow.settle(); }
  }
  return { stops: stops / (clock / 60000), far, stock, sent, all: cmds.length };
};

describe('sending ahead', () => {
  const paths = floorPlan(random(7)).map((p) => pathCommands([p]).map((c): Pt => { const [y, x] = c.slice(1).split(',').map(Number); return [x / 20, y / 20]; }));
  for (const [name, machine] of Object.entries({ fast: [3000, 25, 0, 0.08], medium: [800, 8, 0.002, 0.15], slow: [300, 3, 0.008, 0.25] } as Record<string, [number, number, number, number]>)) {
    it(`keeps picture and pause close to a ${name} machine without stopping all the time`, () => {
      const pace = new Pace(), r = draw(paths, machine, pace), again = draw(paths, machine, pace);
      expect(r.sent).toBe(r.all);
      for (const x of [r, again]) {
        expect(x.stops).toBeLessThan(7);
        expect(x.far).toBeLessThan(5);
        expect(x.stock).toBeLessThan(8);
      }
    });
  }
  it('knows whether a stop would leave a mark in a curve', () => {
    const [a, b, c, d] = pathCommands([ring(50, 50, 20)]).map((x) => `${x}\x03`);
    expect(inCurve(a + b, c + d)).toBe(true);
    expect(inCurve(a + b + c, d)).toBe(true);
    expect(inCurve(a + b, 'M0,0\x03')).toBe(false);
    expect(inCurve('M0,0\x03D0,400\x03', 'D400,400\x03')).toBe(false);
  });
  it('packets hold every command once, also when a long curve is divided', () => {
    const cmds = pathCommands([ring(100, 100, 90)]), out = [...packing(cmds, 3072, 100, 200)];
    expect(out.join('')).toBe([...packing(cmds, 1e9, Infinity)].join(''));
    expect(out.length).toBeGreaterThan(2);
  });
});
