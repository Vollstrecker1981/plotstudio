import { useMemo } from 'react';
import { Gem, Target } from 'lucide-react';
import type { DesignObject, Doc } from '../core/types';
import { boxOfContours, contoursToPath } from '../core/geometry';
import { shapeContours } from '../core/shapes';
import { circle, cleanStones, countStones, findStone, layStones, MAX_STONES, stonePoints, STONES, type Stones } from '../core/stones';
import { act, app, dispatch, lang, len, t, toast } from './api';
import { select, ui } from './ui';
import { Num, Toggle } from './controls';

const amount = (n: number) => n.toLocaleString(lang());
/** Starts a project with a word in stones and puts the cursor into it. */
export async function newStones() {
  const r = await act<{ tab: string; text: string }>('stones.new');
  if (!r) return;
  ui.set({ home: false });
  // Showing another project clears the selection, so this waits until it is there.
  for (let i = 0; i < 250 && (app.get().tab !== r.tab || !app.get().doc?.objects.some((o) => o.id === r.text)); i++) await new Promise((ok) => setTimeout(ok, 20));
  setTimeout(() => { select([r.text]); ui.set((s) => ({ focusText: s.focusText + 1 })); }, 50);
}

/** Rhinestones on what is selected. The outline stays editable, so there is nothing to take apart or to start over. */
export function StoneSection({ objs }: { objs: DesignObject[] }) {
  const { doc, config } = app.use(), prints = new Set(doc!.layers.filter((l) => l.action === 'print').map((l) => l.id));
  const l = objs.filter((o) => o.type !== 'image' && o.contours.length && !prints.has(o.layerId)), set = l.filter((o) => o.stones), count = useMemo(() => set.reduce((n, o) => n + stonePoints(o).length, 0), [objs]);
  if (!l.length) return null;
  const ids = l.map((o) => o.id), holes = config?.stoneHoles, s = set[0]?.stones && cleanStones(set[0].stones), put = (stones: Partial<Stones> | null) => void dispatch({ type: 'stones', ids, stones });
  const kinds: [Stones['layout'], string, string][] = [
    ['center', t('Eine Reihe', 'Single row'), t('In der Mitte der Striche, gut für Schrift', 'Along the middle of the strokes, good for lettering')], ['rings', t('Gefüllt', 'Filled'), t('Reihen, die dem Umriss folgen', 'Rows that follow the outline')],
    ['rows', t('In Reihen', 'In rows'), t('Gerade, versetzte Reihen', 'Straight, staggered rows')], ['edge', t('Nur am Rand', 'Outline only'), t('Eine Reihe auf dem Umriss', 'One row on the outline')],
  ];
  // One hole fits all stones of a size, so it changes in the whole project and is kept for the next one.
  const setHole = (hole: number) => { const { size } = s!; void dispatch({ type: 'stones', ids: doc!.objects.filter((o) => o.stones?.size === size).map((o) => o.id), stones: { hole } }); void act('config', { stoneHoles: { ...holes, [size]: hole } }); };
  const test = async () => { if (await act('stones.test', { size: s!.size, hole: s!.hole })) ui.set({ home: false }); };
  return (
    <section className="stone-set">
      <Toggle label={t('Strasssteine', 'Rhinestones')} hint={s ? undefined : t('Setzt Steine auf die Form und schneidet dafür eine Schablone', 'Sets stones on the shape and cuts a template for them')} checked={!!s} onChange={(on) => put(on ? cleanStones(l.every((o) => o.type === 'text') ? { layout: 'center' } : l.some((o) => o.type !== 'text' && !o.contours.some((c) => c.closed)) ? { layout: 'edge' } : {}, holes) : null)} />
      {s && <>
        <p className="stone-count" role="status"><Gem /><b>{count === 1 ? t('1 Stein', '1 stone') : t(`${amount(count)} Steine`, `${amount(count)} stones`)}</b><span>{findStone(s.size).name}, {len(findStone(s.size).d)}</span></p>
        {count >= MAX_STONES && <p className="note warn">{t('Mehr Steine setzt PlotStudio nicht. Nimm größere Steine oder eine kleinere Form.', 'PlotStudio does not set more stones than this. Use larger stones or a smaller shape.')}</p>}
        <div className="chips" role="group" aria-label={t('Größe der Steine', 'Stone size')}>{STONES.map((x) => <button type="button" key={x.id} title={len(x.d)} aria-pressed={s.size === x.id} className={s.size === x.id ? 'on' : ''} onClick={() => put({ size: x.id, hole: cleanStones({ size: x.id }, holes).hole })}>{x.name}</button>)}</div>
        {set.some((o) => o.contours.some((c) => c.closed)) && <div className="chips" role="group" aria-label={t('Anordnung der Steine', 'Stone layout')}>{kinds.map(([k, name, hint]) => <button type="button" key={k} title={hint} aria-pressed={s.layout === k} className={s.layout === k ? 'on' : ''} onClick={() => put({ layout: k })}>{name}</button>)}</div>}
        <div className="row2">
          <Num label={t('Abstand', 'Distance')} value={s.gap} step={0.1} min={0.2} max={50} onChange={(gap) => put({ gap })} />
          <Num label={t('Lochgröße', 'Hole size')} value={s.hole} step={0.1} min={1} max={15} onChange={setHole} />
        </div>
        <button type="button" onClick={() => void test()}><Target />{t('Lochgröße testen', 'Test the hole size')}</button>
      </>}
    </section>
  );
}

