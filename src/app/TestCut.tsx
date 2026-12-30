import { useEffect, useRef, useState } from 'react';
import { Check, CircleHelp, Crosshair, Grid2x2, Rows3, Square } from 'lucide-react';
import type { CutSettings, Pt } from '../core/types';
import type { Material } from '../core/materials';
import type { TestKind } from '../core/plan';
import { region } from '../core/region';
import { objectBox } from '../core/commands';
import { advise, testKey, type Advice, type Outcome } from '../core/advice';
import { act, app, say, t, len } from './api';
import { ui } from './ui';

/** Vinyl is cut down to its backing, paper all the way down to the mat. */
const outcomes = (through: boolean): [Outcome, () => string, () => string][] => [
  ['none', () => t('Gar nicht geschnitten', 'Not cut at all'), () => t('Keine Spur auf dem Material', 'No mark on the material')],
  ['partial', () => t('Nicht ganz durch', 'Not all the way'), () => t('Material hängt noch fest oder reißt', 'Material sticks or tears')],
  ['clean', () => t('Sauber', 'Clean'), () => (through ? t('Löst sich leicht, Matte ist heil', 'Lifts off easily, mat is unharmed') : t('Löst sich leicht, Träger ist heil', 'Peels easily, backing is whole'))],
  ['deep', () => t('Zu tief', 'Too deep'), () => (through ? t('Matte ist deutlich angeschnitten', 'Mat is clearly cut into') : t('Träger ist angeritzt', 'Backing is scored'))],
];
/** Changed values in words, e.g. "Kraft 12, Tempo 5" */
export const words = (c: Partial<CutSettings>) => [c.force && `${t('Kraft', 'Force')} ${c.force}`, c.speed && `${t('Tempo', 'Speed')} ${c.speed}`, c.depth !== undefined && c.depth !== null && `${t('Tiefe', 'Depth')} ${c.depth}`, c.passes && `${c.passes} ${c.passes === 1 ? t('Durchgang', 'pass') : t('Durchgänge', 'passes')}`].filter(Boolean).join(', ');

/** The next figure goes beside the last one, or into a new row at the right edge. */
export function nextSpot([x, y]: Pt): Pt {
  const r = region(app.get().doc!.job), edge = Math.min(5, x - r.x);
  return x + 24 <= r.x + r.w ? [x + 14, y] : y + 24 <= r.y + r.h ? [r.x + Math.max(edge, 3), y + 14] : [x, y];
}

