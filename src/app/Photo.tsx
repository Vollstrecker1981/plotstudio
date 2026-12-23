import { useEffect, useRef, useState, type PointerEvent as PE } from 'react';
import { RotateCw } from 'lucide-react';
import type { Raster } from '../core/trace';
import type { Pt } from '../core/types';
import { convex, findPieces, flattenPhoto } from '../core/matphoto';
import { MATS } from '../core/plan';
import { app, t, toast } from './api';
import { ui } from './ui';
import { Dialog } from './controls';
import { setScrap } from './Material';

const PPM = 2;
/** The person marks the corners of the printed grid; from there on Klinge knows where everything on the mat is. */
export function PhotoDialog({ file }: { file: File }) {
  const mat = MATS[app.use().doc!.job.mat], [img, setImg] = useState<{ r: Raster; url: string } | null>(null), [at, setAt] = useState<Pt[]>([]), [drag, setDrag] = useState<number | null>(null), [busy, setBusy] = useState(false), ref = useRef<SVGSVGElement>(null);
  const close = () => ui.set({ dialog: null });
  useEffect(() => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const k = Math.min(1, 2000 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      const g = c.getContext('2d')!, w = c.width, h = c.height, m = 0.12;
      g.drawImage(im, 0, 0, w, h);
      setImg({ r: g.getImageData(0, 0, w, h), url });
      setAt([[w * m, h * m], [w * (1 - m), h * m], [w * (1 - m), h * (1 - m)], [w * m, h * (1 - m)]]);
    };
    im.onerror = () => { toast(t('Das Foto lässt sich nicht lesen. Speichere es als JPG.', 'The photo cannot be read. Save it as JPG.'), 'error'); close(); };
    im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const move = (e: PE) => {
    if (drag === null || !img) return;
    const m = ref.current!.getScreenCTM()!.inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    setAt((a) => a.map((q, i) => (i === drag ? [Math.max(0, Math.min(img.r.width, p.x)), Math.max(0, Math.min(img.r.height, p.y))] : q)));
  };
  const go = () => {
    if (!img) return;
    setBusy(true);
    // Lets the button show its state before the work begins.
    setTimeout(() => {
      const flat = flattenPhoto(img.r, at, mat.w, mat.h, PPM), pieces = findPieces(flat, PPM), c = document.createElement('canvas');
      c.width = flat.width; c.height = flat.height;
      const d = c.getContext('2d')!.createImageData(c.width, c.height);
      d.data.set(flat.data); c.getContext('2d')!.putImageData(d, 0, 0);
      ui.set((s) => ({ photo: { url: c.toDataURL('image/jpeg', 0.85), w: mat.w, h: mat.h, pieces }, dialog: null, placing: pieces.length ? null : 'scrap', fit: s.fit + 1 }));
      if (pieces.length) void setScrap(pieces[0]);
    }, 30);
  };
  const W = img?.r.width ?? 1, H = img?.r.height ?? 1, u = Math.max(W, H) / 100, names = [t('0 / 0', '0 / 0'), t('oben rechts', 'top right'), t('unten rechts', 'bottom right'), t('unten links', 'bottom left')], ok = at.length === 4 && convex(at);
  return (
    <Dialog title={t('Folie auf dem Foto erkennen', 'Find material in the photo')} onClose={close} actions={<><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button><button type="button" className="primary" disabled={!ok || busy} onClick={go}>{busy ? t('Einen Moment …', 'One moment …') : t('Folie suchen', 'Find material')}</button></>}>
      <div className="corners">
        <p className="note">{t('Zieh die vier Punkte auf die Ecken des aufgedruckten Gitters, nicht auf den Rand der Matte. „0 / 0“ gehört dorthin, wo beide Zahlenreihen beginnen.', 'Drag the four points to the corners of the printed grid, not to the edge of the mat. “0 / 0” goes where both rows of numbers begin.')}</p>
        {img && <svg ref={ref} viewBox={`0 0 ${W} ${H}`} onPointerMove={move} onPointerUp={() => setDrag(null)} aria-label={t('Foto der Matte', 'Photo of the mat')}>
          <image href={img.url} width={W} height={H} />
          <polygon points={at.map((p) => p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />
          {at.map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r={u * 2.6} vectorEffect="non-scaling-stroke" onPointerDown={(e) => { ref.current!.setPointerCapture(e.pointerId); setDrag(i); }} /><circle cx={x} cy={y} r={u * 0.25} style={{ pointerEvents: 'none', fillOpacity: 1 }} /><text x={x} y={y - u * 3.4} fontSize={u * 2.6} textAnchor="middle">{names[i]}</text></g>)}
        </svg>}
        <div className="acts one"><button type="button" onClick={() => setAt((a) => [a[3], a[0], a[1], a[2]])}><RotateCw />{t('0 / 0 auf die nächste Ecke', 'Move 0 / 0 to the next corner')}</button></div>
        {!ok && img && <p className="note warn">{t('Die Punkte überkreuzen sich.', 'The points cross each other.')}</p>}
      </div>
    </Dialog>
  );
}
