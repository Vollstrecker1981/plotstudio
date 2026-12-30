import { useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { contoursToPath } from '../core/geometry';
import { findMaterial } from '../core/materials';
import { REG } from '../core/plan';
import { cutOut, MAX_BORDER, MAX_STICKER, MIN_STICKER, planStickers, STICKER_PEEL, STICKER_SINGLE, stickerForm, stickerOutline, type StickerForm, type StickerLook, type StickerPiece, type StickerPlan, type StickerShape } from '../core/stickers';
import { motifSheet } from '../core/motifsheet';
import type { Raster } from '../core/trace';
import { call, pdfPictures, pickLang, say, t, toast } from './api';
import { isPdf } from './Pdf';
import { ui } from './ui';
import { byName } from './Cards';
import { Dialog, Num, Toggle } from './controls';
import { Amount } from './Labels';
import { Choice, paperSizes, usePaper } from './Paper';

/** The whole picture and, if there is a background, the picture without it. `look` is measured on the small one. */
interface Pic { whole: HTMLCanvasElement; free: HTMLCanvasElement | null; url: string; freeUrl: string; look: StickerLook; name: string }
/** `parts` are the motifs of a picture that shows several. */
interface Source { id: number; one: Pic; parts: Pic[]; sure: boolean }
interface Sticker { id: number; from: Source; pic: Pic; count: number }
interface Ready { id: number; pic: Pic; form: StickerForm }
let ids = 0;
const SMALL = 700;

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const scaled = (from: CanvasImageSource & { width: number; height: number }, most: number) => { const k = Math.min(1, most / Math.max(from.width, from.height)), c = canvas(from.width * k, from.height * k), g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, c.width, c.height); return c; };
const dots = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height);

const onCanvas = (r: Raster) => { const c = canvas(r.width, r.height); c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0); return c; };
function picOf(whole: HTMLCanvasElement, free: HTMLCanvasElement | null, bare: boolean, name: string): Pic {
  const small = scaled(free ?? whole, SMALL), outline = free ? stickerOutline(dots(small)) : undefined;
  return { whole, free, name, look: { w: small.width, h: small.height, outline, bare }, url: free ? scaled(whole, 320).toDataURL('image/png') : scaled(whole, 320).toDataURL('image/jpeg', 0.85), freeUrl: scaled(small, 320).toDataURL('image/png') };
}
function read(url: string, name: string): Promise<Source | null> {
  return new Promise((done) => {
    const im = new Image();
    im.onload = () => {
      const whole = scaled(im, 2400), found = cutOut(dots(whole)), sheet = found && motifSheet(found.img);
      const parts = (sheet?.parts ?? []).map((r, n) => { const c = onCanvas(r); return picOf(c, c, true, `${name} ${n + 1}`); });
      done({ id: ++ids, one: picOf(whole, sheet && onCanvas(sheet.clean), !!found?.bare, name), parts, sure: !!sheet?.sure });
    };
    im.onerror = () => done(null);
    im.src = url;
  });
}
/** A file has one picture, a PDF as many as it has pages with one. */
async function readFile(file: File): Promise<Source[]> {
  const name = file.name.replace(/\.[^.]+$/, ''), found: (Source | null)[] = [];
  if (isPdf(file)) { const l = await pdfPictures(file); for (const [n, url] of l.entries()) found.push(await read(url, l.length > 1 ? `${name} S${n + 1}` : name)); }
  else { const url = URL.createObjectURL(file); found.push(await read(url, name)); URL.revokeObjectURL(url); }
  return found.filter((s) => s !== null);
}
const split = (s: Source, apart: boolean): Sticker[] => (apart && s.parts.length ? s.parts : [s.one]).map((pic) => ({ id: ++ids, from: s, pic, count: 1 }));
/** A picture on white is always printed without its background, one on a colour only when it is cut along its outline. */
const bared = (p: Pic, clip: unknown) => !!p.free && (!clip || !!p.look.bare);
/** The picture as it is printed, at 300 dots per inch */
function paint({ pic, form: { at, print, clip } }: Ready): string {
  const k = Math.min(300 / 25.4, pic.whole.width / at.w), c = canvas(print.w * k, print.h * k), g = c.getContext('2d')!;
  g.setTransform(c.width / print.w, 0, 0, c.height / print.h, (-print.x * c.width) / print.w, (-print.y * c.height) / print.h);
  if (clip) g.clip(new Path2D(contoursToPath(clip)));
  g.imageSmoothingQuality = 'high';
  g.drawImage(bared(pic, clip) ? pic.free! : pic.whole, at.x, at.y, at.w, at.h);
  return c.toDataURL('image/png');
}
/** A sticker as in the preview, once for every place it gets */
const Art = ({ s, id }: { s: Ready; id: string }) => {
  const { at, clip, cut } = s.form;
  return <g id={id}>{clip && <clipPath id={`${id}-c`}><path d={contoursToPath(clip)} /></clipPath>}<image href={bared(s.pic, clip) ? s.pic.freeUrl : s.pic.url} x={at.x} y={at.y} width={at.w} height={at.h} preserveAspectRatio="none" clipPath={clip ? `url(#${id}-c)` : undefined} /><path d={contoursToPath(cut)} className="sticker-cut" /></g>;
};

