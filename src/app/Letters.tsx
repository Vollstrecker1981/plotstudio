import { Check, RotateCcw } from 'lucide-react';
import { charsOf, partsOf, type TextObject } from '../core/letters';
import { FILMS, nearestFilm } from '../core/films';
import { act, app, dispatch, say, t } from './api';
import { Num, Swatches } from './controls';
import { ui } from './ui';
import type { Contour, Letter } from '../core/types';

export interface Outline { i: number; contours: Contour[] }
export const outlinesOf = (o: TextObject) => act<Outline[]>('text.letters', { id: o.id });
/** Starts the work on single letters of a text. */
export const editLetters = (o: TextObject, letters: number[] = []) => ui.set({ sel: partsOf(app.get().doc!.objects, o).map((x) => x.id), tool: 'letters', letters });
export const setLetters = (o: TextObject, at: number[], change: (l: Letter) => Letter | null) => dispatch({ type: 'letters', id: o.id, set: Object.fromEntries(at.map((i) => [i, change(o.text.letters?.[i] ?? {})])) });

export function LetterEditor({ o }: { o: TextObject }) {
  const doc = app.use().doc!, signs = charsOf(o.text.text), at = ui.use().letters.filter((i) => signs[i]?.trim()), n = at.length, all = o.text.letters ?? {};
  const parts = partsOf(doc.objects, o), layers = new Map(doc.layers.map((l) => [l.id, l]));
  const layerOf = (i: number) => layers.get((parts.find((p) => p.text.only?.includes(i)) ?? parts[0]).layerId)!;
  const same = <T,>(f: (i: number) => T): T | undefined => { const s = new Set(at.map(f)); return s.size === 1 ? [...s][0] : undefined; };
  const set = (patch: Letter) => void setLetters(o, at, (l) => ({ ...l, ...patch }));
  const colour = (hex: string) => void dispatch({ type: 'letters', id: o.id, at, to: { color: hex, name: say(nearestFilm(hex)) } });
  return (
    <section className="stone-set">
      <header><h3>{t('Buchstaben einzeln', 'Single letters')}</h3></header>
      <div className="letter-row" role="group" aria-label={t('Buchstaben', 'Letters')}>
        {signs.map((c, i) => (c === '\n' ? <br key={i} /> : !c.trim() ? <i key={i} /> : <button type="button" key={i} aria-pressed={at.includes(i)} className={at.includes(i) ? 'on' : ''} onClick={(e) => ui.set({ letters: e.shiftKey ? (at.includes(i) ? at.filter((x) => x !== i) : [...at, i]) : [i] })}>{c}{all[i] && <b aria-hidden />}</button>))}
      </div>
      <p className="note">{n ? t('Auf der Fläche ziehst du die Auswahl an ihren Platz. Mit Umschalt wählst du mehrere aus.', 'Drag the selection into place on the canvas. Hold Shift to pick several.') : t('Klick auf einen Buchstaben, hier oder auf der Fläche.', 'Click a letter, here or on the canvas.')}</p>
      {n > 0 && <>
        <div className="row2">
          <Num label={t('Größe', 'Size')} unit="%" digits={0} step={5} min={10} max={1000} value={Math.round((same((i) => all[i]?.scale ?? 1) ?? 1) * 100)} onChange={(v) => set({ scale: v / 100 })} />
          <Num label={t('Drehung', 'Rotation')} unit="°" step={5} min={-360} max={360} value={same((i) => all[i]?.angle ?? 0) ?? 0} onChange={(angle) => set({ angle })} />
        </div>
        <div className="field stack"><span>{t('Folienfarbe', 'Film colour')}</span><Swatches list={FILMS} free label={t('Folienfarbe', 'Film colour')} value={same((i) => layerOf(i).color) ?? ''} onPick={colour} /></div>
        <p className="note">{t('Jede Farbe liegt auf einer eigenen Ebene und wird aus ihrer eigenen Folie geschnitten.', 'Each colour lies on a layer of its own and is cut from its own film.')}</p>
      </>}
      <div className="row2">
        <button type="button" disabled={!at.some((i) => all[i])} onClick={() => void setLetters(o, at, () => null)}><RotateCcw />{t('Zurücksetzen', 'Reset')}</button>
        <button type="button" className="primary" onClick={() => ui.set({ tool: 'select', letters: [] })}><Check />{t('Fertig', 'Done')}</button>
      </div>
    </section>
  );
}
