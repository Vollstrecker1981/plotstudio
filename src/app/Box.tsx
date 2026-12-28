import { useEffect, useMemo, useState } from 'react';
import { BOXES, checkBox, findBox, layoutPieces, boxPieces, lidOf, NAME_FONT, nameSlot, PAPERS, pieceArt, piecePaths, shrinkToFit, type BoxPrint, type BoxKind, type BoxSpec, type Placed, type Window } from '../core/boxes';
import { INKS, patternSvg, PATTERNS, type PatternId } from '../core/pattern';
import { boxView, viewBox } from '../core/boxview';
import { fullMats, MATS, sheetLimit } from '../core/machines';
import { findMaterial } from '../core/materials';
import { act, lang, matName, plotter, say, t, toast } from './api';
import { ui } from './ui';
import { Dialog, Num } from './controls';

export function BoxDrawing({ spec }: { spec: BoxSpec }) {
  const f = useMemo(() => boxView(spec), [JSON.stringify(spec)]);
  return <svg className="box-view" viewBox={viewBox(f)} aria-hidden="true">{f.map((x, i) => <path key={i} d={x.d} className={x.tone} />)}</svg>;
}
const specOf = (kind: BoxKind): BoxSpec => ({ kind, ...findBox(kind)!.start, paper: 0.3 });
/** The paper someone has stays the same, so the choice is remembered. */
const KEY = 'box.paper', saved = (): { sheet?: string; paper?: string } => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };

/** Only sheets that some mat of the cutter can carry */
function sheets() {
  const m = plotter(), all: [string, number, number][] = [['A4', 210, 297], ['A3', 297, 420], ...fullMats(m).map((k): [string, number, number] => [matName(k), MATS[k].w, MATS[k].h])];
  return all.filter(([, w, h]) => m.mats.some((k) => { const s = sheetLimit(k, m); return w <= s.w + 0.01 && h <= s.h + 0.01; }));
}

/** Paper that a normal printer takes */
const paperSizes = ['A4', 'A3'];
function Swatch({ id, color }: { id?: PatternId; color: string }) {
  if (!id) return <svg viewBox="-9 -9 18 18" aria-hidden="true"><path d="M-9 9L9 -9" stroke="#c22f3d" strokeWidth="1" /></svg>;
  return <svg viewBox="-9 -9 18 18" aria-hidden="true" dangerouslySetInnerHTML={{ __html: patternSvg(id, color, 0, 0, 13) }} />;
}
/** Pattern and name, turned like the piece they are on */
function Art({ piece, print, sign, uid }: { piece: Placed['piece']; print: BoxPrint; sign: { d: string; w: number; h: number } | null; uid: string }) {
  const flat = piece.base ?? piece, p = flat.panel, html = useMemo(() => pieceArt(flat, print, uid, sign ?? undefined), [flat, print.pattern, print.color, sign, uid]);
  return <g transform={piece.m && `matrix(${piece.m.join(' ')})`}><g dangerouslySetInnerHTML={{ __html: html }} />{p && sign && <path d={sign.d} fill={print.color} fillRule="evenodd" transform={`translate(${p.x} ${p.y}) rotate(${p.angle})`} />}</g>;
}

