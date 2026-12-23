import { useState } from 'react';
import { Check, Plus, Printer as PrinterIcon } from 'lucide-react';
import { measuredOn, regSize, type Printer } from '../core/plan';
import { act, app, t, toast } from './api';
import { ui } from './ui';
import { Num } from './controls';
import { words } from './Position';

const n = (v: number) => (Math.round(v * 10) / 10).toString().replace('.', t(',', '.'));
export const percent = (p: Printer) => `${n(((p.x + p.y) / 2) * 100)} %`;
export const size = (s: { w: number; h: number }) => { const [a, b] = [Math.min(s.w, s.h), Math.max(s.w, s.h)]; return Math.abs(a - 210) < 1 && Math.abs(b - 297) < 1 ? 'A4' : Math.abs(a - 297) < 1 && Math.abs(b - 420) < 1 ? 'A3' : `${n(s.w)} × ${n(s.h)} mm`; };
const A4 = { w: 210, h: 297 };

/** Everything that is set up once and then holds for every project. */
export function Calibrate({ close }: { close: () => void }) {
  return <><PrinterScale /><Marks /><Cross close={close} /></>;
}

/** Many printers shrink a page without saying so. Measured once, the cut follows every print. */
function PrinterScale() {
  const { config, doc } = app.use(), job = doc!.job, p = config!.printer;
  // Measure the paper in use; without a print job, or with a sheet no printer takes, that is A4.
  const sheet = job.regmarks && Math.min(job.media.w, job.media.h) <= 297 && Math.max(job.media.w, job.media.h) <= 420 ? job.media : A4, want = regSize({ ...job, media: sheet });
  const known = p && measuredOn(sheet, p) ? p : null, turned = !!known && (sheet.w <= sheet.h) !== (known.sheet.w <= known.sheet.h);
  const [got, setGot] = useState<{ w: number; h: number } | null>(null), round = (v: number) => Math.round(v * 10) / 10;
  const m = got ?? { w: round(want.w * (known ? (turned ? known.y : known.x) : 1)), h: round(want.h * (known ? (turned ? known.x : known.y) : 1)) };
  const next = { x: m.w / want.w, y: m.h / want.h, sheet }, exact = Math.abs(next.x - 1) < 0.0005 && Math.abs(next.y - 1) < 0.0005;
  const save = async (v: Printer | null) => { await act('config', { printer: v }); setGot(null); toast(v ? t(`Gespeichert: ${percent(v)}`, `Saved: ${percent(v)}`) : t('Gespeichert: Originalgröße', 'Saved: true size')); };
  return <>
    <h3>{t('Drucker', 'Printer')}</h3>
    <p className="note">{t('Viele Drucker verkleinern das Blatt ein wenig. Einmal gemessen, passt PlotStudio jeden Schnitt mit Passermarken daran an.', 'Many printers shrink the page a little. Measure it once and PlotStudio matches every cut with registration marks.')}</p>
    <div className="acts one"><button type="button" onClick={() => open(`/print?test=${sheet.w}x${sheet.h}`)}><PrinterIcon />{t(`Messblatt drucken (${size(sheet)})`, `Print the test sheet (${size(sheet)})`)}</button></div>
    <p className="note">{t(`Miss die Pfeile A und B auf dem Papier. In Originalgröße wären es ${n(want.h)} und ${n(want.w)} mm.`, `Measure the arrows A and B on the paper. At true size they are ${n(want.h)} and ${n(want.w)} mm.`)}</p>
    <div className="row2"><Num label={t('A, nach unten', 'A, downwards')} value={m.h} min={20} max={700} step={0.5} onChange={(h) => setGot({ ...m, h })} /><Num label={t('B, nach rechts', 'B, across')} value={m.w} min={20} max={700} step={0.5} onChange={(w) => setGot({ ...m, w })} /></div>
    {got ? <div className="acts one"><button type="button" className="primary" onClick={() => void save(exact ? null : next)}><Check />{t(`${percent(next)} übernehmen`, `Use ${percent(next)}`)}</button></div>
      : p && <p className="note" role="status">{t(`Kalibriert auf ${size(p.sheet)}: ${percent(p)}.`, `Calibrated on ${size(p.sheet)}: ${percent(p)}.`)} <button type="button" className="link" onClick={() => void save(null)}>{t('Zurücksetzen', 'Reset')}</button></p>}
  </>;
}

/** Mats and machines differ, so the start of the mark search can be moved by hand. */
function Marks() {
  const s = app.use().config!.search, set = (p: Partial<typeof s>) => void act('config', { search: { ...s, ...p } });
  return <details open={!!(s.x || s.y)}><summary>{t('Passermarken werden nicht gefunden?', 'Registration marks not found?')}</summary>
    <p className="note">{t('Beobachte den Lichtpunkt am Anfang der Suche. Er soll knapp links über dem schwarzen Quadrat starten, auf dem Papier. Liegt er zu weit links, erhöhe „Nach rechts“.', 'Watch the light spot when the search begins. It should start just above and left of the black square, on the paper. If it is too far left, raise “To the right”.')}</p>
    <div className="row2"><Num label={t('Nach rechts', 'To the right')} value={s.x} min={-20} max={20} onChange={(x) => set({ x })} /><Num label={t('Nach unten', 'Down')} value={s.y} min={-20} max={20} onChange={(y) => set({ y })} /></div>
  </details>;
}

/** Cut a cross; measuring it follows in the cut panel once the machine is done. */
function Cross({ close }: { close: () => void }) {
  const { config, job } = app.use(), { testAt } = ui.use(), old = config!.offset, busy = !['idle', 'done', 'cancelled', 'error'].includes(job.phase);
  return <>
    <h3>{t('Position auf der Matte', 'Position on the mat')}</h3>
    <p className="note">{old.x || old.y ? t(`Korrektur aktiv: ${words(old.x, old.y)}.`, `Correction active: ${words(old.x, old.y)}.`) : t('Schneide ein Kreuz und miss nach, ob es da liegt, wo PlotStudio es anzeigt.', 'Cut a cross and measure whether it is where PlotStudio shows it.')} {(old.x !== 0 || old.y !== 0) && <button type="button" className="link" onClick={() => void act('config', { offset: { x: 0, y: 0 } })}>{t('Korrektur entfernen', 'Remove correction')}</button>}</p>
    <div className="acts one"><button type="button" disabled={busy} onClick={() => { close(); ui.set({ mode: 'cut', placing: null }); void act('cut', { kind: 'position', at: testAt }); }}><Plus />{t('Messkreuz schneiden', 'Cut measuring cross')}</button></div>
  </>;
}
