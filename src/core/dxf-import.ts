import type { Contour, Matrix, PathNode, Pt } from './types';
import { IDENTITY, applyPt, arcToCubics, boxOfContours, closeContour, fitContour, matrixScale, mul, polyToContour, rotateAbout, transformContours, translate } from './geometry';
import type { ImportResult, ImportedItem } from './svg-import';

const MAX_DEPTH = 10, MAX_ENTITIES = 100000, MAX_SAMPLES = 400000, JOIN = 0.01;
const UNIT_MM: Record<number, number> = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const ACI: Record<number, string> = { 1: '#ff0000', 2: '#ffff00', 3: '#00ff00', 4: '#00ffff', 5: '#0000ff', 6: '#ff00ff' };
const TAU = 2 * Math.PI;

type Pair = [number, string];
interface Entity { type: string; pairs: Pair[]; vertices: Entity[] }
interface Block { base: Pt; entities: Entity[] }

const all = (e: Entity, code: number) => e.pairs.filter((p) => p[0] === code).map((p) => Number(p[1]) || 0);
const str = (e: Entity, code: number) => e.pairs.find((p) => p[0] === code)?.[1];
const num = (e: Entity, code: number, fallback = 0) => {
  const v = Number(str(e, code) ?? NaN);
  return Number.isFinite(v) ? v : fallback;
};

/** Splits into records that each start with group code 0; POLYLINE swallows its vertices. */
function records(pairs: Pair[]): Entity[] {
  const out: Entity[] = [];
  let poly: Entity | null = null, cur: Entity | null = null;
  for (const p of pairs) {
    if (p[0] !== 0) { cur?.pairs.push(p); continue; }
    cur = { type: p[1].toUpperCase(), pairs: [], vertices: [] };
    if (poly && cur.type === 'VERTEX') { poly.vertices.push(cur); continue; }
    if (cur.type === 'SEQEND') { poly = null; continue; }
    poly = cur.type === 'POLYLINE' ? cur : null;
    out.push(cur);
  }
  return out;
}

/** center + u cos t + v sin t, t running counterclockwise from t0 to t1. */
function ellipseArc(c: Pt, u: Pt, v: Pt, t0: number, t1: number): Contour | null {
  let dt = (t1 - t0) % TAU;
  if (dt <= 1e-9) dt += TAU;
  const n = Math.ceil(dt / (Math.PI / 2) - 1e-9), step = dt / n, k = (4 / 3) * Math.tan(step / 4);
  const at = (a: number, b: number): Pt => [c[0] + u[0] * a + v[0] * b, c[1] + u[1] * a + v[1] * b];
  const nodes: PathNode[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + i * step, cos = Math.cos(t), sin = Math.sin(t);
    const [x, y] = at(cos, sin);
    const node: PathNode = { x, y };
    if (i > 0) node.hi = at(cos + k * sin, sin - k * cos);
    if (i < n) node.ho = at(cos - k * sin, sin + k * cos);
    nodes.push(node);
  }
  const out: Contour = { closed: false, nodes };
  if (Math.abs(dt - TAU) < 1e-9) {
    nodes[n].x = nodes[0].x; nodes[n].y = nodes[0].y;
    closeContour(out);
  }
  return out;
}

interface Vertex { p: Pt; bulge: number }
/** A bulge is tan(sweep / 4) of the arc to the next vertex, positive = counterclockwise. */
function polyline(v: Vertex[], closed: boolean): Contour | null {
  if (v.length < 2) return null;
  const nodes: PathNode[] = [{ x: v[0].p[0], y: v[0].p[1] }];
  for (let i = 1; i < v.length + (closed ? 1 : 0); i++) {
    const a = v[i - 1], b = v[i % v.length].p, k = a.bulge;
    const chord = Math.hypot(b[0] - a.p[0], b[1] - a.p[1]);
    if (Math.abs(k) < 1e-9 || chord < 1e-12) { nodes.push({ x: b[0], y: b[1] }); continue; }
    const r = Math.abs((chord * (1 + k * k)) / (4 * k));
    for (const [x1, y1, x2, y2, x, y] of arcToCubics(a.p[0], a.p[1], r, r, 0, Math.abs(k) > 1 ? 1 : 0, k > 0 ? 1 : 0, b[0], b[1])) {
      nodes[nodes.length - 1].ho = [x1, y1];
      nodes.push({ x, y, hi: [x2, y2] });
    }
  }
  const out: Contour = { closed: false, nodes };
  if (closed) closeContour(out);
  return out;
}

