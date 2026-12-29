import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as PE } from 'react';
import { lineColor } from '../core/films';
import type { Box, Contour, DesignObject, Doc, JobSetup, Layer, Matrix, PathNode, Pt, ShapeParams } from '../core/types';
import { applyPt, contoursToPath, IDENTITY, mul, rotateAbout, scaleAbout, transformContours, translate } from '../core/geometry';
import { objectBox, selectionBox } from '../core/commands';
import { shapeContours, objectContours } from '../core/shapes';
import { fillPaths } from '../core/hatch';
import { isPen, REG, printScale, type Plan } from '../core/plan';
import { matSize } from '../core/machines';
import { markPaths, region, regionInDesign, shapeInDesign, within } from '../core/region';
import { setScrap } from './Material';
import { app, dispatch, MAC, t } from './api';
import { activeLayer, expandGroups, run, select, ui, cuttableIds, type UiState } from './ui';

const RULER = 22;
type Drag =
  | { kind: 'test'; dx: number; dy: number }
  | { kind: 'scrap'; from: Pt; box: Box | null }
  | { kind: 'pan'; px: number; py: number; vx: number; vy: number }
  | { kind: 'marquee'; from: Pt; to: Pt; add: string[] }
  | { kind: 'move'; from: Pt; m: Matrix; box: Box; moved: boolean; guides: { x?: number; y?: number }; clicked: string }
  | { kind: 'scale'; box: Box; hx: number; hy: number; m: Matrix }
  | { kind: 'rotate'; c: Pt; from: number; m: Matrix; deg: number }
  | { kind: 'shape'; type: ShapeParams['kind']; from: Pt; to: Pt; shape: ShapeParams | null; m: Matrix }
  | { kind: 'node'; ci: number; ni: number; part: 'n' | 'hi' | 'ho' }
  | { kind: 'pen' };

const invert = (m: Matrix): Matrix => {
  const d = m[0] * m[3] - m[1] * m[2];
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
};
const grab = (e: PE) => (e.currentTarget as Element).closest('svg')!.setPointerCapture(e.pointerId);

