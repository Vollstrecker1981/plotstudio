import type { Box, Contour, Matrix, PathNode, Pt } from './types';

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** a after b: applies b first, then a. */
export function mul(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}
export const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
export function scaleAbout(sx: number, sy: number, cx: number, cy: number): Matrix {
  return [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
}
export function rotateAbout(deg: number, cx: number, cy: number): Matrix {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
}
export const applyPt = (m: Matrix, x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const invert = (m: Matrix): Matrix => {
  const d = m[0] * m[3] - m[1] * m[2];
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
};
export const matrixAngle = (m: Matrix) => (Math.atan2(m[1], m[0]) * 180) / Math.PI;
export const matrixScale = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

export function transformContours(cs: Contour[], m: Matrix): Contour[] {
  return cs.map((c) => ({
    closed: c.closed,
    nodes: c.nodes.map((n) => {
      const [x, y] = applyPt(m, n.x, n.y);
      const out: PathNode = { x, y };
      if (n.hi) out.hi = applyPt(m, n.hi[0], n.hi[1]);
      if (n.ho) out.ho = applyPt(m, n.ho[0], n.ho[1]);
      return out;
    }),
  }));
}

/** Pairs of nodes that form a segment, including the closing one. */
export function segments(c: Contour): [PathNode, PathNode][] {
  const out: [PathNode, PathNode][] = [];
  for (let i = 1; i < c.nodes.length; i++) out.push([c.nodes[i - 1], c.nodes[i]]);
  if (c.closed && c.nodes.length > 1) out.push([c.nodes[c.nodes.length - 1], c.nodes[0]]);
  return out;
}

function flattenCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, tol: number, out: Pt[]) {
  // Segment count from the second difference bound: error <= max|d2| * h^2 / 8 with d2 <= 6*M
  const m = Math.max(
    Math.hypot(p0[0] - 2 * p1[0] + p2[0], p0[1] - 2 * p1[1] + p2[1]),
    Math.hypot(p1[0] - 2 * p2[0] + p3[0], p1[1] - 2 * p2[1] + p3[1]),
  );
  const n = Math.min(400, Math.max(1, Math.ceil(Math.sqrt((6 * m) / (8 * tol)))));
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
}

/** Polyline of a contour. Closed contours repeat their first point at the end. */
export function flatten(c: Contour, tol = 0.02): Pt[] {
  if (!c.nodes.length) return [];
  const out: Pt[] = [[c.nodes[0].x, c.nodes[0].y]];
  for (const [a, b] of segments(c)) {
    if (a.ho || b.hi) flattenCubic([a.x, a.y], a.ho ?? [a.x, a.y], b.hi ?? [b.x, b.y], [b.x, b.y], tol, out);
    else out.push([b.x, b.y]);
  }
  return out;
}

export function boxOfPts(lists: Pt[][]): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lists) for (const [x, y] of l) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export const boxOfContours = (cs: Contour[]) => boxOfPts(cs.map((c) => flatten(c, 0.05)));
export function unionBox(boxes: (Box | null)[]): Box | null {
  const pts: Pt[] = [];
  for (const b of boxes) if (b) pts.push([b.x, b.y], [b.x + b.w, b.y + b.h]);
  return boxOfPts([pts]);
}

