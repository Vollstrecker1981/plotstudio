import type { Box, Contour, Doc, JobSetup, Matrix, Pt } from './types';
import { applyPt, boxOfPts, contoursToPath, fitContour, flatten, IDENTITY, insideRings, mul, parsePath, polyArea, polyLength, polyToContour, simplify, transformContours, translate } from './geometry';
import { booleanRings, clipLinesOutside, closedRings, offsetRings, pieces, plainRings, refit } from './boolean';
import { shapeContours } from './shapes';
import { emptyDoc, newId } from './commands';
import { tr, type Lang } from './i18n';
import { placeOne, type Piece } from './boxes';
import { BLEED } from './pattern';

export type NoseKind = 'classic' | 'playful' | 'angular';
export type PuzzleShape = 'rect' | 'circle' | 'heart' | 'motif';
export interface PuzzleSpec {
  shape: PuzzleShape;
  /** Outline of the motif as path data, in any size */
  d?: string;
  w: number; h: number;
  /** Wanted number of pieces; the real one is as close as the grid allows */
  count: number;
  nose: NoseKind;
  /** Another number gives another pattern */
  seed: number;
  /** A frame around it with a plate to glue underneath */
  frame?: boolean;
  /** The same pieces once more, mirrored, to be glued to the back */
  back?: boolean;
}
export const MIN_PIECE = 15, FRAME = 12, MAX_PUZZLE_SHEETS = 12, MAX_PIECES = 600;

/** Mulberry32: the same number always gives the same puzzle */
function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const cubic = (a: Pt, b: Pt, c: Pt, d: Pt): Pt[] => flatten({ closed: false, nodes: [{ x: a[0], y: a[1], ho: b }, { x: d[0], y: d[1], hi: c }] }, 0.02);

/** Outline of the finished puzzle with its box starting at 0 / 0 */
export function puzzleOutline(q: PuzzleSpec): Pt[][] {
  if (q.shape === 'motif' && !q.d) throw new Error('Wähle zuerst ein Motiv / choose a motif first');
  const raw = q.shape === 'rect' ? shapeContours({ kind: 'rect', w: q.w, h: q.h, radius: Math.min(4, q.w / 10, q.h / 10) }) : q.shape === 'circle' ? shapeContours({ kind: 'ellipse', w: q.w, h: q.h }) : q.shape === 'heart' ? shapeContours({ kind: 'heart', w: q.w, h: q.h }) : parsePath(q.d!);
  let rings = closedRings(raw, 0.02);
  if (q.shape === 'motif') {
    // One piece without holes and without hair-thin parts: those would tear off.
    const b = boxOfPts(rings)!, k = Math.min(q.w / b.w, q.h / b.h), big = (r: Pt[][]) => pieces(r).sort((x, y) => polyArea(y[0]) - polyArea(x[0]))[0]?.slice(0, 1) ?? [], ring = (r: Pt[][]) => r.map((p) => polyToContour(p, true)), t = Math.max(q.w, q.h) * 0.02;
    rings = big(plainRings(transformContours(raw, [k, 0, 0, k, 0, 0]), true));
    rings = big(offsetRings(ring(offsetRings(ring(rings), 2 * t)), -3 * t)); rings = big(offsetRings(ring(rings), t));
  }
  const b = boxOfPts(rings);
  if (!b) throw new Error('Aus diesem Motiv lässt sich kein Puzzle machen / this motif cannot become a puzzle');
  const sx = q.shape === 'motif' ? Math.min(q.w / b.w, q.h / b.h) : q.w / b.w, sy = q.shape === 'motif' ? sx : q.h / b.h;
  return rings.map((r) => (q.shape === 'motif' ? simplify(r, 0.03) : r).map(([x, y]): Pt => [(x - b.x) * sx, (y - b.y) * sy]));
}

/** Columns and rows that come close to the wanted number and make the pieces nearly square */
export function puzzleGrid(w: number, h: number, count: number, filled = 1): { cols: number; rows: number } {
  const want = Math.max(2, count / filled); let best = { cols: 1, rows: 2, cost: Infinity };
  for (let cols = 1; cols <= Math.min(want, 60); cols++) for (const rows of [Math.floor(want / cols), Math.ceil(want / cols)]) {
    if (rows < 1 || cols * rows < 2) continue;
    const cost = 2 * Math.abs(Math.log((w / cols) / (h / rows))) + 3 * Math.abs(Math.log((cols * rows) / want));
    if (cost < best.cost - 1e-9) best = { cols, rows, cost };
  }
  return { cols: best.cols, rows: best.rows };
}

