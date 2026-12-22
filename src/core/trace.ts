import type { Contour, PathNode, Pt } from './types';
import { boxOfPts, closeContour, fitContour, insideRings, polyArea, polyToContour, simplify, transformContours } from './geometry';

export interface Raster { width: number; height: number; data: Uint8Array | Uint8ClampedArray }
export interface TraceOptions {
  mode: 'silhouette' | 'outline' | 'colors';
  /** 0..255, default Otsu */
  threshold?: number;
  invert?: boolean;
  /** 2..8 clusters including the background, default 4 */
  colors?: number;
  /** 0..5 px blur radius, default 1 */
  smooth?: number;
  /** Min area in px, default 12 */
  despeckle?: number;
  /** Target mm width of the whole image */
  width: number;
}

const MAX_SIDE = 2000;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function trace(img: Raster, o: TraceOptions): { contours: Contour[]; color: string }[] {
  if (!img.width || !img.height) return [];
  const f = Math.max(1, Math.ceil(Math.max(img.width, img.height) / MAX_SIDE));
  const src = f > 1 ? downsample(img, f) : img;
  const { width: w, height: h, data } = src, n = w * h;
  let clear = 0;
  for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 128) clear++;
  const hasAlpha = clear > n * 0.02;
  const smooth = clamp(o.smooth ?? 1, 0, 5), minArea = (o.despeckle ?? 12) / (f * f);
  const scale = (f * o.width) / img.width;

  const contoursOf = (value: Uint8Array, level: number, outerOnly: boolean): Contour[] => {
    let rings = march(value, w, h, level, smooth).filter((r) => Math.abs(polyArea(r)) >= Math.max(minArea, 0.5));
    if (outerOnly) rings = outermost(rings);
    return transformContours(rings.map((r) => vectorise(r, smooth)), [scale, 0, 0, scale, 0, 0]);
  };

  if (o.mode === 'colors') {
    return colourLayers(src, clamp(Math.round(o.colors ?? 4), 2, 8), hasAlpha)
      .map(({ mask, color }) => ({ contours: contoursOf(mask, 127.5, false), color }))
      .filter((r) => r.contours.length);
  }

  // "value" is foreground-ness: 0 = certainly background
  const value = new Uint8Array(n);
  let level: number;
  if (hasAlpha) {
    for (let i = 0; i < n; i++) value[i] = o.invert ? 255 - data[i * 4 + 3] : data[i * 4 + 3];
    level = o.threshold ?? 127.5;
  } else {
    const hist = new Float64Array(256);
    for (let i = 0; i < n; i++) {
      const p = i * 4, a = data[p + 3] / 255;
      const lum = Math.round((0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) * a + 255 * (1 - a));
      hist[lum]++;
      value[i] = o.invert ? lum : 255 - lum;
    }
    const t = o.threshold ?? otsu(hist);
    if (t === null) return [];
    // a user threshold means "dark is lum <= t", Otsu already yields the exact edge level
    const edge = o.threshold === undefined ? t : t + 0.5;
    level = o.invert ? edge : 255 - edge;
  }
  const contours = contoursOf(value, clamp(level, 0.5, 254.5), o.mode === 'outline');
  return contours.length ? [{ contours, color: '#000000' }] : [];
}

function downsample(img: Raster, f: number): Raster {
  const w = Math.ceil(img.width / f), h = Math.ceil(img.height / f), data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let v = y * f; v < Math.min(img.height, (y + 1) * f); v++) for (let u = x * f; u < Math.min(img.width, (x + 1) * f); u++) {
      const p = (v * img.width + u) * 4, al = img.data[p + 3];
      r += img.data[p] * al; g += img.data[p + 1] * al; b += img.data[p + 2] * al; a += al; n++;
    }
    data.set(a ? [r / a + 0.5, g / a + 0.5, b / a + 0.5, a / n + 0.5] : [255, 255, 255, 0], (y * w + x) * 4);
  }
  return { width: w, height: h, data };
}