/** de Boor evaluation in homogeneous coordinates. Returns null for an inconsistent spline. */
function nurbs(degree: number, knots: number[], ctrl: Pt[], weights: number[]): Pt[] | null {
  const n = ctrl.length;
  if (degree < 1 || degree > 11 || n <= degree || knots.length !== n + degree + 1) return null;
  const per = degree === 1 ? 1 : Math.max(4, Math.min(32, Math.floor(20000 / n)));
  const out: Pt[] = [];
  for (let span = degree; span < n; span++) {
    const a = knots[span], b = knots[span + 1];
    if (!(b > a)) continue;
    for (let s = out.length ? 1 : 0; s <= per; s++) {
      const t = a + ((b - a) * s) / per;
      const d = Array.from({ length: degree + 1 }, (_, j) => {
        const i = span - degree + j, w = weights[i] ?? 1;
        return [ctrl[i][0] * w, ctrl[i][1] * w, w];
      });
      for (let r = 1; r <= degree; r++) {
        for (let j = degree; j >= r; j--) {
          const lo = knots[span - degree + j], den = knots[span + 1 + j - r] - lo;
          const al = den ? (t - lo) / den : 0;
          d[j] = d[j].map((v, k) => (1 - al) * d[j - 1][k] + al * v);
        }
      }
      const [x, y, w] = d[degree];
      if (!w) return null;
      out.push([x / w, y / w]);
    }
  }
  return out;
}

/** Densifies sparse fit points so that the bezier fit follows a smooth curve through them. */
function catmullRom(p: Pt[], closed: boolean): Pt[] {
  const n = p.length, out: Pt[] = [];
  const at = (i: number) => p[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    for (let s = 0; s < 16; s++) {
      const t = s / 16;
      const f = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  }
  out.push(at(closed ? 0 : n - 1));
  return out;
}

const points = (e: Entity, xc: number): Pt[] => {
  const ys = all(e, xc + 10);
  return all(e, xc).map((x, i): Pt => [x, ys[i] ?? 0]);
};

/** `m` maps entity coordinates to millimetres (y down). Splines are transformed before fitting. */
function spline(e: Entity, m: Matrix, budget: { samples: number }): Contour | null {
  const map = (p: Pt) => applyPt(m, p[0], p[1]);
  const flags = num(e, 70), degree = num(e, 71, 3);
  const ctrl = points(e, 10).map(map);
  let dense: Pt[] | null = null, linear = false, closed = (flags & 1) === 1;
  if (ctrl.length) {
    if (ctrl.length * 4 > budget.samples) return null;
    dense = nurbs(degree, all(e, 40), ctrl, all(e, 41));
    linear = degree === 1;
  } else {
    const fit = points(e, 11).map(map);
    if (fit.length >= 2 && fit.length * 16 <= budget.samples) dense = fit.length === 2 ? fit : catmullRom(fit, closed);
  }
  if (!dense || dense.length < 2) return null;
  budget.samples -= dense.length;
  const first = dense[0], last = dense[dense.length - 1];
  closed ||= dense.length > 2 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6;
  return linear ? polyToContour(dense, closed) : fitContour(dense, closed);
}

export interface Raw { contour: Contour; color: string; name: string }

function parsePairs(source: string): Pair[] {
  if (source.startsWith('AutoCAD Binary DXF') || source.includes('\0')) throw new Error('Binäres DXF geht nicht, bitte als ASCII-DXF speichern / Binary DXF is not supported, please save as ASCII DXF');
  const lines = source.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    if (!/^\d+$/.test(code)) throw new Error(`Diese DXF-Datei ist beschädigt / Invalid DXF: bad group code in line ${i + 1}`);
    out.push([Number(code), lines[i + 1].trim()]);
  }
  return out;
}