/** The line between two pieces from (0,0) to (l,0), nose towards positive y. `s` scales the nose, `lean` pushes it to one side. */
function nose(kind: NoseKind, l: number, s: number, at: number, lean: number, from: number, to: number): Pt[] {
  const c = l * at, P = (x: number, y: number): Pt => [c + (x + lean * y) * s, y * s];
  if (kind === 'angular') return [[0, 0], P(-0.09, 0), P(-0.155, 0.22), P(0.155, 0.22), P(0.09, 0), [l, 0]];
  const N = 0.085, Y = 0.075, H = 0.285, a = P(-N, Y), b = P(N, Y), top = P(0, H), left = a[0], right = l - b[0];
  return [
    ...cubic([0, 0], [left * 0.4, left * 0.4 * from], P(-N + 0.045, -0.035), a),
    ...cubic(a, P(-0.2, 0.2), P(-0.125, H), top).slice(1),
    ...cubic(top, P(0.125, H), P(0.2, 0.2), b).slice(1),
    ...cubic(b, P(N - 0.045, -0.035), [l - right * 0.4, -right * 0.4 * to], [l, 0]).slice(1),
  ];
}
const gapTo = (p: Pt, [ax, ay]: Pt, [bx, by]: Pt) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy); };
const near = (a: Pt[], line: Pt[], d: number) => { const p = boxOfPts([a])!, q = boxOfPts([line])!; return p.x < q.x + q.w + d && q.x < p.x + p.w + d && p.y < q.y + q.h + d && q.y < p.y + p.h + d && a.some((p) => line.some((q, i) => i > 0 && gapTo(p, line[i - 1], q) < d)); };
const same = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01;

interface Bit { /** Cells on both sides */ cells: [number, number]; line: Pt[]; ends: [number, number] }
export interface Cutting { outline: Pt[][]; cols: number; rows: number; /** Size of an ordinary piece */ cell: { w: number; h: number }; pieces: { rings: Pt[][]; col: number; row: number }[]; /** Lines between the pieces, each once */ lines: { line: Pt[]; pieces: [number, number] }[] }

