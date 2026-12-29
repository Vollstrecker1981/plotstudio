import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BANNER_FONTS, BANNER_HEIGHT, BANNERS, holeOf, MAX_LETTERS, PENNANTS, type BannerKind, type BannerPicture, type BannerSpec, type BannerTemplate, type Hang, type PennantShape } from '../core/banner';
import { FILMS, lineColor } from '../core/films';
import { call, pickLang, say, t, toast } from './api';
import { ui } from './ui';
import { Dialog, Num } from './controls';
import { Choice, PaperFields, usePaper } from './Paper';
import { colorSay } from './Shirt';
import { Swatches } from './controls';

type Item = BannerPicture['items'][number];
const START: BannerSpec = { kind: 'letters', text: '', font: BANNER_FONTS[0], height: 100, hang: 'holes', colors: ['#d4202f'], shape: 'triangle', ink: '#ffffff', count: 10 };
const specOf = (b: BannerTemplate, from: BannerSpec): BannerSpec => ({ ...from, kind: b.kind, text: say(b.text), font: b.font, colors: b.colors, shape: b.shape ?? 'triangle', ink: b.ink ?? '#ffffff' });
const MAX_COLORS = 6;

/** Lines of about equal length, broken between words where that is possible */
function rows(items: Item[], height: number): Item[][] {
  const end = (l: Item[]) => l[l.length - 1].x + l[l.length - 1].w, words: Item[][] = [];
  items.forEach((i, n) => { const last = items[n - 1]; if (!last || last.ch === ' ' || i.x - last.x - last.w > height * 0.3) words.push([i]); else words[words.length - 1].push(i); });
  const total = items.length ? end(items) : 0, most = total / Math.max(1, Math.round(Math.sqrt(total / (height * 3.3)))), out: Item[][] = [];
  for (const w of words.flatMap((w) => { const parts: Item[][] = [[]]; for (const i of w) { const p = parts[parts.length - 1]; if (p.length && i.x + i.w - p[0].x > height * 11) parts.push([i]); else p.push(i); } return parts; })) {
    const last = out[out.length - 1];
    if (last && end(w) - last[0].x <= most * 1.05) last.push(...w); else out.push([...w]);
  }
  return out;
}
/** The banner as it will hang, on several strings one below the other if it is long */
export function BannerView({ items, height, hang, small }: { items: Item[]; height: number; hang: Hang; /** Only a picture on a button */ small?: boolean }) {
  const lines = useMemo(() => rows(items, height), [items, height]), wide = Math.max(1, ...lines.map((l) => l[l.length - 1].x + l[l.length - 1].w - l[0].x)), up = height * 0.3, step = height * 1.55, over = height * 0.25;
  return (
    <svg className="banner-view" viewBox={`${-over} ${-up} ${wide + 2 * over} ${lines.length * step + up - height * 0.2}`} {...(small ? { 'aria-hidden': true } : { role: 'img', 'aria-label': t('Vorschau der Girlande', 'Preview of the banner') })}>
      {lines.map((l, n) => { const x0 = l[0].x, w = l[l.length - 1].x + l[l.length - 1].w - x0, left = (wide - w) / 2, string = <path className="string" d={`M${left - over} 0H${left + w + over}`} />; return <g key={n} transform={`translate(0 ${n * step})`}>
        {hang === 'tab' && string}
        {l.map((i) => <g key={i.x} transform={`translate(${left + i.x - x0} 0)`} clipPath={hang === 'tab' ? 'url(#below)' : undefined}><path d={i.d} fill={i.color} fillRule="evenodd" className="card" />{i.ink && <path d={i.ink.d} fill={i.ink.color} fillRule="evenodd" className="card" />}</g>)}
        {hang === 'holes' && string}
      </g>; })}
      {/* The flap lies behind once it is folded. */}
      <clipPath id="below"><rect x={-height} y="0" width={height * 5} height={height * 3} /></clipPath>
    </svg>
  );
}
/** A short bunting for the start page */
export function BannerSample() {
  const [p, setP] = useState<BannerPicture | null>(null), text = t('HURRA', 'HOORAY');
  useEffect(() => { let live = true; void call<BannerPicture>('banner.picture', { banner: { ...START, kind: 'pennants', text, colors: ['#d4202f', '#ffc72c', '#1f62c4'] }, sheet: { w: 297, h: 420 } }).then((r) => { if (live) setP(r); }, () => {}); return () => { live = false; }; }, [text]);
  return <BannerView items={p?.items ?? []} height={START.height} hang="holes" small />;
}
const HANGS: Record<Hang, string> = { holes: 'M4 8H36V30H4ZM9 12a2 2 0 1 0 .01 0ZM31 12a2 2 0 1 0 .01 0Z', tab: 'M9 2H31V8H36V30H4V8H9Z' };
const HangPic = ({ id }: { id: Hang }) => <><svg viewBox="0 0 40 32" aria-hidden="true"><path d={HANGS[id]} fillRule="evenodd" />{id === 'tab' && <path d="M9 8H31" className="fold" />}</svg>{id === 'holes' ? t('Löcher', 'Holes') : t('Lasche', 'Flap')}</>;
const SHAPES: Record<PennantShape, string> = { triangle: 'M4 4H36L20 30Z', swallow: 'M8 3H32V30L20 23L8 30Z', square: 'M8 3H32V30H8Z', round: 'M8 3H32V18A12 12 0 0 1 8 18Z' };