const Obj = memo(function Obj({ o, layer, k, dim, pen = false, sheet }: { o: DesignObject; layer: Layer; k: number; dim: boolean; pen?: boolean; sheet?: { w: number; h: number } }) {
  // Beside the sheet the lines lie on the green mat, where only a light edge makes them visible.
  const off = useMemo(() => { const b = sheet && objectBox(o); return !!b && !within(b, { x: 0, y: 0, ...sheet }); }, [o, sheet]);
  const d = useMemo(() => contoursToPath(o.contours), [o.contours]), [a, b, c, e, x, y] = o.matrix;
  // Moving an object keeps its lines, so the place is left out of the calculation.
  const fill = useMemo(() => (pen && o.fill ? fillPaths({ ...o, matrix: [a, b, c, e, 0, 0] }).map((p) => `M${p.map((q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join('L')}`).join('') : ''), [pen, o.contours, o.fill, a, b, c, e]);
  const tr = `matrix(${o.matrix.join(' ')})`;
  if (o.type === 'image') return <image data-id={o.id} href={o.image.href} width={o.image.w} height={o.image.h} preserveAspectRatio="none" transform={tr} opacity={dim ? 0.35 : 1} />;
  const open = !o.contours.some((c) => c.closed), print = layer.action === 'print', ink = print ? layer.color : lineColor(layer.color);
  return (
    <g opacity={dim ? 0.3 : 1}>
      {open && <path data-id={o.id} d={d} transform={tr} fill="none" stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke" />}
      {off && !(layer.action === 'print' && !open) && <path d={d} transform={tr} fill="none" stroke="#fff" strokeWidth={4.4} strokeOpacity={0.9} vectorEffect="non-scaling-stroke" />}
      {fill && <path d={fill} transform={`translate(${x} ${y})`} className="pen-fill" stroke={ink} vectorEffect="non-scaling-stroke" />}
      <path data-id={o.id} d={d} transform={tr} fillRule="evenodd" fill={open || pen || layer.action === 'perforate' ? 'transparent' : ink} fillOpacity={print ? 1 : 0.14}
        stroke={(print && !open) || (fill && o.fill!.outline === false) ? 'none' : ink} strokeWidth={print ? Math.max(1, k / 2) : k > 6 ? 2 : 1.4} strokeDasharray={layer.action === 'perforate' ? '6 4' : undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap={open ? 'round' : undefined} pointerEvents={open ? 'stroke' : 'all'} />
    </g>
  );
});

/** Numbers on the rim like on the person's mat: its unit on top and left, the other one at the bottom and right. */
const Rim = memo(function Rim({ w, h, dense, inch }: { w: number; h: number; dense: boolean; inch: boolean }) {
  const f = dense ? 4 : 7, up = f * 0.36, units = [{ mm: 25.4, step: dense ? 1 : 3, name: t('Zoll', 'inch') }, { mm: 10, step: dense ? 1 : 5, name: 'cm' }], [a, b] = inch ? units : [units[1], units[0]];
  const row = (len: number, u: typeof a) => Array.from({ length: Math.floor(len / u.mm / u.step + 0.01) + 1 }, (_, i) => i * u.step), cls = (v: number) => (!inch && dense && v % 5 ? undefined : 'main');
  return (
    <g className="rim" fontSize={f}>
      {row(w, a).map((v) => <text key={`t${v}`} className={cls(v)} x={v * a.mm} y={-2} textAnchor="middle">{v}</text>)}
      {row(h, a).map((v) => <text key={`l${v}`} className={cls(v)} x={-2} y={v * a.mm + up} textAnchor="end">{v}</text>)}
      {row(w, b).map((v) => <text key={`b${v}`} x={v * b.mm} y={h + 2 + f * 0.75} textAnchor="middle">{v}</text>)}
      {row(h, b).map((v) => <text key={`r${v}`} x={w + 2} y={v * b.mm + up}>{v}</text>)}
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
      {crosses.map((p, i) => <path key={i} className="cross" d={`M${p.map((q) => q.join(' ')).join('L')}Z`} />)}
      {cut && <path className="extent" d={`M${cut.x} -.6h${cut.w}M-.6 ${cut.y}v${cut.h}`} />}
      {regmarks && <g className="regs" transform={print}><rect x={i} y={i} width={REG.square} height={REG.square} /><path fill="none" stroke="#000" strokeWidth={REG.line} d={`M${W - i - a} ${i}H${W - i}V${i + a}M${i} ${h - i - a}V${h - i}H${i + a}`} />
        <path className="reg-zone" d={`M${i} ${i}h${a}v${a}h${-a}ZM${W - i} ${i}h${-a}v${a}h${a}ZM${i} ${h - i}h${a}v${-a}h${-a}Z`} /></g>}
    </g>
  );
});

function Rulers({ w, h, view }: { w: number; h: number; view: { x: number; y: number; k: number } }) {
  const step = [1, 2, 5, 10, 20, 50, 100, 200].find((s) => s * view.k >= 45) ?? 500, sub = step / (step === 2 || step === 20 || step === 200 ? 4 : 5);
  const ticks = (from: number, len: number) => { const out: number[] = []; for (let v = Math.ceil(from / sub) * sub; v < from + len / view.k; v += sub) out.push(Math.round(v * 1000) / 1000); return out; };
  const major = (v: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
  return (
    <g className="rulers" pointerEvents="none">
      <rect width={w} height={RULER} /><rect width={RULER} height={h} />
      {ticks(view.x, w).map((v) => { const x = (v - view.x) * view.k; return x < RULER ? null : <g key={v}><path d={`M${x + 0.5} ${RULER}V${major(v) ? 8 : 16}`} />{major(v) && <text x={x + 3} y={13}>{v}</text>}</g>; })}
      {ticks(view.y, h).map((v) => { const y = (v - view.y) * view.k; return y < RULER ? null : <g key={v}><path d={`M${RULER} ${y + 0.5}H${major(v) ? 8 : 16}`} />{major(v) && <text transform={`translate(13 ${y - 3}) rotate(-90)`}>{v}</text>}</g>; })}
      <rect width={RULER} height={RULER} />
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
function Toolpath({ plan, sim, k, onMat }: { plan: Plan; sim: number | null; k: number; /** Lines may lie on the green mat, where only a light edge makes them visible */ onMat: boolean }) {
  const list = useMemo(() => {
    let at = 0, last: Pt = [0, 0];
    const items = plan.steps.flatMap((s) => s.paths.map((p) => {
      const travel = Math.hypot(p[0][0] - last[0], p[0][1] - last[1]);
      let len = 0;
      for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      const it = { p, d: `M${p.map((q) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join('L')}`, color: lineColor(s.color), from: last, start: at, travel: travel / 4, len, pen: s.kind === 'pen' };
      at += travel / 4 + len; last = p[p.length - 1];
      return it;
    }));
    return { items, total: at || 1 };
  }, [plan]);
  const pos = sim === null ? Infinity : sim * list.total;
  let head: Pt | null = null;
  const cut = list.items.map((it, i) => {
    const local = pos - it.start - it.travel;
    if (pos >= it.start && local < it.len) {
      if (local <= 0) { const f = it.travel ? (pos - it.start) / it.travel : 0; head = [it.from[0] + (it.p[0][0] - it.from[0]) * f, it.from[1] + (it.p[0][1] - it.from[1]) * f]; }
      else { let l = local; for (let j = 1; j < it.p.length; j++) { const [ax, ay] = it.p[j - 1], [bx, by] = it.p[j], s = Math.hypot(bx - ax, by - ay); if (l <= s) { head = [ax + ((bx - ax) * l) / (s || 1), ay + ((by - ay) * l) / (s || 1)]; break; } l -= s; } }
    }
    const done = local >= it.len;
    return <g key={i}>
      {sim !== null && <path d={it.d} className="ghost" vectorEffect="non-scaling-stroke" />}
      {sim !== null && local > -it.travel && it.travel > 0.5 && <path d={`M${it.from.join(' ')}L${it.p[0].join(' ')}`} className="travel" vectorEffect="non-scaling-stroke" />}
      {local > 0 && <path d={it.d} fill="none" stroke={it.color} strokeWidth={it.pen ? Math.max(0.5, Math.min(1.8, 0.45 * k)) : 1.8} vectorEffect="non-scaling-stroke" strokeDasharray={done ? undefined : `${local * k} ${1e6}`} />}
    </g>;
  });
  return <g pointerEvents="none">{onMat && <path d={list.items.map((it) => it.d).join('')} fill="none" stroke="#fff" strokeWidth={4.6} strokeOpacity={0.9} vectorEffect="non-scaling-stroke" />}{cut}{head && <g transform={`translate(${(head as Pt)[0]} ${(head as Pt)[1]}) scale(${1 / k})`} className="blade"><circle r={9} /><path d="M0 0L-4 -14H4Z" /></g>}</g>;
}

export function Canvas({ plan }: { plan: Plan | null }) {
  const { doc: d0, job, running, testCells, config } = app.use(), custom = config?.custom, doc = d0!, u = ui.use(), { view, sel, tool, mode } = u;
  const testing = running !== 'cut' && job.phase !== 'idle' && testCells.length > 0;
  const parts = job.phase !== 'idle' && running === 'cut' ? app.get().runParts : u.parts;
  const cutting = running === 'cut' && ['running', 'paused', 'toolchange'].includes(job.phase) ? job.progress : null;
  const ref = useRef<SVGSVGElement>(null), [size, setSize] = useState({ w: 800, h: 600 });
  const [drag, setDrag] = useState<Drag | null>(null), [space, setSpace] = useState(false);
  const [pen, setPen] = useState<Contour | null>(null), [hover, setHover] = useState<Pt | null>(null);
  // Pointer capture redirects click events to the canvas, so presses and double presses are tracked here.
  const pressed = useRef<Element | null>(null), lastDown = useRef({ t: 0, x: 0, y: 0 });
  const [nodes, setNodes] = useState<Contour[] | null>(null), [nodeSel, setNodeSel] = useState<[number, number] | null>(null);
  const layers = useMemo(() => new Map(doc.layers.map((l) => [l.id, l])), [doc.layers]);
  const design = mode === 'design';

  const fitted = useRef<UiState['view'] | null>(null);
  const fit = useCallback(() => {
    const r = ref.current!.getBoundingClientRect(), { media, mat } = app.get().doc!.job;
    const w = mat === 'none' ? media.w : matSize(mat).w, h = mat === 'none' ? Math.min(media.h, 600) : matSize(mat).h;
    if (r.width < 50) return;
    const k = Math.min((r.width - RULER - 40) / (w + 28), (r.height - RULER - 40) / (h + 28));
    fitted.current = { k, x: w / 2 - (r.width + RULER) / 2 / k, y: h / 2 - (r.height + RULER) / 2 / k };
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

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as Element).closest('input,textarea,select,dialog')) return;
      if (e.code === 'Space') { e.preventDefault(); setSpace(true); }
      if (pen && (e.key === 'Enter' || e.key === 'Escape')) { e.stopImmediatePropagation(); void finishPen(pen, false); }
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
  }, [pen, nodes, nodeSel, saveNodes, finishPen, sel]);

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

  const placeTest = (x: number, y: number) => { const r = region(doc.job), c = (v: number, lo: number, len: number) => Math.min(lo + Math.max(0, len - 10), Math.max(lo, Math.round(v))); ui.set({ testAt: [c(x, r.x, r.w), c(y, r.y, r.h)] }); };
  /** Whole millimetres on the sheet, with its exact edges within reach */
  const onMedia = ([x, y]: Pt): Pt => { const { w, h } = doc.job.media, c = (v: number, hi: number) => (v > hi - 1.5 ? hi : Math.max(0, Math.round(v))); return [c(x, w), c(y, h)]; };
  // After letting go a gesture stays visible until the change has arrived, but the pointer no longer changes it.
  const gesture = useRef(0), released = useRef(false);
  const begin = (d: Drag) => { gesture.current++; released.current = false; setDrag(d); };
  const drawing = drag?.kind === 'shape';
  useEffect(() => {
    if (!drawing) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !released.current) { e.preventDefault(); released.current = true; setDrag(null); } };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [drawing]);
  const onDown = async (e: PE<SVGSVGElement>) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const p = at(e), el = e.target as Element;
    pressed.current = el;
    if (!design && u.placing === 'scrap' && e.button === 0 && !space) { grab(e); begin({ kind: 'scrap', from: onMedia(p), box: null }); return; }
    if (!design && u.placing === 'test' && e.button === 0 && !space) {
      const [x, y] = u.testAt, inside = p[0] >= x && p[0] <= x + 10 && p[1] >= y && p[1] <= y + 10, dx = inside ? p[0] - x : 5, dy = inside ? p[1] - y : 5;
      grab(e); begin({ kind: 'test', dx, dy }); placeTest(p[0] - dx, p[1] - dy);
      return;
    }
    if (!design && u.parts && job.phase === 'idle' && e.button === 0 && !space) {
      const [x, y] = [doc.job.mirror ? doc.job.media.w - p[0] : p[0], p[1]], can = new Set(cuttableIds(doc));
      // The smallest object under the pointer wins, otherwise parts inside a frame could not be reached.
      const hit = doc.objects.filter((o) => can.has(o.id)).map((o) => ({ o, b: objectBox(o)! })).filter(({ b }) => x > b.x - 1 && x < b.x + b.w + 1 && y > b.y - 1 && y < b.y + b.h + 1).sort((a, b) => a.b.w * a.b.h - b.b.w * b.b.h)[0];
      if (hit) { const ids = expandGroups([hit.o.id]).filter((i) => can.has(i)), on = u.parts.includes(hit.o.id); ui.set({ parts: on ? u.parts.filter((i) => !ids.includes(i)) : [...u.parts, ...ids.filter((i) => !u.parts!.includes(i))], sim: null, playing: false }); return; }
    }
    if (e.button === 1 || space || (!design && e.button === 0)) { grab(e); e.preventDefault(); begin({ kind: 'pan', px: e.clientX, py: e.clientY, vx: view.x, vy: view.y }); return; }
    if (e.button !== 0) return;
    const l = lastDown.current;
    lastDown.current = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (e.timeStamp - l.t < 400 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 5 && (tool === 'select' || tool === 'nodes')) { lastDown.current.t = 0; setDrag(null); onDouble(p); return; }
    grab(e);
    if (tool === 'pen') {
      if (pen) {
        const f = pen.nodes[0];
        if (pen.nodes.length > 2 && Math.hypot(f.x - p[0], f.y - p[1]) * view.k < 9) { void finishPen(pen, true); return; }
      }
      const n: PathNode = { x: p[0], y: p[1] };
      setPen({ closed: false, nodes: [...(pen?.nodes ?? []), n] }); begin({ kind: 'pen' });
      return;
    }
    if (tool === 'text') {
      ui.set({ tool: 'select' });
      const ids = await run({ type: 'add', objects: [{ type: 'text', layerId: activeLayer(), matrix: translate(p[0], p[1]), text: { text: t('Dein Text', 'Your text') } as never }] });
      if (ids.length) ui.set((s) => ({ focusText: s.focusText + 1 }));
      return;
    }
    if (tool !== 'select' && tool !== 'nodes') { begin({ kind: 'shape', type: tool, from: [snapV(p[0]), snapV(p[1])], to: p, shape: null, m: IDENTITY }); return; }
    const nd = el.closest('[data-node]')?.getAttribute('data-node')?.split(',');
    if (nd) { setNodeSel([+nd[0], +nd[1]]); begin({ kind: 'node', ci: +nd[0], ni: +nd[1], part: nd[2] as 'n' }); return; }
    const h = el.getAttribute('data-handle');
    if (h && box) {
      if (h === 'rot') { const c: Pt = [box.x + box.w / 2, box.y + box.h / 2]; begin({ kind: 'rotate', c, from: Math.atan2(p[1] - c[1], p[0] - c[0]), m: IDENTITY, deg: 0 }); }
      else { const [hx, hy] = h.split(',').map(Number); begin({ kind: 'scale', box, hx, hy, m: IDENTITY }); }
      return;
    }
    const id = el.getAttribute('data-id'), o = id && doc.objects.find((x) => x.id === id);
    if (o && !layers.get(o.layerId)?.locked) {
      let next = sel;
      if (e.shiftKey) { const g = new Set(expandGroups([o.id])); next = sel.includes(o.id) ? sel.filter((x) => !g.has(x)) : [...sel, ...g]; ui.set({ sel: next }); }
      else if (!sel.includes(o.id)) { next = expandGroups([o.id]); ui.set({ sel: next }); }
      ui.set({ layer: o.layerId });
      const b = selectionBox(doc, next);
      if (b && tool === 'select') begin({ kind: 'move', from: p, m: IDENTITY, box: b, moved: false, guides: {}, clicked: o.id });
      return;
    }
    if (!e.shiftKey) select([]);
    begin({ kind: 'marquee', from: p, to: p, add: e.shiftKey ? sel : [] });
  };

  const onMove = (e: PE<SVGSVGElement>) => {
    const p = at(e);
    if (pen) setHover(p);
    if (!drag || released.current) return;
    switch (drag.kind) {
      case 'test': placeTest(at(e)[0] - drag.dx, at(e)[1] - drag.dy); break;
      case 'scrap': { const q = onMedia(at(e)), f = drag.from; setDrag({ ...drag, box: { x: Math.min(f[0], q[0]), y: Math.min(f[1], q[1]), w: Math.abs(q[0] - f[0]), h: Math.abs(q[1] - f[1]) } }); break; }
      case 'pan': ui.set({ view: { ...view, x: drag.vx - (e.clientX - drag.px) / view.k, y: drag.vy - (e.clientY - drag.py) / view.k } }); break;
      case 'marquee': setDrag({ ...drag, to: p }); break;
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
      case 'shape': { const s = makeShape(drag.type, drag.from, [snapV(p[0]), snapV(p[1])], e.shiftKey); setDrag({ ...drag, to: p, ...s }); break; }
      case 'pen': setPen((c) => {
        if (!c) return c;
        const n = c.nodes[c.nodes.length - 1];
        if (Math.hypot(p[0] - n.x, p[1] - n.y) * view.k < 4) return c;
        return { ...c, nodes: [...c.nodes.slice(0, -1), { ...n, ho: p, hi: [2 * n.x - p[0], 2 * n.y - p[1]] }] };
      }); break;
      case 'node': setNodes((all) => all && all.map((c, ci) => (ci !== drag.ci ? c : { ...c, nodes: c.nodes.map((n, ni) => {
        if (ni !== drag.ni) return n;
        if (drag.part === 'n') { const dx = p[0] - n.x, dy = p[1] - n.y, mv = (q?: Pt): Pt | undefined => q && [q[0] + dx, q[1] + dy]; return { x: p[0], y: p[1], hi: mv(n.hi), ho: mv(n.ho) }; }
        const other = drag.part === 'hi' ? 'ho' : 'hi', o = n[other], next: PathNode = { ...n, [drag.part]: p };
        // Smooth nodes stay smooth unless Alt breaks them.
        if (o && !e.altKey) { const l = Math.hypot(o[0] - n.x, o[1] - n.y), q = Math.hypot(p[0] - n.x, p[1] - n.y) || 1; if (isSmooth(n)) next[other] = [n.x - ((p[0] - n.x) / q) * l, n.y - ((p[1] - n.y) / q) * l]; }
        return next;
      }) }))); break;
    }
  };

  const onUp = async (e: PE<SVGSVGElement>) => {
    const d = drag, mine = gesture.current;
    if (!d || released.current) return;
    released.current = true;
    try { await finish(d, e.altKey, e.ctrlKey); } finally { if (gesture.current === mine) setDrag(null); }
  };
  const finish = async (d: Drag, alt: boolean, ctrl: boolean) => {
    if (d.kind === 'marquee') {
      const x0 = Math.min(d.from[0], d.to[0]), x1 = Math.max(d.from[0], d.to[0]), y0 = Math.min(d.from[1], d.to[1]), y1 = Math.max(d.from[1], d.to[1]);
      if ((x1 - x0) * view.k > 3) select([...d.add, ...doc.objects.filter((o) => { const l = layers.get(o.layerId), b = l?.visible && !l.locked && objectBox(o); return b && b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0; }).map((o) => o.id)]);
    }
    if (d.kind === 'move' && d.moved && (MAC ? alt : ctrl)) { await dispatch({ type: 'duplicate', ids: sel, dx: d.m[4], dy: d.m[5] }); }
    else if ((d.kind === 'move' && d.moved) || ((d.kind === 'scale' || d.kind === 'rotate') && d.m !== IDENTITY)) await dispatch({ type: 'transform', ids: sel, matrix: d.m });
    if (d.kind === 'node' && nodes) saveNodes(nodes);
    // A mere click or a sliver is not a piece of foil.
    if (d.kind === 'scrap' && d.box && d.box.w >= 10 && d.box.h >= 10) { await setScrap(d.box); ui.set({ placing: null }); }
    if (d.kind === 'shape') {
      const s = d.shape ? d : { ...d, ...makeShape(d.type, [d.from[0] - 20, d.from[1] - 20], [d.from[0] + 20, d.from[1] + 20], true) };
      ui.set({ tool: 'select' });
      if (s.shape) await run({ type: 'add', objects: [{ type: 'shape', layerId: activeLayer(), shape: s.shape, matrix: s.m }] });
    }
  };

  const onMenu = (e: MouseEvent<SVGSVGElement>) => {
    e.preventDefault();
    if (!design || pen || drag) return;
    const o = doc.objects.find((x) => x.id === (e.target as Element).getAttribute('data-id')), p = at(e);
    // Right-clicking inside the frame of the selection means the selection, also between its lines.
    const inside = box && p[0] >= box.x && p[0] <= box.x + box.w && p[1] >= box.y && p[1] <= box.y + box.h;
    if (o && !layers.get(o.layerId)?.locked) { if (!sel.includes(o.id)) select([o.id]); } else if (!inside) select([]);
    ui.set((s) => ({ menu: { x: e.clientX, y: e.clientY }, tool: s.tool === 'nodes' ? 'nodes' : 'select' }));
  };
  const onDouble = (p: Pt) => {
    if (tool === 'nodes' && nodes) {
      const nd = pressed.current?.closest('[data-node]')?.getAttribute('data-node')?.split(',');
      if (nd) saveNodes(nodes.map((c, ci) => (ci !== +nd[0] ? c : { ...c, nodes: c.nodes.map((n, ni) => (ni !== +nd[1] ? n : toggleNode(c, ni))) })));
      else { const r = insertNode(nodes, p, 10 / view.k); if (r) saveNodes(r); }
      return;
    }
    const o = doc.objects.find((x) => x.id === pressed.current?.getAttribute('data-id'));
    if (o?.type === 'text') ui.set((s) => ({ focusText: s.focusText + 1 }));
    else if (o && o.type !== 'image' && tool === 'select') ui.set({ tool: 'nodes', sel: [o.id] });
  };

  const live = drag && 'm' in drag && drag.kind !== 'shape' ? drag.m : null;
  const selSet = useMemo(() => new Set(sel), [sel]);
  const sorted = useMemo(() => doc.layers.filter((l) => l.visible).slice().reverse().map((l) => ({ l, pen: isPen(doc, l, custom), objs: doc.objects.filter((o) => o.layerId === l.id) })), [doc, custom]);
  const px = 1 / view.k;
  const outline = box && [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]].map(([x, y]) => applyPt(live ?? IDENTITY, x, y));
  const hud = drag?.kind === 'rotate' ? `${drag.deg.toFixed(1)}°` : drag?.kind === 'scale' ? `${(box!.w * drag.m[0]).toFixed(1)} × ${(box!.h * drag.m[3]).toFixed(1)} mm` : drag?.kind === 'move' && drag.moved ? `${(box!.x + drag.m[4]).toFixed(1)} · ${(box!.y + drag.m[5]).toFixed(1)} mm` : null;

  return (
    <svg ref={ref} className={`canvas tool-${!design && u.placing && !space ? 'draw' : !design && u.parts && !space ? 'select' : space || !design ? 'pan' : tool === 'select' || tool === 'nodes' ? 'select' : 'draw'}`} role="application" aria-label={t('Arbeitsfläche', 'Canvas')}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)} onContextMenu={onMenu}>
      <g transform={`scale(${view.k}) translate(${-view.x} ${-view.y})`}>
        <Mat wanted={u.scrapping && !design && !doc.job.scrap} print={design ? undefined : asPrinted(doc.job)} inch={app.get().config?.matUnit !== 'cm'} doc={doc} design={design} dense={view.k >= 2} cut={design ? null : plan?.bounds ?? null} />
        {!design && u.photo && u.photo.h === matSize(doc.job.mat).h && !doc.job.regmarks && doc.job.scrap && <g className="mat-photo">
          <image href={u.photo.url} width={u.photo.w} height={u.photo.h} preserveAspectRatio="none" />
          {u.photo.pieces.map((b, i) => <g key={i}>{b.shape ? <path d={ringsPath(b.shape)} vectorEffect="non-scaling-stroke" /> : <rect {...rectOf(b)} vectorEffect="non-scaling-stroke" />}<text x={b.x + 3} y={b.y + 18 * px} fontSize={16 * px}>{i + 1}</text></g>)}
          {doc.job.scrap.shape ? <path d={ringsPath(doc.job.scrap.shape)} className="on" vectorEffect="non-scaling-stroke" /> : <rect {...rectOf(doc.job.scrap)} className="on" vectorEffect="non-scaling-stroke" />}
        </g>}
        {design ? sorted.map(({ l, objs, pen }) => objs.map((o) => <g key={o.id} transform={live && selSet.has(o.id) ? `matrix(${live.join(' ')})` : undefined}><Obj o={o} layer={l} pen={pen} sheet={doc.job.media} k={view.k} dim={!!nodeObj && nodeObj.id !== o.id} /></g>))
          : <><g opacity={0.32} transform={`${asPrinted(doc.job) ?? ''}${doc.job.mirror ? ` matrix(-1 0 0 1 ${doc.job.media.w} 0)` : ''}`}>{sorted.filter(({ l }) => l.action === 'print').map(({ l, objs }) => objs.map((o) => <Obj key={o.id} o={o} layer={l} k={view.k} dim={false} />))}</g>{parts && doc.objects.filter((o) => !parts.includes(o.id) && cuttableIds(doc).includes(o.id)).map((o) => <path key={o.id} className="left-out" transform={doc.job.mirror ? `matrix(-1 0 0 1 ${doc.job.media.w} 0)` : undefined} d={contoursToPath(objectContours(o))} vectorEffect="non-scaling-stroke" />)}{plan && <Toolpath plan={plan} sim={cutting ?? u.sim} k={view.k} onMat={!!doc.job.scrap || !!plan.bounds && !within(plan.bounds, { x: 0, y: 0, ...doc.job.media })} />}{testing ? testCells.map((c) => <TestFigure key={`${c.row}-${c.col}`} x={c.x} y={c.y} cross={running === 'position'} label={testCells.length > 1 ? String(c.force) : ''} />) : u.placing === 'test' && <TestFigure x={u.testAt[0]} y={u.testAt[1]} area label="Test" />}</>}
        {drag?.kind === 'shape' && drag.shape && <path d={contoursToPath(shapeContours(drag.shape))} transform={`matrix(${drag.m.join(' ')})`} className="preview" vectorEffect="non-scaling-stroke" />}
        {drag?.kind === 'scrap' && drag.box && <g className="scrap-box"><rect {...rectOf(drag.box)} vectorEffect="non-scaling-stroke" /><text x={drag.box.x + drag.box.w / 2} y={drag.box.y + drag.box.h / 2} textAnchor="middle" fontSize={14 * px}>{`${(drag.box.w / 10).toFixed(1)} × ${(drag.box.h / 10).toFixed(1)} cm`}</text></g>}
        {drag?.kind === 'marquee' && <rect className="marquee" x={Math.min(drag.from[0], drag.to[0])} y={Math.min(drag.from[1], drag.to[1])} width={Math.abs(drag.to[0] - drag.from[0])} height={Math.abs(drag.to[1] - drag.from[1])} vectorEffect="non-scaling-stroke" />}
        {drag?.kind === 'move' && drag.guides.x !== undefined && <path className="guide" d={`M${drag.guides.x} -2000V12000`} vectorEffect="non-scaling-stroke" />}
        {drag?.kind === 'move' && drag.guides.y !== undefined && <path className="guide" d={`M-2000 ${drag.guides.y}H4000`} vectorEffect="non-scaling-stroke" />}
        {outline && tool === 'select' && <g>
          <path className="sel-box" d={`M${outline.map((q) => q.join(' ')).join('L')}Z`} vectorEffect="non-scaling-stroke" />
          {!(drag && drag.kind !== 'marquee') && HANDLES.map(([hx, hy, cur]) => <rect key={`${hx}${hy}`} className="handle" data-handle={`${hx},${hy}`} style={{ cursor: cur }} x={box!.x + (box!.w * (hx + 1)) / 2 - 5 * px} y={box!.y + (box!.h * (hy + 1)) / 2 - 5 * px} width={10 * px} height={10 * px} rx={2 * px} vectorEffect="non-scaling-stroke" />)}
          {!(drag && drag.kind !== 'marquee') && <g><path className="sel-box" d={`M${box!.x + box!.w / 2} ${box!.y}v${-22 * px}`} vectorEffect="non-scaling-stroke" /><circle className="handle" data-handle="rot" style={{ cursor: 'grab' }} cx={box!.x + box!.w / 2} cy={box!.y - 26 * px} r={6 * px} vectorEffect="non-scaling-stroke" /></g>}
        </g>}
        {nodes && nodeObj && <g>
          <path d={contoursToPath(nodes)} className="node-line" vectorEffect="non-scaling-stroke" />
          {nodes.map((c, ci) => c.nodes.map((n, ni) => { const on = nodeSel?.[0] === ci && nodeSel[1] === ni; return <g key={`${ci}-${ni}`}>
            {on && (['hi', 'ho'] as const).map((k) => n[k] && <g key={k}><path className="node-arm" d={`M${n.x} ${n.y}L${n[k]![0]} ${n[k]![1]}`} vectorEffect="non-scaling-stroke" /><circle className="node-handle" data-node={`${ci},${ni},${k}`} cx={n[k]![0]} cy={n[k]![1]} r={4.5 * px} /></g>)}
            {isSmooth(n) ? <circle className={`node${on ? ' on' : ''}`} data-node={`${ci},${ni},n`} cx={n.x} cy={n.y} r={4.5 * px} vectorEffect="non-scaling-stroke" /> : <rect className={`node${on ? ' on' : ''}`} data-node={`${ci},${ni},n`} x={n.x - 4 * px} y={n.y - 4 * px} width={8 * px} height={8 * px} vectorEffect="non-scaling-stroke" />}
          </g>; }))}
        </g>}
        {pen && <g pointerEvents="none"><path className="preview" vectorEffect="non-scaling-stroke" d={contoursToPath([hover && drag?.kind !== 'pen' ? { ...pen, nodes: [...pen.nodes, { x: hover[0], y: hover[1] }] } : pen])} />{pen.nodes.map((n, i) => <rect key={i} className={`node${i ? '' : ' on'}`} x={n.x - 4 * px} y={n.y - 4 * px} width={8 * px} height={8 * px} vectorEffect="non-scaling-stroke" />)}</g>}
      </g>
      <Rulers w={size.w} h={size.h} view={view} />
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