/** Joins loose segments whose ends touch, which is how CAD programs export outlines. */
export function chain<T extends Raw>(raw: T[]): T[] {
  const done: T[] = [], open: T[] = [];
  for (const r of raw) (r.contour.closed ? done : open).push(r);
  const cell = (v: number) => Math.round(v / JOIN);
  const grid = new Map<string, number[]>();
  const head = (c: Contour) => c.nodes[0], tail = (c: Contour) => c.nodes[c.nodes.length - 1];
  const near = (a: PathNode, b: PathNode) => Math.hypot(a.x - b.x, a.y - b.y) <= JOIN;
  open.forEach((r, i) => {
    for (const n of [head(r.contour), tail(r.contour)]) {
      const key = `${r.color}:${cell(n.x)}:${cell(n.y)}`;
      const list = grid.get(key);
      if (list) list.push(i); else grid.set(key, [i]);
    }
  });
  const used = new Uint8Array(open.length);
  const find = (color: string, at: PathNode): number => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const list = grid.get(`${color}:${cell(at.x) + dx}:${cell(at.y) + dy}`);
      if (!list) continue;
      for (let k = list.length - 1; k >= 0; k--) {
        const i = list[k];
        if (used[i]) { list[k] = list[list.length - 1]; list.pop(); continue; }
        if (near(head(open[i].contour), at) || near(tail(open[i].contour), at)) return i;
      }
    }
    return -1;
  };
  const reverse = (nodes: PathNode[]) => {
    nodes.reverse();
    for (const n of nodes) [n.hi, n.ho] = [n.ho, n.hi];
  };
  open.forEach((r, start) => {
    if (used[start]) return;
    used[start] = 1;
    const nodes = r.contour.nodes.slice();
    const loop = () => nodes.length > 2 && near(nodes[0], nodes[nodes.length - 1]);
    // Grow at the tail, then turn around and grow the other end
    for (let side = 0; side < 2; side++) {
      while (!loop()) {
        const end = nodes[nodes.length - 1], i = find(r.color, end);
        if (i < 0) break;
        used[i] = 1;
        const next = open[i].contour.nodes.slice();
        if (!near(next[0], end)) reverse(next);
        if (next[0].ho) end.ho = next[0].ho; else delete end.ho;
        for (let k = 1; k < next.length; k++) nodes.push(next[k]);
      }
      if (!loop()) reverse(nodes);
    }
    const contour: Contour = { closed: false, nodes };
    if (loop()) {
      const last = nodes[nodes.length - 1];
      last.x = nodes[0].x; last.y = nodes[0].y;
      closeContour(contour);
    }
    done.push({ ...r, contour });
  });
  return done;
}

