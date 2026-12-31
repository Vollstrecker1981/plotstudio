import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as PE } from 'react';
import { cutLine, filmDoc, lineColor, showsFilm } from '../core/films';
import { letterShift, partsOf, wholeText } from '../core/letters';
import type { Box, Contour, DesignObject, Doc, JobSetup, Layer, Matrix, PathNode, Pt, ShapeParams } from '../core/types';
import { applyPt, boxOfContours, contoursToPath, IDENTITY, invert, mul, rotateAbout, scaleAbout, transformContours, translate } from '../core/geometry';
import { objectBox, selectionBox } from '../core/commands';
import { marquee, marqueeIds } from '../core/marquee';
import { shapeContours, objectContours } from '../core/shapes';
import { fillPaths } from '../core/hatch';
import { circle, cleanStones, far, freeSpot, holeFor, MAX_STONES, moveStones, ownStones, postsAround, stoneColors, stonesOf, type Stone } from '../core/stones';
import { isPen, REG, printScale, type Plan } from '../core/plan';
import { matSize } from '../core/machines';
import { markPaths, region, regionInDesign, shapeInDesign, within } from '../core/region';
import { othersOf, snapLines, snapPoint, type Snap } from '../core/snap';
import { goTo, headAt } from './Locate';
import { setScrap } from './Material';
import { saveStones } from './Stones';
import { FilmLayers } from './Film';
import { outlinesOf, setLetters, type Outline } from './Letters';
import { lengths, UNITS, type Unit } from '../core/units';
import { app, dispatch, lang, len, MAC, t, unit } from './api';
import { activeLayer, editStones, expandGroups, run, select, ui, cuttableIds, type UiState } from './ui';

const RULER = 22;
type PendingTransform = [id: string, matrix: Matrix][];
type Drag =
  | { kind: 'test'; dx: number; dy: number }
  | { kind: 'scrap'; from: Pt; box: Box | null }
  | { kind: 'pan'; px: number; py: number; vx: number; vy: number }
  | { kind: 'marquee'; from: Pt; to: Pt; add: string[]; /** Picks single stones instead of objects */ gems?: number[] }
  | { kind: 'gems'; from: Pt; start: Stone[]; picked: number[]; moved: boolean }
  /** Single letters, held by the mouse */
  | { kind: 'letters'; from: Pt; at: number[]; moved: boolean }
  | { kind: 'move'; from: Pt; m: Matrix; box: Box; moved: boolean; guides: { x?: number; y?: number }; clicked: string }
  | { kind: 'scale'; box: Box; hx: number; hy: number; m: Matrix }
  | { kind: 'rotate'; c: Pt; from: number; m: Matrix; deg: number }
  | { kind: 'shape'; tool: ShapeParams['kind']; from: Pt; shape: ShapeParams | null; m: Matrix }
  | { kind: 'node'; ci: number; ni: number; part: 'n' | 'hi' | 'ho'; from: Pt; start: Pt; moved: boolean }
  | { kind: 'pen'; from: Pt };

const grab = (e: PE) => (e.currentTarget as Element).closest('svg')!.setPointerCapture(e.pointerId);

