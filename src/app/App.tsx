import { forRun } from '../core/region';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { ChevronDown, FileDown, Circle, Hammer, Heart, Hexagon, ImageDown, Grid2x2, Maximize, Minus, MousePointer2, PencilRuler, PenTool, Printer, QrCode, Redo2, Save, Settings, Shapes, Spline, Sticker, Square, Star, Type, Undo2, FileCode2, X, SwatchBook } from 'lucide-react';
import { buildPlan } from '../core/plan';
import { BoxDialog } from './Box';
import { CardsDialog } from './Cards';
import { StickersDialog } from './Stickers';
import { PuzzleDialog } from './Puzzle';
import { PhoneDialog } from './Phone';
import { SplitDialog } from './Tiles';
import { MachineCard } from './MachineCard';
import { findPlotter } from '../core/machines';
import { preflight, type Issue } from '../core/preflight';
import { translate } from '../core/geometry';
import { act, app, call, ctrl, dispatch, download, importFile, savePrint, lang, t, toast, toasts } from './api';
import { UpdateDialog } from './News';
import { checkForUpdate, hideUpdate, useUpdate } from './updates';
import { closeTab, copy, newProject, paste, removeSelected, resetFor, run, saveProject, select, selectAll, showTab, ui, nextColour, type Tool } from './ui';
import { ContextMenu } from './ContextMenu';
import { Home } from './Home';
import { Tabs } from './Tabs';
import { Canvas } from './Canvas';
import { DesignPanel } from './DesignPanel';
import { CutPanel } from './CutPanel';
import { ImportDialog, RequestDialog } from './dialogs';
import { SettingsDialog } from './Settings';
import { paint } from './theme';
import { isPdf, PdfDialog, takePdf } from './Pdf';
import { PhotoDialog } from './Photo';
import { QrDialog } from './Qr';
import { KeepMotif, MotifDialog } from './Motifs';
import { PressDialog, ShirtDialog, TeeDialog } from './Shirt';
import { BannerDialog } from './Banner';
import { FillDialog } from './Labels';
import { filmDoc } from '../core/films';
import { IconBtn, Menu } from './controls';

const isPixel = (f: File) => /\.(png|jpe?g)$/i.test(f.name) || /^image\/(png|jpeg)$/.test(f.type);
/** Seen from the start page, artwork begins a project of its own. */
async function take(files: Iterable<File>) {
  for (const f of files) {
    if (/\.(plotstudio|klinge)$/i.test(f.name)) { try { await call('open', JSON.parse(await f.text())); ui.set({ home: false }); } catch { toast(t('Diese Datei lässt sich nicht öffnen.', 'This file cannot be opened.'), 'error'); } continue; }
    if (ui.get().home) await newProject(f.name.replace(/\.[^.]+$/, '') || undefined);
    if (isPixel(f)) ui.set({ dialog: { file: f } });
    else if (isPdf(f)) await takePdf(f);
    else { const ids = await importFile(f); ui.set({ mode: 'design', tool: 'select' }); select(ids); }
  }
}
export function pickFiles(accept: string) {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = accept; i.multiple = accept !== PROJECT;
  i.onchange = () => { if (i.files) void take(i.files); };
  i.click();
}
/** .klinge: projects from before the program was renamed */
const PROJECT = '.plotstudio,.klinge', IMPORT = `.svg,.pdf,.dxf,.dst,.studio3,.studio,.png,.jpg,.jpeg,${PROJECT}`;

const PICK: Issue = { id: 'parts', level: 'error', text: { de: 'Klicke auf der Matte die Teile an, die drankommen sollen.', en: 'Click the parts you want on the mat.' } };

const WHERE: Issue = { id: 'scrap', level: 'error', text: { de: 'Zeig zuerst, wo dein Reststück liegt.', en: 'First show where your leftover piece lies.' } };

