import type { Box, Pt, Scrap } from './types';
import { simplify } from './geometry';
import type { Raster } from './trace';

/** Matrix that takes points of a w × h rectangle to four corners in a picture (top left, top right, bottom right, bottom left). */
export function perspective([a, b, c, d]: Pt[], w: number, h: number): (x: number, y: number) => Pt {
  const sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1], x1 = b[0] - c[0], x2 = d[0] - c[0], y1 = b[1] - c[1], y2 = d[1] - c[1], det = x1 * y2 - x2 * y1;
  const g = (sx * y2 - x2 * sy) / det, k = (x1 * sy - sx * y1) / det;
  const m = [b[0] - a[0] + g * b[0], d[0] - a[0] + k * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + k * d[1], a[1]];
  return (x, y) => { const u = x / w, v = y / h, z = g * u + k * v + 1; return [(m[0] * u + m[1] * v + m[2]) / z, (m[3] * u + m[4] * v + m[5]) / z]; };
}
/** Four corners form a proper shape if every turn goes the same way. */
export const convex = (p: Pt[]) => p.every((_, i) => { const [a, b, c] = [p[i], p[(i + 1) % 4], p[(i + 2) % 4]]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 100; });

/** The mat as seen straight from above, `ppm` pixels per millimetre. */
export function flattenPhoto(img: Raster, corners: Pt[], w: number, h: number, ppm: number): Raster {
  const W = Math.round(w * ppm), H = Math.round(h * ppm), data = new Uint8ClampedArray(W * H * 4), to = perspective(corners, W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [px, py] = to(x + 0.5, y + 0.5), fx = Math.max(0, Math.min(img.width - 1.001, px - 0.5)), fy = Math.max(0, Math.min(img.height - 1.001, py - 0.5)), ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, i = (iy * img.width + ix) * 4, r = img.width * 4, o = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) data[o + c] = (img.data[i + c] * (1 - u) + img.data[i + 4 + c] * u) * (1 - v) + (img.data[i + r + c] * (1 - u) + img.data[i + r + 4 + c] * u) * v;
    data[o + 3] = 255;
  }
  return { width: W, height: H, data };
}

/** Lightness and two colour axes; lightness counts less because shadows are not material. */
function colours({ width, height, data }: Raster): Float32Array {
  const out = new Float32Array(width * height * 3), f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), lin = Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
  for (let i = 0; i < width * height; i++) {
    const r = lin[data[i * 4]], g = lin[data[i * 4 + 1]], b = lin[data[i * 4 + 2]];
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
    out[i * 3] = (116 * y - 16) * 0.6; out[i * 3 + 1] = 500 * (x - y); out[i * 3 + 2] = 200 * (y - z);
  }
  return out;
}
/** Minimum or maximum in a square of ±r, separable. */
function spread(m: Uint8Array, W: number, H: number, r: number, want: 0 | 1): Uint8Array {
  const line = (src: Uint8Array, n: number, count: number, step: number, next: number) => {
    const out = new Uint8Array(src.length);
    for (let j = 0; j < count; j++) {
      let last = -1e9;
      for (let i = 0; i < n; i++) { const p = j * next + i * step; if (src[p] === want) last = i; out[p] = i - last <= r ? want : 1 - want; }
      last = 1e9;
      for (let i = n - 1; i >= 0; i--) { const p = j * next + i * step; if (src[p] === want) last = i; if (last - i <= r) out[p] = want; }
    }
    return out;
  };
  return line(line(m, W, H, 1, W), H, W, W, 1);
}
/** Largest upright rectangle inside a mask, by the histogram method. */
export function largestRect(has: (i: number) => boolean, W: number, b: { x0: number; y0: number; x1: number; y1: number }) {
  const n = b.x1 - b.x0 + 1, h = new Int32Array(n + 1);
  let best = { x: 0, y: 0, w: 0, h: 0 };
  for (let y = b.y0; y <= b.y1; y++) {
    for (let x = 0; x < n; x++) h[x] = has(y * W + b.x0 + x) ? h[x] + 1 : 0;
    const st: number[] = [];
    for (let x = 0; x <= n; x++) {
      while (st.length && h[st[st.length - 1]] >= h[x]) {
        const k = h[st.pop()!], l = st.length ? st[st.length - 1] + 1 : 0;
        if (k * (x - l) > best.w * best.h) best = { x: b.x0 + l, y: y - k + 1, w: x - l, h: k };
      }
      st.push(x);
    }
  }
  return best;
}

/** Runs along the pixel edges of a mask, outer borders and holes alike. */
function outline(has: (i: number) => boolean, cells: number[], W: number, ppm: number): Pt[][] {
  const next = new Map<number, number[]>(), V = W + 1, id = (x: number, y: number) => y * V + x, rings: Pt[][] = [];
  const edge = (a: number, b: number) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (const p of cells) {
    const x = p % W, y = (p - x) / W;
    if (!has(p - W)) edge(id(x, y), id(x + 1, y));
    if (x === W - 1 || !has(p + 1)) edge(id(x + 1, y), id(x + 1, y + 1));
    if (!has(p + W)) edge(id(x + 1, y + 1), id(x, y + 1));
    if (x === 0 || !has(p - 1)) edge(id(x, y + 1), id(x, y));
  }
  for (const [start, l] of next) while (l.length) {
    const ring: Pt[] = [];
    let at = start;
    do { ring.push([(at % V) / ppm, Math.floor(at / V) / ppm]); at = next.get(at)!.pop()!; } while (at !== start);
    ring.push(ring[0]);
    const s = simplify(ring, 0.6).slice(0, -1).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100] as Pt);
    if (s.length > 2) rings.push(s);
  }
  return rings;
}