/** Divides an outline into pieces that hold on to each other. Every line between two pieces exists only once. */
export function cutPuzzle(q: PuzzleSpec): Cutting {
  // Preview and plan ask for the same one right after each other.
  const key = JSON.stringify([q.shape, q.d, q.w, q.h, q.count, q.nose, q.seed]);
  if (last?.key !== key) last = { key, cut: cutting(q) };
  return last.cut;
}
let last: { key: string; cut: Cutting } | null = null;
function cutting(q: PuzzleSpec): Cutting {
  const outline = puzzleOutline(q), b = boxOfPts(outline)!, area = outline.reduce((s, r) => s + Math.abs(polyArea(r)), 0);
  const { cols, rows } = puzzleGrid(b.w, b.h, q.count, area / (b.w * b.h)), cw = b.w / cols, ch = b.h / rows, s = Math.min(cw, ch), rnd = dice(q.seed), swing = (x: number) => (rnd() * 2 - 1) * x;
  const wild = q.nose === 'playful', stray = q.nose === 'angular' ? 0 : wild ? 0.09 : 0.025, slope = q.nose === 'angular' ? 0 : wild ? 0.4 : 0.15, OUT = 1;
  // Corners of the grid. The outer ones lie outside, so that every line crosses the edge cleanly.
  const at: Pt[][] = [], tilt: [number, number][][] = [];
  for (let j = 0; j <= rows; j++) { at.push([]); tilt.push([]); for (let i = 0; i <= cols; i++) {
    const x = i === 0 ? -OUT : i === cols ? b.w + OUT : i * cw + swing(stray) * s, y = j === 0 ? -OUT : j === rows ? b.h + OUT : j * ch + swing(stray) * s;
    at[j].push([x, y]); tilt[j].push([i % cols && j % rows ? swing(slope) : 0, i % cols && j % rows ? swing(slope) : 0]);
  } }
  const rim = outline.map((p) => polyToContour(p, true)), safe = offsetRings(rim, -0.13 * s), done: Bit[] = [], cell = (i: number, j: number) => j * cols + i;
  /** Whole way from corner to corner, for the outline of the cell */
  const way = (A: Pt, B: Pt, cells: [number, number], ta: number, tb: number): Pt[] => {
    const l = Math.hypot(B[0] - A[0], B[1] - A[1]), u: Pt = [(B[0] - A[0]) / l, (B[1] - A[1]) / l], along = (p: Pt) => (p[0] - A[0]) * u[0] + (p[1] - A[1]) * u[1];
    const parts = clipLinesOutside([[A, B]], outline, true).map((p) => { const [x, y] = [along(p[0]), along(p[p.length - 1])]; return [Math.min(x, y), Math.max(x, y)]; }).filter(([x, y]) => y - x > 0.05).sort((x, y) => x[0] - y[0]);
    const full: Pt[] = [A], close = done.filter((d) => d.cells.some((c) => cells.includes(c)));
    for (const [x0, x1] of parts) {
      const len = x1 - x0, whole = x0 < 0.01, end = x1 > l - 0.01, put = (p: Pt[], side: number) => p.map(([x, y]): Pt => [A[0] + (x0 + x) * u[0] - side * y * u[1], A[1] + (x0 + x) * u[1] + side * y * u[0]]);
      let line = put([[0, 0], [len, 0]], 1);
      const side = rnd() < 0.5 ? 1 : -1, size = Math.min(s, len) * (1 + swing(wild ? 0.13 : 0.04)), mid = 0.5 + swing(wild ? 0.1 : q.nose === 'angular' ? 0 : 0.035), lean = q.nose === 'angular' ? 0 : swing(wild ? 0.45 : 0.12);
      // A tiny nose would tear off, so a short line stays plain.
      if (len > Math.max(0.42 * s, 9)) for (const [d, k, m] of [[side, 1, mid], [-side, 1, mid], ...[0.85, 0.7, 0.58].flatMap((k) => [0.5, 0.42, 0.58, 0.36, 0.64].flatMap((m) => [[side, k, m], [-side, k, m]] as const))] as const) {
        const p = nose(q.nose, len, size * k, m, k < 1 ? 0 : lean, whole ? ta * d : 0, end ? tb * d : 0), out = put(p, d), knob = out.filter((_, i) => Math.abs(p[i][1]) > 0.02 * s);
        if (knob.every(([x, y]) => insideRings(x, y, safe)) && !close.some((c) => near(knob, c.line, 0.1 * s * k))) { line = out; break; }
      }
      done.push({ cells, line, ends: [0, 0] });
      full.push(...line);
    }
    full.push(B);
    return full.filter((p, i) => !i || !same(p, full[i - 1]));
  };
  const across: Pt[][][] = [], down: Pt[][][] = [];
  for (let j = 0; j <= rows; j++) across.push(Array.from({ length: cols }, (_, i) => (j % rows ? way(at[j][i], at[j][i + 1], [cell(i, j - 1), cell(i, j)], tilt[j][i][0], tilt[j][i + 1][0]) : [at[j][i], at[j][i + 1]])));
  for (let j = 0; j < rows; j++) down.push(Array.from({ length: cols + 1 }, (_, i) => (i % cols ? way(at[j][i], at[j + 1][i], [cell(i - 1, j), cell(i, j)], tilt[j][i][1], tilt[j + 1][i][1]) : [at[j][i], at[j + 1][i]])));
  // What each cell has inside the outline can be several parts.
  const parts: { rings: Pt[][]; cell: number; area: number }[] = [], byCell: number[][] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const ring = [...across[j][i], ...down[j][i + 1].slice(1), ...across[j + 1][i].slice().reverse().slice(1), ...down[j][i].slice().reverse().slice(1, -1)], mine: number[] = [];
    for (const r of pieces(booleanRings('intersect', [polyToContour(ring, true)], [rim]))) { const a = r.reduce((x, p) => x + polyArea(p), 0); if (a > 0.01) { mine.push(parts.length); parts.push({ rings: r, cell: cell(i, j), area: a }); } }
    byCell.push(mine);
  }
  const owner = (p: Pt, c: number) => byCell[c].find((k) => insideRings(p[0], p[1], parts[k].rings)) ?? -1;
  const bits = done.flatMap((d): Bit[] => {
    let k = 1; for (let i = 2; i < d.line.length; i++) if (polyLength(d.line.slice(i - 1, i + 1)) > polyLength(d.line.slice(k - 1, k + 1))) k = i;
    const [a, e] = [d.line[k - 1], d.line[k]], l = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, n: Pt = [(-(e[1] - a[1]) / l) * 0.02, ((e[0] - a[0]) / l) * 0.02], m: Pt = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2];
    const both = [1, -1].map((g) => { const p: Pt = [m[0] + g * n[0], m[1] + g * n[1]], x = owner(p, d.cells[0]); return x >= 0 ? x : owner(p, d.cells[1]); });
    return both[0] < 0 || both[1] < 0 || both[0] === both[1] ? [] : [{ ...d, ends: both as [number, number] }];
  });
  // Scraps at the edge become part of the neighbour they touch most.
  const boss = parts.map((_, i) => i), size = parts.map((p) => p.area), find = (i: number): number => (boss[i] === i ? i : (boss[i] = find(boss[i]))), small = 0.4 * cw * ch, stuck = new Set<number>();
  for (;;) {
    const roots = parts.map((_, i) => i).filter((i) => find(i) === i && size[i] < small && !stuck.has(i));
    if (!roots.length) break;
    const r = roots.reduce((a, c) => (size[c] < size[a] ? c : a)), touch = new Map<number, number>();
    for (const x of bits) { const [a, c] = x.ends.map(find); if (a !== c && (a === r || c === r)) { const o = a === r ? c : a; touch.set(o, (touch.get(o) ?? 0) + polyLength([x.line[0], x.line[x.line.length - 1]])); } }
    const to = [...touch].sort((a, c) => c[1] - a[1])[0];
    if (!to) { stuck.add(r); continue; }
    boss[r] = to[0]; size[to[0]] += size[r];
  }
  const roots = parts.map((_, i) => i).filter((i) => find(i) === i), index = new Map(roots.map((r, i) => [r, i]));
  const groups = roots.map((r) => {
    const mine = parts.filter((_, i) => find(i) === r), big = mine.reduce((a, c) => (c.area > a.area ? c : a));
    return { rings: mine.length === 1 ? mine[0].rings : joined(mine.map((m) => m.rings)), col: big.cell % cols, row: Math.floor(big.cell / cols) };
  });
  const lines = bits.map((x) => ({ line: x.line, pieces: x.ends.map((e) => index.get(find(e))!) as [number, number] })).filter((x) => x.pieces[0] !== x.pieces[1]);
  return { outline, cols, rows, cell: { w: cw, h: ch }, pieces: groups, lines };
}
/** Neighbours put together. A hair of overlap closes the seam between them. */
const joined = (list: Pt[][][]): Pt[][] => {
  const grown = list.map((r) => offsetRings(r.map((p) => polyToContour(p, true)), 0.01, 'miter').map((p) => polyToContour(p, true)));
  return offsetRings(booleanRings('union', grown[0], grown.slice(1)).filter((p) => Math.abs(polyArea(p)) > 0.5).map((p) => polyToContour(p, true)), -0.01, 'miter');
};
/** Lines that go on from one another become one, so the blade stays down. */
export function chain(list: Pt[][]): Pt[][] {
  const left = list.slice(), out: Pt[][] = [];
  const straight = (a: Pt[], b: Pt[]) => { const p = a[a.length - 1], u = [p[0] - a[a.length - 2][0], p[1] - a[a.length - 2][1]], v = [b[1][0] - p[0], b[1][1] - p[1]]; return (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1])) > 0.8; };
  while (left.length) {
    let p = left.shift()!;
    for (;;) { const i = left.findIndex((x) => same(x[0], p[p.length - 1]) && straight(p, x)); if (i < 0) break; p = [...p, ...left.splice(i, 1)[0].slice(1)]; }
    for (;;) { const i = left.findIndex((x) => same(x[x.length - 1], p[0]) && straight(x, p)); if (i < 0) break; p = [...left.splice(i, 1)[0], ...p.slice(1)]; }
    out.push(p);
  }
  return out;
}