export function App() {
  const s = app.use(), u = ui.use(), { list } = toasts.use();
  const [over, setOver] = useState(false);
  const live = s.job.phase !== 'idle' && s.running === 'cut', parts = live ? s.runParts : u.parts;
  const colour = useMemo(() => (s.doc ? nextColour(forRun(s.doc, null, parts), u.colour, parts ? [] : s.cutLayers) : null), [s.doc, u.colour, s.cutLayers, parts]);
  // While a colour is being cut the canvas keeps showing that one.
  const only = live && s.doc?.job.separate && s.runLayer ? s.runLayer : colour?.id;
  const runDoc = useMemo(() => s.doc && forRun(s.doc, only, parts), [s.doc, only, parts]);
  const plan = useMemo(() => (runDoc && u.mode === 'cut' ? buildPlan(runDoc, s.config?.custom, s.config?.printer) : null), [runDoc, s.config?.custom, s.config?.printer, u.mode]);
  const issues = useMemo(() => (!runDoc || u.mode !== 'cut' ? [] : parts && !parts.length ? [PICK] : u.scrapping && !runDoc.job.scrap ? [WHERE] : preflight(runDoc, s.config?.custom, s.machine.tool, s.config?.offset, s.config?.printer, findPlotter(s.config?.plotter), s.machine.tools, s.config?.matUnit)), [runDoc, parts, s.config, s.machine.tool, s.machine.tools, u.mode, u.scrapping]);
  useShortcuts();
  useEffect(() => { document.documentElement.lang = lang(); document.documentElement.dataset.theme = s.config?.theme ?? ''; paint(s.config?.accent ?? null); }, [s.config]);
  const updates = s.config?.updates;
  useEffect(() => { if (!updates) return; void checkForUpdate(); const timer = setInterval(() => void checkForUpdate(), 36e5); return () => clearInterval(timer); }, [updates]);
  const speaks = s.config && s.online ? lang() : null;
  useEffect(() => { if (speaks) void act('lang', { lang: speaks }); }, [speaks]);
  // Objects can vanish through undo or through an assistant; the selection must follow.
  useEffect(() => { if (!s.doc) return; const have = new Set(s.doc.objects.map((o) => o.id)), sel = ui.get().sel.filter((i) => have.has(i)); if (sel.length !== ui.get().sel.length) ui.set({ sel }); }, [s.doc]);
  useEffect(() => { const p = ui.get().parts; if (!p || !s.doc) return; const have = new Set(s.doc.objects.map((o) => o.id)), left = p.filter((i) => have.has(i)); if (left.length !== p.length) ui.set({ parts: left.length ? left : null }); }, [s.doc]);
  // Leaving this view ends the partial cut, so that nobody cuts half a design later by accident.
  useEffect(() => { if (u.mode === 'design') ui.set({ parts: null }); }, [u.mode]);
  useEffect(() => { document.title = s.doc && !u.home ? `${s.doc.name} · PlotStudio` : 'PlotStudio'; }, [s.doc, u.home]);
  const front = useRef({ tab: '', revision: 0 });
  useLayoutEffect(() => {
    const was = front.current;
    front.current = { tab: s.tab, revision: s.revision };
    if (!s.tab) return;
    if (!was.tab) { if (s.tabs.find((x) => x.id === s.tab)?.blank) void call<unknown[]>('projects').then((l) => { if (l.length) ui.set({ home: true }); }, () => {}); }
    else if (was.tab !== s.tab) resetFor(s.tab, was.tab);
    // An assistant is drawing: show it.
    else if (was.revision !== s.revision && ui.get().home) ui.set({ home: false });
  }, [s.tab, s.revision]);
  useEffect(() => { if (s.request) ui.set({ home: false }); }, [s.request]);
  // A drawing came from Inkscape.
  useEffect(() => { if (s.front) ui.set({ home: false, dialog: null, mode: 'design' }); }, [s.front]);

  if (!s.doc) return <main className="boot"><img src="./icon.svg" alt="" width={56} />{s.online ? '' : t('Verbinde mit PlotStudio …', 'Connecting to PlotStudio …')}</main>;
  // A window in front takes files itself. What lands next to its field must not slip into the project behind it.
  const drop = (e: DragEvent) => { e.preventDefault(); if (!ui.get().dialog) void take([...e.dataTransfer.files]); };
  return (
    <div className="app" onDragOver={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) setOver(!ui.get().dialog); }} onDropCapture={() => setOver(false)} onDragLeave={(e) => { if (!e.relatedTarget) setOver(false); }} onDrop={drop}>
      <header className="tabs-bar"><Tabs tools={<ProjectTools />} /><Status /></header>
      {u.home ? <Home onOpen={() => pickFiles(IMPORT)} /> : <div className="work" key={s.tab}>
        <ToolRail />
        <main className="stage">
          <Canvas plan={plan} />
          {u.mode === 'cut' && s.doc.job.mirror && <p className="badge">{t('Gespiegelte Ansicht, so schneidet der Plotter', 'Mirrored view, as the cutter cuts it')}</p>}
          <div className="zoom">{u.mode === 'design' && filmDoc(s.doc) && <IconBtn label={t('Als Folie zeigen', 'Show as film')} keys="F" active={!!s.config?.showCutFill} onClick={toggleFilm}><SwatchBook /></IconBtn>}<IconBtn label={t('Alles zeigen', 'Fit view')} keys="0" onClick={() => ui.set((x) => ({ fit: x.fit + 1 }))}><Maximize /></IconBtn></div>
          {over && <div className="dropzone">{t('Loslassen zum Einfügen', 'Drop to add')}</div>}
        </main>
        <div className="side"><Modes />{u.mode === 'design' ? <DesignPanel onOpen={() => pickFiles(IMPORT)} /> : plan && <CutPanel plan={plan} issues={issues} colour={colour} />}</div>
        <ContextMenu onImport={() => pickFiles(IMPORT)} />
      </div>}
      {u.home && over && <div className="dropzone">{t('Loslassen zum Öffnen', 'Drop to open')}</div>}
      <div className="toasts" role="status">{list.map((x) => <p key={x.id} className={x.kind}>{x.text}</p>)}</div>
      {(u.dialog === 'settings' || u.dialog === 'cutter' || u.dialog === 'calibrate' || u.dialog === 'backside') && <SettingsDialog start={({ settings: 'general', cutter: 'machine', calibrate: 'calibrate', backside: 'calibrate' } as const)[u.dialog]} />}
      {u.dialog === 'qr' && <QrDialog />}
      {u.dialog === 'banner' && <BannerDialog />}
      {u.dialog === 'box' && <BoxDialog />}
      {u.dialog === 'update' && <UpdateDialog />}
      {u.dialog === 'puzzle' && <PuzzleDialog />}
      {u.dialog === 'cards' && <CardsDialog />}
      {u.dialog === 'stickers' && <StickersDialog />}
      {u.dialog === 'tee' && <TeeDialog />}
      {u.dialog === 'motif' && <MotifDialog />}
      {u.dialog === 'motif.keep' && <KeepMotif />}
      {u.dialog === 'shirt' && <ShirtDialog />}
      {u.dialog === 'press' && <PressDialog />}
      {u.dialog && typeof u.dialog === 'object' && 'fill' in u.dialog && <FillDialog project={u.dialog.fill} />}
      {u.dialog === 'split' && <SplitDialog />}
      {u.dialog === 'phone' && <PhoneDialog />}
      {u.dialog && typeof u.dialog === 'object' && 'photo' in u.dialog && <PhotoDialog file={u.dialog.photo} />}
      {u.dialog && typeof u.dialog === 'object' && 'file' in u.dialog && <ImportDialog key={u.dialog.file.name} file={u.dialog.file} width={u.dialog.width} />}
      {u.dialog && typeof u.dialog === 'object' && 'pdf' in u.dialog && <PdfDialog file={u.dialog.pdf} pages={u.dialog.pages} />}
      {s.request && <RequestDialog key={s.request.id} request={s.request} />}
    </div>
  );
}

