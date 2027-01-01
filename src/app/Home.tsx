import { TeeSample } from './Shirt';
import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { CopyPlus, Ellipsis, FilePlus2, FolderOpen, Pencil, Save, Search, Tags, Trash2, X } from 'lucide-react';
import type { Doc } from '../core/types';
import type { ProjectInfo } from '../engine/library';
import { boxPieces, piecePaths, type BoxSpec } from '../core/boxes';
import { patternSvg } from '../core/pattern';
import { findTemplate, type LabelItem } from '../core/labels';
import { BannerSample } from './Banner';
import { BoxDrawing } from './Box';
import { StickerSample } from './Stickers';
import { PuzzleSample } from './Puzzle';
import { newStones, StoneSample } from './Stones';
import { Motif } from './Labels';
import { act, app, lang, t } from './api';
import { newProject, saveProject, ui } from './ui';
import { Dialog, Popup, Rename } from './controls';

const day = (ms: number) => {
  const at = new Date(ms), now = new Date(), days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()) / 864e5);
  if (days <= 0) return t('Heute', 'Today') + at.toLocaleTimeString(lang(), { hour: '2-digit', minute: '2-digit' }).replace(/^/, ', ');
  if (days === 1) return t('Gestern', 'Yesterday');
  return at.toLocaleDateString(lang(), { day: 'numeric', month: 'long', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
};

const shown = (): LabelItem[] => [{ template: 'etikett-kirsche', name: t('Kirsche', 'Cherry') }, { template: 'katze', name: 'Minka' }];
/** Three cards in a fan, one shows its back */
const CardSample = () => <svg viewBox="-46 -56 92 78" className="fan" aria-hidden="true">{[-20, 0, 20].map((a, i) => <g key={a} transform={`rotate(${a} 0 60)`}><rect x="-22" y="-52" width="44" height="62" rx="4" className="cut" />{i < 2 ? <svg x="-20" y="-50" width="40" height="58" viewBox="0 0 40 58"><g dangerouslySetInnerHTML={{ __html: patternSvg('dots', '#2b6ca8', 20, 29, 36) }} /></svg> : <path d="M0 -8C-14 -19 -13 -32 -6 -32Q-1 -32 0 -26Q1 -32 6 -32C13 -32 14 -19 0 -8Z" fill="#d4202f" />}</g>)}</svg>;
const SHOWN_BOX: BoxSpec = { kind: 'gable', w: 85, d: 45, h: 60, paper: 0.3, window: 'heart' };
/** The helpers that build a whole project, each shown lying on the cutting mat */
function Makers() {
  const [names, setNames] = useState<string[]>([]), net = useMemo(() => { const [p] = boxPieces(SHOWN_BOX); return { ...piecePaths(p), w: p.w, h: p.h }; }, []);
  useEffect(() => { void act<string[]>('labels.names', { items: shown() }).then((r) => { if (r) setNames(r); }); }, [lang()]);
  return (
    <div className="makers">
      <button type="button" onClick={() => ui.set({ dialog: 'tee' })}>
        <span className="on-mat">{['mama', 'camping'].map((id) => <TeeSample key={id} id={id} />)}</span>
        <b>{t('T-Shirts', 'T-shirts')}</b><small>{t('Vorlagen, Motive, Namen und Nummern', 'Templates, motifs, names and numbers')}</small>
      </button>
      <button type="button" onClick={() => ui.set({ dialog: 'stickers' })}>
        <span className="on-mat"><StickerSample /><span className="tags">{shown().map((i, n) => <Motif key={i.template} m={findTemplate(i.template)!} name={names[n] ?? ''} colour />)}</span></span>
        <b>{t('Sticker und Etiketten', 'Stickers and labels')}</b><small>{t('Eigene Bilder oder Motive mit Namen', 'Your own pictures, or motifs with names')}</small>
      </button>
      <button type="button" onClick={() => ui.set({ dialog: 'banner' })}>
        <span className="on-mat"><BannerSample /></span>
        <b>{t('Girlanden', 'Banners')}</b><small>{t('Aus Karton, mit Buchstaben oder Wimpeln', 'Made of card, with letters or pennants')}</small>
      </button>
      <button type="button" onClick={() => ui.set({ dialog: 'box' })}>
        <span className="on-mat"><svg viewBox={`-2 -2 ${net.w + 4} ${net.h + 4}`} className="net" aria-hidden="true"><path d={net.cut} className="cut" /><path d={net.folds} className="fold" /></svg><BoxDrawing spec={SHOWN_BOX} /></span>
        <b>{t('Schachteln', 'Boxes')}</b><small>{t('In jeder Größe, zum Falten und Kleben', 'In any size, to fold and glue')}</small>
      </button>
      <button type="button" onClick={() => ui.set({ dialog: 'puzzle' })}>
        <span className="on-mat"><PuzzleSample /></span>
        <b>{t('Puzzles', 'Puzzles')}</b><small>{t('Aus einem Foto oder zum Selbstbemalen', 'From a photo or to paint yourself')}</small>
      </button>
      <button type="button" onClick={() => ui.set({ dialog: 'cards' })}>
        <span className="on-mat"><CardSample /></span>
        <b>{t('Karten', 'Cards')}</b><small>{t('Mit eigenen Bildern, auch beidseitig', 'With your own pictures, also on both sides')}</small>
      </button>
      <button type="button" onClick={() => void newStones()}>
        <span className="on-mat"><StoneSample /></span>
        <b>{t('Strass', 'Rhinestones')}</b><small>{t('Schrift und Formen aus Steinen', 'Lettering and shapes in stones')}</small>
      </button>
    </div>
  );
}

export function Home({ onOpen }: { onOpen: () => void }) {
  const { tabs, revision } = app.use();
  const [list, setList] = useState<ProjectInfo[] | null>(null), [find, setFind] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; p: ProjectInfo } | null>(null), [naming, setNaming] = useState<string | null>(null), [gone, setGone] = useState<ProjectInfo | null>(null);
  const load = async () => { const l = await act<ProjectInfo[]>('projects'); if (l) setList(l); };
  useEffect(() => { void load(); }, [tabs, revision]);
  const open = async (p: ProjectInfo) => { await act('project.open', { id: p.id }); ui.set({ home: false }); };
  const more = (e: MouseEvent, p: ProjectInfo) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu(e.type === 'contextmenu' ? { x: e.clientX, y: e.clientY, p } : { x: r.left, y: r.bottom + 4, p }); };
  const q = find.trim().toLowerCase(), shown = list?.filter((p) => p.name.toLowerCase().includes(q)) ?? [];
  return (
    <main className="home">
      <div className="home-in">
        <h1>{t('Was möchtest du schneiden?', 'What would you like to cut?')}</h1>
        <div className="home-start">
          <button type="button" className="primary" onClick={() => void newProject()}><FilePlus2 />{t('Neues Projekt', 'New project')}</button>
          <button type="button" onClick={onOpen}><FolderOpen />{t('Datei öffnen', 'Open file')}</button>
          <small>{t('SVG, PDF, DXF, PNG, JPG, Silhouette Studio oder Stickdatei (DST)', 'SVG, PDF, DXF, PNG, JPG, Silhouette Studio or embroidery (DST)')}</small>
        </div>
        <Makers />
        {list && list.length > 0 && <>
          <header><h2>{t('Deine Projekte', 'Your projects')}</h2>{list.length > 8 && <label className="find"><Search /><input type="search" aria-label={t('Projekt suchen', 'Search projects')} placeholder={t('Suchen', 'Search')} value={find} onChange={(e) => setFind(e.target.value)} /></label>}</header>
          {!shown.length && <p className="note">{t(`Kein Projekt heißt so ähnlich wie „${find.trim()}“.`, `No project is called anything like “${find.trim()}”.`)}</p>}
          <ul className="projects">{shown.map((p) => (
            <li key={p.id} onContextMenu={(e) => more(e, p)}>
              <button type="button" className="project" aria-label={t(`${p.name} öffnen`, `Open ${p.name}`)} onClick={() => void open(p)}><img src={`/thumb/${p.id}?${Math.round(p.updated)}`} alt="" loading="lazy" /></button>
              <div>{naming === p.id ? <Rename value={p.name} label={t('Projektname', 'Project name')} onDone={(name) => { setNaming(null); if (name) void act('project.rename', { id: p.id, name }).then(load); }} /> : <b title={p.name}>{p.name}</b>}<small>{day(p.updated)}</small></div>
              <button type="button" className="icon-btn" aria-label={t(`Mehr zu ${p.name}`, `More for ${p.name}`)} aria-haspopup="menu" onClick={(e) => more(e, p)}><Ellipsis /></button>
            </li>))}</ul>
          <p className="note">{t('PlotStudio speichert jedes Projekt von selbst auf diesem Computer.', 'PlotStudio saves every project on this computer by itself.')}</p>
        </>}
      </div>
      {menu && <Popup key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y} label={menu.p.name} onClose={() => setMenu(null)}>
        <button type="button" role="menuitem" onClick={() => setNaming(menu.p.id)}><Pencil />{t('Umbenennen', 'Rename')}</button>
        <button type="button" role="menuitem" onClick={() => void act('project.copy', { id: menu.p.id, name: t(`${menu.p.name} Kopie`, `${menu.p.name} copy`) }).then(load)}><CopyPlus />{t('Duplizieren', 'Duplicate')}</button>
        <button type="button" role="menuitem" onClick={() => ui.set({ dialog: { fill: menu.p } })}><Tags />{t('Mit Texten füllen', 'Fill with texts')}</button>
        <button type="button" role="menuitem" onClick={() => void act<Doc>('project.read', { id: menu.p.id }).then((d) => { if (d) saveProject(d); })}><Save />{t('Als Datei speichern', 'Save as file')}</button>
        <hr />
        <button type="button" role="menuitem" onClick={() => setGone(menu.p)}><Trash2 />{t('Löschen', 'Delete')}</button>
      </Popup>}
      {gone && <Dialog title={t(`„${gone.name}“ löschen?`, `Delete “${gone.name}”?`)} onClose={() => setGone(null)} actions={<><button type="button" onClick={() => setGone(null)}>{t('Behalten', 'Keep')}</button><button type="button" className="danger" onClick={() => { const { id } = gone; setGone(null); void act('project.delete', { id }).then(load); }}><Trash2 />{t('Löschen', 'Delete')}</button></>}>
        <p>{t('Das Projekt wird von diesem Computer entfernt. Das lässt sich nicht rückgängig machen.', 'The project will be removed from this computer. This cannot be undone.')}</p>
      </Dialog>}
    </main>
  );
}