export function BannerDialog({ top }: { top: ReactNode }) {
  const paper = usePaper(), [q, setQ] = useState<BannerSpec>(() => specOf(BANNERS[0], START)), [from, setFrom] = useState(BANNERS[0].id), [pic, setPic] = useState<{ p: BannerPicture; height: number; hang: Hang } | null>(null), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false), [samples, setSamples] = useState<Record<string, BannerPicture>>({});
  const set = (p: Partial<BannerSpec>) => setQ({ ...q, ...p }), close = () => ui.set({ dialog: null }), plain = q.kind === 'pennants' && !q.text.trim(), auto = holeOf({ height: q.height }), key = JSON.stringify([q, paper.size]);
  useEffect(() => { let live = true; for (const b of BANNERS) void call<BannerPicture>('banner.picture', { banner: { ...specOf(b, START), text: say(b.text).slice(0, 5), count: 3 }, sheet: { w: 297, h: 420 } }).then((p) => { if (live) setSamples((s) => ({ ...s, [b.id]: p })); }, () => {}); return () => { live = false; }; }, []);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => void call<BannerPicture>('banner.picture', { banner: q, sheet: paper.size }).then((p) => { if (live) { setPic({ p, height: q.height, hang: q.hang }); setWrong(''); } }, (e) => { if (live) setWrong(pickLang((e as Error).message)); }), 150);
    return () => { live = false; clearTimeout(timer); };
  }, [key]);
  const toggle = (hex: string) => set({ colors: q.colors.includes(hex) ? (q.colors.length > 1 ? q.colors.filter((c) => c !== hex) : q.colors) : [...q.colors, hex].slice(-MAX_COLORS) });
  const create = async () => {
    setBusy(true);
    try {
      const r = await call<{ sheets: number }>('banner', { banner: q, sheet: paper.size, material: paper.paper[0], title: plain ? t('Wimpelkette', 'Bunting') : q.text.trim() });
      ui.set({ dialog: null, home: false, mode: 'design' });
      if (r.sheets > 1) toast(t(`${r.sheets} Bögen, jeder in einem eigenen Tab`, `${r.sheets} sheets, each in a tab of its own`));
    } catch (e) { setWrong(pickLang((e as Error).message)); }
    setBusy(false);
  };
  const n = pic?.p.sheets.length ?? 0, long = pic ? (pic.p.length / 1000).toFixed(2).replace('.', t(',', '.')) : '', used = [...new Set(pic?.p.sheets.map((s) => s.color))];
  return (
    <Dialog tone="wide" title={t('Etiketten, Schilder und Girlanden', 'Labels, signs and banners')} onClose={close} actions={<>
      <p className="note">{!wrong && pic && (n === 1 ? t(`Ein Bogen, aufgehängt ${long} m lang`, `One sheet, ${long} m long when hung`) : t(`${n} Bögen, aufgehängt ${long} m lang`, `${n} sheets, ${long} m long when hung`))}</p>
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      <button type="button" className="primary" disabled={!!wrong || !pic || busy} onClick={() => void create()}>{t('Girlande anlegen', 'Create banner')}</button></>}>
      <div className="banner-top">{top}<p className="note">{t('Idee:', 'Idea:')} <a href="https://snip-and-string.com/" target="_blank" rel="noreferrer">Snip &amp; String</a></p></div>
      <div className="box-kinds six" role="group" aria-label={t('Anlass', 'Occasion')}>{BANNERS.map((b) => <button type="button" key={b.id} aria-pressed={from === b.id} onClick={() => { setFrom(b.id); setQ(specOf(b, q)); }}>{samples[b.id] ? <BannerView items={samples[b.id].items} height={100} hang="holes" small /> : <svg aria-hidden="true" />}<span>{say(b.name)}</span></button>)}</div>
      <div className="box">
        <div className="box-form">
          <div className="field stack banner-text"><label htmlFor="banner-text">{t('Text', 'Text')}</label><div><input id="banner-text" value={q.text} maxLength={MAX_LETTERS} placeholder={q.kind === 'pennants' ? t('Ohne Text nur Wimpel', 'Plain pennants without text') : ''} onChange={(e) => set({ text: e.target.value })} />{['♥', '★'].map((c) => <button type="button" key={c} aria-label={c === '♥' ? t('Herz anhängen', 'Add a heart') : t('Stern anhängen', 'Add a star')} onClick={() => set({ text: `${q.text}${q.text && !q.text.endsWith(' ') && q.kind === 'letters' ? ' ' : ''}${c}` })}>{c}</button>)}</div></div>
          <Choice label={t('Art', 'Kind')} options={[['letters', t('Buchstaben', 'Letters')], ['pennants', t('Wimpel', 'Pennants')]]} value={q.kind} onPick={(v) => set({ kind: v as BannerKind })} />
          {q.kind === 'pennants' && <Choice label={t('Form', 'Shape')} className="pics four" options={PENNANTS.map((p) => [p.id, <svg key="p" viewBox="0 0 40 32" role="img" aria-label={say(p.name)}><path d={SHAPES[p.id]} /></svg>])} value={q.shape} onPick={(v) => set({ shape: v as PennantShape })} />}
          <Choice label={t('Aufhängen', 'Hanging')} className="pics" options={(['holes', 'tab'] as const).map((h) => [h, <HangPic key={h} id={h} />])} value={q.hang} onPick={(v) => set({ hang: v as Hang })} />
          <div className="row2"><Num label={t('Höhe', 'Height')} value={q.height} min={BANNER_HEIGHT.min} max={BANNER_HEIGHT.max} step={5} onChange={(height) => set({ height })} />{plain && <Num label={t('Anzahl', 'Number')} value={q.count} unit="" min={1} max={MAX_LETTERS} digits={0} onChange={(v) => set({ count: Math.round(v) })} />}</div>
          {!plain && <Choice label={t('Schrift', 'Font')} className="chips fonts" options={BANNER_FONTS.map((f) => [f, f, { fontFamily: `"${f}"` }])} value={q.font} onPick={(font) => set({ font })} />}
          <div className="field stack"><span>{t('Farben im Wechsel', 'Colours in turn')}</span><div className="swatches" role="group" aria-label={t('Farben im Wechsel', 'Colours in turn')}>{FILMS.map((c) => <button type="button" key={c.hex} aria-pressed={q.colors.includes(c.hex)} title={say(c)} aria-label={say(c)} style={{ background: c.hex }} onClick={() => toggle(c.hex)} />)}</div></div>
          {q.kind === 'pennants' && !plain && <div className="field stack"><span>{t('Buchstaben zum Aufkleben', 'Letters to glue on')}</span><Swatches list={FILMS} value={q.ink} label={t('Buchstaben zum Aufkleben', 'Letters to glue on')} onPick={(ink) => set({ ink })} /></div>}
          <PaperFields paper={paper} />
          {q.hang === 'holes' && <details><summary>{t('Löcher anpassen', 'Adjust the holes')}</summary><div className="row2"><Num label={t('Durchmesser', 'Diameter')} value={q.hole ?? auto.hole} min={1.5} max={15} step={0.5} onChange={(hole) => set({ hole })} /><Num label={t('Abstand zum Rand', 'Distance to the edge')} value={q.edge ?? auto.edge} min={1.5} max={20} step={0.5} onChange={(edge) => set({ edge })} /></div></details>}
        </div>
        <div className="box-stage banner">
          {wrong ? <div className="note warn" role="alert"><p>{wrong}</p></div> : pic && <>
            <BannerView items={pic.p.items} height={pic.height} hang={pic.hang} />
            {pic.p.notes.map((x) => <div className="note tip" key={x.en}><p>{say(x)}</p>{/\p{Ll}/u.test(q.text) && <button type="button" onClick={() => set({ text: q.text.replace(/ß/g, 'ẞ').toLocaleUpperCase() })}>{t('In Großbuchstaben', 'Use capitals')}</button>}</div>)}
            <div className="box-sheets">{pic.p.sheets.slice(0, 8).map((s, i) => <svg key={i} viewBox={`-1 -1 ${paper.size.w + 2} ${paper.size.h + 2}`} role="img" aria-label={t(`Bogen ${i + 1}`, `Sheet ${i + 1}`)}><rect width={paper.size.w} height={paper.size.h} /><path d={s.d} fill={s.color} stroke={lineColor(s.color)} fillRule="evenodd" /></svg>)}{n > 8 && <span>+{n - 8}</span>}</div>
            <p className="note">{t(`Karton in ${used.map(colorSay).join(', ')}`, `Card in ${used.map(colorSay).join(', ')}`)}</p></>}
        </div>
      </div>
    </Dialog>
  );
}