export function TestCut({ busy, cur, over, material, changed, onSave }: { busy: boolean; cur: CutSettings; over: (p: Partial<CutSettings>) => void; material: Material; changed: boolean; onSave: () => void }) {
  const { testCells, job, running, machine, doc } = app.use(), { testAt, placing, tried } = ui.use(), ref = useRef<HTMLElement>(null);
  const [advice, setAdvice] = useState<Advice | null>(null), [picked, setPicked] = useState(false), clean = tried.at(-1)?.outcome === 'clean', through = !!material.needsMat;
  const done = job.phase === 'done' && running !== 'cut' && running !== 'position' && testCells.length > 0, grid = done && testCells.length > 1, cols = Math.max(0, ...testCells.map((c) => c.col)) + 1;
  // The question is the next thing to do, so it comes into view by itself.
  useEffect(() => { if (done) { setAdvice(null); setPicked(false); ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, [done]);

  const cut = (kind: TestKind) => { setAdvice(null); ui.set({ placing: null }); void act('cut', { kind, at: testAt }); };
  const judge = (o: Outcome) => {
    const key = testKey(material.id, cur), force = testCells[0].force, before = tried.filter((x) => x.key === key);
    setAdvice(advise(o, { ...cur, force }, before, machine.tool === 'ratchet'));
    ui.set({ tried: [...tried.filter((x) => x.key !== key || x.force !== force), { key, force, outcome: o }] });
  };
  const moveOn = () => {
    const low = Math.max(...testCells.map((c) => c.y)), last = testCells[0];
    // Below a grid, beside a single figure
    ui.set({ testAt: grid && low + 24 <= region(doc!.job).y + region(doc!.job).h ? [last.x, low + 14] : nextSpot([last.x, last.y]), placing: 'test' });
    void act('dismiss');
  };
  const taken = doc!.objects.some((o) => {
    const l = doc!.layers.find((x) => x.id === o.layerId), b = l?.visible && l.action !== 'print' ? objectBox(o) : null;
    if (!b) return false;
    const x = doc!.job.mirror ? doc!.job.media.w - b.x - b.w : b.x;
    return testAt[0] < x + b.w && testAt[0] + 10 > x && testAt[1] < b.y + b.h && testAt[1] + 10 > b.y;
  });

  return (
    <section ref={ref} className={done ? 'test asking' : 'test'}>
      <header><h3>{t('Testschnitt', 'Test cut')}</h3></header>
      {grid ? <>
        <p className="note">{through ? t('Welches Kästchen löst sich sauber, ohne dass die Matte tief angeschnitten ist? Tippe es an.', 'Which square lifts off cleanly without cutting deep into the mat? Tap it.') : t('Welches Kästchen lässt sich sauber abziehen, ohne dass der Träger angeschnitten ist? Tippe es an.', 'Which square peels cleanly without cutting the backing? Tap it.')}</p>
        <div className="matrix" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>{testCells.map((c) => <button type="button" key={`${c.row}-${c.col}`} aria-pressed={picked && c.force === cur.force && c.speed === cur.speed} className={picked && c.force === cur.force && c.speed === cur.speed ? 'on' : ''} onClick={() => { setPicked(true); over({ force: c.force, speed: c.speed }); }}><svg viewBox="0 0 10 10" aria-hidden><path d="M.5 .5h9v9h-9ZM5 2.5 7.5 7.5H2.5Z" /></svg>{t('Kraft', 'Force')} {c.force}<small>{t('Tempo', 'Speed')} {c.speed}{!picked && c.force === cur.force && c.speed === cur.speed && t(', bisher', ', current')}</small></button>)}</div>
        <div className="acts"><button type="button" onClick={moveOn}>{t('Weiter testen', 'Test again')}</button><button type="button" disabled={!changed} onClick={() => { void act('dismiss'); onSave(); }}>{t('Werte merken', 'Keep settings')}</button></div>
      </> : done && !advice ? <>
        <p className="note">{through ? t('Heb das Kästchen heraus. Wie sieht der Schnitt aus?', 'Lift the square out. What does the cut look like?') : t('Zieh das Material um das Kästchen ab. Wie sieht der Schnitt aus?', 'Peel the material around the square. What does the cut look like?')}</p>
        <div className="outcomes">{outcomes(through).map(([o, name, hint]) => <button type="button" key={o} onClick={() => judge(o)}><b>{name()}</b><small>{hint()}</small></button>)}</div>
      </> : done && advice ? <>
        <p className="advice" role="status">{say(advice.text)}</p>
        <div className="acts one">
          {advice.change ? <button type="button" className="primary" onClick={() => { over(advice.change!); moveOn(); }}><Check />{t(`${words(advice.change)} übernehmen`, `Use ${words(advice.change)}`)}</button>
            : <button type="button" className="primary" onClick={() => { void act('dismiss'); if (clean && changed) onSave(); }}><Check />{clean && changed ? t('Werte merken', 'Keep settings') : t('Verstanden', 'Got it')}</button>}
          <button type="button" className="link" onClick={() => setAdvice(null)}>{t('Anders beurteilen', 'Judge again')}</button>
        </div>
      </> : <>
        <p className="note">{t('Schneidet ein kleines Kästchen, um Kraft und Tempo zu prüfen, bevor es ernst wird. Mach das bei jedem neuen Material. Ein Vergleich schneidet mehrere Kästchen mit verschiedenen Werten.', 'Cuts a small square to check force and speed before the real job. Do this with every new material. A comparison cuts several squares with different settings.')}</p>
        {taken && <p className="note warn">{t('An dieser Stelle liegt dein Motiv. Wähle für den Test eine freie Stelle.', 'Your design is in this spot. Choose a free one for the test.')}</p>}
        {machine.tool === 'empty' && <p className="note warn">{t('Der Plotter meldet, dass kein Messer eingesetzt ist. Sitzt es richtig?', 'The cutter reports that no blade is inserted. Is it seated?')}</p>}
        <div className="acts">
          <button type="button" disabled={busy} onClick={() => cut('test')}><Square />{t('Ein Kästchen', 'Single square')}</button>
          <button type="button" aria-pressed={placing === 'test'} className={placing === 'test' ? 'on' : ''} onClick={() => ui.set({ placing: placing === 'test' ? null : 'test' })}><Crosshair />{t('Stelle wählen', 'Choose spot')}</button>
          <button type="button" disabled={busy} onClick={() => cut('matrix')}><Grid2x2 />{t('Grob vergleichen', 'Compare widely')}</button>
          <button type="button" disabled={busy} onClick={() => cut('fine')}><Rows3 />{t('Fein vergleichen', 'Compare finely')}</button>
        </div>
        {placing === 'test' && <p className="note"><CircleHelp size={14} /> {t(`Klicke auf die Matte oder zieh das Kästchen. Jetzt liegt es ${len(testAt[0])} von links und ${len(testAt[1])} von oben. Der gestrichelte Bereich ist der Platz für einen Vergleich.`, `Click the mat or drag the square. It is now ${len(testAt[0])} from the left and ${len(testAt[1])} from the top. The dashed area is the space a comparison needs.`)}</p>}
      </>}
    </section>
  );
}
