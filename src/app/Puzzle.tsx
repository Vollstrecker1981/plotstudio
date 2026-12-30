import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ImagePlus, Shuffle, X } from 'lucide-react';
import { BLEED } from '../core/pattern';
import { cutPuzzle, fillBox, planPuzzle, sheetPaths, type NoseKind, type PuzzlePlan, type PuzzleShape, type PuzzleSpec } from '../core/puzzle';
import { boxOfPts, contoursToPath, polyToContour, transformContours } from '../core/geometry';
import { motifOutline, type MotifData } from '../core/motifs';
import type { Pt } from '../core/types';
import { call, pickLang, say, t, toast } from './api';
import { ui } from './ui';
import { Dialog, Num, Toggle } from './controls';
import { CardsDialog } from './Cards';
import { MotifPicker } from './Motifs';
import { Choice, PaperFields, paperSizes, usePaper } from './Paper';

interface Photo { img: HTMLCanvasElement; url: string }
const ringPath = (r: Pt[][]) => contoursToPath(r.map((p) => polyToContour(p, true))), linePath = (l: Pt[][]) => contoursToPath(l.map((p) => polyToContour(p, false)));
const SAMPLE: PuzzleSpec = { shape: 'heart', w: 100, h: 92, count: 14, nose: 'classic', seed: 11 };
export function PuzzleSample() {
  const p = useMemo(() => { const c = cutPuzzle(SAMPLE); return { edge: ringPath(c.outline), lines: linePath(c.lines.map((l) => l.line)) }; }, []);
  return <svg viewBox="-3 -3 106 98" className="net" aria-hidden="true"><path d={p.edge} className="cut" /><path d={p.lines} className="cut inner" /></svg>;
}
/** The line between two pieces, as the three kinds draw it */
function NosePic({ kind }: { kind: NoseKind }) {
  const d = useMemo(() => linePath(cutPuzzle({ shape: 'rect', w: 60, h: 80, count: 2, nose: kind, seed: 7 }).lines.map((l) => l.line)), [kind]);
  return <svg viewBox="0 22 60 34" aria-hidden="true"><path d={d} className="line" /></svg>;
}
/** Cuts the photo to what a sheet needs: just over the edge, at 300 dots per inch if it has as many. */
function crop(photo: Photo, plan: PuzzlePlan): string[] {
  const at = fillBox(plan.size, { w: photo.img.width, h: photo.img.height });
  return plan.sheets.filter((s) => s.kind === 'puzzle').map((s) => {
    const b = boxOfPts(s.cover!)!, k = Math.min(300 / 25.4, Math.max(100 / 25.4, photo.img.width / at.w)), c = document.createElement('canvas');
    c.width = Math.round(b.w * k); c.height = Math.round(b.h * k);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.setTransform(c.width / b.w, 0, 0, c.height / b.h, (-b.x * c.width) / b.w, (-b.y * c.height) / b.h);
    g.beginPath();
    for (const r of s.cover!) { r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }
    g.clip('evenodd'); g.imageSmoothingQuality = 'high';
    g.drawImage(photo.img, at.x, at.y, at.w, at.h);
    return c.toDataURL('image/jpeg', 0.92);
  });
}
const SIZES: Record<PuzzleShape, { w: number; h: number }> = { rect: { w: 180, h: 130 }, circle: { w: 160, h: 160 }, heart: { w: 170, h: 155 }, motif: { w: 170, h: 170 } };