export interface PuzzleSheet { kind: 'puzzle' | 'back' | 'plate'; /** From the puzzle to the sheet */ m: Matrix; lines: Contour[]; rim: Contour[]; /** What the picture has to cover, with a little more than the edge */ cover?: Pt[][] }
export interface PuzzlePlan { count: number; cols: number; rows: number; cell: { w: number; h: number }; sheets: PuzzleSheet[]; size: { w: number; h: number } }
const ringsC = (r: Pt[][]) => r.map((p) => polyToContour(p, true));

/** Spreads the puzzle over as few sheets as possible, always along the lines between pieces. Throws a message for the person if that does not work. */
export function planPuzzle(q: PuzzleSpec, sheet: { w: number; h: number }, printed: boolean, inset = 10): PuzzlePlan {
  if (!(q.w >= 30 && q.h >= 30 && q.w <= 1500 && q.h <= 1500)) throw new Error('Ein Puzzle darf 3 bis 150 cm groß sein / a puzzle may be 3 to 150 cm large');
  if (!(q.count >= 2 && q.count <= MAX_PIECES)) throw new Error(`Möglich sind 2 bis ${MAX_PIECES} Teile / 2 to ${MAX_PIECES} pieces are possible`);
  const c = cutPuzzle(q), box = boxOfPts(c.outline)!, least = Math.min(c.cell.w, c.cell.h);
  if (least < MIN_PIECE - 0.01) throw new Error(`Die Teile wären nur ${Math.floor(least)} mm groß und würden reißen. Nimm weniger Teile oder ein größeres Puzzle. / the pieces would only be ${Math.floor(least)} mm large and tear, use fewer pieces or a larger puzzle`);
  if (c.pieces.length < 2) throw new Error('So bleibt nur ein Teil übrig. Nimm mehr Teile. / only one piece would be left, use more pieces');
  const whole = refit(c.outline), frame = q.frame ? ringsC(offsetRings(ringsC(c.outline), FRAME)) : null;
  const place = (rings: Pt[][], print: boolean): Matrix | null => {
    const b = boxOfPts(rings)!, piece: Piece = { name: { de: '', en: '' }, cut: rings.map((r) => simplify([...r, r[0]], 0.15).slice(0, -1).map(([x, y]): Pt => [x - b.x, y - b.y])), folds: [], w: b.w, h: b.h }, r = placeOne(piece, sheet, print ? inset : undefined);
    return r && mul(translate(r.x, r.y), mul(r.piece.m ?? IDENTITY, translate(-b.x, -b.y)));
  };
  const cover = (rings: Pt[][]) => offsetRings(ringsC(rings), BLEED), fit = (l: Pt[][]) => chain(l).map((p) => fitContour(p, false, 0.012));
  const make = (nx: number, ny: number): PuzzleSheet[] | null => {
    const out: PuzzleSheet[] = [], one = nx * ny === 1;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const mine = c.pieces.map((p) => Math.floor((p.col * nx) / c.cols) === x && Math.floor((p.row * ny) / c.rows) === y);
      if (!mine.some(Boolean)) continue;
      // Joining many pieces takes time, so blocks that are too large anyway are sorted out first.
      const b = boxOfPts(c.pieces.filter((_, i) => mine[i]).flatMap((p) => p.rings))!;
      if (Math.min(b.w, b.h) > Math.min(sheet.w, sheet.h) || Math.max(b.w, b.h) > Math.max(sheet.w, sheet.h)) return null;
      const rings = one ? c.outline : joined(c.pieces.filter((_, i) => mine[i]).map((p) => p.rings)), covers = cover(rings);
      const m = place(frame ? closedRings(frame) : printed ? covers : rings, printed);
      if (!m) return null;
      out.push({ kind: 'puzzle', m, lines: fit(c.lines.filter((l) => l.pieces.every((p) => mine[p])).map((l) => l.line)), rim: [...(one ? whole : refit(rings)), ...(frame ? refit(closedRings(frame)) : [])], ...(printed ? { cover: covers } : {}) });
    }
    return out;
  };
  let sheets: PuzzleSheet[] | null = make(1, 1);
  if (!sheets && frame) { const b = boxOfPts(closedRings(frame))!; throw new Error(`Mit Rahmen ist das Puzzle ${Math.ceil(b.w)} × ${Math.ceil(b.h)} mm groß und passt nicht auf dieses Blatt. Nimm ein größeres Blatt, ein kleineres Puzzle oder keinen Rahmen. / with its frame the puzzle is ${Math.ceil(b.w)} × ${Math.ceil(b.h)} mm and does not fit this sheet, use a larger sheet, a smaller puzzle or no frame`); }
  // Fewest sheets first, and among those the most even split
  const splits: [number, number][] = [];
  for (let x = 1; x <= Math.min(c.cols, MAX_PUZZLE_SHEETS); x++) for (let y = 1; y <= c.rows && x * y <= MAX_PUZZLE_SHEETS; y++) splits.push([x, y]);
  const uneven = ([x, y]: [number, number]) => Math.abs(Math.log((box.w / x) / (box.h / y)));
  for (const s of splits.sort((a, b) => a[0] * a[1] - b[0] * b[1] || uneven(a) - uneven(b))) { if (sheets) break; sheets = make(...s); }
  if (!sheets) throw new Error(`Das wären mehr als ${MAX_PUZZLE_SHEETS} Bögen. Nimm ein größeres Blatt oder ein kleineres Puzzle. / that would be more than ${MAX_PUZZLE_SHEETS} sheets, use a larger sheet or a smaller puzzle`);
  const flip: Matrix = [-1, 0, 0, 1, box.w, 0], extra: PuzzleSheet[] = [];
  if (q.back) for (const s of sheets) {
    const turn = (cs: Contour[]) => transformContours(cs, flip), rim = turn(s.rim), m = place(closedRings(rim), false);
    if (m) extra.push({ kind: 'back', m, lines: turn(s.lines), rim: q.frame ? rim.slice(0, whole.length) : rim });
  }
  if (frame) extra.push({ kind: 'plate', m: place(closedRings(frame), false)!, lines: [], rim: refit(closedRings(frame)) });
  return { count: c.pieces.length, cols: c.cols, rows: c.rows, cell: c.cell, sheets: [...sheets, ...extra], size: { w: box.w, h: box.h } };
}
/** Finished projects, one per sheet. `pictures`: one per printed sheet, each just as large as the box of its cover. */
export function puzzleDocs(plan: PuzzlePlan, setup: JobSetup, title: string, pictures: string[] = [], lang: Lang = 'de'): Doc[] {
  const base = emptyDoc(title), layer = (id: string, name: string, color: string, action: 'cut' | 'print') => ({ id, name, color, action, visible: true, locked: false }), puzzles = plan.sheets.filter((s) => s.kind === 'puzzle').length;
  let n = 0, k = 0;
  return plan.sheets.map((s): Doc => {
    const groupId = newId('g'), href = s.kind === 'puzzle' ? pictures[n++] : undefined, c = href ? boxOfPts(s.cover!)! : null; k = s.kind === 'back' ? k + 1 : k;
    const many = (i: number) => (puzzles > 1 ? ` ${i}/${puzzles}` : ''), name = s.kind === 'puzzle' ? title + many(n) : s.kind === 'back' ? `${title} ${tr(lang, 'Rückseite', 'back')}${many(k)}` : `${title} ${tr(lang, 'Bodenplatte', 'base plate')}`;
    const path = (label: string, layerId: string, contours: Contour[]) => ({ id: newId('o'), type: 'path' as const, name: label, layerId, groupId, matrix: s.m, contours });
    return {
      ...base, name, job: { ...setup, regmarks: !!href, scrap: null },
      // First between the pieces, then around them: that way the sheet holds everything in place.
      layers: [...(s.lines.length ? [layer('inner', 'Innenlinien', '#0077c8', 'cut')] : []), layer('rim', 'Puzzlerand', '#d6006d', 'cut'), ...(href ? [layer('photo', 'Bild', '#5b6470', 'print')] : [])],
      objects: [
        ...(href && c ? [{ id: newId('o'), type: 'image' as const, name: tr(lang, 'Bild', 'Picture'), layerId: 'photo', groupId, matrix: mul(s.m, translate(c.x, c.y)), contours: [], image: { href, w: c.w, h: c.h } }] : []),
        ...(s.lines.length ? [path(tr(lang, 'Innenlinien', 'Inner lines'), 'inner', s.lines)] : []), path(tr(lang, 'Puzzlerand', 'Puzzle edge'), 'rim', s.rim)],
    };
  });
}
/** Path data of a sheet for the preview */
export const sheetPaths = (s: PuzzleSheet) => ({ lines: contoursToPath(transformContours(s.lines, s.m)), rim: contoursToPath(transformContours(s.rim, s.m)) });
/** Where a picture that fills the whole puzzle lies: it is never squeezed, what is too much gets cut off. */
export function fillBox(size: { w: number; h: number }, pic: { w: number; h: number }): Box {
  const W = size.w + 2 * BLEED, H = size.h + 2 * BLEED, k = Math.max(W / pic.w, H / pic.h);
  return { x: size.w / 2 - (pic.w * k) / 2, y: size.h / 2 - (pic.h * k) / 2, w: pic.w * k, h: pic.h * k };
}
export const onSheet = (s: PuzzleSheet, p: Pt) => applyPt(s.m, p[0], p[1]);