/** Otsu's threshold; returns the middle between both class means, which keeps edges in place. Null for a single tone. */
function otsu(hist: Float64Array): number | null {
  let total = 0, sum = 0;
  for (let i = 0; i < 256; i++) { total += hist[i]; sum += i * hist[i]; }
  let w0 = 0, s0 = 0, best = 0, mid: number | null = null;
  for (let t = 0; t < 255; t++) {
    w0 += hist[t]; s0 += t * hist[t];
    if (!w0 || w0 === total) continue;
    const d = s0 / w0 - (sum - s0) / (total - w0), v = w0 * (total - w0) * d * d;
    if (v > best) { best = v; mid = (s0 / w0 + (sum - s0) / (total - w0)) / 2; }
  }
  return mid;
}

/** Separable Gaussian in place; everything outside the grid counts as 0. */
function blur(a: Float32Array, w: number, h: number, radius: number) {
  const r = Math.ceil(radius);
  if (!r) return;
  const sigma = 0.6 * radius + 0.1;
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((s, v) => s + v, 0);
  const line = new Float32Array(Math.max(w, h));
  const run = (start: number, step: number, len: number) => {
    for (let i = 0; i < len; i++) line[i] = a[start + i * step];
    for (let i = 0; i < len; i++) {
      let v = 0;
      for (let j = Math.max(-r, -i), e = Math.min(r, len - 1 - i); j <= e; j++) v += line[i + j] * k[j + r];
      a[start + i * step] = v / sum;
    }
  };
  for (let y = 0; y < h; y++) run(y * w, 1, w);
  for (let x = 0; x < w; x++) run(x, w, h);
}

/** Marching squares. Returns closed rings (first point not repeated) in image pixel coordinates. */
function march(value: Uint8Array, iw: number, ih: number, level: number, smooth: number): Pt[][] {
  const pad = Math.ceil(smooth) + 1, w = iw + 2 * pad, h = ih + 2 * pad;
  const v = new Float32Array(w * h);
  for (let y = 0; y < ih; y++) v.set(value.subarray(y * iw, (y + 1) * iw), (y + pad) * w + pad);
  blur(v, w, h, smooth);
  // Edge ids: 2*i = from sample i to the right, 2*i+1 = from sample i downwards
  const next = new Int32Array(2 * w * h).fill(-1), edges = [0, 0, 0, 0], starts: number[] = [];
  const link = (a: number, b: number) => { next[edges[a]] = edges[b]; starts.push(edges[a]); };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    // corners clockwise: tl, tr, br, bl
    const c0 = v[i] > level, c1 = v[i + 1] > level, c2 = v[i + w + 1] > level, c3 = v[i + w] > level;
    if (c0 === c1 && c1 === c2 && c2 === c3) continue;
    edges[0] = 2 * i; edges[1] = 2 * (i + 1) + 1; edges[2] = 2 * (i + w); edges[3] = 2 * i + 1;
    // Segments run from an edge entering the inside (clockwise) to one leaving it.
    const c = [c0, c1, c2, c3];
    const saddle = c0 === c2 && c1 === c3;
    const joined = saddle && (v[i] + v[i + 1] + v[i + w] + v[i + w + 1]) / 4 > level;
    for (let k = 0; k < 4; k++) {
      if (c[k] || !c[(k + 1) % 4]) continue; // edge k goes from corner k to k+1
      if (saddle) link(k, (k + (joined ? 3 : 1)) % 4);
      else for (let j = 0; j < 4; j++) if (c[j] && !c[(j + 1) % 4]) link(k, j);
    }
  }
  const point = (e: number): Pt => {
    const i = e >> 1, step = e & 1 ? w : 1, t = (level - v[i]) / (v[i + step] - v[i]);
    const x = (i % w) - pad + 0.5, y = Math.floor(i / w) - pad + 0.5;
    return e & 1 ? [x, y + t] : [x + t, y];
  };
  const rings: Pt[][] = [];
  for (const s of starts) {
    if (next[s] < 0) continue;
    const ring: Pt[] = [];
    for (let e = s; next[e] >= 0;) {
      ring.push(point(e));
      const n = next[e];
      next[e] = -1;
      e = n;
    }
    if (ring.length > 2) rings.push(ring);
  }
  return rings;
}

function outermost(rings: Pt[][]): Pt[][] {
  const sorted = rings.map((r) => ({ r, a: Math.abs(polyArea(r)), b: boxOfPts([r])! })).sort((p, q) => q.a - p.a);
  const out: typeof sorted = [];
  for (const c of sorted) {
    const [x, y] = c.r[0];
    if (!out.some((o) => x >= o.b.x && x <= o.b.x + o.b.w && y >= o.b.y && y <= o.b.y + o.b.h && insideRings(x, y, [o.r]))) out.push(c);
  }
  return out.map((c) => c.r);
}