// Design and Make share screen-space strokes even though the machine follows flattened paths.
const outlineWidth = (k: number) => k > 6 ? 2 : 1.4;
const matEdge = { fill: 'none', stroke: '#fff', strokeWidth: 4.4, strokeOpacity: 0.9, strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke' } as const;

const Obj = memo(function Obj({ o, layer, k, dim, pen = false, film, sheet }: { o: DesignObject; layer: Layer; k: number; dim: boolean; pen?: boolean; /** Lies on its film, so the line is drawn in the colour of a cut */ film?: boolean; sheet?: { w: number; h: number } }) {
  // Beside the sheet the lines lie on the green mat, where only a light edge makes them visible.
  const off = useMemo(() => { const b = sheet && objectBox(o); return !!b && !within(b, { x: 0, y: 0, ...sheet }); }, [o, sheet]);
  const d = useMemo(() => contoursToPath(o.contours), [o.contours]), [a, b, c, e, x, y] = o.matrix;
  // Moving an object keeps its lines, so the place is left out of the calculation.
  const fill = useMemo(() => (pen && o.fill ? fillPaths({ ...o, matrix: [a, b, c, e, 0, 0] }).map((p) => `M${p.map((q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join('L')}`).join('') : ''), [pen, o.contours, o.fill, a, b, c, e]);
  const tr = `matrix(${o.matrix.join(' ')})`;
  if (o.type === 'image') return <image data-id={o.id} href={o.image.href} width={o.image.w} height={o.image.h} preserveAspectRatio="none" transform={tr} opacity={dim ? 0.35 : 1} />;
  // The stones lie on the outline that they follow. It stays the part to click and to edit.
  const holes = useMemo(() => (o.stones ? stoneColors({ ...o, matrix: [a, b, c, e, 0, 0] }).map((g) => ({ color: g.color, d: contoursToPath(g.stones.map((q) => circle(q.p, q.hole / 2))) })) : null), [o.stones, o.contours, a, b, c, e]);
  if (holes) {
    return (
      <g opacity={dim ? 0.3 : 1}>
        <path data-id={o.id} d={d} transform={tr} fill="none" className="stone-guide" vectorEffect="non-scaling-stroke" pointerEvents="all" />
        <g transform={`translate(${x} ${y})`}>{holes.map((g) => { const c = g.color ?? layer.color, ink = layer.action === 'print' ? c : lineColor(c); return <path key={g.color ?? ''} data-edge={o.id} d={g.d} className="stones" fill={ink} stroke={ink} vectorEffect="non-scaling-stroke" pointerEvents="all" />; })}</g>
      </g>
    );
  }
  const open = !o.contours.some((c) => c.closed), print = layer.action === 'print', ink = print ? layer.color : film ? cutLine(layer.color) : lineColor(layer.color);
  return (
    <g opacity={dim ? 0.3 : 1}>
      {open && <path data-id={o.id} d={d} transform={tr} fill="none" stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke" />}
      {!open && !print && !(fill && o.fill!.outline === false) && <path data-edge={o.id} d={d} transform={tr} fill="none" stroke="transparent" strokeWidth={8} vectorEffect="non-scaling-stroke" />}
      {off && !(layer.action === 'print' && !open) && <path d={d} transform={tr} {...matEdge} />}
      {fill && <path d={fill} transform={`translate(${x} ${y})`} className="pen-fill" stroke={ink} vectorEffect="non-scaling-stroke" />}
      <path data-id={o.id} d={d} transform={tr} fillRule="evenodd" fill={!open && print ? ink : 'none'}
        stroke={(print && !open) || (fill && o.fill!.outline === false) ? 'none' : ink} strokeWidth={print ? Math.max(1, k / 2) : outlineWidth(k)} strokeDasharray={layer.action === 'perforate' ? '6 4' : undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap={open ? 'round' : undefined} pointerEvents={open ? 'stroke' : 'all'} />
    </g>
  );
});

/** Numbers on the rim like on the person's mat: its unit on top and left, the other one at the bottom and right. The grid follows the first, so the second gets marks of its own. */
const Rim = memo(function Rim({ w, h, dense, inch }: { w: number; h: number; dense: boolean; inch: boolean }) {
  const f = dense ? 4 : 7, up = f * 0.36, units = [{ mm: 25.4, step: dense ? 1 : 3, name: t('Zoll', 'inch') }, { mm: 10, step: dense ? 1 : 5, name: 'cm' }], [a, b] = inch ? units : [units[1], units[0]];
  const row = (len: number, u: typeof a) => Array.from({ length: Math.floor(len / u.mm / u.step + 0.01) + 1 }, (_, i) => i * u.step), cls = (v: number) => (!inch && dense && v % 5 ? undefined : 'main');
  const fine = dense ? b.mm / 2 : b.mm, marks = (len: number, line: (at: number, by: number) => string) => Array.from({ length: Math.floor(len / fine + 0.01) + 1 }, (_, i) => line(i * fine, i % (dense ? 2 : b.step) ? 0.8 : 1.6)).join('');
  return (
    <g className="rim" fontSize={f}>
      {row(w, a).map((v) => <text key={`t${v}`} className={cls(v)} x={v * a.mm} y={-2} textAnchor="middle">{v}</text>)}
      {row(h, a).map((v) => <text key={`l${v}`} className={cls(v)} x={-2} y={v * a.mm + up} textAnchor="end">{v}</text>)}
      {row(w, b).map((v) => <text key={`b${v}`} x={v * b.mm} y={h + 2.4 + f * 0.75} textAnchor="middle">{v}</text>)}
      {row(h, b).map((v) => <text key={`r${v}`} x={w + 2.4} y={v * b.mm + up}>{v}</text>)}
      <path d={marks(w, (at, by) => `M${at} ${h}v${by}`) + marks(h, (at, by) => `M${w} ${at}h${by}`)} vectorEffect="non-scaling-stroke" />
      {dense && <><text className="main" x={-10.5} y={-6.5} fontSize={4}>{a.name}</text><text x={w + 10.5} y={h + 9.5} fontSize={4} textAnchor="end">{b.name}</text></>}
    </g>
  );
});

const ringsPath = (rings: Pt[][]) => rings.map((r) => `M${r.map((p) => p.join(' ')).join('L')}Z`).join('');
/** The sheet as the printer really made it, seen from the first registration mark */
const asPrinted = (job: JobSetup) => { const p = printScale(job, app.get().config?.printer), i = job.regInset; return p ? `translate(${i} ${i}) scale(${p.x} ${p.y}) translate(${-i} ${-i})` : undefined; };
const rectOf = (b: Box) => ({ x: b.x, y: b.y, width: b.w, height: b.h });

const Mat = memo(function Mat({ doc, design, dense, cut, inch, print, wanted }: { /** Everything is out of bounds until the leftover piece is shown */ wanted: boolean; doc: Doc; design: boolean; dense: boolean; cut: Plan['bounds']; inch: boolean; print?: string }) {
  const [fine, bold] = inch ? [6.35, 25.4] : [10, 50];
  const { mat, media, regmarks, regInset: i } = doc.job, m = matSize(mat), H = mat === 'none' ? media.h : m.h, a = REG.arm, W = media.w, h = media.h, scrap = doc.job.scrap && !regmarks, r = design ? regionInDesign(doc.job) : region(doc.job), shape = design ? shapeInDesign(doc.job) : scrap ? doc.job.scrap!.shape : null;
  const crosses = useMemo(() => (design ? markPaths(doc) : []), [doc, design]);
  return (
    <g pointerEvents="none">
      {mat !== 'none' && <rect x={-12} y={-12} width={m.w + 24} height={H + 24} rx={5} className="mat" />}
      <defs>
        {([['mat', 'mat-line'], ['paper', 'sheet-line']] as const).map(([id, line]) => <Fragment key={id}>
          <pattern id={`${id}-fine`} width={fine} height={fine} patternUnits="userSpaceOnUse"><path d={`M${fine} 0H0V${fine}`} className={line} /></pattern>
          <pattern id={`${id}-grid`} width={bold} height={bold} patternUnits="userSpaceOnUse"><rect width={bold} height={bold} fill={`url(#${id}-fine)`} /><path d={`M${bold} 0H0V${bold}`} className={`${line} strong`} /></pattern>
        </Fragment>)}
      </defs>
      {mat !== 'none' && <rect width={m.w} height={H} fill="url(#mat-grid)" />}
      {mat !== 'none' && dense && <path d={`M${m.w / 2 - 4} -7.6L${m.w / 2} -11L${m.w / 2 + 4} -7.6Z`} className="mat-arrow" />}
      {mat !== 'none' && <Rim w={m.w} h={H} dense={dense} inch={inch} />}
      {(scrap || wanted) && <rect width={W} height={h} className="no-sheet" />}
      {shape ? <><path d={ringsPath(shape)} className="sheet" fillRule="evenodd" /><path d={ringsPath(shape)} fill="url(#paper-grid)" fillRule="evenodd" /></> : <><rect {...rectOf(r)} className="sheet" /><rect {...rectOf(r)} fill="url(#paper-grid)" /></>}
      {!scrap && !wanted && (W > r.w || h > r.h) && <g className="overhang"><path fillRule="evenodd" d={`M0 0H${W}V${h}H0ZM${r.x} ${r.y}H${r.x + r.w}V${r.y + r.h}H${r.x}Z`} />
        <path className="edge" d={(W > r.w ? r.x ? `M${r.x} 0H0V${h}H${r.x}` : `M${r.w} 0H${W}V${h}H${r.w}` : '') + (h > r.h ? `M0 ${r.h}V${h}H${W}V${r.h}` : '')} /></g>}
      {crosses.map((p, i) => <path key={i} className="cross" d={`M${p.map((q) => q.join(' ')).join('L')}Z`} />)}
      {cut && <path className="extent" d={`M${cut.x} -.6h${cut.w}M-.6 ${cut.y}v${cut.h}`} />}
      {regmarks && <g className="regs" transform={print}><rect x={i} y={i} width={REG.square} height={REG.square} /><path fill="none" stroke="#000" strokeWidth={REG.line} d={`M${W - i - a} ${i}H${W - i}V${i + a}M${i} ${h - i - a}V${h - i}H${i + a}`} />
        <path className="reg-zone" d={`M${i} ${i}h${a}v${a}h${-a}ZM${W - i} ${i}h${-a}v${a}h${a}ZM${i} ${h - i}h${a}v${-a}h${-a}Z`} /></g>}
    </g>
  );
});

function Rulers({ w, h, view: v0, unit }: { w: number; h: number; view: { x: number; y: number; k: number }; unit: Unit }) {
  // Counted in the unit itself. Inches are halved and quartered, everything else goes by tens.
  const { mm } = UNITS[unit], view = { x: v0.x / mm, y: v0.y / mm, k: v0.k * mm }, inch = unit === 'in', step = (inch ? [0.125, 0.25, 0.5, 1, 2, 4] : [1, 2, 5, 10, 20, 50, 100, 200].map((s) => s / mm)).find((s) => s * view.k >= 45) ?? (inch ? 8 : 500 / mm), sub = step / (inch || /^2/.test(String(step * mm)) ? 4 : 5);
  const ticks = (from: number, len: number) => { const out: number[] = []; for (let v = Math.ceil(from / sub) * sub; v < from + len / view.k; v += sub) out.push(Math.round(v * 1e5) / 1e5); return out; };
  const major = (v: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
  return (
    <g className="rulers" pointerEvents="none">
      <rect width={w} height={RULER} />
      {ticks(view.x, w).map((v) => { const x = (v - view.x) * view.k; return x < RULER ? null : <g key={v}><path d={`M${x + 0.5} ${RULER}V${major(v) ? 8 : 16}`} />{major(v) && <text x={x + 3} y={13}>{v}</text>}</g>; })}
      <g className="ruler-y">
        <rect width={RULER} height={h} />
        {ticks(view.y, h).map((v) => { const y = (v - view.y) * view.k; return y < RULER ? null : <g key={v}><path d={`M${RULER} ${y + 0.5}H${major(v) ? 8 : 16}`} />{major(v) && <text transform={`translate(13 ${y - 3}) rotate(-90)`}>{v}</text>}</g>; })}
      </g>
    </g>
  );
}

/** Where a test figure is or will be cut; the dashed area is what a comparison needs. */
function TestFigure({ x, y, label, area, cross }: { x: number; y: number; label: string; area?: boolean; cross?: boolean }) {
  return (
    <g className="test-figure" transform={`translate(${x} ${y})`}>
      {area && <rect className="area" width={52} height={38} vectorEffect="non-scaling-stroke" />}
      <path d={cross ? 'M5 0v10M0 5h10' : 'M0 0h10v10h-10ZM5 2.5 7.5 7.5H2.5Z'} vectorEffect="non-scaling-stroke" />
      {label && <text x={5} y={-1} textAnchor="middle">{label}</text>}
    </g>
  );
}

/** Tool path as the machine will drive it, revealed up to `sim`. */
interface PathItem { p: Pt[]; d: string; color: string; from: Pt; start: number; travel: number; len: number; fill: boolean }
/** `local`: how far the tool is on this line, in mm; below 0 on the way to it */
const Line = memo(function Line({ it, ghost, local, k }: { it: PathItem; ghost: boolean; local: number; k: number }) {
  return <g>
    {ghost && <path d={it.d} className="ghost" vectorEffect="non-scaling-stroke" />}
    {ghost && local > -it.travel && it.travel > 0.5 && <path d={`M${it.from.join(' ')}L${it.p[0].join(' ')}`} className="travel" vectorEffect="non-scaling-stroke" />}
    {local > 0 && <path d={it.d} fill="none" stroke={it.color} className={it.fill ? 'pen-fill' : undefined} strokeWidth={it.fill ? undefined : outlineWidth(k)} strokeLinejoin="round" vectorEffect="non-scaling-stroke" strokeDasharray={local === Infinity ? undefined : `${local * k} ${1e6}`} />}
  </g>;
});
function Toolpath({ plan, sim, strokes, k, onMat }: { plan: Plan; sim: number | null; /** During a job: how many lines are done, instead of `sim` */ strokes: number | null; k: number; /** Lines may lie on the green mat, where only a light edge makes them visible */ onMat: boolean }) {
  const list = useMemo(() => {
    let at = 0, last: Pt = [0, 0];
    const items = plan.steps.flatMap((s) => s.paths.map((p, index) => {
      const travel = Math.hypot(p[0][0] - last[0], p[0][1] - last[1]);
      let len = 0;
      for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      const it = { p, d: `M${p.map((q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join('L')}`, color: lineColor(s.color), from: last, start: at, travel: travel / 4, len, fill: index < (s.fillCount ?? 0) };
      at += travel / 4 + len; last = p[p.length - 1];
      return it;
    }));
    return { items, total: at || 1 };
  }, [plan]);
  const now = strokes === null ? null : list.items[Math.floor(strokes)], part = (strokes ?? 0) % 1;
  const live = strokes !== null, all = sim === null && !live, pos = all ? Infinity : live ? now ? now.start + (part ? now.travel + part * now.len : 0) : list.total : sim! * list.total;
  let head: Pt | null = null;
  const cut = list.items.map((it, i) => {
    const local = pos - it.start - it.travel;
    if (pos >= it.start && local < it.len) {
      if (local <= 0) { const f = it.travel ? (pos - it.start) / it.travel : 0; head = [it.from[0] + (it.p[0][0] - it.from[0]) * f, it.from[1] + (it.p[0][1] - it.from[1]) * f]; }
      else { let l = local; for (let j = 1; j < it.p.length; j++) { const [ax, ay] = it.p[j - 1], [bx, by] = it.p[j], s = Math.hypot(bx - ax, by - ay); if (l <= s) { head = [ax + ((bx - ax) * l) / (s || 1), ay + ((by - ay) * l) / (s || 1)]; break; } l -= s; } }
    }
    const done = local >= it.len;
    // Lines that are done or still to come look the same all the time, so only the current one is drawn anew.
    return <Line key={i} it={it} ghost={!all} local={done ? Infinity : local <= -it.travel ? -Infinity : local} k={k} />;
  });
  return <g pointerEvents="none">{onMat && <path d={list.items.map((it) => it.d).join('')} {...matEdge} />}{cut}{head && <g transform={`translate(${(head as Pt)[0]} ${(head as Pt)[1]}) scale(${1 / k})`} className="blade"><circle r={9} /><path d="M0 0L-4 -14H4Z" /></g>}</g>;
}

/** The tool above the mat, the spot it is on its way to, and the corners confirmed so far */
function Pointer({ px }: { px: number }) {
  app.use();
  const { corners, aim } = ui.use(), h = headAt(), far = h && aim && Math.hypot(aim[0] - h[0], aim[1] - h[1]) > 0.06, r = 11 * px;
  return <g className="pointer" pointerEvents="none">
    {corners.length > 1 && <path d={corners.length === 2 ? `M${corners[0].join(' ')}H${corners[1][0]}V${corners[1][1]}H${corners[0][0]}Z` : ringsPath([corners])} vectorEffect="non-scaling-stroke" />}
    {corners.map(([x, y], i) => <g key={i}><circle className="corner" cx={x} cy={y} r={4 * px} /><text x={x + 7 * px} y={y - 7 * px} fontSize={14 * px}>{i + 1}</text></g>)}
    {far && <circle className="aim" cx={aim[0]} cy={aim[1]} r={r} vectorEffect="non-scaling-stroke" />}
    {h && <g className="head" style={{ transform: `translate(${h[0]}px, ${h[1]}px)` }}><circle r={r} vectorEffect="non-scaling-stroke" /><path d={`M${-1.7 * r} 0H${1.7 * r}M0 ${-1.7 * r}V${1.7 * r}`} vectorEffect="non-scaling-stroke" /></g>}
  </g>;
}

export function Canvas({ plan }: { plan: Plan | null }) {
  const { doc: d0, job, running, testCells, config } = app.use(), custom = config?.custom, catching = config?.snap !== false, u = ui.use(), { view, sel, tool, mode } = u;
  const testing = running !== 'cut' && job.phase !== 'idle' && testCells.length > 0;
  const parts = job.phase !== 'idle' && running === 'cut' ? app.get().runParts : u.parts;
  const cutting = running === 'cut' && ['running', 'paused', 'toolchange'].includes(job.phase) ? job.strokes ?? 0 : null;
  const ref = useRef<SVGSVGElement>(null), [size, setSize] = useState({ w: 800, h: 600 });
  // Keep released gestures visible for rendering and hit testing until the engine replies.
  // Absolute matrices avoid applying a transform twice when its document arrives first.
  const [pending, setPending] = useState<PendingTransform[]>([]);
  const doc = useMemo(() => {
    if (!pending.length) return d0!;
    const matrices = new Map(pending.flat());
    return { ...d0!, objects: d0!.objects.map((o) => matrices.has(o.id) ? { ...o, matrix: matrices.get(o.id)! } : o) };
  }, [d0, pending]);
  const [drag, setDrag] = useState<Drag | null>(null), [space, setSpace] = useState(false);
  const [pen, setPen] = useState<Contour | null>(null), [hover, setHover] = useState<Pt | null>(null), [hit, setHit] = useState<Snap | null>(null);
  // Pointer capture redirects click events to the canvas, so presses and double presses are tracked here.
  const lastDown = useRef({ t: 0, x: 0, y: 0 });
  const [nodes, setNodes] = useState<Contour[] | null>(null), [nodeSel, setNodeSel] = useState<[number, number] | null>(null);
  const layers = useMemo(() => new Map(doc.layers.map((l) => [l.id, l])), [doc.layers]);
  const objects = useMemo(() => new Map(doc.objects.map((o) => [o.id, o])), [doc.objects]);
  const design = mode === 'design';

  const fitted = useRef<UiState['view'] | null>(null);
  const fit = useCallback(() => {
    const r = ref.current!.getBoundingClientRect(), { media, mat } = app.get().doc!.job;
    const w = mat === 'none' ? media.w : Math.max(matSize(mat).w, media.w - 12), h = mat === 'none' ? Math.min(media.h, 600) : Math.max(matSize(mat).h, media.h - 12);
    // Fit to the Design area in both modes. Hiding the tools only reveals more of the desk.
    const left = RULER + parseFloat(getComputedStyle(ref.current!).getPropertyValue('--rail-width'));
    if (r.width <= left + 40 || r.height <= RULER + 40) return;
    const k = Math.min((r.width - left - 40) / (w + 28), (r.height - RULER - 40) / (h + 28));
    fitted.current = { k, x: w / 2 - (r.width + left) / 2 / k, y: h / 2 - (r.height + RULER) / 2 / k };
    ui.set({ view: fitted.current });
  }, []);
  useLayoutEffect(() => {
    const el = ref.current!, ro = new ResizeObserver(() => { setSize({ w: el.clientWidth, h: el.clientHeight }); /* The mat keeps filling the window until somebody zooms or moves it. */ if (ui.get().view === fitted.current) fit(); });
    ro.observe(el); fit();
    return () => ro.disconnect();
  }, [fit]);
  useEffect(() => { fit(); }, [u.fit, doc.job.mat, doc.job.media.w, doc.job.media.h, fit]);

  // Wheel needs a non-passive listener to keep the browser from zooming the whole page.
  useEffect(() => {
    const el = ref.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { view: v } = ui.get(), r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey || (!e.shiftKey && !e.deltaX && Math.abs(e.deltaY) >= 60)) {
        const k = Math.max(0.3, Math.min(80, v.k * Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.01 : 0.0016)))), px = e.clientX - r.left, py = e.clientY - r.top;
        ui.set({ view: { k, x: v.x + px / v.k - px / k, y: v.y + py / v.k - py / k } });
      } else ui.set({ view: { ...v, x: v.x + (e.shiftKey ? e.deltaY : e.deltaX) / v.k, y: v.y + (e.shiftKey ? 0 : e.deltaY) / v.k } });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const finishPen = useCallback(async (c: Contour | null, closed: boolean) => {
    setPen(null);
    if (!c || c.nodes.length < 2) return;
    ui.set({ tool: 'select' });
    await run({ type: 'add', objects: [{ type: 'path', name: t('Zeichnung', 'Drawing'), layerId: activeLayer(), contours: [{ ...c, closed }] }] });
  }, []);

  const nodeObj = tool === 'nodes' && sel.length === 1 ? doc.objects.find((o) => o.id === sel[0] && o.type !== 'image') : undefined;
  useEffect(() => { setNodes(nodeObj ? transformContours(nodeObj.contours, nodeObj.matrix) : null); }, [nodeObj]);
  useEffect(() => setNodeSel(null), [nodeObj?.id]);
  const saveNodes = useCallback((c: Contour[]) => { if (nodeObj) { setNodes(c); void dispatch({ type: 'contours', id: nodeObj.id, contours: transformContours(c, invert(nodeObj.matrix)) }); } }, [nodeObj]);

  // Stones set by hand. `lifted` shows them where they are held until the engine replies.
  const gemObj = design && tool === 'stones' && sel.length === 1 ? doc.objects.find((o) => o.id === sel[0] && o.stones) : undefined;
  const [lifted, setLifted] = useState<Stone[] | null>(null), gems = useMemo(() => (gemObj ? lifted ?? stonesOf(gemObj) : null), [gemObj, lifted]);
  const around = useMemo(() => (gemObj ? postsAround(doc, gemObj.id) : []), [doc, gemObj?.id]), gemGap = gemObj ? cleanStones(gemObj.stones!).gap : 0, picked = gems ? u.gems.filter((i) => i < gems.length) : [];
  const shownGems = useMemo(() => (gemObj && lifted ? { ...gemObj, stones: { ...gemObj.stones!, skip: undefined, own: ownStones(gemObj, lifted) } } : gemObj), [gemObj, lifted]);
  const putGems = useCallback(async (l: Stone[]) => { if (!gemObj) return; setLifted(l); try { await saveStones(gemObj, l); } finally { setLifted((now) => (now === l ? null : now)); } }, [gemObj]);
  const gemAt = (p: Pt) => { let best = -1, d = Infinity; gems?.forEach((q, i) => { const f = far(p, q.p); if (f < d && f <= Math.max(q.hole / 2, 6 / view.k)) { best = i; d = f; } }); return best; };
  /** Where a click would set a stone */
  const gemSpot = (p: Pt): Stone | null => {
    if (!gems || gems.length >= MAX_STONES) return null;
    const hole = holeFor(doc, u.gemSize, config?.stoneHoles), at = freeSpot(p, hole, gemGap, [...around, ...gems.map((q) => ({ p: q.p, hole: q.hole, gap: gemGap }))], hole);
    const color = u.gemColor ?? gemObj!.stones!.color;
    return at && { p: at, size: u.gemSize, hole, ...(color ? { color } : {}) };
  };
  useEffect(() => { if (tool === 'stones' && !gemObj) ui.set({ tool: 'select', gems: [] }); setLifted(null); setHover(null); }, [tool, gemObj?.id]);
  // Stones of a few pixels could not be grabbed, so the view comes closer once.
  useEffect(() => {
    const b = gemObj && objectBox(gemObj), r = ref.current!.getBoundingClientRect();
    if (!b || cleanStones(gemObj.stones!).hole * ui.get().view.k >= 14) return;
    const left = RULER + parseFloat(getComputedStyle(ref.current!).getPropertyValue('--rail-width')), k = Math.max(ui.get().view.k, Math.min(12, (r.width - left - 60) / b.w, (r.height - RULER - 60) / b.h));
    ui.set({ view: { k, x: b.x + b.w / 2 - (r.width + left) / 2 / k, y: b.y + b.h / 2 - (r.height + RULER) / 2 / k } });
  }, [gemObj?.id]);

  // Single letters. Their outlines come from the engine; `shift` shows picked ones where they are held until it replies.
  const letterObj = design && tool === 'letters' ? wholeText(doc.objects.filter((o) => sel.includes(o.id))) : null, letterParts = useMemo(() => (letterObj ? partsOf(doc.objects, letterObj) : []), [doc.objects, letterObj]);
  const letterIds = useMemo(() => new Set(letterParts.map((o) => o.id)), [letterParts]), [outlines, setOutlines] = useState<Outline[]>([]), [shift, setShift] = useState<{ at: number[]; d: Pt } | null>(null);
  // Which letters this object shows makes no difference to where they stand.
  const textKey = letterObj && JSON.stringify({ ...letterObj.text, only: 0, link: 0 }), pickedLetters = letterObj ? u.letters.filter((i) => outlines.some((l) => l.i === i)) : [];
  useEffect(() => {
    if (!letterObj) { setOutlines([]); setShift(null); if (ui.get().tool === 'letters') ui.set({ tool: 'select', letters: [] }); return; }
    let old = false;
    void outlinesOf(letterObj).then((l) => { if (!old && l) { setOutlines(l); setShift(null); } });
    return () => { old = true; };
  }, [textKey, letterObj?.id]);
  // A letter in a new colour is a new object, a removed colour takes one away.
  useEffect(() => { if (letterObj && (letterIds.size !== sel.length || sel.some((i) => !letterIds.has(i)))) ui.set({ sel: [...letterIds] }); }, [letterIds, sel, letterObj]);
  const partOf = (i: number) => letterParts.find((o) => o.text.only?.includes(i)) ?? letterParts[0];
  const letterBox = (l: Outline) => { const b = boxOfContours(l.contours)!, m = partOf(l.i).matrix; return ([[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]] as Pt[]).map(([x, y]) => applyPt(m, x, y)); };
  /** The letter whose shape is under the pointer, otherwise the closest one whose frame is */
  const letterAt = (e: { clientX: number; clientY: number }): number | null => {
    const hit = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.hasAttribute('data-letter'));
    if (hit) return Number(hit.getAttribute('data-letter'));
    const p = at(e), near = outlines.flatMap((l) => { const q = letterBox(l), xs = q.map((c) => c[0]), ys = q.map((c) => c[1]), pad = 4 / view.k; return p[0] > Math.min(...xs) - pad && p[0] < Math.max(...xs) + pad && p[1] > Math.min(...ys) - pad && p[1] < Math.max(...ys) + pad ? [{ i: l.i, d: Math.hypot(p[0] - (Math.min(...xs) + Math.max(...xs)) / 2, p[1] - (Math.min(...ys) + Math.max(...ys)) / 2) }] : []; });
    return near.sort((a, b) => a.d - b.d)[0]?.i ?? null;
  };
  const moveLetters = (at: number[], d: Pt) => {
    if (!letterObj || !at.length) return;
    setShift({ at, d });
    void setLetters(letterObj, at, (l) => { const [x, y] = letterShift(letterObj, d); return { ...l, dx: (l.dx ?? 0) + x, dy: (l.dy ?? 0) + y }; }).then(() => outlinesOf(letterObj)).then((l) => { if (l) setOutlines(l); }).finally(() => setShift(null));
  };
  /** While letters are held the text is drawn letter by letter. */
  const held = useMemo(() => (shift ? letterIds : new Set<string>()), [shift, letterIds]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as Element).closest('input,textarea,select,dialog')) return;
      if (e.code === 'Space') { e.preventDefault(); setSpace(true); }
      if (pen && (e.key === 'Enter' || e.key === 'Escape')) { e.stopImmediatePropagation(); void finishPen(pen, false); }
      if (gems && !e.ctrlKey && !e.metaKey) {
        const d = e.shiftKey ? 10 : e.altKey ? 0.1 : 1, by = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key], gone = e.key === 'Delete' || e.key === 'Backspace';
        // Without a picked stone these keys would move or delete the whole object.
        if (by || gone) { e.preventDefault(); e.stopImmediatePropagation(); }
        if (picked.length && gone) { ui.set({ gems: [] }); void putGems(gems.filter((_, i) => !picked.includes(i))); }
        if (picked.length && by) { const l = moveStones(gems, picked, by[0], by[1], gemGap, around); if (l) void putGems(l); }
        if (picked.length && e.key === 'Escape') { e.stopImmediatePropagation(); ui.set({ gems: [] }); }
      }
      if (letterObj && !e.ctrlKey && !e.metaKey) {
        const d = e.shiftKey ? 10 : e.altKey ? 0.1 : 1, by = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key] as Pt | undefined;
        // The keys are meant for letters here. Deleting one is done in the text.
        if (by || e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); }
        if (by && !shift) moveLetters(pickedLetters, by);
        if (pickedLetters.length && e.key === 'Escape') { e.stopImmediatePropagation(); ui.set({ letters: [] }); }
      }
      if (letterObj && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopImmediatePropagation(); ui.set({ letters: outlines.map((l) => l.i) }); }
      if (gems && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopImmediatePropagation(); ui.set({ gems: gems.map((_, i) => i) }); }
      if (nodes && nodeSel && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.stopImmediatePropagation();
        const [ci, ni] = nodeSel;
        const next = nodes.map((c, i) => (i === ci ? { ...c, nodes: c.nodes.filter((_, j) => j !== ni) } : c)).filter((c) => c.nodes.length > (c.closed ? 2 : 1));
        setNodeSel(null);
        if (next.length) saveNodes(next); else { void dispatch({ type: 'delete', ids: sel }); select([]); }
      }
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpace(false); };
    addEventListener('keydown', down, true); addEventListener('keyup', up);
    return () => { removeEventListener('keydown', down, true); removeEventListener('keyup', up); };
  });

  const at = (e: { clientX: number; clientY: number }): Pt => { const r = ref.current!.getBoundingClientRect(); return [(e.clientX - r.left) / view.k + view.x, (e.clientY - r.top) / view.k + view.y]; };
  const snapV = (v: number) => (view.k > 5 ? Math.round(v * 2) / 2 : Math.round(v));
  const box = useMemo(() => (design && sel.length ? selectionBox(doc, sel) : null), [doc, sel, design]);
  const targets = useMemo(() => {
    const { w, h } = doc.job.media, s = new Set(sel), x = [0, w / 2, w], y = [0, h / 2, h];
    for (const o of doc.objects.slice(0, 200)) if (!s.has(o.id)) { const b = objectBox(o); if (b) { x.push(b.x, b.x + b.w / 2, b.x + b.w); y.push(b.y, b.y + b.h / 2, b.y + b.h); } }
    return { x, y };
  }, [doc, sel]);
  const snapBox = (b: Box, dx: number, dy: number, off: boolean) => {
    const lim = 6 / view.k, guides: { x?: number; y?: number } = {};
    if (!off) {
      const find = (list: number[], edges: number[]) => { let best = lim, d = 0, g: number | undefined; for (const l of list) for (const e of edges) if (Math.abs(l - e) < best) { best = Math.abs(l - e); d = l - e; g = l; } return { d, g }; };
      const X = find(targets.x, [b.x + dx, b.x + b.w / 2 + dx, b.x + b.w + dx]), Y = find(targets.y, [b.y + dy, b.y + b.h / 2 + dy, b.y + b.h + dy]);
      dx += X.d; dy += Y.d; guides.x = X.g; guides.y = Y.g;
    }
    return { dx, dy, guides };
  };

  const lines = useMemo(() => (catching && design && (tool === 'pen' || tool === 'line' || nodeObj) ? snapLines(doc, nodeObj?.id) : []), [doc, design, tool, nodeObj, catching]);
  useEffect(() => setHit(null), [tool, doc]);
  /** Points of the pen, of lines and of node editing catch on paths nearby. Alt lets them go free, the settings turn it off. */
  const catchPt = (p: Pt, e: { altKey: boolean }, own: Contour[] = []): Snap | null => (e.altKey || !catching ? null : snapPoint(p, [...own, ...lines], 9 / view.k));
  /** The drawing itself, except the point it goes on from */
  const drawn = (): Contour[] => (pen && pen.nodes.length > 1 ? [{ closed: false, nodes: pen.nodes.slice(0, -1) }] : []);

  const placeTest = (x: number, y: number) => { const r = region(doc.job), c = (v: number, lo: number, len: number) => Math.min(lo + Math.max(0, len - 10), Math.max(lo, Math.round(v))); ui.set({ testAt: [c(x, r.x, r.w), c(y, r.y, r.h)] }); };
  /** Whole millimetres on the sheet, with its exact edges within reach */
  const onMedia = ([x, y]: Pt): Pt => { const { w, h } = doc.job.media, c = (v: number, hi: number) => (v > hi - 1.5 ? hi : Math.max(0, Math.round(v))); return [c(x, w), c(y, h)]; };
  // The interior of a closed path is a convenient drag target, but a visible line
  // underneath it wins. SVG hit testing already accounts for transforms and zoom.
  const objectAt = (e: MouseEvent<SVGSVGElement>) => {
    let interior: DesignObject | undefined;
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      if (el === ref.current) break;
      const edge = el.getAttribute('data-edge'), id = edge ?? el.getAttribute('data-id');
      if (!id) continue;
      const o = objects.get(id), layer = o && layers.get(o.layerId);
      if (!o || !layer || layer.locked) continue;
      if (o.type === 'image') return interior ?? o;
      if (edge || !o.contours.some((c) => c.closed)) return o;
      if (layer.action === 'print') return interior ?? o;
      interior ??= o;
    }
    return interior;
  };
  const drawing = drag?.kind === 'shape';
  useEffect(() => {
    if (!drawing) return;
    // Escape, or another tool, gives up the shape at once.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrag(null); };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [drawing]);
  useEffect(() => setDrag((d) => (d?.kind === 'shape' && d.tool !== tool ? null : d)), [tool]);
  const onDown = async (e: PE<SVGSVGElement>) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const p = at(e), el = e.target as Element;
    if (!design && u.placing === 'scrap' && e.button === 0 && !space) { grab(e); setDrag({ kind: 'scrap', from: onMedia(p), box: null }); return; }
    if (!design && u.placing === 'locate' && e.button === 0 && !space) { goTo(onMedia(p)); return; }
    if (!design && u.placing === 'test' && e.button === 0 && !space) {
      const [x, y] = u.testAt, inside = p[0] >= x && p[0] <= x + 10 && p[1] >= y && p[1] <= y + 10, dx = inside ? p[0] - x : 5, dy = inside ? p[1] - y : 5;
      grab(e); setDrag({ kind: 'test', dx, dy }); placeTest(p[0] - dx, p[1] - dy);
      return;
    }
    if (!design && u.parts && job.phase === 'idle' && e.button === 0 && !space) {
      const [x, y] = [doc.job.mirror ? doc.job.media.w - p[0] : p[0], p[1]], can = new Set(cuttableIds(doc));
      // The smallest object under the pointer wins, otherwise parts inside a frame could not be reached.
      const hit = doc.objects.filter((o) => can.has(o.id)).map((o) => ({ o, b: objectBox(o)! })).filter(({ b }) => x > b.x - 1 && x < b.x + b.w + 1 && y > b.y - 1 && y < b.y + b.h + 1).sort((a, b) => a.b.w * a.b.h - b.b.w * b.b.h)[0];
      if (hit) { const ids = expandGroups([hit.o.id]).filter((i) => can.has(i)), on = u.parts.includes(hit.o.id); ui.set({ parts: on ? u.parts.filter((i) => !ids.includes(i)) : [...u.parts, ...ids.filter((i) => !u.parts!.includes(i))], sim: null, playing: false }); return; }
    }
    if (e.button === 1 || space || (!design && e.button === 0)) { grab(e); e.preventDefault(); setDrag({ kind: 'pan', px: e.clientX, py: e.clientY, vx: view.x, vy: view.y }); return; }
    if (e.button !== 0) return;
    const l = lastDown.current;
    lastDown.current = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (e.timeStamp - l.t < 400 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 5 && (tool === 'select' || tool === 'nodes')) { lastDown.current.t = 0; setDrag(null); onDouble(p, e); return; }
    grab(e);
    if (tool === 'pen') {
      if (pen) {
        const f = pen.nodes[0];
        if (pen.nodes.length > 2 && Math.hypot(f.x - p[0], f.y - p[1]) * view.k < 9) { void finishPen(pen, true); return; }
      }
      const [x, y] = catchPt(p, e, drawn())?.p ?? p;
      setPen({ closed: false, nodes: [...(pen?.nodes ?? []), { x, y }] }); setDrag({ kind: 'pen', from: p });
      return;
    }
    if (tool === 'text') {
      ui.set({ tool: 'select' });
      const ids = await run({ type: 'add', objects: [{ type: 'text', layerId: activeLayer(), matrix: translate(p[0], p[1]), text: { text: t('Dein Text', 'Your text') } as never }] });
      if (ids.length) ui.set((s) => ({ focusText: s.focusText + 1 }));
      return;
    }
    if (tool === 'stones') {
      if (!gems) return;
      const i = gemAt(p);
      if (i < 0) { setDrag({ kind: 'marquee', from: p, to: p, add: [], gems: e.shiftKey ? picked : [] }); return; }
      const next = e.shiftKey ? picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i] : picked.includes(i) ? picked : [i];
      ui.set({ gems: next, ...(next.includes(i) ? { gemSize: gems[i].size, gemColor: gems[i].color ?? null } : {}) });
      if (next.includes(i)) setDrag({ kind: 'gems', from: p, start: gems, picked: next, moved: false });
      return;
    }
    if (tool === 'letters') {
      const i = letterAt(e);
      if (i === null) { if (!e.shiftKey) ui.set({ letters: [] }); return; }
      const next = e.shiftKey ? pickedLetters.includes(i) ? pickedLetters.filter((x) => x !== i) : [...pickedLetters, i] : pickedLetters.includes(i) ? pickedLetters : [i];
      ui.set({ letters: next });
      if (next.includes(i) && !shift) setDrag({ kind: 'letters', from: p, at: next, moved: false });
      return;
    }
    if (tool !== 'select' && tool !== 'nodes') { setDrag({ kind: 'shape', tool, from: (tool === 'line' && catchPt(p, e)?.p) || [snapV(p[0]), snapV(p[1])], shape: null, m: IDENTITY }); return; }
    const nd = el.closest('[data-node]')?.getAttribute('data-node')?.split(',');
    if (nd && nodes) { const [ci, ni] = [+nd[0], +nd[1]], n = nodes[ci].nodes[ni]; setNodeSel([ci, ni]); setDrag({ kind: 'node', ci, ni, part: nd[2] as 'n', from: p, start: [n.x, n.y], moved: false }); return; }
    const h = el.getAttribute('data-handle');
    if (h && box) {
      if (h === 'rot') { const c: Pt = [box.x + box.w / 2, box.y + box.h / 2]; setDrag({ kind: 'rotate', c, from: Math.atan2(p[1] - c[1], p[0] - c[0]), m: IDENTITY, deg: 0 }); }
      else { const [hx, hy] = h.split(',').map(Number); setDrag({ kind: 'scale', box, hx, hy, m: IDENTITY }); }
      return;
    }
    const o = objectAt(e);
    if (o) {
      if (tool === 'nodes' && !e.shiftKey && o.type !== 'image') {
        ui.set({ sel: [o.id], layer: o.layerId });
        return;
      }
      let next = sel;
      if (e.shiftKey) {
        const g = new Set(expandGroups([o.id])), current = tool === 'nodes' ? expandGroups(sel) : sel;
        next = current.includes(o.id) ? current.filter((x) => !g.has(x)) : [...current, ...g];
      } else if (!sel.includes(o.id)) next = expandGroups([o.id]);
      ui.set({ sel: next, tool: 'select', layer: o.layerId });
      const b = selectionBox(doc, next);
      if (b) setDrag({ kind: 'move', from: p, m: IDENTITY, box: b, moved: false, guides: {}, clicked: o.id });
      return;
    }
    lastDown.current.t = 0;
    if (!e.shiftKey) select([]);
    setDrag({ kind: 'marquee', from: p, to: p, add: e.shiftKey ? sel : [] });
  };

  const onMove = (e: PE<SVGSVGElement>) => {
    const p = at(e);
    if (!drag && (tool === 'pen' || tool === 'line')) { const s = space ? null : catchPt(p, e, drawn()); setHit(s); if (pen) setHover(s?.p ?? p); }
    else if (pen || gems) setHover(p);
    if (!drag) return;
    switch (drag.kind) {
      case 'test': placeTest(at(e)[0] - drag.dx, at(e)[1] - drag.dy); break;
      case 'scrap': { const q = onMedia(at(e)), f = drag.from; setDrag({ ...drag, box: { x: Math.min(f[0], q[0]), y: Math.min(f[1], q[1]), w: Math.abs(q[0] - f[0]), h: Math.abs(q[1] - f[1]) } }); break; }
      case 'pan': ui.set({ view: { ...view, x: drag.vx - (e.clientX - drag.px) / view.k, y: drag.vy - (e.clientY - drag.py) / view.k } }); break;
      case 'marquee': setDrag({ ...drag, to: p }); break;
      case 'gems': {
        const dx = p[0] - drag.from[0], dy = p[1] - drag.from[1];
        if (!gemObj || (!drag.moved && Math.hypot(dx, dy) * view.k < 3)) return;
        const l = moveStones(drag.start, drag.picked, dx, dy, gemGap, around);
        if (l) setLifted(l);
        setDrag({ ...drag, moved: true });
        break;
      }
      case 'letters': {
        let dx = p[0] - drag.from[0], dy = p[1] - drag.from[1];
        if (!drag.moved && Math.hypot(dx, dy) * view.k < 3) return;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        setShift({ at: drag.at, d: [dx, dy] });
        if (!drag.moved) setDrag({ ...drag, moved: true });
        break;
      }
      case 'move': {
        let dx = p[0] - drag.from[0], dy = p[1] - drag.from[1];
        if (!drag.moved && Math.hypot(dx, dy) * view.k < 3) return;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        const s = snapBox(drag.box, dx, dy, e.altKey && !MAC);
        setDrag({ ...drag, m: translate(s.dx, s.dy), moved: true, guides: s.guides });
        break;
      }
      case 'scale': {
        const { box: b, hx, hy } = drag, centre = e.altKey;
        const ax = centre ? b.x + b.w / 2 : hx > 0 ? b.x : b.x + b.w, ay = centre ? b.y + b.h / 2 : hy > 0 ? b.y : b.y + b.h, f = centre ? 2 : 1;
        let sx = hx && b.w > 1e-6 ? Math.max(0.01, ((p[0] - ax) * hx * f) / b.w) : 1, sy = hy && b.h > 1e-6 ? Math.max(0.01, ((p[1] - ay) * hy * f) / b.h) : 1;
        // Corners keep proportions, because stretched lettering is almost never wanted.
        if (hx && hy && !e.shiftKey) sx = sy = Math.max(sx, sy);
        setDrag({ ...drag, m: scaleAbout(sx, sy, ax, ay) });
        break;
      }
      case 'rotate': {
        let deg = ((Math.atan2(p[1] - drag.c[1], p[0] - drag.c[0]) - drag.from) * 180) / Math.PI;
        deg = ((deg + 540) % 360) - 180;
        deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.abs(deg - Math.round(deg / 90) * 90) < 2 ? Math.round(deg / 90) * 90 : Math.round(deg * 10) / 10;
        setDrag({ ...drag, deg, m: rotateAbout(deg, drag.c[0], drag.c[1]) });
        break;
      }
      case 'shape': {
        // With Shift a line keeps to steps of 15 degrees, so its end cannot go to a path as well.
        const c = drag.tool === 'line' && !e.shiftKey ? catchPt(p, e) : null;
        setHit(c);
        const s = makeShape(drag.tool, drag.from, c?.p ?? [snapV(p[0]), snapV(p[1])], e.shiftKey); setDrag({ ...drag, ...s }); break;
      }
      case 'pen': setPen((c) => {
        if (!c) return c;
        // Measured from the press: a point that caught on a path does not lie under the pointer.
        const n = c.nodes[c.nodes.length - 1], dx = p[0] - drag.from[0], dy = p[1] - drag.from[1];
        if (Math.hypot(dx, dy) * view.k < 4) return c;
        return { ...c, nodes: [...c.nodes.slice(0, -1), { ...n, ho: [n.x + dx, n.y + dy], hi: [n.x - dx, n.y - dy] }] };
      }); break;
      case 'node': {
        // A click that shakes a little must not pull the node to a path.
        if (!drag.moved) { if (Math.hypot(p[0] - drag.from[0], p[1] - drag.from[1]) * view.k < 3) return; setDrag({ ...drag, moved: true }); }
        const s = drag.part === 'n' && nodes ? catchPt(p, e, nodes.flatMap((c, ci) => (ci === drag.ci ? othersOf(c, drag.ni, drag.start, 18 / view.k) : [c]))) : null, to = s?.p ?? p;
        setHit(s);
        setNodes((all) => all && all.map((c, ci) => (ci !== drag.ci ? c : { ...c, nodes: c.nodes.map((n, ni) => {
          if (ni !== drag.ni) return n;
          if (drag.part === 'n') { const dx = to[0] - n.x, dy = to[1] - n.y, mv = (q?: Pt): Pt | undefined => q && [q[0] + dx, q[1] + dy]; return { x: to[0], y: to[1], hi: mv(n.hi), ho: mv(n.ho) }; }
          const other = drag.part === 'hi' ? 'ho' : 'hi', o = n[other], next: PathNode = { ...n, [drag.part]: p };
          // Smooth nodes stay smooth unless Alt breaks them.
          if (o && !e.altKey) { const l = Math.hypot(o[0] - n.x, o[1] - n.y), q = Math.hypot(p[0] - n.x, p[1] - n.y) || 1; if (isSmooth(n)) next[other] = [n.x - ((p[0] - n.x) / q) * l, n.y - ((p[1] - n.y) / q) * l]; }
          return next;
        }) })));
        break;
      }
    }
  };

  const onUp = async (e: PE<SVGSVGElement>) => {
    const d = drag;
    if (!d) return;
    // End the gesture before any asynchronous command. Later moves belong to the next gesture.
    setDrag(null);
    setHit(null);
    if (d.kind === 'gems' && d.moved && lifted) void putGems(lifted);
    if (d.kind === 'letters' && d.moved && shift) moveLetters(d.at, shift.d);
    if (d.kind === 'marquee' && d.gems) {
      const r = marquee(d.from, at(e));
      if (!gems) return;
      if (r.w * view.k > 3 || r.h * view.k > 3) ui.set({ gems: [...new Set([...d.gems, ...gems.flatMap((q, i) => (q.p[0] >= r.x && q.p[0] <= r.x + r.w && q.p[1] >= r.y && q.p[1] <= r.y + r.h ? [i] : []))])] });
      else if (picked.length > 1) ui.set({ gems: [] });
      else { const s = gemSpot(d.from); if (s) { ui.set({ gems: [gems.length] }); void putGems([...gems, s]); } }
    } else if (d.kind === 'marquee') {
      const r = marquee(d.from, at(e));
      if (r.w * view.k > 3) select([...d.add, ...marqueeIds(doc, r)]);
    }
    if (d.kind === 'move' && d.moved && (MAC ? e.altKey : e.ctrlKey)) { await dispatch({ type: 'duplicate', ids: sel, dx: d.m[4], dy: d.m[5] }); }
    else if ((d.kind === 'move' && d.moved) || ((d.kind === 'scale' || d.kind === 'rotate') && d.m !== IDENTITY)) {
      const targets: PendingTransform = [];
      for (const id of sel) {
        const o = objects.get(id);
        if (o) targets.push([id, mul(d.m, o.matrix)]);
      }
      setPending((all) => [...all, targets]);
      try { await dispatch({ type: 'transform', ids: sel, matrix: d.m }); }
      finally { setPending((all) => all.filter((entry) => entry !== targets)); }
    }
    if (d.kind === 'node' && d.moved && nodes) saveNodes(nodes);
    // A mere click or a sliver is not a piece of foil.
    if (d.kind === 'scrap' && d.box && d.box.w >= 10 && d.box.h >= 10) { await setScrap(d.box); ui.set({ placing: null }); }
    if (d.kind === 'shape' && tool === d.tool) {
      const s = d.shape ? d : { ...d, ...makeShape(d.tool, [d.from[0] - 20, d.from[1] - 20], [d.from[0] + 20, d.from[1] + 20], true) };
      ui.set({ tool: 'select' });
      if (s.shape) await run({ type: 'add', objects: [{ type: 'shape', layerId: activeLayer(), shape: s.shape, matrix: s.m }] });
    }
  };

  const onMenu = (e: MouseEvent<SVGSVGElement>) => {
    e.preventDefault();
    if (!design || pen || drag || tool === 'stones' || tool === 'letters') return;
    const o = objectAt(e), p = at(e);
    // Right-clicking inside the frame of the selection means the selection, also between its lines.
    const inside = box && p[0] >= box.x && p[0] <= box.x + box.w && p[1] >= box.y && p[1] <= box.y + box.h;
    if (o) { if (!sel.includes(o.id)) select([o.id]); } else if (!inside) select([]);
    ui.set((s) => ({ menu: { x: e.clientX, y: e.clientY }, tool: s.tool === 'nodes' ? 'nodes' : 'select' }));
  };
  const onDouble = (p: Pt, e: PE<SVGSVGElement>) => {
    if (tool === 'nodes' && nodes) {
      const nd = (e.target as Element).closest('[data-node]')?.getAttribute('data-node')?.split(',');
      if (nd) saveNodes(nodes.map((c, ci) => (ci !== +nd[0] ? c : { ...c, nodes: c.nodes.map((n, ni) => (ni !== +nd[1] ? n : toggleNode(c, ni))) })));
      else { const r = insertNode(nodes, p, 10 / view.k); if (r) saveNodes(r); }
      return;
    }
    const o = objectAt(e);
    if (o?.type === 'text') ui.set((s) => ({ focusText: s.focusText + 1 }));
    else if (o?.stones && stonesOf(o).some((q) => far(p, q.p) <= q.hole / 2)) editStones(o, [stonesOf(o).findIndex((q) => far(p, q.p) <= q.hole / 2)]);
    else if (o && o.type !== 'image' && tool === 'select') ui.set({ tool: 'nodes', sel: [o.id] });
  };

  const live = drag && 'm' in drag && drag.kind !== 'shape' ? drag.m : null;
  const selSet = useMemo(() => new Set(sel), [sel]);
  const sorted = useMemo(() => doc.layers.filter((l) => l.visible).slice().reverse().map((l) => ({ l, pen: isPen(doc, l, custom), objs: doc.objects.filter((o) => o.layerId === l.id) })), [doc, custom]);
  const pens = useMemo(() => new Set(sorted.filter((x) => x.pen).map((x) => x.l.id)), [sorted]), film = design && !!config?.showCutFill && filmDoc(doc);
  const px = 1 / view.k;
  const outline = box && [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]].map(([x, y]) => applyPt(live ?? IDENTITY, x, y));
  const frame = drag?.kind === 'marquee' ? marquee(drag.from, drag.to) : null;
  const ghost = gems && !drag && !space && hover && picked.length < 2 && gemAt(hover) < 0 ? gemSpot(hover) : null;
  const hud = frame && !(drag as { gems?: number[] }).gems && frame.w * view.k > 3 ? (frame.crossing ? t('Berühren reicht', 'Inside or touching') : t('Ganz im Rahmen', 'Fully inside'))
    : drag?.kind === 'rotate' ? `${drag.deg.toFixed(1)}°` : drag?.kind === 'scale' ? len(drag.box.w * drag.m[0], drag.box.h * drag.m[3]) : drag?.kind === 'move' && drag.moved ? lengths([drag.box.x + drag.m[4], drag.box.y + drag.m[5]], unit(), lang(), ' · ') : null;

  return (
    <svg ref={ref} className={`canvas tool-${!design && u.placing && !space ? 'draw' : !design && u.parts && !space ? 'select' : space || !design ? 'pan' : tool === 'select' || tool === 'nodes' || tool === 'letters' || (gems && hover && gemAt(hover) >= 0) ? 'select' : 'draw'}`} role="application" aria-label={t('Arbeitsfläche', 'Canvas')}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { setDrag(null); setLifted(null); setShift(null); }} onPointerLeave={() => { if (gems) setHover(null); }} onContextMenu={onMenu}>
      <g transform={`scale(${view.k}) translate(${-view.x} ${-view.y})`}>
        <Mat key={lang()} wanted={u.scrapping && !design && !doc.job.scrap} print={design ? undefined : asPrinted(doc.job)} inch={app.get().config?.matUnit !== 'cm'} doc={doc} design={design} dense={view.k >= 2} cut={design ? null : plan?.bounds ?? null} />
        {!design && u.photo && u.photo.h === matSize(doc.job.mat).h && !doc.job.regmarks && doc.job.scrap && <g className="mat-photo">
          <image href={u.photo.url} width={u.photo.w} height={u.photo.h} preserveAspectRatio="none" />
          {u.photo.pieces.map((b, i) => <g key={i}>{b.shape ? <path d={ringsPath(b.shape)} vectorEffect="non-scaling-stroke" /> : <rect {...rectOf(b)} vectorEffect="non-scaling-stroke" />}<text x={b.x + 3} y={b.y + 18 * px} fontSize={16 * px}>{i + 1}</text></g>)}
          {doc.job.scrap.shape ? <path d={ringsPath(doc.job.scrap.shape)} className="on" vectorEffect="non-scaling-stroke" /> : <rect {...rectOf(doc.job.scrap)} className="on" vectorEffect="non-scaling-stroke" />}
        </g>}
        {film && <FilmLayers doc={doc} pens={pens} moved={selSet} move={live} hidden={held} />}
        {design ? sorted.map(({ l, objs, pen }) => objs.map((o) => !held.has(o.id) && <g key={o.id} transform={live && selSet.has(o.id) ? `matrix(${live.join(' ')})` : undefined}><Obj o={shownGems?.id === o.id ? shownGems : o} layer={l} pen={pen} film={film && !pen && showsFilm(doc, l)} sheet={doc.job.media} k={view.k} dim={(!!nodeObj && nodeObj.id !== o.id) || (!!gemObj && gemObj.id !== o.id) || (!!letterObj && !letterIds.has(o.id))} /></g>))
          : <><g opacity={0.32} transform={`${asPrinted(doc.job) ?? ''}${doc.job.mirror ? ` matrix(-1 0 0 1 ${doc.job.media.w} 0)` : ''}`}>{sorted.filter(({ l }) => l.action === 'print').map(({ l, objs }) => objs.map((o) => <Obj key={o.id} o={o} layer={l} k={view.k} dim={false} />))}</g>{parts && doc.objects.filter((o) => !parts.includes(o.id) && cuttableIds(doc).includes(o.id)).map((o) => <path key={o.id} className="left-out" transform={doc.job.mirror ? `matrix(-1 0 0 1 ${doc.job.media.w} 0)` : undefined} d={contoursToPath(objectContours(o))} vectorEffect="non-scaling-stroke" />)}{plan && <Toolpath plan={plan} sim={u.sim} strokes={cutting} k={view.k} onMat={!!doc.job.scrap || !!plan.bounds && !within(plan.bounds, { x: 0, y: 0, ...doc.job.media })} />}{testing ? testCells.map((c) => <TestFigure key={`${c.row}-${c.col}`} x={c.x} y={c.y} cross={running === 'position'} label={testCells.length > 1 ? String(c.force) : ''} />) : u.placing === 'test' && <TestFigure x={u.testAt[0]} y={u.testAt[1]} area label="Test" />}</>}
        {drag?.kind === 'shape' && drag.shape && <path d={contoursToPath(shapeContours(drag.shape))} transform={`matrix(${drag.m.join(' ')})`} className="preview" vectorEffect="non-scaling-stroke" />}
        {drag?.kind === 'scrap' && drag.box && <g className="scrap-box"><rect {...rectOf(drag.box)} vectorEffect="non-scaling-stroke" /><text x={drag.box.x + drag.box.w / 2} y={drag.box.y + drag.box.h / 2} textAnchor="middle" fontSize={14 * px}>{len(drag.box.w, drag.box.h)}</text></g>}
        {!design && u.placing === 'locate' && <Pointer px={px} />}
        {frame && <rect className="marquee" {...rectOf(frame)} strokeDasharray={frame.crossing ? '6 4' : undefined} vectorEffect="non-scaling-stroke" />}
        {drag?.kind === 'move' && drag.guides.x !== undefined && <path className="guide" d={`M${drag.guides.x} -2000V12000`} vectorEffect="non-scaling-stroke" />}
        {drag?.kind === 'move' && drag.guides.y !== undefined && <path className="guide" d={`M-2000 ${drag.guides.y}H4000`} vectorEffect="non-scaling-stroke" />}
        {outline && tool === 'select' && <g>
          <path className="sel-box" d={`M${outline.map((q) => q.join(' ')).join('L')}Z`} vectorEffect="non-scaling-stroke" />
          {!(drag && drag.kind !== 'marquee') && HANDLES.map(([hx, hy, cur]) => <rect key={`${hx}${hy}`} className="handle" data-handle={`${hx},${hy}`} style={{ cursor: cur }} x={box!.x + (box!.w * (hx + 1)) / 2 - 5 * px} y={box!.y + (box!.h * (hy + 1)) / 2 - 5 * px} width={10 * px} height={10 * px} rx={2 * px} vectorEffect="non-scaling-stroke" />)}
          {!(drag && drag.kind !== 'marquee') && <g><path className="sel-box" d={`M${box!.x + box!.w / 2} ${box!.y}v${-22 * px}`} vectorEffect="non-scaling-stroke" /><circle className="handle" data-handle="rot" style={{ cursor: 'grab' }} cx={box!.x + box!.w / 2} cy={box!.y - 26 * px} r={6 * px} vectorEffect="non-scaling-stroke" /></g>}
        </g>}
        {letterObj && outlines.map((l) => {
          const o = partOf(l.i), layer = layers.get(o.layerId), on = pickedLetters.includes(l.i), by = shift?.at.includes(l.i) ? shift.d : null, d = contoursToPath(l.contours);
          return layer && <g key={l.i} transform={by ? `translate(${by.join(' ')})` : undefined}>
            <path data-letter={l.i} d={d} transform={`matrix(${o.matrix.join(' ')})`} fillRule="nonzero" fill={shift && film && !pens.has(layer.id) ? layer.color : 'transparent'} stroke={shift ? film ? cutLine(layer.color) : lineColor(layer.color) : 'transparent'} strokeWidth={shift ? outlineWidth(view.k) : 6} vectorEffect="non-scaling-stroke" pointerEvents="all" />
            {on && <path className="sel-box" d={`M${letterBox(l).map((q) => q.join(' ')).join('L')}Z`} vectorEffect="non-scaling-stroke" />}
          </g>;
        })}
        {gems && picked.length > 0 && <path className="gems-on" d={contoursToPath(picked.map((i) => circle(gems[i].p, gems[i].hole / 2 + 2 * px)))} vectorEffect="non-scaling-stroke" />}
        {ghost && <circle className="preview gem-next" cx={ghost.p[0]} cy={ghost.p[1]} r={ghost.hole / 2} vectorEffect="non-scaling-stroke" />}
        {nodes && nodeObj && <g>
          <path d={contoursToPath(nodes)} className="node-line" vectorEffect="non-scaling-stroke" />
          {nodes.map((c, ci) => c.nodes.map((n, ni) => { const on = nodeSel?.[0] === ci && nodeSel[1] === ni; return <g key={`${ci}-${ni}`}>
            {on && (['hi', 'ho'] as const).map((k) => n[k] && <g key={k}><path className="node-arm" d={`M${n.x} ${n.y}L${n[k]![0]} ${n[k]![1]}`} vectorEffect="non-scaling-stroke" /><circle className="node-handle" data-node={`${ci},${ni},${k}`} cx={n[k]![0]} cy={n[k]![1]} r={4.5 * px} /></g>)}
            {isSmooth(n) ? <circle className={`node${on ? ' on' : ''}`} data-node={`${ci},${ni},n`} cx={n.x} cy={n.y} r={4.5 * px} vectorEffect="non-scaling-stroke" /> : <rect className={`node${on ? ' on' : ''}`} data-node={`${ci},${ni},n`} x={n.x - 4 * px} y={n.y - 4 * px} width={8 * px} height={8 * px} vectorEffect="non-scaling-stroke" />}
          </g>; }))}
        </g>}
        {pen && <g pointerEvents="none"><path className="preview" vectorEffect="non-scaling-stroke" d={contoursToPath([hover && drag?.kind !== 'pen' ? { ...pen, nodes: [...pen.nodes, { x: hover[0], y: hover[1] }] } : pen])} />{pen.nodes.map((n, i) => <rect key={i} className={`node${i ? '' : ' on'}`} x={n.x - 4 * px} y={n.y - 4 * px} width={8 * px} height={8 * px} vectorEffect="non-scaling-stroke" />)}</g>}
        {hit && <circle className={`snap ${hit.on}`} cx={hit.p[0]} cy={hit.p[1]} r={(hit.on === 'node' ? 8 : 6) * px} vectorEffect="non-scaling-stroke" />}
      </g>
      <Rulers w={size.w} h={size.h} view={view} unit={unit()} />
      {hud && <g className="hud" transform={`translate(${size.w / 2} ${size.h - 40})`}><rect x={-75} y={-15} width={150} height={28} rx={14} /><text y={4}>{hud}</text></g>}
    </svg>
  );
}

