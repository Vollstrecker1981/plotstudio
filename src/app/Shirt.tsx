import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Shirt as ShirtIcon } from 'lucide-react';
import type { Doc, MatKind, ShirtPlace, ShirtSetup } from '../core/types';
import { scaleAbout, translate } from '../core/geometry';
import { fullMats, MATS, sheetLimit } from '../core/machines';
import { findMaterial } from '../core/materials';
import { FILMS, isDark, nearestFilm, SHIRT_COLORS } from '../core/films';
import { CAP, capSpot, capWidth, DEFAULT_SHIRT, facets, findShirt, isBack, onShirt, PLACES, pressBox, SHIRTS, shirtShape, shirtSpot, usualTop, usualWidth, wearers, withSize, type Film, type Wearer } from '../core/shirt';
import { findTee, TEE_FIELDS, TEE_FONTS, TEES, teeSpec, type Role, type TeePicture, type TeeSpec } from '../core/tees';
import { parsePlayers, type Player } from '../core/team';
import { cleanPress, pressFilms, pressOf, pressSteps, type Press } from '../core/press';
import { act, app, call, dispatch, lang, matName, explain, plotter, say, t, toast } from './api';
import { ui } from './ui';
import { Dialog, Num, Swatches, Toggle } from './controls';
import { Glitter } from './Film';
import { MotifPic, MotifPicker, useMotifs } from './Motifs';