const NO_PRINT = () => t('Dafür braucht es eine Ebene mit „Nur drucken“ oder Passermarken', 'This needs a layer set to “Print only” or registration marks');
/** What belongs to the open project sits in its tab: its menu, undo and redo. */
function ProjectTools() {
  const s = app.use(), doc = s.doc!;
  const printable = doc.job.regmarks || doc.layers.some((l) => l.visible && l.action === 'print' && doc.objects.some((o) => o.layerId === l.id));
  const exp = async (format: 'svg' | 'gpgl') => { const d = await act<string>('export', { format }); if (d) download(`${doc.name}.${format}`, d, format === 'svg' ? 'image/svg+xml' : 'application/octet-stream'); };
  return (
    <>
      <Menu align="at" label={t('Projekt', 'Project')} button={<ChevronDown />}>
        <button type="button" role="menuitem" onClick={() => saveProject()}><Save />{t('Als Datei speichern', 'Save as file')}<kbd>{ctrl('S')}</kbd></button>
        <hr />
        <button type="button" role="menuitem" onClick={() => pickFiles(IMPORT)}><ImageDown />{t('Importieren (SVG, PDF, PNG …)', 'Import (SVG, PDF, PNG …)')}<kbd>{ctrl('I')}</kbd></button>
        <button type="button" role="menuitem" disabled={!doc.objects.length} onClick={() => ui.set({ dialog: 'split' })}><Grid2x2 />{t('Auf mehrere Bögen teilen', 'Split over several sheets')}</button>
        <button type="button" role="menuitem" onClick={() => void exp('svg')}><FileCode2 />{t('Als SVG exportieren', 'Export as SVG')}</button>
        <button type="button" role="menuitem" onClick={() => void exp('gpgl')}><FileCode2 />{t('Schneidedaten exportieren', 'Export cutting data')}</button>
        <button type="button" role="menuitem" disabled={!printable} title={printable ? undefined : NO_PRINT()} onClick={() => open('/print')}><Printer />{t('Druckbogen drucken', 'Print the sheet')}</button>
        <button type="button" role="menuitem" disabled={!printable} title={printable ? t('In Originalgröße, zum Beispiel für den Copyshop', 'In true size, for example for a copy shop') : NO_PRINT()} onClick={savePrint}><FileDown />{t('Druckbogen als PDF speichern', 'Save the print sheet as PDF')}</button>
      </Menu>
      <IconBtn label={t('Rückgängig', 'Undo')} keys={ctrl('Z', '+')} disabled={!s.history.undo} onClick={() => void act('undo')}><Undo2 /></IconBtn>
      <IconBtn label={t('Wiederholen', 'Redo')} keys={ctrl('Umschalt+Z', '+')} disabled={!s.history.redo} onClick={() => void act('redo')}><Redo2 /></IconBtn>
    </>
  );
}