const UNREAD = () => t('Nicht jedes Bild ließ sich lesen. Speichere es als JPG oder PNG.', 'Not every picture could be read. Save it as JPG or PNG.');
const SAMPLE: [d: string, fill: string, x: number, y: number, turn: number][] = [
  ['M0 11C-15 0 -14 -12 -7 -12Q-1 -12 0 -6Q1 -12 7 -12C14 -12 15 0 0 11Z', '#d4202f', 18, 20, -8],
  ['M0 -14L4 -5L14 -4L6 3L9 13L0 8L-9 13L-6 3L-14 -4L-4 -5Z', '#f2a900', 54, 19, 6],
  ['M-13 0A13 13 0 1 1 13 0A13 13 0 1 1 -13 0Z', '#2b6ca8', 90, 20, 0],
  ['M0 -14C14 -8 13 8 0 14C-13 8 -14 -8 0 -14Z', '#3a8f4d', 19, 56, 14],
  ['M-13 6A8 8 0 0 1 -9 -5A9 9 0 0 1 8 -6A7 7 0 0 1 13 6A4 4 0 0 1 10 9H-10A4 4 0 0 1 -13 6Z', '#7a4fa3', 55, 57, 0],
  ['M-6 13V1C-16 1 -15 -13 0 -13S16 1 6 1V13Z', '#d4202f', 91, 56, 0],
];
export const StickerSample = () => <svg viewBox="-3 -3 114 82" className="sticker-sample" aria-hidden="true"><rect width="108" height="76" rx="2" />{SAMPLE.map(([d, fill, x, y, turn], i) => <g key={i} transform={`translate(${x} ${y}) rotate(${turn})`}><path d={d} className="edge" /><path d={d} className="paper" /><path d={d} fill={fill} /></g>)}</svg>;

