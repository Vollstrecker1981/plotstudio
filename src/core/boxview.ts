import type { Pt } from './types';
import { bagFlap, heartOutline, heartSide, scallops, bowEdge, bowSize, CARD_FLAP, GRIP, lidOf, purseEdge, purseGrip, purseHandle, sideOf, windowAt, type BoxSpec } from './boxes';

/** The finished box, seen from above at an angle. Drawn from the real sizes, back to front. */
export interface Face { d: string; tone: 'top' | 'front' | 'side' | 'inside' | 'hole' }
type P3 = [number, number, number];
const flat = ([x, y, z]: P3): Pt => [(x - y) * 0.866, (x + y) * 0.5 - z];
const path = (p: P3[]) => `M${p.map((q) => flat(q).map((v) => v.toFixed(2)).join(' ')).join('L')}Z`;

function prism(out: Face[], base: Pt[], z: number, h: number, top: 'top' | 'inside') {
  base.forEach((a, i) => {
    const b = base[(i + 1) % base.length], n = [b[1] - a[1], a[0] - b[0]];
    if (n[0] + n[1] > 1e-6) out.push({ d: path([[...a, z], [...b, z], [...b, z + h], [...a, z + h]]), tone: n[1] >= n[0] ? 'front' : 'side' });
  });
  out.push({ d: path(base.map((p) => [...p, z + h])), tone: top });
}
const rect = (x: number, y: number, w: number, d: number): Pt[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

export function boxView(s: BoxSpec): Face[] {
  const out: Face[] = [], { w, h } = s, d = s.d;
  const front = (z: number, tall: number) => { const q = windowAt(s.window, w / 2, tall / 2, w, tall); if (q) out.push({ d: path(q.map(([x, y]) => [x, d, z + tall - y])), tone: 'hole' }); };
  const onTop = (cx: number, cy: number, a: number, b: number, z: number) => { const q = windowAt(s.window, cx, cy, a, b); if (q) out.push({ d: path(q.map(([x, y]) => [x, y, z])), tone: 'hole' }); };
  if (s.kind === 'tuck') { prism(out, rect(0, 0, w, d), 0, h, 'top'); front(0, h); }
  if (s.kind === 'lid') { const l = lidOf(s), z = h + Math.max(w, d) * 0.22; prism(out, rect(0, 0, w, d), 0, h, 'inside'); prism(out, rect(-1, -1, w + 2, d + 2), z, l, 'top'); onTop(w / 2, d / 2, w, d, z + l); }
  if (s.kind === 'polygon') {
    const n = s.sides ?? 6, r = sideOf(w, n) / 2 / Math.sin(Math.PI / n), l = lidOf(s), z = h + w * 0.25;
    const ring = (k: number): Pt[] => Array.from({ length: n }, (_, i) => { const q = ((i + 0.5) * 2 * Math.PI) / n; return [k * Math.cos(q), k * Math.sin(q)]; });
    prism(out, ring(r), 0, h, 'inside'); prism(out, ring(r + 1), z, l, 'top'); onTop(0, 0, w, w, z + l);
  }
  if (s.kind === 'gable') {
    const r = Math.max(d * 0.7, d / 2 + 8), z = h + Math.sqrt(r * r - (d * d) / 4), m = d / 2, slot = Math.min(75, w * 0.55), e = 9;
    prism(out, rect(0, 0, w, d), 0, h, 'top');
    out.push({ d: path([[w, 0, h], [w, d, h], [w, m, z]]), tone: 'side' }, { d: path([[w, 0, h], [w, d, h], [w - m, m, z]]), tone: 'inside' });
    out.push({ d: path([[0, d, h], [w, d, h], [w, m, z], [0, m, z]]), tone: 'top' }, { d: path([[0, m, z], [w, m, z], [w, m, z + 18], [w - 12, m, z + 30], [12, m, z + 30], [0, m, z + 18]]), tone: 'front' });
    const c = slot < 36 ? Array.from({ length: 24 }, (_, i): P3 => [w / 2 + 4 * Math.cos((i * Math.PI) / 12), m, z + 15 + 4 * Math.sin((i * Math.PI) / 12)])
      : [0, 1].flatMap((k) => Array.from({ length: 13 }, (_, i): P3 => { const q = -Math.PI / 2 + (i * Math.PI) / 12 + k * Math.PI; return [w / 2 + (k ? -1 : 1) * (slot / 2 - e) + e * Math.cos(q), m, z + 15 + e * Math.sin(q)]; }));
    out.push({ d: path(c), tone: 'hole' });
    front(0, h);
  }
  if (s.kind === 'purse') {
    // Front and back lean together until the handles meet.
    const lean = d / 2 / h, tall = Math.sqrt(1 - lean * lean), m = w / 2, edge = purseEdge(w, h), half = purseGrip(w), z = h * tall;
    const face = ([x, y]: Pt, back = false): P3 => [m + x, back ? y * lean : d - y * lean, y * tall], strip = (p: Pt[]) => path([...p.map((q) => face(q)), ...p.slice().reverse().map((q) => face(q, true))]);
    out.push({ d: strip(edge.slice(0, 25)), tone: 'side' }, { d: strip(edge.slice(24)), tone: 'top' });
    out.push({ d: path([...edge.map((q) => face(q)), ...edge.slice().reverse().map(([x, y]) => face([-x, y]))]), tone: 'front' });
    out.push({ d: path(purseHandle(half + 1.35, GRIP).map(([x, y]) => [m + x, d / 2, z + y])), tone: 'top' }, { d: path(purseHandle(half - 6, GRIP - 7.5, 4).map(([x, y]) => [m + x, d / 2, z + y])), tone: 'hole' });
    const q = windowAt(s.window, 0, h * 0.48, w, h * 0.9);
    if (q) out.push({ d: path(q.map(([x, y]) => face([x, h * 0.96 - y]))), tone: 'hole' });
  }
  if (s.kind === 'drawer') {
    const pull = d * 0.45, q = windowAt(s.window, w / 2, d / 2, w, d), b = Math.min(9, w / 6, h / 2);
    prism(out, rect(0, 0, w, d), 0, h, 'top');
    if (q) out.push({ d: path(q.map(([x, y]) => [x, y, h])), tone: 'hole' });
    prism(out, rect(2, d, w - 4, pull), 0, h - 2, 'inside');
    out.push({ d: path(Array.from({ length: 17 }, (_, i): P3 => [w / 2 - b * Math.cos((i * Math.PI) / 16), d + pull, h - 2 - b * Math.sin((i * Math.PI) / 16)])), tone: 'inside' });
  }
  if (s.kind === 'round') {
    const l = lidOf(s), up = h + w * 0.22, can = (r: number, z: number, tall: number, top: Face['tone']) => {
      const at = (i: number, v: number): P3 => [r * Math.cos((i * Math.PI) / 32), r * Math.sin((i * Math.PI) / 32), v], half = Array.from({ length: 33 }, (_, i) => i - 8);
      out.push({ d: path([...half.map((i) => at(i, z)), ...half.slice().reverse().map((i) => at(i, z + tall))]), tone: 'front' }, { d: path(Array.from({ length: 64 }, (_, i) => at(i, z + tall))), tone: top });
    };
    can(w / 2, 0, h, 'inside'); can(w / 2 + 1, up, l, 'top'); onTop(0, 0, w * 0.85, w * 0.85, up + l);
  }
  if (s.kind === 'house') {
    const z = h + w / 2, q = windowAt(s.window, w / 2, h * 0.45, w, h);
    out.push({ d: path([[w, 0, 0], [w, d, 0], [w, d, h], [w, 0, h]]), tone: 'side' }, { d: path([[w, 0, h], [w, d, h], [w / 2, d, z], [w / 2, 0, z]]), tone: 'top' }, { d: path([[0, d, 0], [w, d, 0], [w, d, h], [w / 2, d, z], [0, d, h]]), tone: 'front' });
    if (q) out.push({ d: path(q.map(([x, y]) => [x, d, h - y])), tone: 'hole' });
  }
  if (s.kind === 'pyramid') {
    const l = Math.hypot(h, w / 2), q = windowAt(s.window, 0, l * 0.3, w * 0.75, l * 0.5), tip: P3 = [w / 2, w / 2, h];
    out.push({ d: path([[w, 0, 0], [w, w, 0], tip]), tone: 'side' }, { d: path([[0, w, 0], [w, w, 0], tip]), tone: 'front' });
    if (q) out.push({ d: path(q.map(([x, y]) => { const v = (l * 0.6 - y) / l; return [w / 2 + x, w - (v * w) / 2, v * h]; })), tone: 'hole' });
  }
  if (s.kind === 'basket') {
    prism(out, rect(0, 0, w, d), 0, h, 'inside');
    const b = Math.min(18, d * 0.4) / 2, arch = (y: number) => Array.from({ length: 33 }, (_, i): P3 => [w / 2 - (w / 2) * Math.cos((i * Math.PI) / 32), y, h + (w / 2) * Math.sin((i * Math.PI) / 32)]);
    out.push({ d: path([...arch(d / 2 - b).slice(0, 25), ...arch(d / 2 + b).slice(0, 25).reverse()]), tone: 'inside' }, { d: path([...arch(d / 2 - b).slice(8), ...arch(d / 2 + b).slice(8).reverse()]), tone: 'top' });
  }
  if (s.kind === 'heart') {
    // Lies flat with its point towards the viewer. Of the lobes only the first eighth of a turn shows its wall.
    const a = heartSide(w), l = lidOf(s), up = h + w * 0.2, part = (o: number, z: number, tall: number, top: Face['tone']) => {
      const one = heartOutline(a, o), seen = one.slice(0, 2 + Math.round((48 * Math.PI) / 4 / Math.PI)), strip = (p: Pt[]) => path([...p.map(([x, y]): P3 => [x, y, z]), ...p.slice().reverse().map(([x, y]): P3 => [x, y, z + tall])]);
      out.push({ d: strip(seen), tone: 'side' }, { d: strip(seen.map(([x, y]): Pt => [y, x])), tone: 'front' }, { d: path(one.map(([x, y]) => [x, y, z + tall])), tone: top });
    };
    part(0, 0, h, 'inside'); part(1, up, l, 'top');
    const q = windowAt(s.window, 0, 0, a * 0.85, a * 0.85);
    if (q) out.push({ d: path(q.map(([x, y]) => [a / 2 + (x + y) * Math.SQRT1_2, a / 2 + (y - x) * Math.SQRT1_2, up + l])), tone: 'hole' });
  }
  if (s.kind === 'bag') {
    const z = Math.sqrt(h * h - (d * d) / 4), on = ([x, v]: Pt): P3 => [x, d / 2 + (d / 2) * (v / h), z * (1 - v / h)], f = bagFlap(h), q = windowAt(s.window, w / 2, h * 0.62, w, h * 0.6);
    out.push({ d: path([[w, 0, 0], [w, d, 0], [w, d / 2, z]]), tone: 'inside' }, { d: path([[w, 0, 0], [w, d, 0], [w - d / 4, d / 2, d / 2]]), tone: 'side' });
    out.push({ d: path(([[0, 0], [w, 0], [w, h], [0, h]] as Pt[]).map(on)), tone: 'front' });
    if (q) out.push({ d: path(q.map(on)), tone: 'hole' });
    out.push({ d: path(([[0, 0], ...scallops(w).map(([x, y]): Pt => [x, f + y]), [w, 0]] as Pt[]).map(on)), tone: 'top' });
  }
  if (s.kind === 'card') {
    // Lies on its back, the closed front faces up.
    prism(out, rect(0, 0, w, h), 0, d, 'top');
    const on = (p: Pt[]) => path(p.map(([x, y]) => [x, y, d])), k = Math.min(12, h * 0.2), tw = Math.min(40, w * 0.45), y = h * CARD_FLAP;
    out.push({ d: on([[0, h * 0.3], [w, h * 0.3], [w, h], [0, h]]), tone: 'side' });
    out.push({ d: on([[0, 0], [w, 0], [w, y], [(w + tw) / 2, y], [(w + tw) / 2 - k * 0.6, y + k], [(w - tw) / 2 + k * 0.6, y + k], [(w - tw) / 2, y], [0, y]]), tone: 'front' });
  }
  if (s.kind === 'bow') {
    const { tall, knot } = bowSize(w), m = d / 2;
    prism(out, rect(0, 0, w, d), 0, h, 'top'); front(0, h);
    out.push({ d: path(bowEdge(w).map(([x, z]) => [w / 2 + x, m, h + z])), tone: 'front' });
    out.push({ d: path([[-1, 0.25], [1, 0.25], [1, 0.65], [-1, 0.65]].map(([x, z]) => [w / 2 + (x * knot) / 2, m, h + z * tall])), tone: 'side' });
  }
  if (s.kind === 'pillow') {
    // Lies flat, its length runs away from the viewer.
    const b = d / 2, u = Array.from({ length: 25 }, (_, i) => i / 24), edge = (y: number, back: boolean, up: number): P3[] => u.map((t) => { const c = 4 * b * t * (1 - t); return [t * w, back ? y + c : y - c, up * c]; });
    out.push({ d: path([...edge(h, false, -1), ...edge(h, false, 1).reverse()]), tone: 'front' }, { d: path([...edge(0, true, 1), ...edge(h, false, 1).reverse()]), tone: 'top' });
    const q = windowAt(s.window, w / 2, h / 2, w, h - 2 * d);
    if (q) out.push({ d: path(q.map(([x, y]) => [x, y, 4 * b * (x / w) * (1 - x / w)])), tone: 'hole' });
  }
  if (s.kind === 'explosion') {
    const l = lidOf(s), n = s.layers ?? 1;
    for (let i = 0; i < n; i++) {
      const o = 6 * i, a = w - 2 * o, k = h - o, c = k * 0.62, z = k * 0.78, x0 = o, x1 = o + a;
      const wall = (p: P3[], tone: Face['tone']) => out.push({ d: path(p), tone });
      wall([[x0, x0, 0], [x1, x0, 0], [x1, x0 - c, z], [x0, x0 - c, z]], 'inside'); wall([[x0, x0, 0], [x0, x1, 0], [x0 - c, x1, z], [x0 - c, x0, z]], 'inside');
      out.push({ d: path(rect(x0, x0, a, a).map((p) => [...p, 0])), tone: 'top' });
    }
    for (let i = n - 1; i >= 0; i--) {
      const o = 6 * i, a = w - 2 * o, k = h - o, c = k * 0.95, z = k * 0.3, x0 = o, x1 = o + a;
      out.push({ d: path([[x1, x0, 0], [x1, x1, 0], [x1 + c, x1, z], [x1 + c, x0, z]]), tone: 'side' }, { d: path([[x0, x1, 0], [x1, x1, 0], [x1, x1 + c, z], [x0, x1 + c, z]]), tone: 'front' });
    }
    prism(out, rect(-1, -1, w + 2, w + 2), h * 1.5, l, 'top');
  }
  return out;
}
/** Box around the drawing for the viewBox */
export function viewBox(f: Face[], pad = 4): string {
  const p = f.flatMap((x) => x.d.slice(1, -1).split('L').map((q) => q.split(' ').map(Number))), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return [x, y, Math.max(...xs) + pad - x, Math.max(...ys) + pad - y].map((v) => v.toFixed(1)).join(' ');
}
