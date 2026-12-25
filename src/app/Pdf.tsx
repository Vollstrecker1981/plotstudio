import { useEffect, useRef, useState } from 'react';
import type { ImportAnswer } from '../engine/engine';
import type { PdfPage } from '../engine/pdf';
import { pickLang, sendFile, t, toast } from './api';
import { Dialog } from './controls';
import { select, ui } from './ui';

export const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
/** Goes on with whatever the engine made of the PDF: lines on the mat, a picture to trace, or a choice of pages. */
function goOn(file: File, r: ImportAnswer) {
  if (r.pages) ui.set({ dialog: { pdf: file, pages: r.pages } });
  else if (r.picture) {
    const bytes = Uint8Array.from(atob(r.picture.data), (c) => c.charCodeAt(0));
    ui.set({ dialog: { file: new File([bytes], file.name.replace(/\.pdf$/i, '') + '.png', { type: 'image/png' }), width: r.picture.width } });
  } else { ui.set({ dialog: null, mode: 'design', tool: 'select' }); select(r.created); }
}
export async function takePdf(f: File) {
  const file = /\.pdf$/i.test(f.name) ? f : new File([f], `${f.name || 'PDF'}.pdf`, { type: f.type });
  const slow = setTimeout(() => toast(t('Die PDF wird gelesen. Das kann einen Moment dauern.', 'Reading the PDF. This can take a moment.')), 900);
  try { goOn(file, await sendFile(file)); } catch (e) { toast(pickLang((e as Error).message), 'error'); } finally { clearTimeout(slow); }
}

/** Which page of the PDF should come onto the mat? */
export function PdfDialog({ file, pages }: { file: File; pages: PdfPage[] }) {
  const [page, setPage] = useState((pages.find((p) => p.kind === 'lines' && !p.text) ?? pages.find((p) => p.kind === 'lines') ?? pages.find((p) => p.kind !== 'empty'))?.page ?? 0), [busy, setBusy] = useState(false), [wrong, setWrong] = useState('');
  const list = useRef<HTMLDivElement>(null), close = () => ui.set({ dialog: null });
  // The arrow keys start at the suggested page, which may be further down.
  useEffect(() => { list.current?.querySelector<HTMLInputElement>('input:checked')?.focus(); }, []);
  const add = async (n = page) => {
    if (busy || !n) return;
    setBusy(true); setWrong('');
    try { const r = await sendFile(file, { page: n }); if (stillOpen(file)) goOn(file, r); } catch (e) { setWrong(pickLang((e as Error).message)); setBusy(false); }
  };
  const hint = { lines: '', picture: t('Bild zum Nachzeichnen', 'Picture to trace'), empty: t('Nichts zu schneiden', 'Nothing to cut'), unknown: t('Ohne Vorschau', 'No preview') };
  return (
    <Dialog tone="wide" title={t('Welche Seite möchtest du einfügen?', 'Which page would you like to add?')} onClose={close} actions={<>
      {wrong ? <p className="note warn" role="alert">{wrong}</p> : <p className="note">{t(`„${file.name}“ hat ${pages.length} Seiten.`, `“${file.name}” has ${pages.length} pages.`)}</p>}
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      <button type="button" className="primary" disabled={busy || !page} onClick={() => void add()}>{busy ? t('Einen Moment …', 'One moment …') : page ? t(`Seite ${page} einfügen`, `Add page ${page}`) : t('Einfügen', 'Add')}</button></>}>
      <div ref={list} className="pdf-pages" role="radiogroup" aria-label={t('Seiten', 'Pages')} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add(); } }}>
        {pages.map((p) => (
          <label key={p.page} className={p.page === page ? 'on' : ''} onDoubleClick={() => { if (p.kind !== 'empty') void add(p.page); }}>
            <input type="radio" name="pdf-page" checked={p.page === page} disabled={p.kind === 'empty'} onChange={() => { setPage(p.page); setWrong(''); }} />
            <span><Preview p={p} /></span>
            <b>{t(`Seite ${p.page}`, `Page ${p.page}`)}</b>{hint[p.kind] && <small>{hint[p.kind]}</small>}
          </label>))}
      </div>
    </Dialog>
  );
}
const stillOpen = (file: File) => { const d = ui.get().dialog; return !!d && typeof d === 'object' && 'pdf' in d && d.pdf === file; };

function Preview({ p }: { p: PdfPage }) {
  const w = p.width ?? 210, h = p.height ?? 297, k = 1000 / Math.max(w, h);
  return (
    <svg viewBox={`0 0 ${w * k} ${h * k}`} aria-hidden="true">
      <rect width="100%" height="100%" fill="#fff" />
      {p.image && <image href={p.image} width={w * k} height={h * k} preserveAspectRatio="none" />}
      {p.shapes?.map((s, i) => <path key={i} d={s.d} fill={s.fill ?? 'none'} fillRule="evenodd" stroke={s.stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />)}
      {p.kind === 'unknown' && <text x={w * k / 2} y={h * k / 2} textAnchor="middle" dominantBaseline="central" fontSize={260} fill="#9aa3ad">{p.page}</text>}
    </svg>
  );
}