export interface Films { films: Film[]; w: number; h: number }
function FilmView({ f }: { f: Film }) {
  const id = useId(), style = f.ink ? { mixBlendMode: 'multiply' as const } : undefined, im = f.image;
  if (f.stones) return <Gems color={f.color} d={f.d} stones={f.stones} />;
  if (!im) return <><path d={f.d} fill={f.color} fillRule="evenodd" style={style} />{f.glitter && <Glitter d={f.d} id={id} />}</>;
  return <g clipPath={im.clip ? `url(#${id})` : undefined} style={style}>{im.clip && <clipPath id={id}><path d={im.clip} clipRule="evenodd" /></clipPath>}<image href={im.href} width={im.w} height={im.h} preserveAspectRatio="none" transform={`matrix(${im.matrix.join(' ')})`} /></g>;
}
function Gems({ color, d, stones }: { color: string; d: string; stones: NonNullable<Film['stones']> }) {
  const g = useMemo(() => facets(stones), [stones]);
  return <g className="gems"><path d={d} fill={color} /><path d={g.dark} fill="#000" fillOpacity=".34" /><path d={g.light} fill="#fff" fillOpacity=".5" /><path d={g.top} fill="#fff" fillOpacity=".22" /><path d={g.spark} fill="#fff" /></g>;
}
const Art = ({ art, at, children }: { art: Films; at: { x: number; y: number; angle: number }; children?: ReactNode }) => <g transform={`translate(${at.x} ${at.y}) rotate(${at.angle}) translate(${-art.w / 2} ${-art.h / 2})`}>{[...art.films].reverse().map((f, i) => <FilmView key={i} f={f} />)}{children}</g>;
/** A cap from the front, in true proportion as well */
function CapView({ color, art, label }: { color: string; art: Films | null; label?: string }) {
  const line = isDark(color) ? 'rgb(255 255 255 / .28)' : 'rgb(0 0 0 / .22)', v = CAP.box;
  return (
    <svg className="shirt" viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <g fill={color} stroke="rgb(0 0 0 / .3)" strokeWidth=".9"><ellipse cy="3" {...CAP.button} /><path d={CAP.crown} /><path d={CAP.brim} /></g>
      <path d={CAP.brim} fill="rgb(0 0 0 / .12)" />
      <g fill="none" stroke={line} strokeWidth=".8"><path d={CAP.seams} />{CAP.holes.map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.2" />)}</g>
      {art && <Art art={art} at={capSpot(art)} />}
    </svg>
  );
}
const Wear = ({ s, ...p }: { s: ShirtSetup; art: Films | null; close?: boolean; label?: string }) => (s.item === 'cap' ? <CapView color={s.color} art={p.art} label={p.label} /> : <ShirtView size={s.size} place={s.place} color={s.color} top={s.top} {...p} />);
/** A shirt with the design on it, everything in true proportion. `close` shows only the upper part. */
export function ShirtView({ size, place, color, art, top, close, label, children }: { size: string; place: ShirtPlace; color: string; art: Films | null; top?: number; close?: boolean; label?: string; children?: ReactNode }) {
  const z = findShirt(size) ?? findShirt(DEFAULT_SHIRT)!, s = useMemo(() => shirtShape(z, isBack(place)), [z, place]), at = art && shirtSpot(z, place, art, top), line = isDark(color) ? 'rgb(255 255 255 / .28)' : 'rgb(0 0 0 / .22)';
  const v = close ? { x: -0.56 * z.w, y: -0.02 * z.w, w: 1.12 * z.w, h: 0.98 * z.w } : s.box;
  return (
    <svg className="shirt" viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {s.inside && <><path d={s.inside} fill={color} /><path d={s.inside} fill="rgb(0 0 0 / .28)" /></>}
      <path d={s.outline} fill={color} stroke="rgb(0 0 0 / .3)" strokeWidth={z.w / 260} />
      <path d={s.band + s.seams + s.hem} fill="none" stroke={line} strokeWidth={z.w / 260} />
      {art && at && <Art art={art} at={at}>{children}</Art>}
    </svg>
  );
}

const Fonts = ({ value, onPick }: { value: string; onPick: (f: string) => void }) => (
  <div className="chips fonts" role="group" aria-label={t('Schrift', 'Font')}>{TEE_FONTS.map((f) => <button type="button" key={f} className={f === value ? 'on' : ''} aria-pressed={f === value} style={{ fontFamily: `"${f}"` }} onClick={() => onPick(f)}>{f}</button>)}</div>
);
const Sizes = ({ value, onPick, label = t('Shirtgröße', 'Shirt size') }: { value: string; onPick: (v: string) => void; label?: string }) => (
  <label className="field"><span>{label}</span><select value={value} onChange={(e) => onPick(e.target.value)}>
    <optgroup label={t('Erwachsene', 'Adults')}>{SHIRTS.filter((s) => !s.kids).map((s) => <option key={s.id}>{s.id}</option>)}</optgroup>
    <optgroup label={t('Kinder', 'Children')}>{SHIRTS.filter((s) => s.kids).map((s) => <option key={s.id}>{s.id}</option>)}</optgroup>
  </select></label>
);
const Places = ({ value, onPick }: { value: ShirtPlace; onPick: (v: ShirtPlace) => void }) => (
  <div className="chips" role="group" aria-label={t('Stelle auf dem Shirt', 'Place on the shirt')}>{(Object.keys(PLACES) as ShirtPlace[]).map((p) => <button type="button" key={p} className={p === value ? 'on' : ''} aria-pressed={p === value} onClick={() => onPick(p)}>{say(PLACES[p])}</button>)}</div>
);
const Part = ({ title, children }: { title: string; children: ReactNode }) => <div className="part"><h3>{title}</h3>{children}</div>;
export const colorSay = (hex: string) => say(nearestFilm(hex));

/** What the templates look like is worked out once per language, card by card. */
const shown = new Map<string, TeePicture>();
function useCards() {
  const [, tick] = useState(0);
  useEffect(() => {
    let live = true;
    void (async () => { for (const x of TEES) { const key = `${lang()}|${x.id}`; if (shown.has(key)) continue; const p = await act<TeePicture>('tee.picture', teeSpec(x, lang())); if (!live) return; if (p) { shown.set(key, p); tick((n) => n + 1); } } })();
    return () => { live = false; };
  }, []);
  return (id: string) => shown.get(`${lang()}|${id}`) ?? null;
}
/** For the card on the start page */
export function TeeSample({ id }: { id: string }) {
  const x = findTee(id)!, [p, setP] = useState<TeePicture | null>(shown.get(`${lang()}|${id}`) ?? null);
  useEffect(() => { if (!p) void act<TeePicture>('tee.picture', teeSpec(x, lang())).then((r) => { if (r) { shown.set(`${lang()}|${id}`, r); setP(r); } }); }, []);
  return <ShirtView size="M" place="chest" color={x.shirt} art={p} />;
}

type Spec = Required<Omit<TeeSpec, 'width'>> & { width?: number };
const ROLES: Record<Role, () => string> = { motif: () => t('Motiv', 'Motif'), m0: () => t('Motiv, Farbe 1', 'Motif, colour 1'), m1: () => t('Motiv, Farbe 2', 'Motif, colour 2'), m2: () => t('Motiv, Farbe 3', 'Motif, colour 3'), text: () => t('Schrift', 'Lettering'), second: () => t('Zweite Schrift', 'Second lettering'), shape: () => t('Fläche', 'Area') };
export function TeeDialog() {
  const [tab, setTab] = useState<'tees' | 'team'>('tees'), [spec, setSpec] = useState<Spec | null>(null), [team, setTeam] = useState<{ go: () => void; n: number } | null>(null), [wrong, setWrong] = useState(''), card = useCards();
  const [view, setView] = useState<'edit' | 'motif'>('edit'), [picture, setPicture] = useState<(TeePicture & { max: number }) | null>(null), close = () => ui.set({ dialog: null });
  const set = (p: Partial<Spec>) => { setWrong(''); setSpec((s) => s && { ...s, ...p }); }, key = spec && JSON.stringify(spec);
  useEffect(() => {
    if (!spec) { setPicture(null); return; }
    let live = true;
    const timer = setTimeout(() => void call('tee.picture', spec).then((r) => { if (live) { setPicture(r as never); setWrong(''); } }, (e: unknown) => { if (live) { setPicture(null); setWrong(explain(e)); } }), picture ? 150 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [key]);
  const done = () => ui.set({ dialog: null, home: false, mode: 'design' });
  const make = async () => {
    const tee = findTee(spec!.template)!, title = spec!.texts.map((x) => x.trim()).filter(Boolean).join(' ') || say(tee.name);
    try { await call('tee', { ...spec!, width: Math.min(width, picture!.max ?? width), title }); done(); } catch (e) { setWrong(explain(e)); }
  };
  const blank = async () => { await act('tee.blank', { title: t('T-Shirt', 'T-shirt'), shirt: { size: DEFAULT_SHIRT, place: 'chest', color: SHIRT_COLORS[0].hex } satisfies ShirtSetup }); done(); };
  const width = spec?.width ?? Math.round(Math.min(picture?.w ?? 0, picture?.max ?? 9999));
  if (spec && view === 'motif') return (
    <Dialog key="motif" tone="wide" title={t('Motiv wählen', 'Choose a motif')} onClose={() => setView('edit')} actions={<>{TEE_FIELDS[findTee(spec.template)!.layout].texts.length > 0 && spec.motif && <button type="button" onClick={() => { set({ motif: null }); setView('edit'); }}>{t('Ohne Motiv', 'No motif')}</button>}<button type="button" onClick={() => setView('edit')}>{t('Zurück', 'Back')}</button></>}>
      <MotifPicker colourful={spec.colourful} picked={spec.motif} onColourful={(colourful) => set({ colourful })} onPick={(m) => { set({ motif: m.id, colors: Object.fromEntries(Object.entries(spec.colors).filter(([r]) => !/^m\d$/.test(r))) }); setView('edit'); }} />
    </Dialog>);
  if (spec) return (
    <Dialog key="edit" tone="wide" title={say(findTee(spec.template)!.name)} onClose={close} actions={<>
      <p className="note">{picture && (picture.films.length > 1 ? t(`${picture.films.length} Folien: ${picture.films.map((f) => colorSay(f.color)).join(', ')}`, `${picture.films.length} films: ${picture.films.map((f) => colorSay(f.color)).join(', ')}`) : t(`Eine Folie: ${colorSay(picture.films[0].color)}`, `One film: ${colorSay(picture.films[0].color)}`))}</p>
      <button type="button" onClick={() => setSpec(null)}>{t('Andere Vorlage', 'Other template')}</button>
      <button type="button" className="primary" disabled={!picture} onClick={() => void make()}>{t('Projekt anlegen', 'Create project')}</button></>}>
      <TeeEditor spec={spec} set={set} picture={picture && { ...picture, max: picture.max ?? 9999 }} width={width} wrong={wrong} onMotif={() => setView('motif')} />
    </Dialog>);
  return (
    <Dialog key="start" tone="wide" title={t('T-Shirts', 'T-shirts')} onClose={close} actions={<>
      <p className="note">{tab === 'tees' ? t('Such dir eine Vorlage aus. Texte, Motiv und Farben änderst du danach.', 'Pick a template. You can change texts, motif and colours next.') : wrong || (team ? '' : t('Schreib pro Zeile eine Person.', 'Write one person per line.'))}</p>
      {tab === 'tees' && <button type="button" onClick={() => void blank()}>{t('Leeres Shirt', 'Empty shirt')}</button>}
      <button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button>
      {tab === 'team' && <button type="button" className="primary" disabled={!team} onClick={() => team?.go()}>{team && team.n > 1 ? t(`${team.n} Shirts anlegen`, `Create ${team.n} shirts`) : t('Anlegen', 'Create')}</button>}</>}>
      <div className="chips sections" role="tablist">{([['tees', t('Vorlagen', 'Templates')], ['team', t('Namen und Nummern', 'Names and numbers')]] as const).map(([id, label]) => <button type="button" key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { setTab(id); setWrong(''); }}>{label}</button>)}</div>
      {tab === 'tees' ? <div className="tees">{TEES.map((x) => <button type="button" key={x.id} onClick={() => { setPicture(card(x.id) as never); setView('edit'); setSpec(teeSpec(x, lang())); }}><ShirtView close size={x.kids ? '110/116' : 'M'} place={x.place ?? 'chest'} color={x.shirt} art={card(x.id)} /><span>{say(x.name)}</span></button>)}</div>
        : <Team onReady={setTeam} onWrong={setWrong} onDone={done} />}
    </Dialog>
  );
}
function TeeEditor({ spec, set, picture, width, wrong, onMotif }: { spec: Spec; set: (p: Partial<Spec>) => void; picture: (TeePicture & { max: number }) | null; width: number; wrong: string; onMotif: () => void }) {
  const tee = findTee(spec.template)!, fields = TEE_FIELDS[tee.layout], z = findShirt(spec.size)!, motifs = useMotifs(), m = motifs?.find((x) => x.id === spec.motif), [open, setOpen] = useState<Role | null>(null);
  const roles = picture ? (['text', 'second', 'shape', 'motif', 'm0', 'm1', 'm2'] as Role[]).filter((r) => picture.colors[r]) : [], tight = !!picture && width > picture.max;
  return (
    <div className="tee">
      <div className="tee-view"><ShirtView size={spec.size} place={spec.place} color={spec.shirt} art={picture} label={t('So sieht das Shirt aus', 'How the shirt will look')} /></div>
      <div className="tee-form">
        <Part title={t('Motiv und Text', 'Motif and text')}>
          {fields.texts.map((f, i) => <label className="field" key={i}><span>{say(f)}</span><input type="text" maxLength={60} value={spec.texts[i] ?? ''} onChange={(e) => { const texts = [...spec.texts]; while (texts.length < fields.texts.length) texts.push(''); texts[i] = e.target.value; set({ texts }); }} /></label>)}
          {fields.motif && <div className="field"><span>{t('Motiv', 'Motif')}</span><button type="button" className="motif-btn" onClick={onMotif}>{m ? <><MotifPic m={m} colourful={spec.colourful && !!m.s} />{say(m)}</> : t('Motiv wählen', 'Choose a motif')}</button></div>}
          {fields.texts.length > 0 && <Fonts value={spec.font} onPick={(font) => set({ font })} />}
        </Part>
        <Part title={t('Farben', 'Colours')}>
          <div className="field"><span>{t('Shirt', 'Shirt')}</span></div>
          <Swatches free list={SHIRT_COLORS} value={spec.shirt} label={t('Farbe des Shirts', 'Shirt colour')} onPick={(shirt) => set({ shirt })} />
          <div className="roles">{roles.map((r) => <button type="button" key={r} aria-expanded={open === r} className={open === r ? 'on' : ''} onClick={() => setOpen(open === r ? null : r)}><i style={{ background: picture!.colors[r] }} />{ROLES[r]()}</button>)}</div>
          {open && picture?.colors[open] && <Swatches free list={FILMS} value={picture.colors[open]!} label={ROLES[open]()} onPick={(c) => set({ colors: { ...spec.colors, [open]: c } })} />}
        </Part>
        <Part title={t('Größe und Stelle', 'Size and place')}>
          <Places value={spec.place} onPick={(place) => set({ place, width: undefined })} />
          <div className="row2 sized"><Sizes value={spec.size} onPick={(size) => set({ size, width: undefined })} /><Num label={t('Breite', 'Width')} value={width} digits={0} step={5} min={20} max={600} onChange={(v) => set({ width: v })} /></div>
          {tight && <p className="note warn">{t(`Dein Plotter schafft hier höchstens ${Math.round(picture!.max)} mm am Stück. So breit wird das Motiv.`, `Your cutter can make ${Math.round(picture!.max)} mm in one piece here. The design will be that wide.`)}</p>}
          {spec.width !== undefined && !tight && Math.abs(spec.width - usualWidth(z, spec.place)) > 30 && <p className="note">{t(`Üblich sind hier etwa ${usualWidth(z, spec.place)} mm.`, `About ${usualWidth(z, spec.place)} mm is usual here.`)}</p>}
        </Part>
        {wrong && <p className="note warn" role="alert">{wrong}</p>}
      </div>
    </div>
  );
}

const PREVIEWS = 12;
function Team({ onReady, onWrong, onDone }: { onReady: (v: { go: () => void; n: number } | null) => void; onWrong: (s: string) => void; onDone: () => void }) {
  const mats = fullMats(plotter()), now = app.get().doc!.job.mat;
  const [text, setText] = useState(''), [font, setFont] = useState('Bebas Neue'), [color, setColor] = useState('#ffffff'), [border, setBorder] = useState<string | null>(null), [shirt, setShirt] = useState(SHIRT_COLORS[3].hex), [height, setHeight] = useState(200), [size, setSize] = useState(DEFAULT_SHIRT), [mat, setMat] = useState<MatKind>(now), most = sheetLimit('none', plotter()), [film, setFilm] = useState({ w: now === 'none' ? app.get().doc!.job.media.w : most.w, l: 1000 }), [open, setOpen] = useState<'color' | 'border' | 'shirt' | null>(null);
  const players = useMemo(() => parsePlayers(text), [text]), list: Player[] = players.length ? players : [{ name: t('Emma', 'Emma'), number: '7', size: '' }];
  const spec = { font, color, border, height, size, shirt }, key = JSON.stringify([spec, list]);
  const [pics, setPics] = useState<((Films & { size: string }) | null)[]>([]);
  useEffect(() => { let live = true; const timer = setTimeout(() => void act<typeof pics>('team.picture', { ...spec, players: list.slice(0, PREVIEWS) }).then((r) => { if (live && r) setPics(r); }), 200); return () => { live = false; clearTimeout(timer); }; }, [key]);
  useEffect(() => {
    onWrong('');
    onReady(!players.length ? null : { n: players.length, go: () => void (async () => {
      let r: { sheets: number; film?: number };
      try { r = (await call('team', { ...spec, players, ...(mat === 'none' ? { roll: film } : { mat }), title: t('Trikot', 'Jersey') })) as typeof r; } catch (e) { onWrong(explain(e)); return; }
      onDone();
      if (r.film) { const m = (r.film / 1000).toLocaleString(lang(), { maximumFractionDigits: 2 }), two = border ? t(' je Farbe', ' per colour') : ''; toast(r.sheets > 1 ? t(`${players.length} Shirts auf ${r.sheets} Stücken, zusammen ${m} m Folie${two}`, `${players.length} shirts on ${r.sheets} pieces, ${m} m of film${two} altogether`) : t(`${players.length} Shirts brauchen ${m} m Folie${two}`, `${players.length} shirts need ${m} m of film${two}`)); }
      else if (r.sheets > 1) toast(t(`${players.length} Shirts auf ${r.sheets} Bögen, jeder in einem eigenen Tab`, `${players.length} shirts on ${r.sheets} sheets, each in a tab of its own`));
    })() });
  }, [key, mat, film]);
  useEffect(() => () => onReady(null), []);
  const dot = (id: typeof open, c: string, label: string) => <button type="button" aria-expanded={open === id} className={open === id ? 'on' : ''} onClick={() => setOpen(open === id ? null : id)}><i style={{ background: c }} />{label}</button>;
  return (
    <div className="tee team">
      <div className="tee-form">
        <label className="field names"><span>{t('Name, Nummer, Größe', 'Name, number, size')}</span><textarea rows={5} value={text} placeholder={t('Emma, 7, 128\nLukas, 10, 140\nJana, 23, M', 'Emma, 7, 128\nLucas, 10, 140\nJana, 23, M')} onChange={(e) => setText(e.target.value)} /></label>
        <p className="note">{t('Eine Person pro Zeile, auch aus einer Tabelle eingefügt. Nummer oder Größe darf fehlen.', 'One person per line, also pasted from a spreadsheet. Number or size may be missing.')}</p>
        <Fonts value={font} onPick={setFont} />
        <div className="roles">{dot('color', color, t('Schrift', 'Lettering'))}{border && dot('border', border, t('Rand', 'Border'))}{dot('shirt', shirt, t('Shirt', 'Shirt'))}</div>
        {open === 'color' && <Swatches free list={FILMS} value={color} label={t('Schrift', 'Lettering')} onPick={setColor} />}
        {open === 'border' && border && <Swatches free list={FILMS} value={border} label={t('Rand', 'Border')} onPick={setBorder} />}
        {open === 'shirt' && <Swatches free list={SHIRT_COLORS} value={shirt} label={t('Shirt', 'Shirt')} onPick={setShirt} />}
        <Toggle label={t('Rand in zweiter Farbe', 'Border in a second colour')} checked={!!border} onChange={(on) => { setBorder(on ? (color === '#111111' ? '#ffffff' : '#111111') : null); setOpen(on ? 'border' : null); }} />
        <div className="row2 sized"><Num label={t('Höhe der Nummer', 'Number height')} value={height} digits={0} step={10} min={20} max={400} onChange={setHeight} /><Sizes label={t('Sonst Größe', 'Otherwise size')} value={size} onPick={setSize} /></div>
        <p className="note">{t('Die Höhe gilt für Größe M. Kleinere Shirts bekommen kleinere Nummern.', 'The height is for size M. Smaller shirts get smaller numbers.')}</p>
        <label className="field"><span>{t('Folie', 'Film')}</span><select value={mat} onChange={(e) => setMat(e.target.value as MatKind)}>{mats.map((m) => <option key={m} value={m}>{t(`Auf der Matte ${matName(m)}`, `On the ${matName(m)} mat`)}</option>)}<option value="none">{t('Von der Rolle, ohne Matte', 'From the roll, no mat')}</option></select></label>
        {mat === 'none' && <><div className="row2 sized"><Num label={t('Breite der Folie', 'Width of the film')} value={film.w} min={50} max={most.w} onChange={(w) => setFilm({ ...film, w })} /><Num label={t('Höchstens am Stück', 'Longest piece')} value={film.l} digits={0} step={100} min={100} max={most.h} onChange={(l) => setFilm({ ...film, l })} /></div>
          <p className="note">{t('Mehr verteilt PlotStudio auf mehrere Stücke. Sehr lange Bahnen können beim Schneiden schief laufen.', 'PlotStudio splits anything longer into several pieces. Very long ones can drift while cutting.')}</p></>}
      </div>
      <div className={list.length === 1 ? 'team-view one' : 'team-view'}>{list.slice(0, PREVIEWS).map((p, i) => <figure key={i} className={players.length ? '' : 'sample'}><ShirtView size={p.size || size} place="back" color={shirt} art={pics[i] ?? null} label={`${p.name} ${p.number}`} /><figcaption>{[p.name, p.number].filter(Boolean).join(' ')} <small>{p.size || size}</small></figcaption></figure>)}{list.length > PREVIEWS && <p className="note">{t(`und ${list.length - PREVIEWS} weitere`, `and ${list.length - PREVIEWS} more`)}</p>}</div>
    </div>
  );
}

/** The open design as it will lie on the shirt */
function useDesign(doc: Doc, who?: Wearer): (Films & { x: number; y: number }) | null {
  const sublimation = doc.job.materialId === 'sublimation';
  return useMemo(() => {
    const mine = who && new Set(who.objects), on = new Set(doc.layers.filter((l) => l.visible && l.side !== 'back').map((l) => l.id));
    return onShirt(doc, doc.objects.filter((o) => on.has(o.layerId) && (!mine || mine.has(o))), sublimation);
  }, [doc.objects, doc.layers, who, sublimation]);
}
const useWearers = (doc: Doc) => useMemo(() => wearers(doc), [doc.objects]);
/** Stones are mostly set on dark fabric, and only there you see them sparkle. */
const shirtOf = (doc: Doc): ShirtSetup => doc.job.shirt ?? { size: DEFAULT_SHIRT, place: 'chest', color: SHIRT_COLORS[doc.objects.some((o) => o.stones) ? 1 : 0].hex };
/** Only in projects that are pressed onto something */
export function ShirtSection() {
  const doc = app.use().doc!, team = useWearers(doc), art = useDesign(doc, team[0]), own = shirtOf(doc), s: ShirtSetup = team.length ? { ...own, item: undefined, size: team[0].size } : own, cap = s.item === 'cap';
  if (!doc.job.shirt && findMaterial(doc.job.materialId, app.get().config?.custom).group !== 'htv' && !doc.objects.some((o) => o.stones)) return null;
  return (
    <section>
      <header><h3>{cap ? t('Cap', 'Cap') : t('T-Shirt', 'T-shirt')}</h3></header>
      <button type="button" className="shirt-btn" onClick={() => ui.set({ dialog: 'shirt' })}><Wear close s={s} art={art} /><span><b>{cap ? t('Vorschau auf dem Cap', 'Preview on the cap') : t('Vorschau auf dem Shirt', 'Preview on the shirt')}</b><small>{cap ? art && `${Math.round(art.w)} mm` : <>{team.length ? t(`${team.length} Shirts`, `${team.length} shirts`) : s.size}, {say(PLACES[s.place])}{!team.length && art && `, ${Math.round(art.w)} mm`}</>}</small></span></button>
    </section>
  );
}
export function ShirtDialog() {
  const doc = app.use().doc!, team = useWearers(doc), [whose, setWhose] = useState(''), who = team.find((w) => w.id === whose) ?? team[0], art = useDesign(doc, who), own = shirtOf(doc), s: ShirtSetup = who ? { ...own, item: undefined, size: who.size } : own, cap = s.item === 'cap', z = findShirt(s.size) ?? findShirt(DEFAULT_SHIRT)!, close = () => ui.set({ dialog: null }), usual = cap && art ? capWidth(art) : usualWidth(z, s.place);
  const crowd = !!who && !!art && team.some((w) => { const b = w !== who && pressBox(w.objects); return b && b.x < art.x + art.w - 0.5 && art.x < b.x + b.w - 0.5 && b.y < art.y + art.h - 0.5 && art.y < b.y + b.h - 0.5; });
  const set = (p: Partial<ShirtSetup>) => void dispatch({ type: 'job', patch: { shirt: { ...own, ...p } } });
  const setSize = (size: string) => (who ? void dispatch(...who.objects.filter((o) => o.groupId === who.id).map((o) => ({ type: 'update' as const, ids: [o.id], patch: { name: withSize(o.name, size) } }))) : set({ size }));
  // Everything that ends up on the shirt grows together, and stays on the mat where it can.
  const resize = (w: number) => {
    if (!art) return;
    const k = w / art.w, m = doc.job.media, on = new Set(doc.layers.filter((l) => l.visible).map((l) => l.id)), ids = (who?.objects ?? doc.objects).filter((o) => on.has(o.layerId)).map((o) => o.id);
    const slide = (at: number, len: number, room: number) => (at + len > room ? Math.max(0, (room - len) / 2) - at : 0);
    void dispatch({ type: 'transform', ids, matrix: scaleAbout(k, k, art.x, art.y) }, { type: 'transform', ids, matrix: translate(slide(art.x, art.w * k, m.w), slide(art.y, art.h * k, m.h)) });
  };
  return (
    <Dialog tone="wide" title={cap ? t('Vorschau auf dem Cap', 'Preview on the cap') : t('Vorschau auf dem Shirt', 'Preview on the shirt')} onClose={close} actions={<button type="button" className="primary" onClick={close}>{t('Fertig', 'Done')}</button>}>
      <div className="tee">
        <div className="tee-view"><Wear s={s} art={art} label={cap ? t('So sieht das Cap aus', 'How the cap will look') : t('So sieht das Shirt aus', 'How the shirt will look')} /></div>
        <div className="tee-form">
          {who && <Part title={t(`${team.length} Shirts auf diesem Bogen`, `${team.length} shirts on this sheet`)}>
            <div className="chips wearers" role="group" aria-label={t('Shirt ansehen', 'Shirt to look at')}>{team.map((w) => <button type="button" key={w.id} className={w === who ? 'on' : ''} aria-pressed={w === who} onClick={() => setWhose(w.id)}>{w.label} <small>{w.size}</small></button>)}</div>
          </Part>}
          <Part title={cap ? t('Cap', 'Cap') : t('Shirt', 'Shirt')}>
            {!who && <div className="chips" role="group" aria-label={t('Worauf kommt das Motiv?', 'What does the design go on?')}>{([[undefined, t('T-Shirt', 'T-shirt')], ['cap', t('Cap', 'Cap')]] as const).map(([item, label]) => <button type="button" key={label} className={s.item === item ? 'on' : ''} aria-pressed={s.item === item} onClick={() => set({ item })}>{label}</button>)}</div>}
            <Swatches free list={SHIRT_COLORS} value={s.color} label={t('Farbe des Stoffs', 'Fabric colour')} onPick={(color) => set({ color })} />
            {!cap && <Sizes value={s.size} onPick={setSize} />}
          </Part>
          {doc.job.materialId === 'sublimation' && isDark(s.color) && <p className="note warn">{t('Auf dunklem Stoff ist Sublimation kaum zu sehen. Dafür gibt es sublimierbare Flexfolie in Weiß, die zuerst aufs Shirt kommt.', 'Sublimation hardly shows on dark fabric. For that there is white film for sublimation, which goes onto the shirt first.')}</p>}
          {!cap && <Part title={t('Stelle', 'Place')}>
            <Places value={s.place} onPick={(place) => set({ place, top: undefined })} />
            {s.place !== 'sleeve' && <Num label={t('Abstand vom Kragen', 'Distance from the collar')} value={s.top ?? usualTop(z, s.place)} digits={0} step={5} min={0} max={600} onChange={(top) => set({ top })} />}
          </Part>}
          {art ? <Part title={t('Motiv', 'Design')}>
            <Num label={t('Breite', 'Width')} value={art.w} digits={0} step={5} min={10} max={1000} onChange={resize} />
            {!who && Math.abs(art.w - usual) > 10 && <p className="note">{t(`Üblich sind hier etwa ${usual} mm.`, `About ${usual} mm is usual here.`)} <button type="button" className="link" onClick={() => resize(usual)}>{t('Übernehmen', 'Use that')}</button></p>}
            {(art.w > doc.job.media.w || art.h > doc.job.media.h) && <p className="note warn">{t('So passt das Motiv nicht mehr auf das Material.', 'The design no longer fits the material at this size.')}</p>}
            {crowd && <p className="note warn">{t('In dieser Größe überdeckt es ein anderes Shirt auf dem Bogen. Schieb die beiden auseinander.', 'At this size it covers another shirt on the sheet. Move the two apart.')}</p>}
          </Part> : <p className="note">{t('Das Projekt ist noch leer. Sobald ein Motiv da ist, liegt es hier auf dem Shirt.', 'The project is still empty. Your design will show up here on the shirt.')}</p>}
          <p className="note">{t('Die Maße sind typische Werte. Miss lieber an deinem eigenen Stück nach. Die Farben änderst du an den Ebenen.', 'The measures are typical values, so better measure your own piece. Change the colours in the layers.')}</p>
        </div>
      </div>
    </Dialog>
  );
}

const PEELS = (): [Press['peel'], string][] => [['hot', t('Heiß', 'Hot')], ['warm', t('Handwarm', 'Warm')], ['cold', t('Kalt', 'Cold')]];
/** One line below the material */
export function PressLine() {
  const { doc, config } = app.use(), p = pressOf(findMaterial(doc!.job.materialId, config?.custom));
  return p && <p className="note press-line"><ShirtIcon aria-hidden="true" />{t(`Danach ${p.time} s bei ${p.temp} °C pressen.`, `Then press for ${p.time} s at ${p.temp} °C.`)} <button type="button" className="link" onClick={() => ui.set({ dialog: 'press' })}>{t('Anleitung', 'Guide')}</button></p>;
}
export function PressDialog() {
  const { doc, config } = app.use(), mat = findMaterial(doc!.job.materialId, config?.custom), p = pressOf(mat) ?? pressOf(findMaterial('htv-smooth'))!, close = () => ui.set({ dialog: null }), films = pressFilms(doc!);
  const set = (v: Partial<Press>) => void act('material.save', { ...mat, press: cleanPress({ ...p, ...v }) });
  return (
    <Dialog title={t('Aufs Shirt pressen', 'Press it onto the shirt')} onClose={close} actions={<button type="button" className="primary" onClick={close}>{t('Fertig', 'Done')}</button>}>
      <div className="press">
        <Num label={t('Temperatur', 'Temperature')} unit="°C" digits={0} step={5} min={80} max={230} value={p.temp} onChange={(temp) => set({ temp })} />
        <Num label={t('Zeit', 'Time')} unit="s" digits={0} min={1} max={300} value={p.time} onChange={(time) => set({ time })} />
        {mat.id !== 'sublimation' && <div className="field"><span>{t('Trägerfolie abziehen', 'Peel the carrier')}</span><div className="chips" role="group" aria-label={t('Trägerfolie abziehen', 'Peel the carrier')}>{PEELS().map(([id, label]) => <button type="button" key={id} className={p.peel === id ? 'on' : ''} aria-pressed={p.peel === id} onClick={() => set({ peel: id })}>{label}</button>)}</div></div>}
      </div>
      <p className="note">{t(`Das sind Startwerte für „${say(mat.name)}“. Es gilt, was auf der Packung steht. PlotStudio merkt sich deine Änderungen.`, `These are starting values for “${say(mat.name)}”. What the package says counts. PlotStudio keeps your changes.`)}</p>
      <ol className="steps">{pressSteps(mat, p, films, !!doc!.job.separate && !!doc!.job.colorMarks).map((s, i) => <li key={i}>{s.film && <i style={{ background: s.film.color }} />}{say(s.text)}</li>)}</ol>
      {mat.id !== 'sublimation' && <p className="note">{t('Mit dem Bügeleisen: ohne Dampf, Stufe Baumwolle, auf einer harten Unterlage. Fest drücken, nicht schieben, und jede Stelle so lange wie oben.', 'With an iron: no steam, cotton setting, on a hard surface. Press firmly without sliding, each spot for as long as above.')}</p>}
    </Dialog>
  );
}