/** Equidistant points along an open polyline, both ends kept. */
function resample(p: Pt[], step = 1): Pt[] {
  let total = 0;
  for (let i = 1; i < p.length; i++) total += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  const n = Math.max(1, Math.round(total / step)), d = total / n, out: Pt[] = [p[0]];
  let done = 0;
  for (let i = 1; i < p.length && out.length < n; i++) {
    const [ax, ay] = p[i - 1], [bx, by] = p[i], l = Math.hypot(bx - ax, by - ay);
    while (out.length < n && done + l >= out.length * d && l > 0) {
      const t = (out.length * d - done) / l;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
    done += l;
  }
  out.push(p[p.length - 1]);
  return out;
}

/** Total least squares line: point and unit direction. */
function fitLine(p: Pt[]): [Pt, Pt] {
  let mx = 0, my = 0, xx = 0, xy = 0, yy = 0;
  for (const [x, y] of p) { mx += x / p.length; my += y / p.length; }
  for (const [x, y] of p) { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; }
  const a = 0.5 * Math.atan2(2 * xy, xx - yy);
  return [[mx, my], [Math.cos(a), Math.sin(a)]];
}

const TOL = 0.4;

/** Takes the pixel staircase out of a polyline; the ends of open runs stay put. */
function relax(p: Pt[], closed: boolean, passes = 4): Pt[] {
  const n = p.length;
  for (let i = 0; i < passes; i++) {
    p = p.map((q, j) => {
      if (!closed && (!j || j === n - 1)) return q;
      const a = p[(j + n - 1) % n], b = p[(j + 1) % n];
      return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4];
    });
  }
  return p;
}

/**
 * Marching squares output is noisy and the blur rounds corners, so corners are found over a
 * longer baseline, rebuilt as the intersection of both flanks, and only the runs between are fitted.
 */
function vectorise(ring: Pt[], smooth: number): Contour {
  const q = resample([...ring, ring[0]]);
  q.pop();
  const n = q.length;
  if (n < 12) return polyToContour(simplify([...ring, ring[0]], 0.2), true);
  const at = (i: number) => q[((i % n) + n) % n];
  const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => at(a + i));
  const k = Math.min(Math.floor(n / 6), Math.max(4, Math.ceil(smooth) + 3));
  const found: { i: number; turn: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = at(i - k), b = q[i], c = at(i + k);
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    const turn = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    if (turn > Math.PI / 4) found.push({ i, turn });
  }
  const corners: number[] = [];
  for (const { i } of found.sort((a, b) => b.turn - a.turn)) {
    if (corners.every((j) => Math.min(Math.abs(i - j), n - Math.abs(i - j)) > k)) corners.push(i);
  }
  corners.sort((a, b) => a - b);
  if (!corners.length) return fitContour(relax(q, true), true, TOL, 60);

  const m = corners.length;
  const gap = (j: number) => (corners[(j + 1) % m] - corners[j] + n) % n || n;
  const sharp = corners.map((i, j) => {
    const g = Math.min(gap(j), gap((j + m - 1) % m));
    const cut = Math.min(Math.ceil(smooth) + 1, Math.floor(g / 3));
    const len = Math.max(2, Math.min(2 * k, g - 2 * cut));
    const [p, u] = fitLine(range(i - cut - len, i - cut)), [r, v] = fitLine(range(i + cut, i + cut + len));
    const den = u[0] * v[1] - u[1] * v[0];
    let x = q[i];
    if (Math.abs(den) > 0.2) {
      const t = ((r[0] - p[0]) * v[1] - (r[1] - p[1]) * v[0]) / den;
      const c: Pt = [p[0] + u[0] * t, p[1] + u[1] * t];
      if (Math.hypot(c[0] - q[i][0], c[1] - q[i][1]) <= cut + 1.5) x = c;
    }
    return { x, cut };
  });

  const nodes: PathNode[] = [{ x: sharp[0].x[0], y: sharp[0].x[1] }];
  for (let j = 0; j < m; j++) {
    const a = sharp[j], b = sharp[(j + 1) % m];
    const run: Pt[] = [a.x, ...range(corners[j] + a.cut + 1, corners[j] + gap(j) - b.cut - 1), b.x];
    const part = simplify(run, TOL + 0.1).length === 2 ? polyToContour([a.x, b.x], false) : fitContour(relax(resample(run), false), false, TOL, 75);
    const [first, ...rest] = part.nodes;
    if (first.ho) nodes[nodes.length - 1].ho = first.ho;
    nodes.push(...rest);
  }
  const out: Contour = { closed: false, nodes };
  closeContour(out);
  return out;
}

