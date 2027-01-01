import type { Contour, Pt } from './types';
import { fitContour, polyArea, polyToContour, simplify } from './geometry';
import { booleanRings, coverOfLines, ringsArea } from './boolean';
import type { ImportResult, ImportedItem } from './svg-import';
import { problem } from './i18n/message';

/** Stitches in 0.1 mm behind a header of 512 bytes, three bytes each. There are no thread colours, only stops to change them. */
const HEADER = 512, MAX_STITCHES = 150000;
/** Cut lines first, then the threads in the order they are sewn */
const CUTS = ['#d6006d', '#e07800', '#7a3fd1', '#c0392b'], THREADS = ['#1a8f4c', '#0077c8', '#00868b', '#5b6470'];
const far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Seams in mm by thread; a seam ends where the thread is cut or jumps. */
export function readStitches(d: Uint8Array): Pt[][][] {
  const bit = (v: number, n: number) => (v >> n) & 1, threads: Pt[][][] = [[[]]];
  let x = 0, y = 0;
  if (d.length < HEADER + 3 || !/^LA:/.test(String.fromCharCode(...d.subarray(0, 3)))) throw problem('import.dstBroken');
  for (let i = HEADER, n = 0; i + 2 < d.length; i += 3) {
    const [a, b, c] = [d[i], d[i + 1], d[i + 2]];
    if (c === 0xf3) break;
    if (++n > MAX_STITCHES) throw problem('import.dstLarge');
    x += bit(a, 0) - bit(a, 1) + 9 * (bit(a, 2) - bit(a, 3)) + 3 * (bit(b, 0) - bit(b, 1)) + 27 * (bit(b, 2) - bit(b, 3)) + 81 * (bit(c, 2) - bit(c, 3));
    y += bit(a, 7) - bit(a, 6) + 9 * (bit(a, 5) - bit(a, 4)) + 3 * (bit(b, 7) - bit(b, 6)) + 27 * (bit(b, 5) - bit(b, 4)) + 81 * (bit(c, 5) - bit(c, 4));
    const seams = threads[threads.length - 1], seam = seams[seams.length - 1], at: Pt = [x / 10, -y / 10 + 0];
    if ((c & 0xc0) === 0xc0) threads.push([[at]]);
    // The jump itself is not sewn, the next seam starts where the last one of a row ends.
    else if (c & 0x80) { if (seam.length > 1) seams.push([at]); else seams[seams.length - 1] = [at]; }
    else if (!seam.length || far(seam[seam.length - 1], at) > 0.01) seam.push(at);
  }
  return threads.map((t) => t.filter((s) => s.length > 1)).filter((t) => t.length);
}

/** Thread that runs along a line. Satin, zigzag and filled areas turn back with nearly every stitch. */
const runs = (seams: Pt[][]) => {
  let back = 0, all = 0;
  for (const s of seams) for (let i = 1; i + 1 < s.length; i++) {
    const [a, b, c] = [s[i - 1], s[i], s[i + 1]]; all++;
    if ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < -0.2 * far(a, b) * far(b, c)) back++;
  }
  return back < 0.15 * all;
};
/**
 * Closed outlines in a seam. Without a stop the thread goes on from the outside of a letter to the hole inside it, so
 * everything between two outlines is only the way there. An outline that is sewn twice counts once.
 */
export function outlines(seam: Pt[]): Pt[][] {
  const out: Pt[][] = [];
  for (let i = 0; i < seam.length - 3;) {
    let end = 0, near = 0.35;
    for (let j = i + 1, l = 0; j < seam.length; j++) {
      l += far(seam[j - 1], seam[j]);
      const d = far(seam[i], seam[j]);
      if (end && d > 3) break;
      if (l > 6 && d < near && Math.abs(polyArea(seam.slice(i, j))) > 3) { end = j; near = d; }
    }
    if (!end) { i++; continue; }
    const ring = seam.slice(i, end);
    if (!out.some((o) => same(ring, o))) out.push(ring);
    i = end;
  }
  // A single outline may end a stitch before its start.
  if (!out.length && far(seam[0], seam[seam.length - 1]) < 3 && Math.abs(polyArea(seam)) > 3) out.push(seam);
  return out;
}
const toLine = (p: Pt, ring: Pt[]) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy));
  }
  return best;
};
const same = (a: Pt[], b: Pt[], tol = 0.8) => a.filter((p) => toLine(p, b) < tol).length > 0.9 * a.length;
const length = (s: Pt[]) => s.slice(1).reduce((l, p, i) => l + far(s[i], p), 0);

/**
 * An embroidery file. In an appliqué the first seam marks where the fabric goes, the next one holds it and satin covers
 * the edge. The first is what has to be cut. Of the others, those that can still be seen in the end come along as a picture.
 */
export function importDst(data: Uint8Array): ImportResult {
  const threads = readStitches(data), cut: Pt[][][] = [], covers: { thread: number; rings: Pt[][] }[] = [];
  threads.forEach((seams, n) => {
    const rings = runs(seams) ? seams.flatMap(outlines) : [], closed = rings.reduce((l, r) => l + length(r), 0) > 0.7 * seams.reduce((l, s) => l + length(s), 0);
    // A line sewn along one that is cut already holds the fabric down.
    if (closed && n < threads.length - 1 && !rings.every((r) => cut.flat().some((c) => same(r, c, 2)))) { cut.push(rings); return; }
    covers.push({ thread: n + 1, rings: coverOfLines(seams, 0.4, 0.5).filter((r) => Math.abs(polyArea(r)) > 0.2).map((r) => simplify([...r, r[0]], 0.08).slice(0, -1)).filter((r) => r.length > 2) });
  });
  const area = (rings: Pt[][]) => rings.map((r) => polyToContour(r, true));
  const seen = covers.filter(({ rings }, i) => rings.length && (i === covers.length - 1 || ringsArea(booleanRings('subtract', area(rings), covers.slice(i + 1).map((c) => area(c.rings)))) > 0.25 * ringsArea(rings)));
  const shown = seen.map(({ thread, rings }, i): ImportedItem => ({ contours: area(rings), color: THREADS[i % THREADS.length], name: '', action: 'print', thread }));
  if (!cut.length && !shown.length) throw problem('import.dstNothing');
  // Curves come as straight stitches of about 2 mm, so only a clear bend is a corner.
  const lines: ImportedItem[] = cut.map((rings, i) => ({ contours: rings.map((r): Contour => fitContour(r, true, 0.08, 50)), color: CUTS[i % CUTS.length], name: '' }));
  const pts = [...lines, ...shown].flatMap((i) => i.contours.flatMap((c) => c.nodes)), xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), least = (v: number[]) => v.reduce((a, b) => Math.min(a, b)), most = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
  return { items: [...shown, ...lines], width: most(xs) - least(xs), height: most(ys) - least(ys), warnings: [lines.length ? 'stitched' : 'onlyStitches'] };
}
