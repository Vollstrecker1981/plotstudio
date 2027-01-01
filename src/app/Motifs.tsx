import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { BookmarkPlus, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import type { ProjectInfo } from '../engine/library';
import { MOTIF_GROUPS, searchMotifs, type MotifData, type MotifGroup } from '../core/motifs';
import { act, app, arrived, lang, say, t, toast } from './api';
import { activeLayer, select, ui } from './ui';
import { Dialog, Popup, Rename } from './controls';

let all: MotifData[] | null = null;
/** The collection is large and only fetched when somebody looks for a motif. */
export function useMotifs(): MotifData[] | null {
  const [list, setList] = useState(all);
  useEffect(() => { if (!list) void act<MotifData[]>('motifs').then((r) => { if (r) { all = r; setList(r); } }); }, []);
  return list;
}
export const MotifPic = ({ m, colourful }: { m: MotifData; colourful: boolean }) => (
  <svg viewBox="0 0 1000 1000" aria-hidden="true">{colourful && m.s ? m.s.map(([c, d], i) => <path key={i} d={d} fill={c} fillRule="evenodd" />) : <path d={m.d} fill="currentColor" fillRule="evenodd" />}</svg>
);
const PAGE = 120;
/** Where the person was looking last */
let last: MotifGroup | 'own' = 'nature';
export function MotifPicker({ colourful, onColourful, onPick, picked, plain, own }: { colourful: boolean; onColourful: (v: boolean) => void; onPick: (m: MotifData) => void; picked?: string | null; /** Only the outline matters, so there is no choice of colours */ plain?: boolean; /** Motifs the person has kept: how many match the search, and how to show them */ own?: { view: (query: string) => ReactNode; has: (query: string) => boolean } }) {
  const list = useMotifs(), [query, setQuery] = useState(''), [group, pickGroup] = useState<MotifGroup | 'own'>(own ? last : 'nature'), [n, setN] = useState(PAGE), end = useRef<HTMLSpanElement>(null), box = useRef<HTMLDivElement>(null);
  const setGroup = (g: MotifGroup | 'own') => { if (own) last = g; pickGroup(g); }, searching = !!query.trim(), mine = own && (searching ? own.has(query) : group === 'own');
  const found = useMemo(() => (list && (group !== 'own' || query.trim()) ? searchMotifs(list, query, group === 'own' ? 'nature' : group, lang()).filter((m) => !colourful || m.s) : []), [list, query, group, colourful]);
  useEffect(() => { setN(PAGE); box.current?.scrollTo({ top: 0 }); }, [query, group]);
  useEffect(() => {
    if (!end.current) return;
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setN((v) => v + PAGE); }, { root: box.current, rootMargin: '400px' });
    o.observe(end.current);
    return () => o.disconnect();
  }, [found, n]);
  return (
    <div className="picker">
      <div className="picker-top">
        <input type="search" autoFocus value={query} placeholder={t('Motiv suchen, z. B. Hund, Fußball, Stern', 'Search motifs, e.g. dog, football, star')} aria-label={t('Motiv suchen', 'Search motifs')} onChange={(e) => setQuery(e.target.value)} />
        {!plain && (searching || group !== 'own') && <div className="chips" role="group" aria-label={t('Farben', 'Colours')}>{([[false, t('Einfarbig', 'One colour')], [true, t('Mehrfarbig', 'Several colours')]] as const).map(([on, label]) => <button type="button" key={label} className={on === colourful ? 'on' : ''} aria-pressed={on === colourful} onClick={() => onColourful(on)}>{label}</button>)}</div>}
      </div>
      <div className="chips" role="group" aria-label={t('Thema', 'Topic')}>{own && <button type="button" className={!searching && group === 'own' ? 'on' : ''} aria-pressed={!searching && group === 'own'} onClick={() => { setQuery(''); setGroup('own'); }}>{t('Eigene', 'My own')}</button>}{(Object.keys(MOTIF_GROUPS) as MotifGroup[]).map((g) => <button type="button" key={g} className={!searching && g === group ? 'on' : ''} aria-pressed={!searching && g === group} onClick={() => { setQuery(''); setGroup(g); }}>{say(MOTIF_GROUPS[g])}</button>)}</div>
      <div className="motifs" ref={box}>
        {mine && own.view(query)}
        {found.slice(0, n).map((m) => <button type="button" key={m.id} title={say(m)} aria-label={say(m)} aria-pressed={m.id === picked} onClick={() => onPick(m)}><MotifPic m={m} colourful={colourful} /></button>)}
        {list && !found.length && !mine && <p className="note">{t('Dazu gibt es kein Motiv. Versuch ein anderes Wort oder importiere eine eigene Datei.', 'No motif for that. Try another word or import a file of your own.')}</p>}
        {!list && !mine && <p className="note">{t('Motive werden geladen', 'Loading motifs')}</p>}
        {found.length > n && <span ref={end} />}
      </div>
    </div>
  );
}
/** Adds a motif to the open project. */
export function MotifDialog() {
  const [colourful, setColourful] = useState(false), close = () => ui.set({ dialog: null });
  const add = async (m: MotifData) => {
    const ids = await act<string[]>('motif.add', { id: m.id, colourful, layerId: colourful ? undefined : activeLayer() });
    if (!ids) return;
    await arrived(ids);
    ui.set({ dialog: null, mode: 'design', tool: 'select' }); select(ids);
  };
  const [kept, setKept] = useState<ProjectInfo[] | null>(null), [menu, setMenu] = useState<{ x: number; y: number; m: ProjectInfo } | null>(null), [naming, setNaming] = useState<string | null>(null), [gone, setGone] = useState<ProjectInfo | null>(null);
  const load = async () => { const l = await act<ProjectInfo[]>('motif.list'); if (l) setKept(l); }, { sel } = ui.use();
  useEffect(() => { void load(); }, []);
  const put = async (id: string) => { const ids = await act<string[]>('motif.own', { id }); if (ids) { await arrived(ids); ui.set({ dialog: null, mode: 'design', tool: 'select' }); select(ids); } };
  const more = (e: MouseEvent, m: ProjectInfo) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu(e.type === 'contextmenu' ? { x: e.clientX, y: e.clientY, m } : { x: r.left, y: r.bottom + 4, m }); };
  const matching = (query: string) => (kept ?? []).filter((m) => m.name.toLowerCase().includes(query.trim().toLowerCase()));
  const own = { has: (query: string) => matching(query).length > 0, view: (query: string) => <div className="own-motifs">
    {kept && !kept.length && <p className="note">{t('Hier liegen die Motive, die du dir merkst, mit Farben, Größe und Strasssteinen. Du hast sie in jedem Projekt zur Hand.', 'This is where the motifs you keep are, with their colours, size and rhinestones. You have them at hand in every project.')} {!sel.length && t('Wähle dafür etwas auf der Matte aus, am schnellsten geht es dann mit der rechten Maustaste.', 'To keep one, select something on the mat; the quickest way from there is the right mouse button.')}</p>}
    {!query.trim() && sel.length > 0 && <button type="button" className={kept?.length ? '' : 'primary'} onClick={() => ui.set({ dialog: 'motif.keep' })}><BookmarkPlus />{t('Auswahl merken', 'Keep the selection')}</button>}
    <ul className="projects">{matching(query).map((m) => <li key={m.id} onContextMenu={(e) => more(e, m)}>
      <button type="button" className="project" aria-label={t(`${m.name} einfügen`, `Add ${m.name}`)} onClick={() => void put(m.id)}><img src={`/motif/${m.id}?${Math.round(m.updated)}`} alt="" loading="lazy" /></button>
      <div>{naming === m.id ? <Rename value={m.name} label={t('Name des Motivs', 'Name of the motif')} onDone={(name) => { setNaming(null); if (name) void act('motif.rename', { id: m.id, name }).then(load); }} /> : <b title={m.name}>{m.name}</b>}</div>
      <button type="button" className="icon-btn" aria-label={t(`Mehr zu ${m.name}`, `More for ${m.name}`)} aria-haspopup="menu" onClick={(e) => more(e, m)}><Ellipsis /></button>
    </li>)}</ul>
  </div> };
  if (gone) return <Dialog title={t(`„${gone.name}“ löschen?`, `Delete “${gone.name}”?`)} onClose={() => setGone(null)} actions={<><button type="button" onClick={() => setGone(null)}>{t('Behalten', 'Keep')}</button><button type="button" className="danger" onClick={() => { const { id } = gone; setKept((l) => l && l.filter((m) => m.id !== id)); setGone(null); void act('motif.delete', { id }).then(load); }}><Trash2 />{t('Löschen', 'Delete')}</button></>}>
    <p>{t('Das Motiv verschwindet aus deinen eigenen Motiven. In deinen Projekten bleibt es erhalten.', 'The motif disappears from your own motifs. It stays in your projects.')}</p>
  </Dialog>;
  return (
    <Dialog key="motifs" tone="wide" title={t('Motive', 'Motifs')} onClose={close} actions={<><p className="note">{colourful ? t('Höchstens drei Farben, jede auf einer eigenen Ebene.', 'Up to three colours, each on a layer of its own.') : t('Klick auf ein Motiv, um es einzufügen.', 'Click a motif to add it.')}</p><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button></>}>
      <MotifPicker colourful={colourful} onColourful={setColourful} onPick={(m) => void add(m)} own={own} />
      {menu && <Popup key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y} label={menu.m.name} onClose={() => setMenu(null)}>
        <button type="button" role="menuitem" onClick={() => setNaming(menu.m.id)}><Pencil />{t('Umbenennen', 'Rename')}</button>
        <button type="button" role="menuitem" onClick={() => setGone(menu.m)}><Trash2 />{t('Löschen', 'Delete')}</button>
      </Popup>}
    </Dialog>
  );
}
/** Gives what is selected a name and keeps it for every project. */
export function KeepMotif() {
  const { sel } = ui.use(), doc = app.use().doc!, objs = doc.objects.filter((o) => sel.includes(o.id)), close = () => ui.set({ dialog: null });
  const [name, setName] = useState(() => { const o = objs.find((x) => x.type === 'text') ?? objs[0]; return (o?.type === 'text' ? o.text.text.split('\n')[0] : o?.name ?? '').slice(0, 60); });
  const keep = async () => { if (!name.trim() || !await act<string>('motif.keep', { ids: sel, name })) return; last = 'own'; close(); toast(t(`„${name.trim()}“ gemerkt. Du findest es unter „Motive“ bei „Eigene“.`, `“${name.trim()}” kept. You find it under “Motifs”, “My own”.`)); };
  return (
    <Dialog title={t('Als eigenes Motiv merken', 'Keep as my own motif')} onClose={close} actions={<><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button><button type="submit" form="keep-motif" className="primary" disabled={!name.trim() || !objs.length}>{t('Merken', 'Keep')}</button></>}>
      <form id="keep-motif" onSubmit={(e) => { e.preventDefault(); void keep(); }}>
        <label className="field stack"><span>{t('Name des Motivs', 'Name of the motif')}</span><input autoFocus value={name} maxLength={100} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} /></label>
      </form>
      <p className="note">{t('Größe, Farben und Strasssteine bleiben erhalten.', 'Size, colours and rhinestones are kept.')}</p>
    </Dialog>
  );
}
