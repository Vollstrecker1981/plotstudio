import { useEffect, useMemo, useRef, useState } from 'react';
import { MOTIF_GROUPS, searchMotifs, type MotifData, type MotifGroup } from '../core/motifs';
import { act, lang, say, t } from './api';
import { activeLayer, select, ui } from './ui';
import { Dialog } from './controls';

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
export function MotifPicker({ colourful, onColourful, onPick, picked, plain }: { colourful: boolean; onColourful: (v: boolean) => void; onPick: (m: MotifData) => void; picked?: string | null; /** Only the outline matters, so there is no choice of colours */ plain?: boolean }) {
  const list = useMotifs(), [query, setQuery] = useState(''), [group, setGroup] = useState<MotifGroup>('nature'), [n, setN] = useState(PAGE), end = useRef<HTMLSpanElement>(null), box = useRef<HTMLDivElement>(null);
  const searching = !!query.trim(), found = useMemo(() => (list ? searchMotifs(list, query, group, lang()).filter((m) => !colourful || m.s) : []), [list, query, group, colourful]);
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
        {!plain && <div className="chips" role="group" aria-label={t('Farben', 'Colours')}>{([[false, t('Einfarbig', 'One colour')], [true, t('Mehrfarbig', 'Several colours')]] as const).map(([on, label]) => <button type="button" key={label} className={on === colourful ? 'on' : ''} aria-pressed={on === colourful} onClick={() => onColourful(on)}>{label}</button>)}</div>}
      </div>
      <div className="chips" role="group" aria-label={t('Thema', 'Topic')}>{(Object.keys(MOTIF_GROUPS) as MotifGroup[]).map((g) => <button type="button" key={g} className={!searching && g === group ? 'on' : ''} aria-pressed={!searching && g === group} onClick={() => { setQuery(''); setGroup(g); }}>{say(MOTIF_GROUPS[g])}</button>)}</div>
      <div className="motifs" ref={box}>
        {found.slice(0, n).map((m) => <button type="button" key={m.id} title={say(m)} aria-label={say(m)} aria-pressed={m.id === picked} onClick={() => onPick(m)}><MotifPic m={m} colourful={colourful} /></button>)}
        {list && !found.length && <p className="note">{t('Dazu gibt es kein Motiv. Versuch ein anderes Wort oder importiere eine eigene Datei.', 'No motif for that. Try another word or import a file of your own.')}</p>}
        {!list && <p className="note">{t('Motive werden geladen', 'Loading motifs')}</p>}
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
    ui.set({ dialog: null, mode: 'design', tool: 'select' }); select(ids);
  };
  return (
    <Dialog tone="wide" title={t('Motive', 'Motifs')} onClose={close} actions={<><p className="note">{colourful ? t('Höchstens drei Farben, jede auf einer eigenen Ebene.', 'Up to three colours, each on a layer of its own.') : t('Klick auf ein Motiv, um es einzufügen.', 'Click a motif to add it.')}</p><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button></>}>
      <MotifPicker colourful={colourful} onColourful={setColourful} onPick={(m) => void add(m)} />
    </Dialog>
  );
}