export function BoxDialog() {
  const list = useMemo(sheets, []), [spec, setSpec] = useState(() => specOf('tuck')), [sheet, setSheet] = useState(() => list.find((x) => x[0] === saved().sheet) ?? list[0]), [paper, setPaper] = useState<typeof PAPERS[number]>(() => PAPERS.find((p) => p[0] === saved().paper) ?? PAPERS[1]), [busy, setBusy] = useState(false);
  const [print, setPrint] = useState<BoxPrint>({ color: INKS[0].hex }), [sign, setSign] = useState<{ d: string; w: number; h: number } | null>(null), name = print.name?.trim() ?? '', prints = !!print.pattern || !!name;
  const kind = findBox(spec.kind)!, full = { ...spec, d: kind.fields.includes('d') ? spec.d : spec.w, paper: paper[1] }, wrong = checkBox(full), key = JSON.stringify(full), on = { w: sheet[1], h: sheet[2] }, inset = prints ? 10 : undefined;
  const placed = useMemo((): Placed[][] | string => {
    if (wrong) return '';
    const r = layoutPieces(boxPieces(full), on, inset);
    if (Array.isArray(r)) return r;
    if (prints) return t(`Bedruckt passt das Teil „${r.name.de}“ nicht auf ${sheet[0]}, weil die Passermarken Platz brauchen.`, `Printed, the piece “${r.name.en}” does not fit ${sheet[0]}, because the registration marks need room.`);
    const size = `${Math.ceil(r.w + 8)} × ${Math.ceil(r.h + 8)} mm`;
    return t(`Das Teil „${r.name.de}“ braucht ein Blatt von ${size}. Nimm ein größeres Blatt oder kleinere Maße.`, `The piece “${r.name.en}” needs a sheet of ${size}. Use a larger sheet or smaller sizes.`);
  }, [key, sheet, prints]);
  // The name is set by the program, which knows the fonts.
  const panel = useMemo(() => (wrong ? undefined : boxPieces(full).find((p) => p.panel)?.panel), [key]), slot = panel && nameSlot(panel), room = slot && name ? JSON.stringify({ text: name, font: NAME_FONT, w: slot.w, h: slot.h }) : '';
  useEffect(() => {
    if (!room) { setSign(null); return; }
    let live = true;
    const timer = setTimeout(() => void act<typeof sign>('text.fit', JSON.parse(room)).then((r) => { if (live) setSign(r ?? null); }), 120);
    return () => { live = false; clearTimeout(timer); };
  }, [room]);
  const smaller = useMemo(() => (typeof placed === 'string' && placed ? shrinkToFit(full, on, inset) : null), [placed]);
  const paint = (p: Partial<BoxPrint>) => { const next = { ...print, ...p }; setPrint(next); if ((next.pattern || next.name?.trim()) && !paperSizes.includes(sheet[0])) setSheet(list.find((s) => s[0] === 'A4')!); };
  const sizes = (s: BoxSpec) => (['w', 'd', 'h'] as const).filter((k) => kind.fields.includes(k)).map((k) => s[k]).join(' × ') + ' mm';
  const problem = wrong ? say(wrong) : typeof placed === 'string' ? placed : '', set = (p: Partial<BoxSpec>) => setSpec({ ...spec, ...p }), close = () => ui.set({ dialog: null });
  const names = { w: spec.kind === 'round' ? t('Durchmesser', 'Diameter') : spec.kind === 'explosion' ? t('Seitenlänge', 'Side length') : t('Breite', 'Width'), d: spec.kind === 'pillow' || spec.kind === 'card' || spec.kind === 'heart' ? t('Dicke', 'Thickness') : t('Tiefe', 'Depth'), h: spec.kind === 'pillow' ? t('Länge', 'Length') : t('Höhe', 'Height'), lid: t('Höhe des Deckels', 'Lid height') };
  const remember = (s: typeof sheet, p: typeof paper) => { setSheet(s); setPaper(p); try { localStorage.setItem(KEY, JSON.stringify({ sheet: s[0], paper: p[0] })); } catch { /* only not remembered */ } };
  const create = async () => {
    setBusy(true);
    const r = await act<{ sheets: number }>('box', { box: full, sheet: on, material: paper[0], title: name ? `${say(kind.name)} ${name}` : say(kind.name), print: prints ? print : undefined });
    setBusy(false);
    if (!r) return;
    ui.set({ dialog: null, home: false, mode: 'design' });
    if (r.sheets > 1) toast(t(`${r.sheets} Bögen, jeder in einem eigenen Tab`, `${r.sheets} sheets, each in a tab of its own`));
    else if (prints) toast(t('Unter „Schneiden“ druckst du zuerst den Bogen und schneidest ihn dann.', 'Under “Cut” you first print the sheet and then cut it.'));
  };
  const pick = (label: string, options: [string, string][], value: string, on: (v: string) => void) => <div className="field stack"><span>{label}</span><div className="chips" role="group" aria-label={label}>{options.map(([k, n]) => <button type="button" key={k} className={k === value ? 'on' : ''} aria-pressed={k === value} onClick={() => on(k)}>{n}</button>)}</div></div>;
  return (
    <Dialog tone="wide" title={t('Schachteln', 'Boxes')} onClose={close} actions={<>
      <p className="note">{problem ? '' : say(kind.how)}</p>
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      <button type="button" className="primary" disabled={!!problem || busy} onClick={() => void create()}>{t('Schachtel anlegen', 'Create box')}</button></>}>
      <div className="box-kinds" role="group" aria-label={t('Art der Schachtel', 'Kind of box')}>{BOXES.map((b) => <button type="button" key={b.id} aria-pressed={b.id === spec.kind} title={say(b.hint)} onClick={() => setSpec({ ...specOf(b.id), window: b.window ? spec.window : undefined })}><BoxDrawing spec={specOf(b.id)} /><span>{say(b.name)}</span></button>)}</div>
      <div className="box">
        <div className="box-form">
          <div className="row2">{(spec.kind === 'card' ? ['w', 'h', 'd'] as const : ['w', 'd', 'h', 'lid'] as const).filter((k) => kind.fields.includes(k)).map((k) => <Num key={spec.kind + k} label={names[k]} value={k === 'lid' ? lidOf(spec) : spec[k]} min={k === 'lid' ? 8 : k === 'd' && spec.kind === 'card' ? 3 : 15} max={500} onChange={(v) => set({ [k]: v })} />)}</div>
          <p className="note">{spec.kind === 'heart' ? t('Die Breite gilt für das ganze Herz.', 'The width is that of the whole heart.') : spec.kind === 'purse' || spec.kind === 'pyramid' || spec.kind === 'bag' ? t('Maße am Boden, nach oben läuft die Box zusammen.', 'Sizes at the bottom, the box closes towards the top.') : spec.kind === 'pillow' ? t('Die Dicke gilt in der Mitte, zum Rand wird es flacher.', 'The thickness is that of the middle, it gets flatter towards the edges.') : t('Innenmaße, so groß darf der Inhalt sein.', 'Inside sizes, this is how large the contents may be.')}</p>
          {kind.fields.includes('sides') && pick(t('Ecken', 'Corners'), ['5', '6', '7', '8'].map((n) => [n, n]), String(spec.sides ?? 6), (v) => set({ sides: Number(v) }))}
          {kind.fields.includes('layers') && pick(t('Lagen ineinander', 'Layers inside each other'), ['1', '2', '3'].map((n) => [n, n]), String(spec.layers ?? 1), (v) => set({ layers: Number(v) }))}
          {kind.window && pick(t('Fenster', 'Window'), [['none', t('Keins', 'None')], ['rect', t('Eckig', 'Square')], ['circle', t('Rund', 'Round')], ['heart', t('Herz', 'Heart')]], spec.window ?? 'none', (v) => set({ window: v as Window }))}
          <div className="field stack"><span>{t('Bedrucken', 'Print on it')}</span><div className="swatches" role="group" aria-label={t('Muster', 'Pattern')}>{[undefined, ...PATTERNS].map((p) => <button type="button" key={p?.id ?? 'none'} aria-pressed={print.pattern === p?.id} title={p ? say(p.name) : t('Ohne Muster', 'No pattern')} aria-label={p ? say(p.name) : t('Ohne Muster', 'No pattern')} onClick={() => paint({ pattern: p?.id })}><Swatch id={p?.id} color={print.color} /></button>)}</div>
            <input value={print.name ?? ''} maxLength={60} placeholder={t('Name, wenn du magst', 'A name, if you like')} aria-label={t('Name auf der Schachtel', 'Name on the box')} onChange={(e) => paint({ name: e.target.value })} />
            {prints && <div className="inks" role="group" aria-label={t('Druckfarbe', 'Print colour')}>{INKS.map((c) => <button type="button" key={c.hex} aria-pressed={c.hex === print.color} title={say(c.name)} aria-label={say(c.name)} style={{ background: c.hex }} onClick={() => paint({ color: c.hex })} />)}</div>}
          </div>
          {pick(t('Blatt', 'Sheet'), list.filter((s) => !prints || paperSizes.includes(s[0])).map((s) => [s[0], s[0]]), sheet[0], (v) => remember(list.find((s) => s[0] === v)!, paper))}
          <label className="field stack"><span>{t('Papier', 'Paper')}</span><select value={paper[0]} onChange={(e) => remember(sheet, PAPERS.find((p) => p[0] === e.target.value)!)}>{PAPERS.map(([id]) => <option key={id} value={id}>{say(findMaterial(id).name)}</option>)}</select></label>
        </div>
        <div className="box-stage">
          {problem ? <>{!wrong && <BoxDrawing spec={full} />}<div className="note warn" role="alert"><p>{problem}</p>{smaller && <button type="button" onClick={() => set({ w: smaller.w, d: smaller.d, h: smaller.h, ...(smaller.lid && { lid: smaller.lid }) })}>{t(`Verkleinern auf ${sizes(smaller)}`, `Shrink to ${sizes(smaller)}`)}</button>}</div></> : <>
            <BoxDrawing spec={full} />
            <div className="box-sheets">{(placed as Placed[][]).map((s, i) => <svg key={i} viewBox={`-1 -1 ${sheet[1] + 2} ${sheet[2] + 2}`} role="img" aria-label={t(`Bogen ${i + 1}`, `Sheet ${i + 1}`)}><rect width={sheet[1]} height={sheet[2]} />{s.map(({ piece, x, y }, n) => { const p = piecePaths(piece); return <g key={n} transform={`translate(${x} ${y})`}>{prints && <Art piece={piece} print={print} sign={sign} uid={`art-${i}-${n}`} />}<path d={p.cut} className={prints ? 'cut printed' : 'cut'} /><path d={p.folds} className="fold" /></g>; })}</svg>)}</div>
            <p className="key"><span className="cut">{t('Schneiden', 'Cut')}</span><span className="fold">{t('Falzen', 'Fold')}</span></p></>}
        </div>
      </div>
    </Dialog>
  );
}