/** On the sheet for trying holes: the answer goes straight back to the design. */
export function StoneTest() {
  const { doc, config } = app.use(), q = doc!.job.stoneTest;
  if (!q) return null;
  const pick = async (hole: number) => { const r = await act<{ back: boolean }>('stones.hole', { size: q.size, hole }); if (r) toast(t(`${findStone(q.size).name} bekommt ab jetzt Löcher mit ${len(hole)}.`, `${findStone(q.size).name} now gets holes of ${len(hole)}.`)); };
  return (
    <section className="stone-set">
      <header><h3>{t('Welches Loch passt?', 'Which hole fits?')}</h3></header>
      <p className="note">{t(`Schneide den Bogen und leg in jede Spalte Steine der Größe ${findStone(q.size).name}. Gut ist das Loch, in das der Stein leicht fällt, ohne darin zu kippen.`, `Cut the sheet and put stones of size ${findStone(q.size).name} into each column. The right hole is the one that the stone drops into easily without tilting.`)}</p>
      <div className="chips" role="group" aria-label={t('Lochgröße', 'Hole size')}>{q.holes.map((h) => <button type="button" key={h} aria-pressed={config?.stoneHoles[q.size] === h} className={config?.stoneHoles[q.size] === h ? 'on' : ''} onClick={() => void pick(h)}>{len(h)}</button>)}</div>
    </section>
  );
}

/** What to buy or count out, for the whole project */
export function StoneList({ doc }: { doc: Doc }) {
  const list = useMemo(() => countStones(doc), [doc]);
  if (!list.length) return null;
  return (
    <section>
      <header><h3>{t('Strasssteine', 'Rhinestones')}</h3></header>
      <ul className="stone-list">{list.map((c) => { const l = doc.layers.find((x) => x.id === c.layerId)!; return <li key={c.size + c.layerId}><i style={{ background: l.color }} /><span>{findStone(c.size).name}<small>{l.name}</small></span><b>{amount(c.count)}</b></li>; })}</ul>
    </section>
  );
}

/** A heart in stones for the start page */
export function StoneSample() {
  const { d, b } = useMemo(() => { const c = shapeContours({ kind: 'heart', w: 62, h: 56 }), s = cleanStones({ size: 'ss16', layout: 'rings' }); return { d: contoursToPath(layStones(c, s).map((p) => circle(p, 2))), b: boxOfContours(c)! }; }, []);
  return <svg viewBox={`${b.x - 3} ${b.y - 3} ${b.w + 6} ${b.h + 6}`} className="stone-sample" aria-hidden="true"><path d={d} /></svg>;
}