/** What belongs to the program, whichever project is open: the cutter, the settings and what needs saying. */
function Status() {
  const s = app.use(), m = s.machine, update = useUpdate();
  // A cutter that was there and went away deserves more than the quiet "none found".
  const had = useRef(false);
  if (m.status !== 'offline') had.current = m.kind !== 'simulator';
  const lost = m.status === 'offline' && had.current;
  return (
    <div className="status">
      {s.unsaved && <span className="unsaved" role="alert" title={t('Der Datenträger ist voll oder schreibgeschützt. Sichere das Projekt über den Pfeil in seinem Tab, Als Datei speichern.', 'The disk is full or write-protected. Keep the project with the arrow in its tab, Save as file.')}>{t('Speichern klappt nicht', 'Saving fails')}</span>}
      {s.online ? <MachineCard lost={lost} />
        : <span className="offline" role="alert" title={t('Der Programmkern von PlotStudio antwortet nicht. Bleibt das so, starte PlotStudio neu.', 'The PlotStudio engine does not respond. If this stays, restart PlotStudio.')}>{t('PlotStudio verbindet sich neu …', 'PlotStudio is reconnecting …')}</span>}
      {update && !update.hidden && ['idle', 'done', 'error', 'cancelled'].includes(s.job.phase) && <span className="update" role="status"><button type="button" className="news-open" title={t('Neuerungen ansehen', 'See what is new')} onClick={() => ui.set({ dialog: 'update' })}>{t(`Version ${update.version} ist da`, `Version ${update.version} is out`)}</button><button type="button" aria-label={t('Hinweis schließen', 'Close hint')} onClick={hideUpdate}><X /></button></span>}
      <IconBtn label={t('Einstellungen', 'Settings')} onClick={() => ui.set({ dialog: 'settings' })}><Settings /></IconBtn>
    </div>
  );
}