const HANDLES: [number, number, string][] = [[-1, -1, 'nwse-resize'], [0, -1, 'ns-resize'], [1, -1, 'nesw-resize'], [1, 0, 'ew-resize'], [1, 1, 'nwse-resize'], [0, 1, 'ns-resize'], [-1, 1, 'nesw-resize'], [-1, 0, 'ew-resize']];

function makeShape(kind: ShapeParams['kind'], a: Pt, b: Pt, equal: boolean): { shape: ShapeParams | null; m: Matrix } {
  if (kind === 'line') {
    let ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (equal) ang = Math.round(ang / 15) * 15;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), r = (ang * Math.PI) / 180;
    return l < 1 ? { shape: null, m: IDENTITY } : { shape: { kind, length: l }, m: mul(translate(a[0] + (Math.cos(r) * l) / 2, a[1] + (Math.sin(r) * l) / 2), rotateAbout(ang, 0, 0)) };
  }
  let w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
  if (equal || kind === 'polygon' || kind === 'star') w = h = Math.max(w, h);
  if (w < 1 || h < 1) return { shape: null, m: IDENTITY };
  const m = translate(a[0] + (Math.sign(b[0] - a[0]) || 1) * (w / 2), a[1] + (Math.sign(b[1] - a[1]) || 1) * (h / 2));
  const shape: ShapeParams = kind === 'rect' ? { kind, w, h, radius: 0 } : kind === 'polygon' ? { kind, sides: 6, r: w / 2 } : kind === 'star' ? { kind, points: 5, r: w / 2, inner: 0.45 } : { kind: kind as 'ellipse' | 'heart', w, h };
  return { shape, m };
}
function isSmooth(n: PathNode): boolean {
  if (!n.hi || !n.ho) return false;
  const ax = n.x - n.hi[0], ay = n.y - n.hi[1], bx = n.ho[0] - n.x, by = n.ho[1] - n.y, l = Math.hypot(ax, ay) * Math.hypot(bx, by);
  return l > 1e-9 && (ax * bx + ay * by) / l > 0.995;
}
/** Corner to smooth and back. */
function toggleNode(c: Contour, i: number): PathNode {
  const n = c.nodes[i];
  if (n.hi || n.ho) return { x: n.x, y: n.y };
  const a = c.nodes[(i + c.nodes.length - 1) % c.nodes.length], b = c.nodes[(i + 1) % c.nodes.length], dx = (b.x - a.x) / 6, dy = (b.y - a.y) / 6;
  return { ...n, hi: [n.x - dx, n.y - dy], ho: [n.x + dx, n.y + dy] };
}
/** Splits the segment nearest to p without changing its shape. */
function insertNode(cs: Contour[], p: Pt, max: number): Contour[] | null {
  let best = { d: max, ci: -1, i: 0, u: 0 };
  cs.forEach((c, ci) => { const n = c.nodes.length; for (let i = 0; i < (c.closed ? n : n - 1); i++) for (let s = 1; s < 60; s++) {
    const u = s / 60, [x, y] = bez(c.nodes[i], c.nodes[(i + 1) % n], u)[5], d = Math.hypot(x - p[0], y - p[1]);
    if (d < best.d) best = { d, ci, i, u };
  } });
  if (best.ci < 0) return null;
  return cs.map((c, ci) => {
    if (ci !== best.ci) return c;
    const nodes = c.nodes.map((n) => ({ ...n })), j = (best.i + 1) % nodes.length, a = nodes[best.i], b = nodes[j], curved = a.ho || b.hi, q = bez(a, b, best.u);
    const mid: PathNode = { x: q[5][0], y: q[5][1] };
    if (curved) { a.ho = q[0]; mid.hi = q[3]; mid.ho = q[4]; b.hi = q[2]; }
    nodes.splice(best.i + 1, 0, mid);
    return { ...c, nodes };
  });
}
function bez(a: PathNode, b: PathNode, u: number): Pt[] {
  const l = (p: Pt, q: Pt): Pt => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
  const p0: Pt = [a.x, a.y], p3: Pt = [b.x, b.y], p1 = a.ho ?? p0, p2 = b.hi ?? p3;
  const ab = l(p0, p1), bc = l(p1, p2), cd = l(p2, p3), abc = l(ab, bc), bcd = l(bc, cd);
  return [ab, bc, cd, abc, bcd, a.ho || b.hi ? l(abc, bcd) : l(p0, p3)];
}