export function polyLength(p: Pt[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return l;
}
export function polyArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return a / 2;
}
/** Even-odd point in polygon over several rings. */
export function insideRings(x: number, y: number, rings: Pt[][]): boolean {
  let inside = false;
  for (const p of rings) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Douglas-Peucker, iterative so that long traces cannot overflow the stack. */
export function simplify(p: Pt[], tol: number): Pt[] {
  if (p.length < 3) return p.slice();
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: Pt[] = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, len = Math.hypot(dx, dy);
    let best = tol, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = p[i][0] - ax, py = p[i][1] - ay;
      let d: number;
      if (len < 1e-9) d = Math.hypot(px, py);
      else {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (len * len)));
        d = Math.hypot(px - t * dx, py - t * dy);
      }
      if (d > best) { best = d; idx = i; }
    }
    if (idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

const f = (n: number) => String(Math.round(n * 1000) / 1000);

export function contoursToPath(cs: Contour[]): string {
  let d = '';
  for (const c of cs) {
    if (!c.nodes.length) continue;
    d += `M${f(c.nodes[0].x)} ${f(c.nodes[0].y)}`;
    for (const [a, b] of segments(c)) {
      if (a.ho || b.hi) {
        const h1 = a.ho ?? [a.x, a.y], h2 = b.hi ?? [b.x, b.y];
        d += `C${f(h1[0])} ${f(h1[1])} ${f(h2[0])} ${f(h2[1])} ${f(b.x)} ${f(b.y)}`;
      } else d += `L${f(b.x)} ${f(b.y)}`;
    }
    if (c.closed) d += 'Z';
  }
  return d;
}

/** SVG path data parser, supports every command including arcs and compact number notation. */
export function parsePath(d: string): Contour[] {
  const tok = d.match(/[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? [];
  // Arc flags may be glued to the next number ("a1 1 0 01.5.5"), so arcs get their own scanner.
  const out: Contour[] = [];
  let cur: Contour | null = null;
  let x = 0, y = 0, sx = 0, sy = 0, cmd = '', prev = '', cx = 0, cy = 0, i = 0;
  const num = () => {
    const v = Number(tok[i++]);
    if (!Number.isFinite(v)) throw new Error('Invalid path data');
    return v;
  };
  const flag = () => {
    const t = tok[i];
    if (t === undefined) throw new Error('Invalid path data');
    if (t.length > 1 && (t[0] === '0' || t[0] === '1')) {
      tok[i] = t.slice(1);
      // "01.5.5": the remainder may itself still start with a flag
      return Number(t[0]);
    }
    i++;
    return Number(t);
  };
  const start = () => {
    if (!cur) { cur = { closed: false, nodes: [{ x, y }] }; out.push(cur); }
    return cur;
  };
  const line = (nx: number, ny: number) => { start().nodes.push({ x: nx, y: ny }); x = nx; y = ny; };
  const cubic = (a: number, b: number, c: number, e: number, nx: number, ny: number) => {
    const s = start();
    s.nodes[s.nodes.length - 1].ho = [a, b];
    s.nodes.push({ x: nx, y: ny, hi: [c, e] });
    x = nx; y = ny; cx = c; cy = e;
  };
  while (i < tok.length) {
    if (/^[a-zA-Z]$/.test(tok[i])) cmd = tok[i++];
    else if (!cmd || cmd === 'Z' || cmd === 'z') throw new Error('Invalid path data');
    const rel = cmd === cmd.toLowerCase(), ox = rel ? x : 0, oy = rel ? y : 0, C = cmd.toUpperCase();
    switch (C) {
      case 'M':
        x = ox + num(); y = oy + num(); sx = x; sy = y; cur = null;
        cmd = rel ? 'l' : 'L';
        break;
      case 'L': line(ox + num(), oy + num()); break;
      case 'H': line(ox + num(), y); break;
      case 'V': line(x, oy + num()); break;
      case 'C': cubic(ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()); break;
      case 'S': {
        const a = /[CS]/.test(prev) ? 2 * x - cx : x, b = /[CS]/.test(prev) ? 2 * y - cy : y;
        cubic(a, b, ox + num(), oy + num(), ox + num(), oy + num());
        break;
      }
      case 'Q': case 'T': {
        let qx: number, qy: number;
        if (C === 'Q') { qx = ox + num(); qy = oy + num(); }
        else { qx = /[QT]/.test(prev) ? 2 * x - cx : x; qy = /[QT]/.test(prev) ? 2 * y - cy : y; }
        const nx = ox + num(), ny = oy + num();
        cubic(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny);
        cx = qx; cy = qy;
        break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag(), nx = ox + num(), ny = oy + num();
        for (const s of arcToCubics(x, y, rx, ry, rot, large, sweep, nx, ny)) cubic(...s);
        break;
      }
      case 'Z':
        if (cur) closeContour(cur);
        x = sx; y = sy; cur = null;
        break;
      default: throw new Error(`Unsupported path command ${cmd}`);
    }
    prev = C;
  }
  return out.filter((c) => c.nodes.length > 1);
}

/** Marks as closed and drops a duplicated end node, keeping its incoming handle. */
export function closeContour(c: Contour) {
  c.closed = true;
  const a = c.nodes[0], b = c.nodes[c.nodes.length - 1];
  if (c.nodes.length > 2 && Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) {
    if (b.hi) a.hi = b.hi;
    c.nodes.pop();
  }
}

type Cubic = [number, number, number, number, number, number];
export function arcToCubics(x1: number, y1: number, rx: number, ry: number, rot: number, large: number, sweep: number, x2: number, y2: number): Cubic[] {
  if (x1 === x2 && y1 === y2) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  const phi = (rot * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = c * dx + s * dy, yp = -s * dx + c * dy;
  const l = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = (k * rx * yp) / ry, cyp = (-k * ry * xp) / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const t1 = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  let dt = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - t1;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), step = dt / n, h = (4 / 3) * Math.tan(step / 4);
  const at = (u: number, v: number): Pt => [cx + c * rx * u - s * ry * v, cy + s * rx * u + c * ry * v];
  const out: Cubic[] = [];
  for (let i = 0; i < n; i++) {
    const a = t1 + i * step, b = a + step;
    const p1 = at(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a));
    const p2 = at(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b));
    const p3: Pt = i === n - 1 ? [x2, y2] : at(Math.cos(b), Math.sin(b));
    out.push([...p1, ...p2, ...p3]);
  }
  return out;
}

export function polyToContour(p: Pt[], closed: boolean): Contour {
  const nodes = p.map(([x, y]) => ({ x, y }));
  const c: Contour = { closed: false, nodes };
  if (closed) closeContour(c);
  return c;
}

/**
 * Fits smooth beziers through a dense polyline while keeping real corners.
 * Schneider's algorithm; used after booleans, offsets and tracing so results stay editable.
 */
export function fitContour(points: Pt[], closed: boolean, tol = 0.03, cornerDeg = 32): Contour {
  let p = points.filter((q, i) => !i || Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]) > 1e-5);
  if (closed && p.length > 1 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-5) p.pop();
  if (p.length < 4) return polyToContour(p, closed);
  const n = p.length, corner: number[] = [];
  const lim = Math.cos((cornerDeg * Math.PI) / 180);
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    const sharp = (ux * vx + uy * vy) / (lu * lv) < lim;
    // A long straight run meeting a curve keeps its end point, otherwise lines start to wobble.
    const straight = Math.max(lu, lv) > 1.5 && Math.max(lu, lv) > 6 * Math.min(lu, lv);
    if (sharp || straight) corner.push(i);
  }
  let runs: Pt[][];
  if (closed) {
    const s = corner.length ? corner[0] : 0;
    p = [...p.slice(s), ...p.slice(0, s), p[s]];
    const cuts = [...new Set([0, ...corner.map((c) => c - s), n])];
    runs = cuts.slice(1).map((c, i) => p.slice(cuts[i], c + 1));
  } else {
    const cuts = [0, ...corner, n - 1];
    runs = cuts.slice(1).map((c, i) => p.slice(cuts[i], c + 1));
  }
  const smoothLoop = closed && !corner.length;
  const out: Contour = { closed: false, nodes: [{ x: runs[0][0][0], y: runs[0][0][1] }] };
  for (const r of runs) {
    let t1 = unit(r[0], r[1]), t2 = unit(r[r.length - 1], r[r.length - 2]);
    if (smoothLoop) {
      const t = unit(r[r.length - 2], r[1]);
      t1 = t; t2 = [-t[0], -t[1]];
    }
    fitCubic(r, t1, t2, tol, (b) => {
      const last = out.nodes[out.nodes.length - 1];
      if (b.length === 1) out.nodes.push({ x: b[0][0], y: b[0][1] });
      else { last.ho = b[0]; out.nodes.push({ hi: b[1], x: b[2][0], y: b[2][1] }); }
    });
  }
  if (closed) closeContour(out);
  return out;
}
function unit(a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}
function fitCubic(p: Pt[], t1: Pt, t2: Pt, tol: number, emit: (b: Pt[]) => void, depth = 0) {
  const n = p.length, a = p[0], z = p[n - 1];
  if (n === 2) return emit([z]);
  const u = [0];
  for (let i = 1; i < n; i++) u.push(u[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const total = u[n - 1];
  for (let i = 0; i < n; i++) u[i] /= total;
  let split = n >> 1;
  for (let iter = 0; iter < 5; iter++) {
    let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
    for (let i = 0; i < n; i++) {
      const t = u[i], s = 1 - t, b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t;
      const rx = p[i][0] - (b0 + b1) * a[0] - (b2 + b3) * z[0], ry = p[i][1] - (b0 + b1) * a[1] - (b2 + b3) * z[1];
      c00 += b1 * b1; c11 += b2 * b2; c01 += b1 * b2 * (t1[0] * t2[0] + t1[1] * t2[1]);
      x0 += b1 * (t1[0] * rx + t1[1] * ry); x1 += b2 * (t2[0] * rx + t2[1] * ry);
    }
    const det = c00 * c11 - c01 * c01;
    let al = det ? (x0 * c11 - x1 * c01) / det : 0, be = det ? (c00 * x1 - c01 * x0) / det : 0;
    if (al < total * 1e-3 || be < total * 1e-3 || al > total * 2 || be > total * 2) al = be = total / 3;
    const p1: Pt = [a[0] + t1[0] * al, a[1] + t1[1] * al], p2: Pt = [z[0] + t2[0] * be, z[1] + t2[1] * be];
    let err = 0;
    for (let i = 1; i < n - 1; i++) {
      const t = u[i], s = 1 - t;
      const qx = s * s * s * a[0] + 3 * s * s * t * p1[0] + 3 * s * t * t * p2[0] + t * t * t * z[0] - p[i][0];
      const qy = s * s * s * a[1] + 3 * s * s * t * p1[1] + 3 * s * t * t * p2[1] + t * t * t * z[1] - p[i][1];
      const e = Math.hypot(qx, qy);
      if (e > err) { err = e; split = i; }
      const d1x = 3 * (s * s * (p1[0] - a[0]) + 2 * s * t * (p2[0] - p1[0]) + t * t * (z[0] - p2[0]));
      const d1y = 3 * (s * s * (p1[1] - a[1]) + 2 * s * t * (p2[1] - p1[1]) + t * t * (z[1] - p2[1]));
      const den = d1x * d1x + d1y * d1y;
      if (den > 1e-12) u[i] = Math.max(0, Math.min(1, t - (qx * d1x + qy * d1y) / den));
    }
    if (err <= tol) return emit([p1, p2, z]);
    if (err > tol * 20) break;
  }
  if (depth > 40) return p.slice(1).forEach((q) => emit([q]));
  const t = unit(p[split - 1], p[split + 1]);
  fitCubic(p.slice(0, split + 1), t1, [-t[0], -t[1]], tol, emit, depth + 1);
  fitCubic(p.slice(split), t, t2, tol, emit, depth + 1);
}