function PuzzleMaker({ top }: { top: ReactNode }) {
  const paper = usePaper(), [q, setQ] = useState<PuzzleSpec>({ shape: 'rect', ...SIZES.rect, count: 24, nose: 'classic', seed: 3 }), [motif, setMotif] = useState<MotifData | null>(null), [photo, setPhoto] = useState<Photo | null>(null), [view, setView] = useState<'edit' | 'motif'>('edit'), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null);
  const set = (p: Partial<PuzzleSpec>) => { setWrong(''); setQ({ ...q, ...p }); }, close = () => ui.set({ dialog: null }), printed = !!photo;
  const result = useMemo((): PuzzlePlan | string => { try { return planPuzzle(q, paper.size, printed); } catch (e) { return pickLang((e as Error).message); } }, [JSON.stringify(q), paper.size.w, paper.size.h, printed]);
  const whole = useMemo(() => { try { const c = cutPuzzle(q); return { edge: ringPath(c.outline), lines: linePath(c.lines.map((l) => l.line)), box: boxOfPts(c.outline)! }; } catch { return null; } }, [q.shape, q.d, q.w, q.h, q.count, q.nose, q.seed]);
  const plan = typeof result === 'string' ? null : result, problem = wrong || (plan ? '' : result as string), at = photo && whole && fillBox(whole.box, { w: photo.img.width, h: photo.img.height });
  const load = (f: File) => {
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = () => {
      const k = Math.min(1, 5000 / Math.max(im.width, im.height)), c = document.createElement('canvas'), small = document.createElement('canvas'), s = Math.min(1, 1000 / Math.max(im.width, im.height));
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
      small.width = Math.max(1, Math.round(im.width * s)); small.height = Math.max(1, Math.round(im.height * s)); small.getContext('2d')!.drawImage(im, 0, 0, small.width, small.height);
      URL.revokeObjectURL(url);
      setPhoto({ img: c, url: small.toDataURL('image/jpeg', 0.85) }); setWrong('');
      if (!paperSizes.includes(paper.sheet[0])) paper.printable();
      // A rectangle takes the shape of the photo, so that nothing of it is lost.
      if (q.shape === 'rect') { const long = Math.max(q.w, q.h), r = im.width / im.height; setQ((o) => ({ ...o, w: Math.round(r >= 1 ? long : Math.max(30, long * r)), h: Math.round(r >= 1 ? Math.max(30, long / r) : long) })); }
    };
    im.onerror = () => { URL.revokeObjectURL(url); setWrong(t('Das Foto lässt sich nicht lesen. Speichere es als JPG.', 'The photo cannot be read. Save it as JPG.')); };
    im.src = url;
  };
  useEffect(() => { if (file.current) file.current.value = ''; }, [photo]);
  const create = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const r = await call<{ sheets: number }>('puzzle', { puzzle: q, sheet: paper.size, material: paper.paper[0], title: motif && q.shape === 'motif' ? `${t('Puzzle', 'Puzzle')} ${say(motif)}` : t('Puzzle', 'Puzzle'), pictures: photo ? crop(photo, plan) : undefined });
      ui.set({ dialog: null, home: false, mode: 'design' });
      if (photo) toast(t('Unter „Fertigen“ druckst du zuerst den Bogen und schneidest ihn dann.', 'Under “Make” you first print the sheet and then cut it.'));
      else if (r.sheets > 1) toast(t(`${r.sheets} Bögen, jeder in einem eigenen Tab`, `${r.sheets} sheets, each in a tab of its own`));
    } catch (e) { setWrong(pickLang((e as Error).message)); }
    setBusy(false);
  };
  if (view === 'motif') return (
    <Dialog key="motif" tone="wide" title={t('Motiv wählen', 'Choose a motif')} onClose={() => setView('edit')} actions={<><p className="note">{t('Der Umriss des Motivs wird zum Rand des Puzzles.', 'The outline of the motif becomes the edge of the puzzle.')}</p><button type="button" onClick={() => setView('edit')}>{t('Zurück', 'Back')}</button></>}>
      <MotifPicker colourful={false} onColourful={() => {}} plain picked={motif?.id} onPick={(m) => { setMotif(m); set({ shape: 'motif', d: contoursToPath(motifOutline(m)), ...(q.shape === 'motif' ? {} : SIZES.motif) }); setView('edit'); }} />
    </Dialog>);
  const cm = (v: number) => (Math.round(v) / 10).toString().replace('.', t(',', '.'));
  return (
    <Dialog key="edit" tone="wide" title={t('Puzzles und Karten', 'Puzzles and cards')} onClose={close} actions={<>
      <p className="note">{plan && (plan.sheets.length === 1 ? t(`${plan.count} Teile, je etwa ${cm(plan.cell.w)} × ${cm(plan.cell.h)} cm`, `${plan.count} pieces, about ${cm(plan.cell.w)} × ${cm(plan.cell.h)} cm each`) : t(`${plan.count} Teile auf ${plan.sheets.length} Bögen, je etwa ${cm(plan.cell.w)} × ${cm(plan.cell.h)} cm`, `${plan.count} pieces on ${plan.sheets.length} sheets, about ${cm(plan.cell.w)} × ${cm(plan.cell.h)} cm each`))}</p>
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      <button type="button" className="primary" disabled={!plan || busy} onClick={() => void create()}>{t('Puzzle anlegen', 'Create puzzle')}</button></>}>
      {top}
      <div className="box">
        <div className="box-form">
          <Choice label={t('Form', 'Shape')} options={[['rect', t('Rechteck', 'Rectangle')], ['circle', t('Kreis', 'Circle')], ['heart', t('Herz', 'Heart')], ['motif', motif ? say(motif) : t('Motiv', 'Motif')]]} value={q.shape} onPick={(v) => (v === 'motif' ? setView('motif') : v !== q.shape && set({ shape: v as PuzzleShape, ...SIZES[v as PuzzleShape] }))} />
          <div className="row2">
            <Num label={q.shape === 'circle' ? t('Durchmesser', 'Diameter') : q.shape === 'motif' ? t('Längste Seite', 'Longest side') : t('Breite', 'Width')} value={q.w} min={30} max={1500} step={5} onChange={(w) => set(q.shape === 'circle' || q.shape === 'motif' ? { w, h: w } : { w })} />
            {q.shape !== 'circle' && q.shape !== 'motif' && <Num label={t('Höhe', 'Height')} value={q.h} min={30} max={1500} step={5} onChange={(h) => set({ h })} />}
            <Num label={t('Teile, ungefähr', 'Pieces, about')} value={q.count} unit="" min={2} max={600} digits={0} onChange={(v) => set({ count: Math.round(v) })} />
          </div>
          <Choice label={t('Nasen', 'Knobs')} className="pics three" options={([['classic', t('Klassisch', 'Classic')], ['playful', t('Verspielt', 'Playful')], ['angular', t('Eckig', 'Angular')]] as const).map(([k, n]) => [k, <span key={k}><NosePic kind={k} />{n}</span>])} value={q.nose} onPick={(v) => set({ nose: v as NoseKind })} />
          <button type="button" onClick={() => set({ seed: Math.floor(Math.random() * 1e6) })}><Shuffle />{t('Neues Muster', 'New pattern')}</button>
          <div className="field stack"><span>{t('Foto', 'Photo')}</span>
            {photo ? <div className="photo-pick"><img src={photo.url} alt="" /><button type="button" onClick={() => file.current?.click()}>{t('Tauschen', 'Replace')}</button><button type="button" className="icon-btn" aria-label={t('Foto entfernen', 'Remove the photo')} onClick={() => setPhoto(null)}><X /></button></div> : <button type="button" onClick={() => file.current?.click()}><ImagePlus />{t('Foto wählen', 'Choose a photo')}</button>}
            <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => { if (e.target.files?.[0]) load(e.target.files[0]); }} />
          </div>
          <div className="toggles">
            <Toggle label={t('Rahmen', 'Frame')} checked={!!q.frame} onChange={(frame) => set({ frame })} hint={t('Mit einer Bodenplatte zum Unterkleben', 'With a base plate to glue underneath')} />
            <Toggle label={t('Doppelte Stärke', 'Double thickness')} checked={!!q.back} onChange={(back) => set({ back })} hint={t('Jedes Teil noch einmal gespiegelt, zum Aufkleben', 'Every piece once more, mirrored, to glue on')} />
          </div>
          <PaperFields paper={paper} printed={printed} />
        </div>
        <div className={plan && plan.sheets.length > 1 ? 'box-stage puzzle' : 'box-stage puzzle alone'}>
          {whole && <svg className="puzzle-view" viewBox={`${-BLEED} ${-BLEED} ${whole.box.w + 2 * BLEED} ${whole.box.h + 2 * BLEED}`} role="img" aria-label={t('Vorschau des Puzzles', 'Preview of the puzzle')}>
            <clipPath id="puzzle-edge"><path d={whole.edge} clipRule="evenodd" /></clipPath>
            <path d={whole.edge} className="card" />{photo && at && <image href={photo.url} x={at.x} y={at.y} width={at.w} height={at.h} clipPath="url(#puzzle-edge)" />}
            <path d={whole.lines} className={photo ? 'line on-photo' : 'line'} /><path d={whole.edge} className="edge" /></svg>}
          {problem && <div className="note warn" role="alert"><p>{problem}</p></div>}
          {plan && plan.sheets.length > 1 && <div className="box-sheets">{plan.sheets.slice(0, 8).map((s, i) => { const p = sheetPaths(s), name = s.kind === 'puzzle' ? t(`Bogen ${i + 1}`, `Sheet ${i + 1}`) : s.kind === 'back' ? t('Rückseite', 'Back') : t('Bodenplatte', 'Base plate'); return <figure key={i}><svg viewBox={`-1 -1 ${paper.size.w + 2} ${paper.size.h + 2}`} role="img" aria-label={name}><rect width={paper.size.w} height={paper.size.h} /><path d={p.rim} className="cut" />{photo && at && s.kind === 'puzzle' && <><clipPath id={`puzzle-${i}`}><path d={contoursToPath(transformContours(s.cover!.map((r) => polyToContour(r, true)), s.m))} /></clipPath><g clipPath={`url(#puzzle-${i})`}><image href={photo.url} x={at.x} y={at.y} width={at.w} height={at.h} transform={`matrix(${s.m.join(' ')})`} /></g><path d={p.rim} className="cut printed" /></>}<path d={p.lines} className="fold solid" /></svg><figcaption>{name}</figcaption></figure>; })}{plan.sheets.length > 8 && <span>+{plan.sheets.length - 8}</span>}</div>}
        </div>
      </div>
    </Dialog>
  );
}

/** Puzzles or cards. Both turn pictures of the person into something to play with, so they share one entry. */
export function PuzzleDialog() {
  const [part, setPart] = useState('puzzle'), top = <div className="chips sections" role="group" aria-label={t('Was möchtest du machen?', 'What would you like to make?')}>{[['puzzle', t('Puzzles', 'Puzzles')], ['cards', t('Karten', 'Cards')]].map(([k, n]) => <button type="button" key={k} className={k === part ? 'on' : ''} aria-pressed={k === part} onClick={() => setPart(k)}>{n}</button>)}</div>;
  return part === 'cards' ? <CardsDialog top={top} /> : <PuzzleMaker top={top} />;
}
