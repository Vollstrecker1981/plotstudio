import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { CARD_SIZES, MAX_CARD, MIN_CARD, pictureTiles, planCards, printBox, type CardFit, type CardPlan, type CardSize } from '../core/cards';
import { INKS, patternSvg, PATTERNS, type PatternId } from '../core/pattern';
import { call, pickLang, say, t, toast } from './api';
import { ui } from './ui';
import { Swatch } from './Box';
import { Dialog, Num } from './controls';
import { Amount } from './Labels';
import { Choice, PaperFields, paperSizes, usePaper } from './Paper';

interface Pic { img: HTMLCanvasElement; url: string; name: string }
interface Card { id: number; front: Pic; back?: Pic; count: number }
type BackMode = 'none' | 'same' | 'each';
let ids = 0;

/** Reads a picture upright. Large photos get smaller, a card needs no more dots than that. */
function read(file: File): Promise<Pic | null> {
  return new Promise((done) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const draw = (most: number) => { const k = Math.min(1, most / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); return c; };
      const img = draw(2400), small = draw(320).toDataURL('image/jpeg', 0.85);
      URL.revokeObjectURL(url);
      done({ img, url: small, name: file.name.replace(/\.[^.]+$/, '') });
    };
    im.onerror = () => { URL.revokeObjectURL(url); done(null); };
    im.src = url;
  });
}
/** The face of a card as it is printed, a little over the edge */
function face(p: Pic, card: CardSize, fit: CardFit): string {
  const b = printBox(card), k = 300 / 25.4, c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = Math.round(b.w * k); c.height = Math.round(b.h * k);
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  for (const { box, m } of pictureTiles(card, { w: p.img.width, h: p.img.height }, fit)) {
    g.setTransform(c.width / b.w, 0, 0, c.height / b.h, (-b.x * c.width) / b.w, (-b.y * c.height) / b.h); g.transform(...m);
    g.drawImage(p.img, box.x, box.y, box.w, box.h);
  }
  return c.toDataURL('image/jpeg', 0.92);
}
const byName = (a: File, b: File) => a.name.localeCompare(b.name, undefined, { numeric: true });

