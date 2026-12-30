import type { Raster } from './trace';

/** Image generators like to draw a whole sheet: many motifs in one picture, often with dashed cut lines already printed around them. */
export interface MotifSheet { /** Everything without the printed cut lines */ clean: Raster; /** Each motif by itself, in reading order. Empty if there is only one. */ parts: Raster[]; /** So clearly a sheet that it should be taken apart without asking */ sure: boolean }
const SIDE = 900;
interface Blob { n: number; x0: number; y0: number; x1: number; y1: number; colour: number }

/** Takes a picture without background (see `cutOut`) apart. */
export function motifSheet(img: Raster): MotifSheet {
  const f = Math.max(1, Math.ceil(Math.max(img.width, img.height) / SIDE)), w = Math.ceil(img.width / f), h = Math.ceil(img.height / f), n = w * h, side = Math.max(w, h), { data } = img;
  // Something is there if any dot of the square has something. That way thin lines do not break up.
  const at = new Int32Array(n), label = new Int32Array(n).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    at[y * w + x] = -1;
    look: for (let v = y * f; v < Math.min(img.height, (y + 1) * f); v++) for (let u = x * f; u < Math.min(img.width, (x + 1) * f); u++) if (data[(v * img.width + u) * 4 + 3] >= 128) { at[y * w + x] = (v * img.width + u) * 4; break look; }
  }
  const blobs: Blob[] = [], queue = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (at[s] < 0 || label[s] >= 0) continue;
    const b: Blob = { n: 0, x0: w, y0: h, x1: 0, y1: 0, colour: 0 }, id = blobs.push(b) - 1;
    let head = 0, tail = 0;
    queue[tail++] = s; label[s] = id;
    while (head < tail) {
      const i = queue[head++], x = i % w, y = (i - x) / w, p = at[i];
      b.n++; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
      b.colour += Math.max(data[p], data[p + 1], data[p + 2]) - Math.min(data[p], data[p + 1], data[p + 2]);
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) { const j = v * w + u; if (at[j] >= 0 && label[j] < 0) { label[j] = id; queue[tail++] = j; } }
    }
  }
  const long = (b: Blob) => Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1, area = (b: Blob) => (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1);
  // Dashes are short, thin and grey, and there are many of them.
  const dash = blobs.map((b) => long(b) <= side * 0.05 && b.n / long(b) <= Math.max(3, side * 0.006) && b.colour / b.n < 45), dashed = dash.filter(Boolean).length >= 12, off = blobs.map((b, i) => dashed && dash[i]);
  const root = blobs.map((_, i) => i), top = (i: number): number => (root[i] === i ? i : (root[i] = top(root[i])));
  // Every dot belongs to the motif next to it. Where two of these areas meet, the way between the motifs is known.
  const own = new Int32Array(label), far = new Int32Array(n);
  let head = 0, tail = 0;
  for (let i = 0; i < n; i++) if (own[i] >= 0) queue[tail++] = i;
  while (head < tail) {
    const i = queue[head++], x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w < n ? i + w : -1]) if (j >= 0 && own[j] < 0) { own[j] = own[i]; far[j] = far[i] + 1; queue[tail++] = j; }
  }
  // The dashes stand between the motifs, so the ways are measured without them.
  const real = new Int32Array(n).fill(-1), way = new Int32Array(n), gaps = new Map<number, number>();
  head = tail = 0;
  for (let i = 0; i < n; i++) if (label[i] >= 0 && !off[label[i]]) { real[i] = label[i]; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++], x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w < n ? i + w : -1]) {
      if (j < 0) continue;
      if (real[j] < 0) { real[j] = real[i]; way[j] = way[i] + 1; queue[tail++] = j; }
      else if (real[j] !== real[i]) { const a = Math.min(real[i], real[j]), b = Math.max(real[i], real[j]), k = a * blobs.length + b; gaps.set(k, Math.min(gaps.get(k) ?? Infinity, way[i] + way[j])); }
    }
  }
  const largest = Math.max(1, ...blobs.map((b, i) => (off[i] ? 0 : area(b)))), big = blobs.map((b, i) => !off[i] && area(b) >= largest * 0.08);
  const near = [...gaps].map(([k, gap]) => ({ a: Math.floor(k / blobs.length), b: k % blobs.length, gap })).sort((p, q) => p.gap - q.gap);
  for (const { a, b, gap } of near) if (big[a] && big[b] && gap <= side * 0.01) root[top(a)] = top(b);
  // Sparks and dots go to what is closest, one after the other.
  const home = blobs.map((_, i) => big[i]);
  for (let again = true; again;) {
    again = false;
    for (const { a, b, gap } of near) if (home[a] !== home[b] && gap <= side * 0.12) { const [small, to] = home[a] ? [b, a] : [a, b]; root[top(small)] = top(to); home[small] = true; again = true; break; }
  }
  const groups = [...new Set(blobs.flatMap((_, i) => (big[i] ? [top(i)] : [])))];
  /** Keeps only what `mine` says, cropped to it */
  const pick = (mine: (blob: number) => boolean, crop?: Blob): Raster => {
    const pad = 2 * f, x0 = crop ? Math.max(0, crop.x0 * f - pad) : 0, y0 = crop ? Math.max(0, crop.y0 * f - pad) : 0, x1 = crop ? Math.min(img.width, (crop.x1 + 1) * f + pad) : img.width, y1 = crop ? Math.min(img.height, (crop.y1 + 1) * f + pad) : img.height;
    const W = x1 - x0, H = y1 - y0, out = new Uint8ClampedArray(W * H * 4);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const p = (y * img.width + x) * 4; if (data[p + 3] && mine(own[Math.floor(y / f) * w + Math.floor(x / f)])) out.set(data.subarray(p, p + 4), ((y - y0) * W + x - x0) * 4); }
    return { width: W, height: H, data: out };
  };
  const clean = dashed && blobs.some((_, i) => !off[i]) ? pick((b) => !off[b]) : img;
  if (groups.length < 2) return { clean, parts: [], sure: false };
  const boxes = groups.map((g) => { const m = blobs.filter((_, i) => !off[i] && top(i) === g); return { g, b: { ...m[0], x0: Math.min(...m.map((b) => b.x0)), y0: Math.min(...m.map((b) => b.y0)), x1: Math.max(...m.map((b) => b.x1)), y1: Math.max(...m.map((b) => b.y1)) } }; });
  // Reading order: what overlaps in height is one row.
  const rows: (typeof boxes)[] = [];
  for (const x of boxes.sort((p, q) => p.b.y0 + p.b.y1 - q.b.y0 - q.b.y1)) { const last = rows.at(-1), mid = (x.b.y0 + x.b.y1) / 2; if (last && mid <= last[0].b.y1) last.push(x); else rows.push([x]); }
  const parts = rows.flatMap((r) => r.sort((p, q) => p.b.x0 - q.b.x0)).map(({ g, b }) => pick((i) => !off[i] && top(i) === g, b));
  return { clean, parts, sure: dashed || (rows.length > 1 && groups.length >= 4) };
}
