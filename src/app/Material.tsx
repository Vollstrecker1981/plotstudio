import { useMemo } from 'react';
import { Camera, Check, Crop, LocateFixed, RotateCcw } from 'lucide-react';
import { boxOfPts } from '../core/geometry';
import { matSize } from '../core/machines';
import type { Box, Layer, Scrap as Piece } from '../core/types';
import { act, app, dispatch, len, t } from './api';
import { overlaps, OVERLAP } from '../core/knockout';
import { findMaterial } from '../core/materials';
import { isPen, workOf } from '../core/plan';
import { cuttableIds, ui } from './ui';
import { Num, Toggle } from './controls';
import { Locate } from './Locate';
import { ACTIONS } from './DesignPanel';

/** Sets the leftover piece and moves the next test cut onto it. */
export async function setScrap(scrap: Piece | null) {
  const { job } = app.get().doc!, m = matSize(job.mat);
  // The place of a scrap refers to the whole mat, not to a smaller sheet that was loaded before.
  await dispatch({ type: 'job', patch: { scrap, ...(scrap && !job.scrap && job.mat !== 'none' ? { media: { w: m.w, h: m.h } } : {}) } });
  const now = app.get().doc!.job.scrap;
  ui.set({ testAt: now ? [now.x + 3, now.y + 3] : [5, 5] });
}

export function Scrap() {
  const { job } = app.use().doc!, { placing, photo, scrapping } = ui.use(), s = job.scrap, v = s ?? { x: 0, y: 0, w: 100, h: 100 };
  const num = (label: string, k: keyof Box, min: number) => <Num label={label} value={v[k]} min={min} max={k === 'x' || k === 'w' ? job.media.w : job.media.h} onChange={(n) => { ui.set({ placing: null }); void setScrap({ ...v, shape: undefined, [k]: n }); }} />;
  return <>
    <Toggle label={t('Reststück verwenden', 'Use a leftover piece')} hint={t('Zeig PlotStudio, wo das Stück auf der Matte liegt', 'Show PlotStudio where the piece lies on the mat')} checked={!!s || scrapping}
      onChange={(on) => { if (!on && s) void setScrap(null); ui.set({ scrapping: on, placing: on ? 'scrap' : null, corners: [], ...(!on && { photo: null }) }); }} />
    {(s || scrapping) && <div className="scrap">
      {photo && <>
        <p className="note">{photo.pieces.length ? t('Erkannte Stücke, wähle eines:', 'Pieces found, choose one:') : t('Kein Stück sicher erkannt. Zieh es auf dem Foto selbst auf.', 'No piece found for sure. Draw it on the photo yourself.')}</p>
        <div className="chips">{photo.pieces.map((p, i) => { const b = (p.shape && boxOfPts(p.shape)) || p; return <button type="button" key={i} className={p.x === s?.x && p.y === s.y && p.w === s.w && p.h === s.h ? 'on' : ''} onClick={() => { ui.set({ placing: null }); void setScrap(p); }}>{i + 1}: {len(b.w, b.h)}</button>; })}</div>
      </>}
      <div className="row2">
        {job.mat !== 'none' && <button type="button" onClick={() => ui.set({ dialog: 'phone' })}><Camera />{photo ? t('Neues Foto', 'New photo') : t('Per Foto', 'By photo')}</button>}
        <button type="button" className={placing === 'scrap' ? 'on' : ''} aria-pressed={placing === 'scrap'} onClick={() => ui.set({ placing: placing === 'scrap' ? null : 'scrap' })}><Crop />{t('Aufziehen', 'Draw it')}</button>
        {job.mat !== 'none' && <button type="button" className={placing === 'locate' ? 'on' : ''} aria-pressed={placing === 'locate'} onClick={() => ui.set({ placing: placing === 'locate' ? null : 'locate', corners: [], photo: null })}><LocateFixed />{t('Mit dem Plotter', 'With the cutter')}</button>}
      </div>
      {placing === 'locate' && <Locate />}
      {placing === 'scrap' ? <p className="note">{t('Zieh auf der Matte ein Rechteck auf, wo das Stück liegt.', 'Draw a rectangle on the mat where the piece lies.')}</p>
        : placing !== 'locate' && s?.shape && <p className="note">{t('PlotStudio nutzt die ganze Form des Stücks und dreht das Motiv, wenn es sonst nicht passt.', 'PlotStudio uses the whole shape of the piece and turns the design if it does not fit otherwise.')}</p>}
      {photo && <button type="button" className="link" onClick={() => ui.set({ photo: null })}>{t('Foto ausblenden', 'Hide the photo')}</button>}
      {!s?.shape && placing !== 'locate' && <details><summary>{t('Maße eintippen', 'Type the size')}</summary>
        <div className="row2">{num(t('Von links', 'From left'), 'x', 0)}{num(t('Von oben', 'From top'), 'y', 0)}</div>
        <div className="row2">{num(t('Breite', 'Width'), 'w', 10)}{num(t('Länge', 'Length'), 'h', 10)}</div></details>}
    </div>}
  </>;
}