export function CardsDialog({ top }: { top: ReactNode }) {
  const paper = usePaper(), [size, setSize] = useState<CardSize>(CARD_SIZES[0]), [kind, setKind] = useState<string>('play'), [cards, setCards] = useState<Card[]>([]), [fit, setFit] = useState<CardFit>('fill');
  const [mode, setMode] = useState<BackMode>('none'), [pattern, setPattern] = useState<PatternId>('dots'), [ink, setInk] = useState(INKS[4].hex), [same, setSame] = useState<Pic | null>(null), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false), [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null), taker = useRef<(f: File[]) => void>(() => {});
  useEffect(() => { if (!paperSizes.includes(paper.sheet[0])) paper.printable(); }, [paper.sheet[0]]);
  const close = () => ui.set({ dialog: null }), total = cards.reduce((n, c) => n + c.count, 0), each = CARD_SIZES.find((s) => s.id === kind)?.copies ?? 1;
  let plan: CardPlan | null = null, problem = wrong;
  try { plan = planCards(size, total, paper.size); } catch (e) { problem ||= pickLang((e as Error).message); }
  const missing = mode === 'each' ? cards.filter((c) => !c.back).length : 0;

  const load = async (files: File[]) => {
    const good = files.filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type)), pics = (await Promise.all(good.sort(byName).map(read))).filter((p) => p !== null);
    setWrong(pics.length < files.length ? t('Nicht jedes Bild ließ sich lesen. Speichere es als JPG oder PNG.', 'Not every picture could be read. Save it as JPG or PNG.') : '');
    return pics;
  };
  const choose = (take: (p: Pic[]) => void, many = true) => { taker.current = (f) => void load(f).then(take); input.current!.multiple = many; input.current!.click(); };
  const add = (p: Pic[]) => setCards((l) => [...l, ...p.map((front) => ({ id: ++ids, front, count: each }))]);
  const patch = (id: number, p: Partial<Card>) => setCards((l) => l.map((c) => (c.id === id ? { ...c, ...p } : c)));
  /** Backs in one go: the first picture belongs to the first card without one */
  const fill = (p: Pic[]) => setCards((l) => { const left = [...p]; return l.map((c) => (c.back ? c : { ...c, back: left.shift() })); });
  const drop = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(false); void load([...e.dataTransfer.files]).then(add); };
  const pickKind = (id: string) => {
    const s = CARD_SIZES.find((x) => x.id === id);
    setKind(id); setWrong('');
    // Amounts that nobody touched follow the kind: pairs for a memory game, a sheet full of business cards.
    if (s) { setSize({ w: s.w, h: s.h, radius: s.radius }); setCards((l) => l.map((c) => (c.count === each ? { ...c, count: s.copies } : c))); }
  };
  const custom = (p: Partial<CardSize>) => { setKind('own'); setWrong(''); setSize({ ...size, ...p }); };
  const create = async () => {
    setBusy(true);
    try {
      const known = new Map<Pic, string>(), paint = (p: Pic) => { const f = known.get(p) ?? face(p, size, fit); known.set(p, f); return f; };
      const r = await call<{ sheets: number }>('cards', {
        card: size, sheet: paper.size, material: paper.paper[0], title: kind === 'memo' ? 'Memo' : kind === 'business' ? t('Visitenkarten', 'Business cards') : t('Karten', 'Cards'),
        cards: cards.map((c) => ({ front: paint(c.front), back: mode === 'each' && c.back ? paint(c.back) : undefined, count: c.count, name: c.front.name })),
        back: mode === 'same' ? (same ? paint(same) : { pattern, color: ink }) : undefined,
      });
      ui.set({ dialog: null, home: false, mode: 'design' });
      toast(r.sheets > 1 ? t(`${r.sheets} Bögen, jeder in einem eigenen Tab`, `${r.sheets} sheets, each in a tab of its own`) : t('Unter „Fertigen“ druckst du zuerst den Bogen und schneidest ihn dann.', 'Under “Make” you first print the sheet and then cut it.'));
    } catch (e) { setWrong(pickLang((e as Error).message)); }
    setBusy(false);
  };

  const scale = Math.min(112 / size.w, 132 / size.h), frame = { width: size.w * scale, height: size.h * scale, borderRadius: size.radius * scale }, shown = (p: Pic) => <img src={p.url} alt="" className={fit} style={fit === 'whole' ? { padding: 3 * scale } : undefined} />;
  return (
    <Dialog tone="wide" title={t('Puzzles und Karten', 'Puzzles and cards')} onClose={close} actions={<>
      <p className="note">{!cards.length ? t('Wähle zuerst Bilder für die Karten.', 'Choose pictures for the cards first.') : !plan ? '' : missing ? t(`Bei ${missing} Karten fehlt noch die Rückseite.`, `${missing} cards still need a back.`) : t(`${total} Karten, ${plan.places.length} passen auf einen Bogen, Bögen: ${plan.sheets}`, `${total} cards, ${plan.places.length} fit on a sheet, sheets: ${plan.sheets}`)}</p>
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      <button type="button" className="primary" disabled={!cards.length || !plan || busy} onClick={() => void create()}>{t('Karten anlegen', 'Create cards')}</button></>}>
      {top}
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) taker.current(f); }} />
      <div className="box">
        <div className="box-form">
          <Choice label={t('Größe', 'Size')} options={[...CARD_SIZES.map((s): [string, string] => [s.id, say(s.name)]), ['own', t('Eigene', 'Custom')]]} value={kind} onPick={pickKind} />
          <div className="row2">
            <Num label={t('Breite', 'Width')} value={size.w} min={MIN_CARD} max={MAX_CARD} onChange={(w) => custom({ w })} />
            <Num label={t('Höhe', 'Height')} value={size.h} min={MIN_CARD} max={MAX_CARD} onChange={(h) => custom({ h })} />
            <Num label={t('Runde Ecken', 'Round corners')} value={size.radius} min={0} max={30} onChange={(radius) => custom({ radius })} />
          </div>
          <Choice label={t('Bilder', 'Pictures')} options={[['fill', t('Bis zum Rand', 'To the edge')], ['whole', t('Ganz, mit Rand', 'Whole, with a border')]]} value={fit} onPick={(v) => setFit(v as CardFit)} />
          <Choice label={t('Rückseite', 'Back')} options={[['none', t('Leer', 'Blank')], ['same', t('Für alle gleich', 'Same for all')], ['each', t('Je Karte', 'Per card')]]} value={mode} onPick={(v) => setMode(v as BackMode)} />
          {mode === 'same' && <div className="field stack"><div className="swatches" role="group" aria-label={t('Muster', 'Pattern')}>{PATTERNS.map((p) => <button type="button" key={p.id} aria-pressed={!same && p.id === pattern} title={say(p.name)} aria-label={say(p.name)} onClick={() => { setSame(null); setPattern(p.id); }}><Swatch id={p.id} color={ink} /></button>)}</div>
            {!same && <div className="inks" role="group" aria-label={t('Druckfarbe', 'Print colour')}>{INKS.map((c) => <button type="button" key={c.hex} aria-pressed={c.hex === ink} title={say(c.name)} aria-label={say(c.name)} style={{ background: c.hex }} onClick={() => setInk(c.hex)} />)}</div>}
            {same ? <div className="photo-pick"><img src={same.url} alt="" /><button type="button" onClick={() => choose(([p]) => p && setSame(p), false)}>{t('Tauschen', 'Replace')}</button><button type="button" className="icon-btn" aria-label={t('Bild entfernen', 'Remove the picture')} onClick={() => setSame(null)}><X /></button></div> : <button type="button" onClick={() => choose(([p]) => p && setSame(p), false)}><ImagePlus />{t('Eigenes Bild', 'Own picture')}</button>}</div>}
          {mode === 'each' && cards.length > 0 && <div className="field stack"><button type="button" onClick={() => choose(fill)} disabled={!missing}><ImagePlus />{t('Rückseiten wählen', 'Choose the backs')}</button><p className="note">{t('Sie werden nach Dateinamen verteilt. Tauschen kannst du sie einzeln.', 'They are assigned by file name. You can swap them one by one.')}</p></div>}
          <PaperFields paper={paper} printed />
        </div>
        <div className={`box-stage cards${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={drop}>
          {problem && <div className="note warn" role="alert"><p>{problem}</p></div>}
          <div className="card-list">
            {cards.map((c) => <div key={c.id} className="card-item" role="group" aria-label={c.front.name}>
              <div className="faces">
                <button type="button" className="face" style={frame} title={t('Bild tauschen', 'Swap the picture')} aria-label={t(`${c.front.name}: Bild tauschen`, `${c.front.name}: swap the picture`)} onClick={() => choose(([p]) => p && patch(c.id, { front: p }), false)}>{shown(c.front)}</button>
                {mode === 'each' && <button type="button" className={c.back ? 'face' : 'face blank'} style={frame} title={t('Rückseite wählen', 'Choose the back')} aria-label={t(`${c.front.name}: Rückseite wählen`, `${c.front.name}: choose the back`)} onClick={() => choose(([p]) => p && patch(c.id, { back: p }), false)}>{c.back ? shown(c.back) : <ImagePlus />}</button>}
                <button type="button" className="icon-btn drop" title={t('Entfernen', 'Remove')} aria-label={t(`${c.front.name}: entfernen`, `${c.front.name}: remove`)} onClick={() => setCards((l) => l.filter((x) => x.id !== c.id))}><X /></button>
              </div>
              <Amount name={c.front.name} value={c.count} onChange={(count) => patch(c.id, { count })} />
            </div>)}
            {mode === 'same' && cards.length > 0 && <figure className="card-item"><span className="face" style={frame}>{same ? shown(same) : <svg viewBox={`0 0 ${size.w} ${size.h}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: patternSvg(pattern, ink, size.w / 2, size.h / 2, Math.hypot(size.w, size.h) / 2) }} />}</span><figcaption>{t('Rückseite', 'Back')}</figcaption></figure>}
            <button type="button" className={cards.length ? 'add-card' : 'add-card first'} style={cards.length ? frame : undefined} onClick={() => choose(add)}><ImagePlus />{cards.length ? t('Mehr Bilder', 'More pictures') : <><b>{t('Bilder wählen', 'Choose pictures')}</b><small>{t('oder hierher ziehen, jedes Bild wird eine Karte', 'or drag them here, each picture becomes a card')}</small></>}</button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