/** sRGB to OKLab */
function lab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const R = lin(r), G = lin(g), B = lin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const dist = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
function nearest(p: number[], centres: number[][]): number {
  let best = 0;
  for (let i = 1; i < centres.length; i++) if (dist(p, centres[i]) < dist(p, centres[best])) best = i;
  return best;
}

/** k-means with farthest-point seeding; returns one binary mask per non-background colour. */
function colourLayers(img: Raster, k: number, hasAlpha: boolean): { mask: Uint8Array; color: string }[] {
  const { width: w, height: h, data } = img, n = w * h;
  const rgbAt = (i: number): [number, number, number] => {
    const p = i * 4, a = data[p + 3] / 255, on = (c: number) => Math.round(c * a + 255 * (1 - a));
    return [on(data[p]), on(data[p + 1]), on(data[p + 2])];
  };
  const solid = (i: number) => data[i * 4 + 3] >= 128;
  const rgbs: number[][] = [], pts: number[][] = [];
  // An odd stride avoids sampling the same columns over and over.
  for (let i = 0, step = Math.max(1, Math.floor(n / 20000)) | 1; i < n; i += step) if (solid(i)) {
    const c = rgbAt(i);
    rgbs.push(c); pts.push(lab(...c));
  }
  if (!pts.length) return [];
  let centres = [pts[0]];
  const far = pts.map((p) => dist(p, pts[0]));
  while (centres.length < k) {
    let best = 0;
    for (let i = 1; i < far.length; i++) if (far[i] > far[best]) best = i;
    if (far[best] < 1e-4) break;
    centres.push(pts[best]);
    pts.forEach((p, i) => { far[i] = Math.min(far[i], dist(p, pts[best])); });
  }
  let count: number[] = [];
  for (let iter = 0; iter < 12; iter++) {
    const sum = centres.map(() => [0, 0, 0]);
    count = centres.map(() => 0);
    for (const p of pts) {
      const c = nearest(p, centres);
      count[c]++;
      for (let d = 0; d < 3; d++) sum[c][d] += p[d];
    }
    centres = centres.map((c, i) => (count[i] ? sum[i].map((s) => s / count[i]) : c));
  }
  // Drop crumbs (mostly anti-aliasing) and merge shades that look alike.
  const kept: number[][] = [];
  centres.map((c, i) => ({ c, size: count[i] })).sort((a, b) => b.size - a.size).forEach(({ c, size }) => {
    if (size > pts.length * 0.002 && kept.every((o) => dist(o, c) > 0.05 ** 2)) kept.push(c);
  });
  if (!kept.length) return [];

  const lut = new Int8Array(32768).fill(-1), label = new Int8Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (!solid(i)) continue;
    const [r, g, b] = rgbAt(i), key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    if (lut[key] < 0) lut[key] = nearest(lab((r & ~7) + 4, (g & ~7) + 4, (b & ~7) + 4), kept);
    label[i] = lut[key];
  }
  let background = -1;
  if (!hasAlpha) {
    const border = kept.map(() => 0);
    const see = (i: number) => { if (label[i] >= 0) border[label[i]]++; };
    for (let x = 0; x < w; x++) { see(x); see(n - w + x); }
    for (let y = 1; y < h - 1; y++) { see(y * w); see(y * w + w - 1); }
    background = border.indexOf(Math.max(...border));
  }
  const members: number[][][] = kept.map(() => []);
  pts.forEach((p, i) => members[nearest(p, kept)].push(rgbs[i]));
  return kept.flatMap((_, c) => {
    if (c === background || !members[c].length) return [];
    // The median ignores blended edge pixels better than the mean.
    const hex = [0, 1, 2].map((d) => members[c].map((m) => m[d]).sort((a, b) => a - b)[members[c].length >> 1].toString(16).padStart(2, '0'));
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (label[i] === c) mask[i] = 255;
    return [{ mask, color: '#' + hex.join('') }];
  });
}
