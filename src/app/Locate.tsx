import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, House, Plus } from 'lucide-react';
import { reach } from '../core/machines';
import { pieceFrom } from '../core/locate';
import type { Pt } from '../core/types';
import { act, app, call, len, msg, pickLang, plotter, t, toast, unit } from './api';
import { setScrap } from './Material';
import { ui } from './ui';

/** Where the tool really is above the mat. The engine counts in the machine's own numbers, which the correction shifts. */
export const headAt = (): Pt | null => { const { machine: { head: h }, config } = app.get(), o = config?.offset; return h ? [h[0] - (o?.x ?? 0), h[1] - (o?.y ?? 0)] : null; };
const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.06;
/** Sends the raised tool to a spot on the mat. */
export function goTo([x, y]: Pt) {
  if (!headAt()) return;
  // The correction shifts what the cutter can reach.
  const r = reach(app.get().doc!.job.mat, plotter()), o = app.get().config?.offset ?? { x: 0, y: 0 }, c = (v: number, hi: number, by: number) => Math.round(Math.max(0, -by, Math.min(hi, hi - by, v)) * 100) / 100, aim: Pt = [c(x, r.w, o.x), c(y, r.h, o.y)];
  ui.set({ aim });
  void act('locate', { to: aim });
}
const arrived = () => { const h = headAt(), { aim } = ui.get(); return !!h && (!aim || near(h, aim)); };
const STEPS = { mm: [10, 1, 0.1], cm: [10, 1, 0.1], in: [6.35, 1.27, 0.254] };
const KEYS: Record<string, Pt> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/**
 * Shows PlotStudio where a leftover piece lies, with the cutter itself as the pointer: the person steers the raised tool
 * over each corner, watches it there and confirms. The machine never says where it is, so this starts from its zero.
 */
export function Locate() {
  const { machine: m, job, config } = app.use(), { corners, aim, stride } = ui.use(), [begun, setBegun] = useState(false), head = begun ? headAt() : null, hold = useRef<ReturnType<typeof setInterval>>(undefined), [going, setGoing] = useState(false);
  const steps = STEPS[unit()], step = steps[stride], moving = !!head && !arrived(), can = m.status === 'ready' || m.status === 'moving', free = ['idle', 'done', 'cancelled', 'error'].includes(job.phase);
  const nudge = ([dx, dy]: Pt) => { const from = ui.get().aim ?? headAt(); if (from) goTo([from[0] + dx * STEPS[unit()][ui.get().stride], from[1] + dy * STEPS[unit()][ui.get().stride]]); };
  // Held down it goes on only once the tool has arrived. So it stops when the person lets go.
  const on = (d: Pt) => { nudge(d); clearInterval(hold.current); const from = Date.now(); hold.current = setInterval(() => { if (Date.now() - from > 350 && arrived()) nudge(d); }, 30); }, off = () => clearInterval(hold.current);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const d = KEYS[e.key];
      if (!d || e.metaKey || e.ctrlKey || !headAt() || (e.target as Element).closest('input:not([type=radio]),textarea,select,dialog,[role=menu]')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat || arrived()) nudge(d);
    };
    addEventListener('keydown', key, true); addEventListener('pointerup', off); addEventListener('pointercancel', off); addEventListener('blur', off);
    return () => { removeEventListener('keydown', key, true); removeEventListener('pointerup', off); removeEventListener('pointercancel', off); removeEventListener('blur', off); off(); ui.set({ aim: null }); void act('locate', { to: 'end' }); };
  }, []);
  // Whoever takes the mat out, or unplugs the cutter, starts from zero again.
  useEffect(() => { if (!m.head) { off(); ui.set({ aim: null }); } }, [m.head]);
  const save = (l: Pt[]) => { ui.set({ corners: l }); const p = pieceFrom(l); if (p) void setScrap(p); };
  const home = () => { ui.set({ aim: null }); setBegun(false); void call('locate', { to: 'home' }).then(() => setBegun(true), (e: Error) => toast(pickLang(e.message), 'error')).finally(() => setGoing(false)); setGoing(true); };
  const arrow = (d: Pt, area: string, label: string, icon: React.ReactNode) => <button type="button" style={{ gridArea: area }} aria-label={label} title={label} onPointerDown={(e) => { if (e.button === 0) on(d); }} onClick={(e) => { if (!e.detail) nudge(d); }}>{icon}</button>;
  if (!head) return <div className="locate">
    <p className="note">{msg('locate.intro')}</p>
    <button type="button" className="primary" disabled={!can || !free || going} onClick={home}><House />{going ? msg('locate.moving') : corners.length ? msg('locate.restart') : msg('locate.start')}</button>
    {!can && <p className="note warn">{m.status === 'unloaded' ? msg('locate.unloaded') : msg('locate.notReady')}</p>}
  </div>;
  const at: Pt = [Math.max(0, head[0]), Math.max(0, head[1])];
  return <div className="locate">
    <p className="note">{corners.length < 2 ? msg('locate.firstCorners') : corners.length === 2 ? msg('locate.twoCorners') : msg('locate.manyCorners')}</p>
    <div className="jog">
      {arrow([0, -1], 'u', msg('locate.up'), <ArrowUp />)}{arrow([-1, 0], 'l', msg('locate.left'), <ArrowLeft />)}{arrow([1, 0], 'r', msg('locate.right'), <ArrowRight />)}{arrow([0, 1], 'd', msg('locate.down'), <ArrowDown />)}
      <div className="chips" role="radiogroup" aria-label={msg('locate.step')}>{steps.map((s, i) => <button type="button" role="radio" key={s} aria-checked={i === stride} className={i === stride ? 'on' : ''} onClick={() => ui.set({ stride: i })}>{unit() === 'in' ? `${s / 25.4} ${t('Zoll', 'in')}` : unit() === 'cm' ? `${String(s / 10).replace('.', t(',', '.'))} cm` : `${String(s).replace('.', t(',', '.'))} mm`}</button>)}</div>
    </div>
    <p className="note" role="status">{moving ? msg('locate.moving') : msg('locate.at', { x: len(at[0]), y: len(at[1]) })}</p>
    <button type="button" className="primary" disabled={moving || corners.some((c) => near(c, at))} onClick={() => save([...corners, at])}><Plus />{msg('locate.cornerHere', { number: corners.length + 1 })}</button>
    {corners.length > 0 && <div className="chips"><span>{msg('locate.check')}</span>{corners.map((c, i) => <button type="button" key={i} className={!moving && near(c, at) ? 'on' : ''} title={msg('locate.goToCorner', { number: i + 1 })} aria-label={msg('locate.goToCorner', { number: i + 1 })} onClick={() => goTo(c)}>{i + 1}</button>)}</div>}
    {corners.length > 1 && !pieceFrom(corners) && <p className="note warn">{msg('locate.tooSmall')}</p>}
    <div className="links">{corners.length > 0 && <button type="button" className="link" onClick={() => save(corners.slice(0, -1))}>{msg('locate.removeCorner')}</button>}<button type="button" className="link" onClick={home}>{msg('locate.home')}</button></div>
    <button type="button" onClick={() => ui.set({ placing: null })}>{msg('locate.done')}</button>
  </div>;
}