export function importDxf(source: string): ImportResult {
  const pairs = parsePairs(source);
  const sections = new Map<string, Pair[]>();
  let current: Pair[] | null = null;
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i];
    if (code === 0 && value === 'SECTION' && pairs[i + 1]?.[0] === 2) sections.set(pairs[++i][1].toUpperCase(), (current = []));
    else if (code === 0 && value === 'ENDSEC') current = null;
    else current?.push(pairs[i]);
  }

  const header = sections.get('HEADER') ?? [];
  const at = header.findIndex((p) => p[0] === 9 && p[1] === '$INSUNITS');
  const unit = (at >= 0 && UNIT_MM[Number(header[at + 1]?.[1])]) || 1;

  const layers = new Map<string, number>();
  for (const r of records(sections.get('TABLES') ?? [])) {
    if (r.type === 'LAYER') layers.set(str(r, 2) ?? '', Math.abs(num(r, 62, 7)));
  }

  const blocks = new Map<string, Block>();
  let block: Block | null = null;
  for (const r of records(sections.get('BLOCKS') ?? [])) {
    if (r.type === 'BLOCK') blocks.set(str(r, 2) ?? '', (block = { base: [num(r, 10), num(r, 20)], entities: [] }));
    else if (r.type === 'ENDBLK') block = null;
    else block?.entities.push(r);
  }

  const raw: Raw[] = [];
  const warnings = new Set<string>();
  const budget = { samples: MAX_SAMPLES };
  let count = 0;

  function emit(e: Entity, m: Matrix, depth: number, parent: { layer: string; color: string }) {
    if (++count > MAX_ENTITIES) { warnings.add('limit'); return; }
    if (num(e, 67) === 1) return; // paper space
    const own = str(e, 8) ?? '0';
    const layer = depth && own === '0' ? parent.layer : own;
    const aci = num(e, 62, 256);
    const color = ACI[aci] ?? (aci === 0 && depth ? parent.color : ACI[layers.get(layer) ?? 7] ?? '#000000');
    // Planar entities drawn with a downward normal have a mirrored x axis
    const flipped = num(e, 230, 1) < 0;
    const ocs: Matrix = flipped ? mul(m, [-1, 0, 0, 1, 0, 0]) : m;
    const add = (c: Contour | null, matrix = IDENTITY as Matrix) => {
      if (!c || c.nodes.length < 2) return;
      const [contour] = transformContours([c], matrix);
      if (contour.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))) raw.push({ contour, color, name: layer });
    };
    const center: Pt = [num(e, 10), num(e, 20)];
    switch (e.type) {
      case 'LINE':
        add(polyToContour([center, [num(e, 11), num(e, 21)]], false), m);
        break;
      case 'LWPOLYLINE': {
        const v: Vertex[] = [];
        for (const [code, value] of e.pairs) {
          if (code === 10) v.push({ p: [Number(value) || 0, 0], bulge: 0 });
          else if (code === 20 && v.length) v[v.length - 1].p[1] = Number(value) || 0;
          else if (code === 42 && v.length) v[v.length - 1].bulge = Number(value) || 0;
        }
        add(polyline(v, (num(e, 70) & 1) === 1), ocs);
        break;
      }
      case 'POLYLINE': {
        const flags = num(e, 70);
        if (flags & (16 | 64)) { warnings.add('entity:MESH'); break; }
        // Flag 16 on a vertex marks a spline frame control point, not part of the curve
        const v = e.vertices.filter((x) => !(num(x, 70) & 16)).map((x): Vertex => ({ p: [num(x, 10), num(x, 20)], bulge: num(x, 42) }));
        add(polyline(v, (flags & 1) === 1), flags & 8 ? m : ocs);
        break;
      }
      case 'CIRCLE': case 'ARC': {
        const r = num(e, 40), full = e.type === 'CIRCLE';
        if (r > 0) add(ellipseArc(center, [r, 0], [0, r], full ? 0 : (num(e, 50) * Math.PI) / 180, full ? TAU : (num(e, 51, 360) * Math.PI) / 180), ocs);
        break;
      }
      case 'ELLIPSE': {
        const u: Pt = [num(e, 11), num(e, 21)], k = num(e, 40, 1) * (flipped ? -1 : 1);
        add(ellipseArc(center, u, [-u[1] * k, u[0] * k], num(e, 41, 0), num(e, 42, TAU)), m);
        break;
      }
      case 'SPLINE': {
        const c = spline(e, m, budget);
        if (c) add(c); else warnings.add('entity:SPLINE');
        break;
      }
      case 'INSERT': {
        const b = blocks.get(str(e, 2) ?? '');
        if (!b) break;
        if (depth >= MAX_DEPTH) { warnings.add('limit'); break; }
        const frame = mul(mul(ocs, translate(center[0], center[1])), rotateAbout(num(e, 50), 0, 0));
        const local = mul([num(e, 41, 1), 0, 0, num(e, 42, 1), 0, 0], translate(-b.base[0], -b.base[1]));
        const cols = Math.max(1, num(e, 70, 1)), rows = Math.max(1, num(e, 71, 1));
        for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
          // Counted per instance too, so that huge arrays of empty blocks still terminate
          if (++count > MAX_ENTITIES) { warnings.add('limit'); return; }
          const child = mul(mul(frame, translate(col * num(e, 44), row * num(e, 45))), local);
          if (!matrixScale(child)) return;
          for (const x of b.entities) {
            if (count > MAX_ENTITIES) { warnings.add('limit'); return; }
            emit(x, child, depth + 1, { layer, color });
          }
        }
        break;
      }
      default: warnings.add(`entity:${e.type}`);
    }
  }

  const base: Matrix = [unit, 0, 0, -unit, 0, 0];
  for (const e of records(sections.get('ENTITIES') ?? [])) emit(e, base, 0, { layer: '0', color: '#000000' });

  const joined = chain(raw);
  const box = boxOfContours(joined.map((r) => r.contour));
  if (!box) throw new Error(`In dieser DXF-Datei gibt es nichts zu schneiden / DXF contains no supported entities${warnings.size ? ` (${[...warnings].join(', ')})` : ''}`);
  const shift = translate(-box.x, -box.y);
  const items: ImportedItem[] = joined.map((r) => ({ contours: transformContours([r.contour], shift), color: r.color, name: r.name }));
  return { items, width: box.w, height: box.h, warnings: [...warnings] };
}