export function StickersDialog() {
  const paper = usePaper(), [list, setList] = useState<Sticker[]>([]), [shape, setShape] = useState<StickerShape>('contour'), [size, setSize] = useState(50), [border, setBorder] = useState(2), [fill, setFill] = useState(false), [apart, setApart] = useState<boolean | null>(null);
  const [single, setSingle] = useState(false), [materials, setMaterials] = useState([STICKER_PEEL[0], STICKER_SINGLE[0]]), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false), [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null), material = materials[+single];
  useEffect(() => { if (!paperSizes.includes(paper.sheet[0])) paper.printable(); }, [paper.sheet[0]]);
  const close = () => ui.set({ dialog: null }), late = useDeferredValue(list), pics = late.map((s) => s.id).join();
  const ready = useMemo((): Ready[] | string => { try { return late.map(({ id, pic }) => ({ id, pic, form: stickerForm(pic.look, shape, size, border) })); } catch (e) { return pickLang((e as Error).message); } }, [pics, shape, size, border]);
  const plan = useMemo((): StickerPlan | string => { if (typeof ready === 'string') return ready; try { return planStickers(ready.map((r) => r.form.cut), fill ? 'fill' : late.map((s) => s.count), paper.size); } catch (e) { return pickLang((e as Error).message); } }, [ready, fill, fill || late.map((s) => s.count).join(), paper.size.w, paper.size.h]);
  const laid = typeof plan === 'string' ? null : plan, problem = wrong || (laid ? '' : plan as string), total = laid?.sheets.reduce((n, s) => n + s.length, 0) ?? 0, square = shape === 'contour' ? list.filter((s) => !s.pic.look.outline?.length).length : 0;

  const load = async (files: File[]) => {
    const good = files.filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type) || isPdf(f)).sort(byName), found: Source[] = [];
    let trouble = good.length < files.length ? UNREAD() : '';
    setBusy(true);
    // One after the other, otherwise many large photos would fill the memory at once.
    for (const f of good) try { const s = await readFile(f); if (s.length) found.push(...s); else trouble = UNREAD(); } catch (e) { trouble = pickLang((e as Error).message); }
    setBusy(false); setWrong(trouble);
    setList((l) => [...l, ...found.flatMap((s) => split(s, apart ?? s.sure))]);
  };
  /** Pictures that show several motifs. The question only comes up if there are any. */
  const sheets = list.filter((s) => s.from.parts.length), apartNow = sheets.length > 0 && sheets.every((s) => s.pic !== s.from.one);
  const takeApart = (on: boolean) => { setApart(on); setWrong(''); setList((l) => l.flatMap((s, i) => (!s.from.parts.length ? [s] : l.findIndex((x) => x.from === s.from) === i ? split(s.from, on) : []))); };
  const drop = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(false); void load([...e.dataTransfer.files]); };
  const create = async () => {
    if (typeof ready === 'string') return;
    setBusy(true);
    try {
      const stickers: StickerPiece[] = ready.map((r) => ({ href: paint(r), print: r.form.print, cut: r.form.cut, name: r.pic.name, count: list.find((s) => s.id === r.id)?.count ?? 1 }));
      const r = await call<{ sheets: number }>('stickers', { stickers, fill, sheet: paper.size, material, title: 'Sticker' });
      ui.set({ dialog: null, home: false, mode: 'design' });
      toast(r.sheets > 1 ? t(`${r.sheets} Bögen, jeder in einem eigenen Tab`, `${r.sheets} sheets, each in a tab of its own`) : t('Unter „Fertigen“ druckst du zuerst den Bogen und schneidest ihn dann.', 'Under “Make” you first print the sheet and then cut it.'));
    } catch (e) { setWrong(pickLang((e as Error).message)); }
    setBusy(false);
  };

  const coarse = typeof ready !== 'string' && ready.some((r) => r.pic.whole.width / r.form.at.w < 110 / 25.4), { w, h } = paper.size, i = 10, a = REG.arm;
  return (
    <Dialog tone="wide" title={t('Sticker', 'Stickers')} onClose={close} actions={<>
      <p className="note">{!list.length ? t('Wähle zuerst Bilder für die Sticker.', 'Choose pictures for the stickers first.') : laid ? t(`Sticker: ${total}, Bögen: ${laid.sheets.length}`, `Stickers: ${total}, sheets: ${laid.sheets.length}`) : ''}</p>
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      <button type="button" className="primary" disabled={!list.length || !laid || busy} onClick={() => void create()}>{t('Sticker anlegen', 'Create stickers')}</button></>}>
      <input ref={input} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void load(f); }} />
      <div className="box">
        <div className="box-form">
          <Choice label={t('Form', 'Shape')} options={[['contour', t('Kontur', 'Outline')], ['rect', t('Eckig', 'Square')], ['circle', t('Rund', 'Round')]]} value={shape} onPick={(v) => setShape(v as StickerShape)} />
          {square > 0 && <p className="note">{square === list.length ? t('Hier ist kein Umriss zu erkennen, deshalb wird eckig geschnitten.', 'There is no outline to be found here, so it is cut square.') : t('Bilder ohne erkennbaren Umriss werden eckig geschnitten.', 'Pictures without a clear outline are cut square.')}</p>}
          {sheets.length > 0 && <Toggle label={t('In einzelne Motive zerlegen', 'Split into separate motifs')} checked={apartNow} onChange={takeApart} />}
          <div className="row2">
            <Num label={t('Längste Seite', 'Longest side')} value={size} min={MIN_STICKER} max={MAX_STICKER} onChange={(v) => { setWrong(''); setSize(v); }} />
            <Num label={t('Weißer Rand', 'White edge')} value={border} min={0} max={MAX_BORDER} step={0.5} onChange={(v) => { setWrong(''); setBorder(v); }} />
          </div>
          {coarse && <p className="note">{t('Manche Bilder haben für diese Größe wenig Bildpunkte und werden etwas unscharf gedruckt.', 'Some pictures have few pixels for this size and will print a little soft.')}</p>}
          <Toggle label={t('Einen Bogen ganz füllen', 'Fill one whole sheet')} checked={fill} onChange={setFill} />
          <Choice label={t('Schneiden', 'How to cut')} options={[['peel', t('Zum Abziehen', 'To peel off')], ['single', t('Einzeln', 'Single')]]} value={single ? 'single' : 'peel'} onPick={(v) => setSingle(v === 'single')} />
          <p className="note">{single ? t('Schneidet ganz durch. Jeder Sticker liegt danach einzeln auf der Matte.', 'Cuts all the way through. Afterwards every sticker lies on the mat by itself.') : t('Schneidet nur die oberste Schicht. Die Sticker bleiben auf dem Träger.', 'Cuts the top layer only. The stickers stay on their backing.')}</p>
          <label className="field stack"><span>{t('Material', 'Material')}</span><select value={material} onChange={(e) => setMaterials(materials.map((m, n) => (n === +single ? e.target.value : m)))}>{(single ? STICKER_SINGLE : STICKER_PEEL).map((id) => <option key={id} value={id}>{say(findMaterial(id).name)}</option>)}</select></label>
          <Choice label={t('Blatt', 'Sheet')} options={paper.list.filter((s) => paperSizes.includes(s[0])).map((s) => [s[0], s[0]])} value={paper.sheet[0]} onPick={(v) => paper.pick(paper.list.find((s) => s[0] === v)!, paper.paper)} />
        </div>
        <div className={`box-stage cards stickers${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={drop}>
          {problem && <div className="note warn" role="alert"><p>{problem}</p></div>}
          {list.length > 0 && <div className="sheet-row" tabIndex={0} role="group" aria-label={t('Vorschau der Bögen', 'Preview of the sheets')}>
            {typeof ready !== 'string' && <svg width="0" height="0" aria-hidden="true"><defs>{ready.map((r) => <Art key={r.id} s={r} id={`st${r.id}`} />)}</defs></svg>}
            {(laid?.sheets.length ? laid.sheets : [[]]).map((s, n) => <svg key={n} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t(`Bogen ${n + 1}`, `Sheet ${n + 1}`)}><rect width={w} height={h} className="sheet" />
              <path className="mark" d={`M${i} ${i}h5v5h-5ZM${w - i - a} ${i}H${w - i}V${i + a}M${i} ${h - i - a}V${h - i}H${i + a}`} />
              {typeof ready !== 'string' && s.map(({ index, m }, k) => ready[index] && <use key={k} href={`#st${ready[index].id}`} transform={`matrix(${m.join(' ')})`} />)}</svg>)}
          </div>}
          <div className={list.length ? 'card-list picks' : 'card-list'}>
            <button type="button" className={list.length ? 'add-card' : 'add-card first'} disabled={busy} onClick={() => input.current!.click()}><ImagePlus />{list.length ? t('Mehr Bilder', 'More pictures') : <><b>{busy ? t('Bilder werden gelesen …', 'Reading the pictures …') : t('Bilder wählen', 'Choose pictures')}</b><small>{t('oder hierher ziehen, jedes Bild wird ein Sticker', 'or drag them here, each picture becomes a sticker')}</small></>}</button>
            {list.map((s) => <div key={s.id} className="card-item" role="group" aria-label={s.pic.name}>
              <div className="faces"><span className="face" title={s.pic.name}><img src={s.pic.freeUrl} alt="" className="whole" /></span>
                <button type="button" className="icon-btn drop" title={t('Entfernen', 'Remove')} aria-label={t(`${s.pic.name}: entfernen`, `${s.pic.name}: remove`)} onClick={() => { setWrong(''); setList((l) => l.filter((x) => x.id !== s.id)); }}><X /></button></div>
              {!fill && <Amount name={s.pic.name} value={s.count} onChange={(count) => { setWrong(''); setList((l) => l.map((x) => (x.id === s.id ? { ...x, count } : x))); }} />}
            </div>)}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