/**
 * Finds pieces of material on a flattened photo: for each its outline and the largest upright rectangle inside, in mm.
 * The mat is taken to be the most common colour; its brightness may drift across the picture.
 * `inset` keeps clear of the edge, because a phone picture is only accurate to a few millimetres.
 */
export function findPieces(img: Raster, ppm: number, inset = 3): Scrap[] {
  const { width: W, height: H } = img, n = W * H, c = colours(img), bins = new Map<number, number>();
  const key = (i: number) => Math.round(c[i * 3] / 7) * 10000 + Math.round((c[i * 3 + 1] + 128) / 7) * 100 + Math.round((c[i * 3 + 2] + 128) / 7);
  for (let i = 0; i < n; i += 3) bins.set(key(i), (bins.get(key(i)) ?? 0) + 1);
  const top = [...bins].reduce((a, b) => (b[1] > a[1] ? b : a))[0], start = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < n; i += 3) if (key(i) === top) { count++; for (let k = 0; k < 3; k++) start[k] += c[i * 3 + k]; }
  // value = p0 + p1·x + p2·y per axis, refitted to the pixels that look like mat
  let plane = start.map((v) => [v / count, 0, 0]);
  const dist = (i: number) => { const x = (i % W) / W - 0.5, y = Math.floor(i / W) / H - 0.5; let d = 0; for (let k = 0; k < 3; k++) d += (c[i * 3 + k] - plane[k][0] - plane[k][1] * x - plane[k][2] * y) ** 2; return Math.sqrt(d); };
  for (const limit of [12, 10, 10, 10]) {
    const S = new Float64Array(6), T = [0, 1, 2].map(() => new Float64Array(3));
    for (let i = 0; i < n; i += 5) if (dist(i) < limit) {
      const x = (i % W) / W - 0.5, y = Math.floor(i / W) / H - 0.5;
      S[0]++; S[1] += x; S[2] += y; S[3] += x * x; S[4] += x * y; S[5] += y * y;
      for (let k = 0; k < 3; k++) { const v = c[i * 3 + k]; T[k][0] += v; T[k][1] += v * x; T[k][2] += v * y; }
    }
    const [s, a, b, d, e, f] = S, D = s * (d * f - e * e) - a * (a * f - e * b) + b * (a * e - d * b);
    if (Math.abs(D) < 1e-6 * s ** 3) break;
    plane = T.map(([p, q, r]) => [(p * (d * f - e * e) - a * (q * f - e * r) + b * (q * e - d * r)) / D, (s * (q * f - e * r) - p * (a * f - e * b) + b * (a * r - q * b)) / D, (s * (d * r - q * e) - a * (a * r - q * b) + p * (a * e - d * b)) / D]);
  }
  let m: Uint8Array = new Uint8Array(n);
  for (let i = 0; i < n; i++) m[i] = dist(i) > 11 ? 1 : 0;
  // Drop the printed grid of the mat, then close scratches and reflections inside the pieces.
  const thin = Math.max(1, Math.round(1.5 * ppm)), gap = Math.round(2 * ppm);
  m = spread(spread(m, W, H, thin, 0), W, H, thin, 1);
  m = spread(spread(m, W, H, gap, 1), W, H, gap, 0);
  const seen = new Uint8Array(n), out: (Scrap & { area: number })[] = [], edge = Math.round(inset * ppm);
  const inner = spread(m, W, H, edge, 0);
  for (let i = 0; i < n; i++) {
    if (!inner[i] || seen[i]) continue;
    const mine = [i], b = { x0: W, y0: H, x1: 0, y1: 0 };
    seen[i] = 1;
    for (let q = 0; q < mine.length; q++) {
      const p = mine[q], x = p % W, y = (p - x) / W;
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
      for (const [r, ok] of [[p - 1, x > 0], [p + 1, x < W - 1], [p - W, y > 0], [p + W, y < H - 1]] as const) if (ok && inner[r] && !seen[r]) { seen[r] = 1; mine.push(r); }
    }
    const own = new Set(mine), r = largestRect((p) => own.has(p), W, b), mm = { x: Math.ceil(r.x / ppm), y: Math.ceil(r.y / ppm), w: 0, h: 0 };
    mm.w = Math.floor((r.x + r.w) / ppm) - mm.x; mm.h = Math.floor((r.y + r.h) / ppm) - mm.y;
    if (mm.w >= 10 && mm.h >= 10) out.push({ ...mm, shape: outline((p) => own.has(p), mine, W, ppm), area: mine.length });
  }
  return out.sort((a, b) => b.area - a.area).slice(0, 12).map(({ area: _, ...b }) => b);
}
