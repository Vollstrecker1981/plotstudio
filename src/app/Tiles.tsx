import { useMemo, useState } from 'react';
import { contoursToPath, transformContours } from '../core/geometry';
import { fullMats, MATS, reach, sheetLimit } from '../core/machines';
import { objectContours } from '../core/shapes';
import { hasPrint, MAX_TILES, planTiles, shown } from '../core/tiles';
import type { MatKind } from '../core/types';
import { app, call, matName, pickLang, plotter, t, toast } from './api';
import { ui } from './ui';
import { Dialog, Num } from './controls';

const cm = (v: number) => (v / 10).toFixed(1).replace(/\.0$/, '').replace('.', t(',', '.'));
/** A design larger than the sheet: shows where it will be cut apart before anything happens. */
export function SplitDialog() {
  const doc = app.use().doc!, m = plotter(), { job } = doc, now = useMemo(() => planTiles(doc, undefined, 0, { w: 1e6, h: 1e6 }), [doc]);
  const [width, setWidth] = useState(() => Math.round(now?.w ?? 100)), [mat, setMat] = useState<MatKind | 'as-is'>('as-is'), [length, setLength] = useState(1000), [overlap, setOverlap] = useState(10), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false);
  const sheet = useMemo(() => { if (mat === 'as-is') return { mat: job.mat, media: job.media }; const s = sheetLimit(mat, m); return { mat, media: { w: s.w, h: mat === 'none' ? length : s.h } }; }, [mat, length, job.mat, job.media, m]);
  const print = hasPrint(doc), close = () => ui.set({ dialog: null });
  const plan = useMemo(() => (print ? null : planTiles({ ...doc, job: { ...job, ...sheet } }, width, overlap, reach(sheet.mat, m))), [doc, width, overlap, sheet, print, m]);
  const art = useMemo(() => (now ? contoursToPath(transformContours(shown(doc).flatMap((o) => objectContours(o)), [1, 0, 0, 1, -now.origin[0], -now.origin[1]])) : ''), [doc, now]);
  const n = plan?.tiles.length ?? 0, through = !!plan && [...plan.xs, ...plan.ys].some((s) => !s.gap), many = n > MAX_TILES;
  const finish = async () => {
    setBusy(true); setWrong('');
    try {
      const r = await call<{ sheets: number }>('split', { width, overlap, ...(mat === 'as-is' ? {} : { sheet }) });
      ui.set({ dialog: null, home: false, mode: 'design' });
      toast(t(`${r.sheets} Bögen, jeder in einem eigenen Tab. Das Original bleibt, wie es ist.`, `${r.sheets} sheets, each in a tab of its own. The original stays as it is.`));
    } catch (e) { setWrong(pickLang((e as Error).message)); setBusy(false); }
  };
  const size = plan && Math.max(plan.w, plan.h) / 100, pad = size ? size * 3 : 0;
  const hint = print ? t('Gedrucktes lässt sich nicht teilen, nur Schnitte und Linien.', 'Printed designs cannot be split, only cuts and lines.')
    : !now ? t('Leg zuerst ein Motiv an.', 'Create a design first.')
      : !plan ? t('Auf diesem Blatt ist zu wenig Platz. Nimm ein größeres.', 'There is too little room on this sheet. Choose a larger one.')
        : many ? t(`Das wären ${n} Bögen, höchstens ${MAX_TILES} gehen. Nimm ein längeres Blatt.`, `That would be ${n} sheets, the limit is ${MAX_TILES}. Choose a longer sheet.`)
          : n === 1 ? t('Das Motiv passt auf einen Bogen.', 'The design fits on one sheet.') : '';
  return (
    <Dialog tone="wide" title={t('Auf mehrere Bögen teilen', 'Split over several sheets')} onClose={close} actions={<>
      <p className={`note${hint && n !== 1 ? ' warn' : ''}`} role={wrong ? 'alert' : undefined}>{wrong || hint || t('Die Bögen sind von links nach rechts nummeriert, Reihe für Reihe.', 'The sheets are numbered from left to right, row by row.')}</p>
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      <button type="button" className="primary" disabled={!n || many || busy} onClick={() => void finish()}>{n > 1 && !many ? t(`${n} Bögen anlegen`, `Create ${n} sheets`) : t('Bögen anlegen', 'Create sheets')}</button></>}>
      <div className="box">
        <div className="box-form">
          <Num label={t('Breite des fertigen Motivs', 'Width of the finished design')} value={width} min={20} max={5000} step={10} onChange={setWidth} />
          {plan && <p className="note">{t(`Fertig ${cm(plan.w)} × ${cm(plan.h)} cm`, `Finished ${cm(plan.w)} × ${cm(plan.h)} cm`)}</p>}
          <label className="field stack"><span>{t('Blatt', 'Sheet')}</span><select value={mat} onChange={(e) => setMat(e.target.value as typeof mat)}>
            <option value="as-is">{t(`Wie eingestellt, ${cm(job.media.w)} × ${cm(job.media.h)} cm`, `As set, ${cm(job.media.w)} × ${cm(job.media.h)} cm`)}</option>
            {fullMats(m).filter((x) => x !== job.mat || job.media.w < MATS[x].w - 1 || job.media.h < MATS[x].h - 1).map((x) => <option key={x} value={x}>{t(`Volle Matte ${matName(x)}`, `Full mat ${matName(x)}`)}</option>)}
            {job.mat !== 'none' && <option value="none">{t('Folie von der Rolle, ohne Matte', 'Vinyl from the roll, no mat')}</option>}</select></label>
          {mat === 'none' && <Num label={t('Länge der Folie', 'Length of the vinyl')} value={length} min={100} max={3000} step={100} onChange={setLength} />}
          {through && <><Num label={t('Überlappung', 'Overlap')} value={overlap} min={0} max={50} onChange={setOverlap} />
            <p className="note">{t('So viel ist an den Nähten doppelt da. Beim Kleben legst du die Bögen dort übereinander.', 'This much is there twice at the seams. Lay the sheets over each other there when you apply them.')}</p></>}
        </div>
        <div className="box-stage tiles">
          {plan && now && size && <svg viewBox={`${-pad} ${-pad} ${plan.w + 2 * pad} ${plan.h + 2 * pad}`} role="img" aria-label={t(`Motiv auf ${n} Bögen`, `Design on ${n} sheets`)}>
            {plan.tiles.map((q) => <rect key={q.n} x={q.x} y={q.y} width={q.w} height={q.h} />)}
            <path className="art" d={art} transform={`scale(${plan.scale})`} />
            {plan.xs.map((s) => <path key={`x${s.at}`} className={s.gap ? 'seam' : 'seam through'} d={`M${s.at} ${-pad}V${plan.h + pad}`} />)}
            {plan.ys.map((s) => <path key={`y${s.at}`} className={s.gap ? 'seam' : 'seam through'} d={`M${-pad} ${s.at}H${plan.w + pad}`} />)}
            {n > 1 && !many && plan.tiles.map((q) => <g key={q.n} transform={`translate(${q.x + q.w / 2} ${q.y + q.h / 2}) scale(${Math.min(size, Math.min(q.w, q.h) / 12)})`}><circle r="2.6" /><text textAnchor="middle" dy="1.05">{q.n}</text></g>)}
          </svg>}
          {n > 1 && !through && <p className="note">{t('Alle Nähte liegen in Lücken, kein Teil wird zerschnitten.', 'All seams lie in gaps, no part is cut apart.')}</p>}
        </div>
      </div>
    </Dialog>
  );
}
