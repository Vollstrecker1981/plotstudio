import { useEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { act, app, t, toast } from './api';
import { ui } from './ui';
import { Num } from './controls';
import { nextSpot } from './TestCut';

const LIMIT = 20;
const mm = (v: number) => Math.abs(v).toFixed(1).replace('.', t(',', '.'));
const words = (x: number, y: number) => [x && `${mm(x)} mm ${x < 0 ? t('nach links', 'to the left') : t('nach rechts', 'to the right')}`, y && `${mm(y)} mm ${y < 0 ? t('nach oben', 'up') : t('nach unten', 'down')}`].filter(Boolean).join(', ');

/** Cut a cross, measure where it really is, and let Klinge make up for the difference. */
export function Position({ busy }: { busy: boolean }) {
  const { config, job, running, testCells } = app.use(), { testAt } = ui.use(), ref = useRef<HTMLElement>(null), [got, setGot] = useState<{ x: number; y: number } | null>(null);
  const old = config?.offset ?? { x: 0, y: 0 }, done = job.phase === 'done' && running === 'position' && testCells.length > 0;
  const want = done ? { x: testCells[0].x + 5, y: testCells[0].y + 5 } : { x: 0, y: 0 }, m = got ?? want;
  const dx = Math.round((want.x - m.x) * 10) / 10, dy = Math.round((want.y - m.y) * 10) / 10, next = { x: Math.round((old.x + dx) * 10) / 10, y: Math.round((old.y + dy) * 10) / 10 }, far = Math.abs(next.x) > LIMIT || Math.abs(next.y) > LIMIT;
  useEffect(() => { if (done) { setGot(null); ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, [done]);
  const save = async () => {
    if (dx || dy) { await act('config', { offset: next }); toast(t('Korrektur gespeichert. Schneide zur Kontrolle noch ein Kreuz.', 'Correction saved. Cut another cross to check it.')); }
    const c = testCells[0];
    ui.set({ testAt: nextSpot([c.x, c.y]) });
    void act('dismiss');
  };
  return (
    <section ref={ref} className={done ? 'test asking' : 'test'}>
      <header><h3>{t('Position prüfen', 'Check the position')}</h3>{(old.x !== 0 || old.y !== 0) && !done && <button type="button" className="link" onClick={() => void act('config', { offset: { x: 0, y: 0 } })}>{t('Korrektur entfernen', 'Remove correction')}</button>}</header>
      {done ? <>
        <p className="note">{t(`Miss von den Nulllinien der Matte bis zur Mitte des Kreuzes. Richtig wären ${mm(want.x)} mm von links und ${mm(want.y)} mm von oben.`, `Measure from the zero lines of the mat to the centre of the cross. Correct would be ${mm(want.x)} mm from the left and ${mm(want.y)} mm from the top.`)}</p>
        <div className="row2"><Num label={t('Gemessen von links', 'Measured from left')} value={m.x} min={0} max={700} step={0.5} onChange={(x) => setGot({ ...m, x })} /><Num label={t('Gemessen von oben', 'Measured from top')} value={m.y} min={0} max={700} step={0.5} onChange={(y) => setGot({ ...m, y })} /></div>
        {far ? <p className="note warn">{t('Das sind mehr als 2 cm. Liegt die Matte richtig unter den Rollen, und hast du von den Nulllinien gemessen?', 'That is more than 2 cm. Is the mat loaded correctly, and did you measure from the zero lines?')}</p> : (dx !== 0 || dy !== 0) && <p className="note" role="status">{t(`Klinge schneidet künftig ${words(dx, dy)}.`, `From now on Klinge cuts ${words(dx, dy)}.`)}</p>}
        <div className="acts one"><button type="button" className="primary" disabled={far} onClick={() => void save()}><Check />{dx || dy ? t('Korrektur übernehmen', 'Use correction') : t('Position stimmt', 'Position is right')}</button></div>
      </> : <>
        <p className="note">{old.x || old.y ? t(`Korrektur aktiv: ${words(old.x, old.y)}. Sie gilt für alle Schnitte ohne Passermarken.`, `Correction active: ${words(old.x, old.y)}. It applies to all cuts without registration marks.`) : t('Schneide ein Kreuz und miss nach, ob es da liegt, wo Klinge es anzeigt.', 'Cut a cross and measure whether it is where Klinge shows it.')}</p>
        <div className="acts one"><button type="button" disabled={busy} onClick={() => { ui.set({ placing: null }); void act('cut', { kind: 'position', at: testAt }); }}><Plus />{t('Messkreuz schneiden', 'Cut measuring cross')}</button></div>
      </>}
    </section>
  );
}