/** Changes the whole workspace, not only the panel below it, so each side says what it is for.
    "Make" covers drawing as well as cutting; what a run really does is on its start button. */
function Modes() {
  const { mode } = ui.use();
  return (
    <div className="modes" role="tablist" aria-label={t('Arbeitsbereich', 'Workspace')}>
      <button type="button" role="tab" aria-selected={mode === 'design'} onClick={() => ui.set({ mode: 'design', playing: false, sim: null, placing: null })}><PencilRuler /><span><b>{t('Gestalten', 'Design')}</b><small>{t('Motiv bearbeiten', 'Edit the artwork')}</small></span></button>
      <button type="button" role="tab" aria-selected={mode === 'cut'} onClick={() => ui.set({ mode: 'cut', tool: 'select' })}><Hammer /><span><b>{t('Fertigen', 'Make')}</b><small>{t('Prüfen und starten', 'Check and start')}</small></span></button>
    </div>
  );
}

function ToolRail() {
  const { tool, mode } = ui.use(), b = (id: Tool, label: string, keys: string, icon: React.ReactNode) => <IconBtn label={label} keys={keys} active={tool === id} onClick={() => ui.set({ tool: id })}>{icon}</IconBtn>;
  const more: [Tool, string, React.ReactNode][] = [['polygon', t('Vieleck', 'Polygon'), <Hexagon key="p" />], ['star', t('Stern', 'Star'), <Star key="s" />], ['heart', t('Herz', 'Heart'), <Heart key="h" />], ['line', t('Linie', 'Line'), <Minus key="l" />]];
  return (
    <nav className="rail" inert={mode !== 'design'} aria-label={t('Werkzeuge', 'Tools')}>
      {b('select', t('Auswählen', 'Select'), 'V', <MousePointer2 />)}
      {b('nodes', t('Punkte bearbeiten', 'Edit nodes'), 'A', <Spline />)}
      <hr />
      {b('text', t('Text', 'Text'), 'T', <Type />)}
      {b('rect', t('Rechteck', 'Rectangle'), 'R', <Square />)}
      {b('ellipse', t('Kreis', 'Circle'), 'O', <Circle />)}
      <Menu align="side" label={t('Weitere Formen', 'More shapes')} button={more.find(([x]) => x === tool)?.[2] ?? <Shapes />}>{more.map(([id, n, i]) => <button type="button" role="menuitem" key={id} onClick={() => ui.set({ tool: id })}>{i}{n}</button>)}<button type="button" role="menuitem" onClick={() => ui.set({ dialog: 'qr' })}><QrCode />{t('QR-Code', 'QR code')}</button></Menu>
      <IconBtn label={t('Motive', 'Motifs')} onClick={() => ui.set({ dialog: 'motif' })}><Sticker /></IconBtn>
      {b('pen', t('Zeichenfeder', 'Pen'), 'P', <PenTool />)}
      <hr />
      <IconBtn label={t('Importieren (SVG, PDF, PNG …)', 'Import (SVG, PDF, PNG …)')} keys={ctrl('I', '+')} onClick={() => pickFiles(IMPORT)}><ImageDown /></IconBtn>
    </nav>
  );
}