/** One colour after the other: which one is next, which ones are done. */
export function Colours({ runs, current, busy }: { runs: Layer[]; current: Layer | null; busy: boolean }) {
  const { doc, cutLayers } = app.use(), { job } = doc!, all = doc!.layers.filter((l) => l.action !== 'print' && doc!.objects.some((o) => o.layerId === l.id));
  const setJob = (patch: Partial<typeof job>) => void dispatch({ type: 'job', patch });
  const overlapping = useMemo(() => !!job.separate && !busy && overlaps(doc!), [doc!.objects, doc!.layers, job.separate, busy]);
  if (all.length < 2) return null;
  const work = workOf(all.map((l) => isPen(doc!, l, app.get().config?.custom))), pens = all.every((l) => l.action === 'pen'), finished = runs.length > 0 && runs.every((l) => cutLayers.includes(l.id));
  return (
    <section>
      <header><h3>{t('Ebenen', 'Layers')}</h3>{job.separate && cutLayers.length > 0 && <button type="button" className="link" onClick={() => { void act('colours.reset'); ui.set({ colour: null }); }}><RotateCcw size={14} /> {t('Von vorn', 'Start over')}</button>}</header>
      <div className="radios" role="radiogroup" aria-label={t('Ablauf', 'Order of work')}>{([[false, t('Alles in einem Durchgang', 'All in one go'), pens ? t('Mit demselben Stift', 'With the same pen') : work === 'both' ? t('Erst zeichnen, dann schneiden, auf demselben Material', 'Draws first, then cuts, on the same material') : t('Aus demselben Material', 'From the same material')],
        [true, t('Ebene für Ebene', 'One layer at a time'), pens ? t('Du startest jede Ebene selbst und wechselst dazwischen den Stift', 'You start each layer yourself and change the pen in between') : t('Du startest jede Ebene selbst und wechselst dazwischen das Material', 'You start each layer yourself and change the material in between')]] as const).map(([v, name, hint]) => <label key={name} className={!!job.separate === v ? 'on' : ''}><input type="radio" name="separate" disabled={busy} checked={!!job.separate === v} onChange={() => { setJob({ separate: v, colorMarks: v && !job.regmarks && !pens }); void act('colours.reset'); }} /><b>{name}</b><small>{hint}</small></label>)}</div>
      {job.separate ? <>
        <div className="colours" role="radiogroup" aria-label={t('Ebene wählen', 'Choose a layer')}>{runs.map((l) => { const done = cutLayers.includes(l.id); return (
          <button type="button" key={l.id} role="radio" aria-checked={l.id === current?.id} disabled={busy} className={l.id === current?.id ? 'on' : ''} onClick={() => ui.set({ colour: l.id })}><i style={{ background: l.color }} /><b>{l.name}</b><small>{done ? <><Check size={14} /> {l.action === 'pen' ? t('gezeichnet', 'drawn') : t('geschnitten', 'cut')}</> : l.id === current?.id ? t('jetzt', 'now') : ACTIONS[l.action]()}</small></button>); })}</div>
        {!job.regmarks && !pens && <Toggle label={t('Passkreuze', 'Alignment crosses')} hint={t('Gleiche Kreuze auf jeder Farbe zum Ausrichten', 'The same crosses on every colour for lining up')} checked={!!job.colorMarks} onChange={(colorMarks) => setJob({ colorMarks })} />}
        {!pens && (job.knockout ? true : overlapping) && <><Toggle label={t('Überlappungen aussparen', 'Cut out overlaps')} hint={t('Von der unteren Folie bleibt nur ein schmaler Rand unter der oberen. Das Shirt bleibt weicher.', 'Only a narrow edge of the lower film stays under the upper one. The shirt stays softer.')} checked={!!job.knockout} onChange={(on) => setJob({ knockout: on ? OVERLAP : undefined })} />
          {!!job.knockout && <div className="sub"><Num label={t('Rand unter der oberen Folie', 'Edge under the upper film')} value={job.knockout} step={0.1} min={0.3} max={10} onChange={(knockout) => setJob({ knockout })} /></div>}</>}
        <p className="note">{pens ? finished ? t('Alles ist gezeichnet.', 'Everything is drawn.') : current && t(`Setz den Stift für „${current.name}“ ein. Lass das Material eingelegt, bis alle Farben fertig sind.`, `Insert the pen for “${current.name}”. Leave the material loaded until all colours are done.`) : finished ? job.colorMarks ? findMaterial(job.materialId, app.get().config?.custom).group === 'htv' ? t('Alle Farben sind geschnitten. Klebe vor dem Pressen Hitzeklebeband auf den Stoff, wo die Kreuze liegen, sonst bleiben sie auf dem Shirt. Presse jede Farbe nur kurz an, zieh das Band samt Kreuzen ab und presse dann einmal mit voller Zeit.', 'All colours are cut. Before pressing, put heat tape on the fabric where the crosses go, or they will stay on the shirt. Press each colour only briefly, peel off the tape with the crosses, then press once for the full time.') : t('Alle Farben sind geschnitten. Bring die erste Farbe samt Kreuzen auf, lege die Kreuze der nächsten genau darüber und zieh die Kreuze zum Schluss ab.', 'All colours are cut. Apply the first colour with its crosses, line up the crosses of the next one on top, and peel the crosses off at the end.') : t('Alle Farben sind geschnitten.', 'All colours are cut.')
          : current && t(`Lege das Material für „${current.name}“ ein. Ändere Größe und Form des Motivs erst wieder, wenn alle Farben geschnitten sind.`, `Load the material for “${current.name}”. Leave the size and shape of the design alone until all colours are cut.`)}</p>
      </> : <>
        <p className="note">{t('Nimm den Haken weg, um eine Ebene diesmal auszulassen.', 'Untick a layer to leave it out this time.')}</p>
        <div className="job-layers">{all.map((l) => <label key={l.id} className="check"><input type="checkbox" checked={l.visible} onChange={(e) => void dispatch({ type: 'layer.update', id: l.id, patch: { visible: e.target.checked } })} /><i style={{ background: l.color }} />{l.name}<small>{ACTIONS[l.action]()}</small></label>)}</div>
      </>}
    </section>
  );
}

/** Cutting single parts again, or some of them for now. */
export function Parts({ busy }: { busy: boolean }) {
  const doc = app.use().doc!, { parts, sel } = ui.use(), cuttable = cuttableIds(doc);
  if (cuttable.length < 2) return null;
  return (
    <section>
      <Toggle label={t('Nur einzelne Teile', 'Single parts only')} hint={t('Zum Wiederholen, wenn etwas misslungen ist', 'To repeat what went wrong')} checked={!!parts} onChange={(on) => { if (!busy) ui.set({ parts: on ? sel.filter((i) => cuttable.includes(i)) : null, placing: null }); }} />
      {parts && <p className="note">{t(`${parts.length} von ${cuttable.length} Objekten gewählt. Ein Klick auf der Matte nimmt ein Teil dazu oder wieder heraus. Passkreuze werden nicht mitgeschnitten.`, `${parts.length} of ${cuttable.length} objects picked. Click on the mat to add or remove a part. Alignment crosses are left out.`)}</p>}
    </section>
  );
}
