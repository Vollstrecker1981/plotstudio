import { offsetContours } from '../core/boolean';
import { useEffect, useMemo, useState } from 'react';
import { trace, type TraceOptions, type Raster } from '../core/trace';
import { contoursToPath } from '../core/geometry';
import type { CutRequest } from '../engine/engine';
import { act, app, importFile, t, toast } from './api';
import { buildPlan } from '../core/plan';
import { forRun } from '../core/region';
import { select, ui, useWrongTool, workIn } from './ui';
import { Dialog, Num, Slider, Toggle } from './controls';
import { dots, onCanvas, scaled } from './raster';
import { cutOut } from '../core/stickers';

const close = () => ui.set({ dialog: null });

/** Live tracing preview on a reduced copy; the engine traces the original afterwards. */
export function ImportDialog({ file, width: real }: { file: File; width?: number }) {
  const [img, setImg] = useState<{ r: Raster; url: string; ratio: number; scale: number; /** The picture without its coloured background, if it has one */ free?: { r: Raster; url: string; whole: HTMLCanvasElement } } | null>(null), [bare, setBare] = useState(true);
  const [mode, setMode] = useState<TraceOptions['mode'] | 'print'>('silhouette'), [threshold, setThreshold] = useState<number | null>(null);
  const [colors, setColors] = useState(4), [smooth, setSmooth] = useState(1), [invert, setInvert] = useState(false), [width, setWidth] = useState(real ? Math.max(5, Math.min(600, Math.round(real * 10) / 10)) : 80), [border, setBorder] = useState(2), [line, setLine] = useState(true), [busy, setBusy] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const whole = scaled(im, 3000), small = scaled(whole, 480), found = cutOut(dots(whole));
      // White paper is not printed anyway, so there is nothing to choose.
      const clean = found && !found.bare ? onCanvas(found.img) : null, view = clean && scaled(clean, 480);
      setImg({ r: dots(small), url, ratio: im.height / im.width, scale: small.width / im.width, ...(clean && { free: { r: dots(view!), url: view!.toDataURL('image/png'), whole: clean } }) });
    };
    im.onerror = () => { toast(t('Das Bild lässt sich nicht lesen.', 'The image cannot be read.'), 'error'); close(); };
    im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const free = mode === 'print' && bare ? img?.free : undefined;
  const opts = { mode: mode === 'print' ? 'outline' as const : mode, colors, smooth, invert, ...(threshold !== null ? { threshold } : {}) };
  const result = useMemo(() => (img && (mode !== 'print' || line) ? trace((free ?? img).r, { ...opts, smooth: smooth * img.scale, despeckle: 12 * img.scale ** 2, width: 100 }) : []), [img, free, mode, line, threshold, colors, smooth, invert]);
  const nodes = result.reduce((s, x) => s + x.contours.length, 0);
  const add = async () => {
    setBusy(true);
    const png = free && await new Promise<Blob | null>((ok) => free.whole.toBlob(ok, 'image/png'));
    const ids = await importFile(png ? new File([png], file.name.replace(/\.[^.]+$/, '') + '.png') : file, mode === 'print' ? { asImage: true, width, ...(line ? { border, trace: opts } : {}) } : { trace: opts, width });
    setBusy(false);
    if (ids.length) { ui.set({ dialog: null, mode: 'design', tool: 'select' }); select(ids); }
  };
  return (
    <Dialog title={t('Bild einfügen', 'Add image')} onClose={close} actions={<><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button><button type="button" className="primary" disabled={busy || (mode !== 'print' && !nodes)} onClick={() => void add()}>{busy ? t('Einen Moment …', 'One moment …') : t('Einfügen', 'Add')}</button></>}>
      <div className="trace">
        <div className="trace-view">
          {img && <svg viewBox={`-2 -2 104 ${100 * img.ratio + 4}`}><image href={(free ?? img).url} width={100} height={100 * img.ratio} opacity={mode === 'print' ? 1 : 0.25} />{result.map((r, i) => <path key={i} d={contoursToPath(mode === 'print' && border > 0 ? offsetContours(r.contours, (border * 100) / width, 'round', true) : r.contours)} fill={mode === 'colors' ? r.color : 'var(--cut)'} fillOpacity={mode === 'colors' ? 0.85 : 0.2} fillRule="evenodd" stroke={mode === 'colors' ? 'none' : 'var(--cut)'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}</svg>}
        </div>
        <div className="trace-opts">
          <div className="radios" role="radiogroup">{([['silhouette', t('Form', 'Shape'), t('Dunkle Flächen mit Löchern', 'Dark areas including holes')], ['outline', t('Außenkontur', 'Outer edge'), t('Nur der Umriss, gut für Sticker', 'Just the silhouette, good for stickers')], ['colors', t('Nach Farben', 'By colour'), t('Eine Ebene je Farbe', 'One layer per colour')], ['print', t('Drucken und schneiden', 'Print and cut'), t('Bedruckte Aufkleber und Sublimation', 'Printed stickers and sublimation')]] as const).map(([k, n, h]) => <label key={k} className={mode === k ? 'on' : ''}><input type="radio" name="mode" checked={mode === k} onChange={() => setMode(k)} /><b>{n}</b><small>{h}</small></label>)}</div>
          {(mode === 'silhouette' || mode === 'outline') && <><Slider label={t('Helligkeitsschwelle', 'Threshold')} min={1} max={254} value={threshold ?? 128} onChange={setThreshold} /><Toggle label={t('Umkehren', 'Invert')} checked={invert} onChange={setInvert} /></>}
          {mode === 'colors' && <Slider label={t('Anzahl Farben (mit Hintergrund)', 'Number of colours (incl. background)')} min={2} max={8} value={colors} onChange={setColors} />}
          {mode !== 'print' && <Slider label={t('Glätten', 'Smoothing')} min={0} max={5} value={smooth} onChange={setSmooth} />}
          {mode === 'print' && img?.free && <Toggle label={t('Hintergrund entfernen', 'Remove the background')} hint={t('Die einfarbige Fläche um das Motiv wird nicht gedruckt', 'The plain colour around the motif is not printed')} checked={bare} onChange={setBare} />}
          {mode === 'print' && <><Toggle label={t('Schnittlinie um das Bild', 'Cut line around the picture')} hint={t('PlotStudio schaltet dazu die Passermarken ein', 'PlotStudio turns on the registration marks for this')} checked={line} onChange={setLine} />{line && <><Num label={t('Weißer Rand', 'White border')} value={border} min={0} max={50} step={0.5} onChange={setBorder} />{!nodes && <p className="note">{t('Kein freier Hintergrund erkannt. Geschnitten wird am Bildrand.', 'No clear background found. The cut follows the edge of the picture.')}</p>}</>}</>}
          <Num label={t('Breite', 'Width')} value={width} min={5} max={600} onChange={setWidth} />
          {mode !== 'print' && <p className="note">{nodes ? nodes === 1 ? t('1 Kontur', '1 outline') : t(`${nodes} Konturen`, `${nodes} outlines`) : t('Keine Kontur gefunden. Verschiebe die Schwelle.', 'No outline found. Move the threshold.')}</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** What happens with the wrong tool, for everything that asks before a start */
function WrongTool({ needs }: { needs: 'pen' | 'blade' }) {
  return <p className="note warn">{needs === 'pen' ? t('Im Halter für den Stift steckt ein Messer. Es zeichnet nicht, sondern kann das Material zerschneiden. Setz den Stift ein und verriegle ihn.', 'There is a blade in the holder for the pen. It does not draw but may cut up your material. Insert the pen and lock it.')
    : t('Im Halter für das Messer steckt ein Stift. Er schneidet nicht und kann dabei kaputtgehen. Setz das Messer ein und verriegle es.', 'There is a pen in the holder for the blade. It does not cut and may break. Insert the blade and lock it.')}</p>;
}
/** Asked before a start with the wrong tool. The safe answer comes first and has the focus. */
export function ToolDialog({ needs, onClose, onGo }: { needs: 'pen' | 'blade'; onClose: () => void; onGo: () => void }) {
  return (
    <Dialog tone="cut" title={needs === 'pen' ? t('Wirklich mit dem Messer zeichnen?', 'Really draw with the blade?') : t('Wirklich mit dem Stift schneiden?', 'Really cut with the pen?')} onClose={onClose} actions={<><button type="button" className="primary" onClick={onClose}>{t('Nicht starten', 'Do not start')}</button><button type="button" className="danger" onClick={onGo}>{t('Trotzdem starten', 'Start anyway')}</button></>}>
      <WrongTool needs={needs} />
      <p>{t('Sobald der Plotter das richtige Werkzeug erkennt, schließt sich dieses Fenster.', 'This window closes as soon as the cutter detects the right tool.')}</p>
    </Dialog>
  );
}

export function RequestDialog({ request }: { request: CutRequest }) {
  const { doc, machine } = app.use(), answer = (ok: boolean) => void act('answer', { id: request.id, ok });
  const work = request.kind === 'cut' && doc ? workIn(doc, request.layer, request.ids) : 'cut', layer = doc?.layers.find((l) => l.id === request.layer)?.name;
  const { config } = app.use(), steps = useMemo(() => (doc && request.kind === 'cut' ? buildPlan(forRun(doc, request.layer, request.ids), config?.custom).steps : []), [doc, request, config?.custom]), wrong = useWrongTool(steps);
  const [wants, no, yes] = { cut: [t('schneiden', 'cut'), t('Nicht schneiden', 'Do not cut'), t('Schneiden', 'Cut')], pen: [t('zeichnen', 'draw'), t('Nicht zeichnen', 'Do not draw'), t('Zeichnen', 'Draw')], both: [t('zeichnen und schneiden', 'draw and cut'), t('Nicht starten', 'Do not start'), t('Zeichnen und schneiden', 'Draw and cut')] }[work];
  return (
    <Dialog tone="cut" title={request.kind === 'cut' ? t(`„${request.by}“ möchte jetzt ${wants}`, `“${request.by}” wants to ${wants} now`) : t(`„${request.by}“ möchte einen Testschnitt machen`, `“${request.by}” wants to make a test cut`)} onClose={() => answer(false)} actions={<><button type="button" onClick={() => answer(false)}>{no}</button><button type="button" className="go" onClick={() => answer(true)}>{wrong ? t('Trotzdem starten', 'Start anyway') : yes}</button></>}>
      {wrong && <WrongTool needs={wrong} />}
      {request.kind !== 'cut' && <p>{t(`Der Test beginnt ${((request.at?.[0] ?? 5) / 10).toLocaleString('de')} cm von links und ${((request.at?.[1] ?? 5) / 10).toLocaleString('de')} cm von oben und braucht ${{ test: '1 × 1', matrix: '5,2 × 3,8', fine: '3,8 × 2,4', position: '1 × 1' }[request.kind]} cm.`, `The test starts ${(request.at?.[0] ?? 5) / 10} cm from the left and ${(request.at?.[1] ?? 5) / 10} cm from the top and needs ${{ test: '1 × 1', matrix: '5.2 × 3.8', fine: '3.8 × 2.4', position: '1 × 1' }[request.kind]} cm.`)}</p>}
      {request.ids && <p>{t(`Nur ${request.ids.length} von ${doc?.objects.length} Objekten sind dabei.`, `Only ${request.ids.length} of ${doc?.objects.length} objects are included.`)}</p>}
      {request.layer && <p>{work === 'pen' ? t(`Gezeichnet wird nur „${layer}“. Setz dafür den passenden Stift ein.`, `Only “${layer}” will be drawn. Insert the matching pen.`) : t(`Geschnitten wird nur „${layer}“. Lege dafür das passende Material ein.`, `Only “${layer}” will be cut. Load the matching material.`)}</p>}
      <p>{t(`Projekt „${doc?.name}“ auf ${machine.model || 'dem Plotter'}. Prüfe, ob das richtige Material eingelegt ist und nichts im Weg liegt.`, `Project “${doc?.name}” on ${machine.model || 'the cutter'}. Make sure the right material is loaded and nothing is in the way.`)}</p>
    </Dialog>
  );
}