/** Cut shapes in the colour of their film, with the cut line on top */
const toggleFilm = () => void act('config', { showCutFill: !app.get().config?.showCutFill });

function useShortcuts() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as Element;
      if (el.closest('dialog, [popover]') || (e.key === 'Escape' && document.querySelector(':popover-open'))) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), editing = !!el.closest('input:not([type]),input[type=text],input[type=number],input[type=search],textarea,[contenteditable=true]');
      const stop = () => e.preventDefault();
      if (mod && k === 's') { stop(); saveProject(); return; }
      if (mod && k === 'o') { stop(); pickFiles(PROJECT); return; }
      if (mod && k === 'i') { stop(); pickFiles(IMPORT); return; }
      if (mod && k === 't') { stop(); void newProject(); return; }
      if (mod && k === 'w') { stop(); if (!ui.get().home) void closeTab(app.get().tab); return; }
      if (mod && k === 'tab') { stop(); const { tabs, tab } = app.get(), i = tabs.findIndex((x) => x.id === tab), next = tabs[(i + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]; if (next) void showTab(next.id); return; }
      // A focused dropdown still belongs to the workspace. Keep native selection in text editors.
      if (mod && k === 'a' && !editing && !ui.get().home) {
        stop();
        window.getSelection()?.removeAllRanges();
        if (ui.get().mode === 'design') selectAll();
        return;
      }
      if (editing || el.closest('select,input[type=radio],input[type=color]') || ui.get().home) return;
      const { sel, mode } = ui.get(), doc = app.get().doc;
      if (mod && k === 'z') { stop(); void act(e.shiftKey ? 'redo' : 'undo'); return; }
      if (mod && k === 'y') { stop(); void act('redo'); return; }
      if (k === '0') { ui.set((s) => ({ fit: s.fit + 1 })); return; }
      if (mode !== 'design' || !doc) return;
      if (k === 'f' && !mod && filmDoc(doc)) { toggleFilm(); return; }
      if (mod) {
        if (k === 'c' && sel.length) copy(sel);
        if (k === 'd' && sel.length) { stop(); void run({ type: 'duplicate', ids: sel, dx: 5, dy: 5 }); }
        if (k === 'g' && sel.length) { stop(); void act('dispatch', [{ type: e.shiftKey ? 'ungroup' : 'group', ids: sel }]); }
        return;
      }
      const tools: Record<string, Tool> = { v: 'select', a: 'nodes', t: 'text', r: 'rect', o: 'ellipse', p: 'pen', l: 'line' };
      if (tools[k]) { stop(); ui.set({ tool: tools[k] }); return; }
      if (k === 'escape') { if (ui.get().tool !== 'select') ui.set({ tool: 'select' }); else select([]); return; }
      if (!sel.length) return;
      if (k === 'delete' || k === 'backspace') { stop(); removeSelected(); }
      const d = e.shiftKey ? 10 : e.altKey ? 0.1 : 1, n = { arrowleft: [-d, 0], arrowright: [d, 0], arrowup: [0, -d], arrowdown: [0, d] }[k];
      if (n) { stop(); void dispatch({ type: 'transform', ids: sel, matrix: translate(n[0], n[1]) }); }
    };
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as Element).closest?.('input,textarea')) return;
      const files = [...(e.clipboardData?.files ?? [])], text = e.clipboardData?.getData('text') ?? '';
      if (files.length) void take(files);
      else if (/<svg[\s>]/i.test(text)) void take([new File([text], 'Zwischenablage.svg')]);
      else if (!ui.get().home && ui.get().mode === 'design') void paste();
    };
    addEventListener('keydown', key); addEventListener('paste', onPaste);
    return () => { removeEventListener('keydown', key); removeEventListener('paste', onPaste); };
  }, []);
}
