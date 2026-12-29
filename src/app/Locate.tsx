import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, House, Plus } from 'lucide-react';
import { reach } from '../core/machines';
import { pieceFrom } from '../core/locate';
import type { Pt } from '../core/types';
import { act, app, call, len, pickLang, plotter, t, toast, unit } from './api';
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
    <p className="note">{t('Die Maschine fährt mit angehobenem Messer über die Matte, und du zeigst ihr die Ecken. Zuerst fährt sie zum Nullpunkt links oben. Nimm die Hände weg.', 'The cutter moves over the mat with its blade raised, and you show it the corners. First it goes to zero at the top left. Keep your hands clear.')}</p>
    <button type="button" className="primary" disabled={!can || !free || going} onClick={home}><House />{going ? t('Fährt …', 'Moving …') : corners.length ? t('Noch einmal vom Nullpunkt', 'Start from zero again') : t('Zum Nullpunkt fahren', 'Go to zero')}</button>
    {!can && <p className="note warn">{m.status === 'unloaded' ? t('Lade zuerst die Matte mit dem Reststück.', 'First load the mat with the leftover piece on it.') : t('Der Plotter ist nicht bereit.', 'The cutter is not ready.')}</p>}
  </div>;
  const at: Pt = [Math.max(0, head[0]), Math.max(0, head[1])];
  return <div className="locate">
    <p className="note">{corners.length < 2 ? t('Fahr über eine Ecke des Reststücks, schau an der Maschine nach und bestätige sie. Danach die Ecke gegenüber.', 'Go over a corner of the piece, look at the cutter and confirm it. Then the corner opposite.') : corners.length === 2 ? t('Zwei Ecken ergeben ein Rechteck. Für eine andere Form zeig alle Ecken der Reihe nach.', 'Two corners make a rectangle. For another shape show all corners one after the other.') : t('Die Form folgt den Ecken der Reihe nach.', 'The shape follows the corners one after the other.')}</p>
    <div className="jog">
      {arrow([0, -1], 'u', t('Nach oben', 'Up'), <ArrowUp />)}{arrow([-1, 0], 'l', t('Nach links', 'Left'), <ArrowLeft />)}{arrow([1, 0], 'r', t('Nach rechts', 'Right'), <ArrowRight />)}{arrow([0, 1], 'd', t('Nach unten', 'Down'), <ArrowDown />)}
      <div className="chips" role="radiogroup" aria-label={t('Schrittweite', 'Step')}>{steps.map((s, i) => <button type="button" role="radio" key={s} aria-checked={i === stride} className={i === stride ? 'on' : ''} onClick={() => ui.set({ stride: i })}>{unit() === 'in' ? `${s / 25.4} ${t('Zoll', 'in')}` : unit() === 'cm' ? `${String(s / 10).replace('.', t(',', '.'))} cm` : `${String(s).replace('.', t(',', '.'))} mm`}</button>)}</div>
    </div>
    <p className="note" role="status">{moving ? t('Fährt …', 'Moving …') : t(`Steht ${len(at[0])} von links und ${len(at[1])} von oben.`, `At ${len(at[0])} from the left and ${len(at[1])} from the top.`)}</p>
    <button type="button" className="primary" disabled={moving || corners.some((c) => near(c, at))} onClick={() => save([...corners, at])}><Plus />{t(`Ecke ${corners.length + 1} ist hier`, `Corner ${corners.length + 1} is here`)}</button>
    {corners.length > 0 && <div className="chips"><span>{t('Nachsehen:', 'Check:')}</span>{corners.map((c, i) => <button type="button" key={i} className={!moving && near(c, at) ? 'on' : ''} title={t(`Zu Ecke ${i + 1} fahren`, `Go to corner ${i + 1}`)} aria-label={t(`Zu Ecke ${i + 1} fahren`, `Go to corner ${i + 1}`)} onClick={() => goTo(c)}>{i + 1}</button>)}</div>}
    {corners.length > 1 && !pieceFrom(corners) && <p className="note warn">{t('Das Stück ist kleiner als 10 mm.', 'The piece is smaller than 10 mm.')}</p>}
    <div className="links">{corners.length > 0 && <button type="button" className="link" onClick={() => save(corners.slice(0, -1))}>{t('Letzte Ecke löschen', 'Remove the last corner')}</button>}<button type="button" className="link" onClick={home}>{t('Zum Nullpunkt', 'Back to zero')}</button></div>
    <button type="button" onClick={() => ui.set({ placing: null })}>{t('Fertig', 'Done')}</button>
  </div>;
}
