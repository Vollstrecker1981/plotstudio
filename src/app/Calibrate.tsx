import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Printer as PrinterIcon } from 'lucide-react';
import { DUPLEX } from '../core/cards';
import { measuredOn, regSize, type Printer } from '../core/plan';
import { act, app, t, toast } from './api';
import { ui } from './ui';
import { Card, Num } from './controls';
import { words } from './Position';

const n = (v: number) => (Math.round(v * 10) / 10).toString().replace('.', t(',', '.'));
export const percent = (p: Printer) => `${n(((p.x + p.y) / 2) * 100)} %`;
export const size = (s: { w: number; h: number }) => { const [a, b] = [Math.min(s.w, s.h), Math.max(s.w, s.h)]; return Math.abs(a - 210) < 1 && Math.abs(b - 297) < 1 ? 'A4' : Math.abs(a - 297) < 1 && Math.abs(b - 420) < 1 ? 'A3' : `${n(s.w)} × ${n(s.h)} mm`; };
const A4 = { w: 210, h: 297 };

/** Everything that is set up once and then holds for every project. */
export function Calibrate({ close }: { close: () => void }) {
  return <><Card title={t('Position auf der Matte', 'Position on the mat')}><Cross close={close} /></Card><Card title={t('Drucken und schneiden', 'Print and cut')}><PrinterScale /><Marks /><BackSide /></Card></>;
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

/** The feed of a printer rarely puts both sides exactly on top of each other. The place of a cross behind a grid tells how far it is off. */
function BackSide() {
  const { config } = app.use(), old = config!.duplex, [at, setAt] = useState<{ x: number; y: number } | null>(null), R = DUPLEX, half = (v: number) => Math.round(v * 2) / 2;
  // Whoever comes from the hint at the print button lands right here.
  const [asked] = useState(() => ui.get().dialog === 'backside'), box = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (asked) box.current?.scrollIntoView({ block: 'start' }); }, [asked]);
  // The sheet for measuring already has the correction in it, so a new measurement comes on top.
  const save = async (v: { x: number; y: number } | null) => { await act('config', { duplex: v }); setAt(null); toast(v ? t('Gespeichert. Druck das Blatt noch einmal, das Kreuz sollte jetzt in der Mitte liegen.', 'Saved. Print the sheet once more, the cross should now be in the middle.') : t('Korrektur entfernt', 'Correction removed')); };
  const p = at ?? { x: 0, y: 0 }, set = (q: Partial<typeof p>) => setAt({ ...p, ...q });
  return <details ref={box} className="back-side" open={!!old || asked}><summary>{t('Vorder- und Rückseite passen nicht aufeinander?', 'Front and back do not match?')}</summary>
    <p className="note">{t('Druck das Messblatt auf dünnem Papier, beidseitig und an der langen Kante gewendet. Halte es gegen das Licht, Seite 1 zu dir, und tippe hier an, wo das Kreuz der Rückseite im Gitter liegt.', 'Print the test sheet on thin paper, on both sides and turned at the long edge. Hold it against the light with page 1 towards you, and tap here where the cross of the back lies in the grid.')}</p>
    <div className="acts one"><button type="button" onClick={() => open('/print?test=210x297&back')}><PrinterIcon />{t('Messblatt für beide Seiten drucken', 'Print the two-sided test sheet')}</button></div>
    <div className="duplex">
      <svg viewBox={`${-R - 0.6} ${-R - 0.6} ${2 * R + 1.2} ${2 * R + 1.2}`} role="img" aria-label={t('Gitter vom Messblatt', 'Grid of the test sheet')} onClick={(e) => { const m = e.currentTarget.getScreenCTM()!.inverse(), q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m), c = (v: number) => Math.max(-R, Math.min(R, half(v))); setAt({ x: c(q.x), y: c(q.y) }); }}>
        <rect x={-R} y={-R} width={2 * R} height={2 * R} />{Array.from({ length: 2 * R + 1 }, (_, i) => i - R).map((i) => <path key={i} d={`M${i} ${-R}V${R}M${-R} ${i}H${R}`} className={i % 5 ? '' : i ? 'five' : 'zero'} />)}
        <path className="cross" d={`M${p.x} ${-R}V${R}M${-R} ${p.y}H${R}`} />
      </svg>
      <div className="duplex-side"><Num label={t('Nach rechts', 'To the right')} value={p.x} min={-R} max={R} step={0.5} onChange={(x) => set({ x })} /><Num label={t('Nach unten', 'Down')} value={p.y} min={-R} max={R} step={0.5} onChange={(y) => set({ y })} />
        <button type="button" className="primary" disabled={!at || (!at.x && !at.y)} onClick={() => void save({ x: half((old?.x ?? 0) + p.x), y: half((old?.y ?? 0) + p.y) })}><Check />{t('Übernehmen', 'Use it')}</button></div>
    </div>
    {old && <p className="note" role="status">{t(`Korrektur aktiv: ${words(old.x, old.y)}.`, `Correction active: ${words(old.x, old.y)}.`)} <button type="button" className="link" onClick={() => void save(null)}>{t('Korrektur entfernen', 'Remove correction')}</button></p>}
  </details>;
}

/** Cut a cross; measuring it follows in the cut panel once the machine is done. */
function Cross({ close }: { close: () => void }) {
  const { config, job } = app.use(), { testAt } = ui.use(), old = config!.offset, busy = !['idle', 'done', 'cancelled', 'error'].includes(job.phase);
  return <>
    <p className="note">{old.x || old.y ? t(`Korrektur aktiv: ${words(old.x, old.y)}.`, `Correction active: ${words(old.x, old.y)}.`) : t('Schneide ein Kreuz und miss nach, ob es da liegt, wo PlotStudio es anzeigt.', 'Cut a cross and measure whether it is where PlotStudio shows it.')} {(old.x !== 0 || old.y !== 0) && <button type="button" className="link" onClick={() => void act('config', { offset: { x: 0, y: 0 } })}>{t('Korrektur entfernen', 'Remove correction')}</button>}</p>
    <div className="acts one"><button type="button" disabled={busy} onClick={() => { close(); ui.set({ mode: 'cut', placing: null }); void act('cut', { kind: 'position', at: testAt }); }}><Plus />{t('Messkreuz schneiden', 'Cut measuring cross')}</button></div>
  </>;
}
