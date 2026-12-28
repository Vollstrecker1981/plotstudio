import { forRun } from '../core/region';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { ChevronDown, Circle, FilePlus2, FolderOpen, Heart, Hexagon, ImageDown, Grid2x2, Maximize, Minus, MousePointer2, PenTool, Printer, QrCode, Redo2, Save, Settings, Shapes, Spline, Sticker, Square, Star, Package, Tags, Type, Undo2, FileCode2, X } from 'lucide-react';
import { buildPlan } from '../core/plan';
import { BoxDialog } from './Box';
import { PhoneDialog } from './Phone';
import { SplitDialog } from './Tiles';
import { findPlotter } from '../core/machines';
import { preflight, type Issue } from '../core/preflight';
import { translate } from '../core/geometry';
import { act, app, call, ctrl, dispatch, download, importFile, lang, t, toast, toasts } from './api';
import { checkForUpdate, hideUpdate, releasePage, useUpdate } from './updates';
import { closeTab, copy, newProject, paste, removeSelected, resetFor, run, saveProject, select, selectAll, showTab, ui, nextColour, type Tool } from './ui';
import { ContextMenu } from './ContextMenu';
import { Home } from './Home';
import { Tabs } from './Tabs';
import { Canvas } from './Canvas';
import { DesignPanel } from './DesignPanel';
import { CutPanel } from './CutPanel';
import { ImportDialog, RequestDialog, SettingsDialog } from './dialogs';
import { isPdf, PdfDialog, takePdf } from './Pdf';
import { PhotoDialog } from './Photo';
import { QrDialog } from './Qr';
import { MotifDialog } from './Motifs';
import { PressDialog, ShirtDialog, TeeDialog } from './Shirt';
import { FillDialog, LabelsDialog } from './Labels';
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
const PROJECT = '.plotstudio,.klinge', IMPORT = `.svg,.pdf,.dxf,.studio3,.studio,.png,.jpg,.jpeg,${PROJECT}`;

const PICK: Issue = { id: 'parts', level: 'error', text: { de: 'Klicke auf der Matte die Teile an, die geschnitten werden sollen.', en: 'Click the parts on the mat that should be cut.' } };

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
  const issues = useMemo(() => (!runDoc || u.mode !== 'cut' ? [] : parts && !parts.length ? [PICK] : u.scrapping && !runDoc.job.scrap ? [WHERE] : preflight(runDoc, s.config?.custom, s.machine.tool, s.config?.offset, s.config?.printer, findPlotter(s.config?.plotter), s.config?.matUnit)), [runDoc, parts, s.config, s.machine.tool, u.mode, u.scrapping]);
  useShortcuts();
  useEffect(() => { document.documentElement.lang = lang(); document.documentElement.dataset.theme = s.config?.theme ?? ''; }, [s.config]);
  const updates = s.config?.updates;
  useEffect(() => { if (!updates) return; void checkForUpdate(); const timer = setInterval(() => void checkForUpdate(), 36e5); return () => clearInterval(timer); }, [updates]);
  const speaks = s.config && s.online ? lang() : null;
  useEffect(() => { if (speaks) void act('lang', { lang: speaks }); }, [speaks]);
  // Objects can vanish through undo or through an assistant; the selection must follow.
  useEffect(() => { if (!s.doc) return; const have = new Set(s.doc.objects.map((o) => o.id)), sel = ui.get().sel.filter((i) => have.has(i)); if (sel.length !== ui.get().sel.length) ui.set({ sel }); }, [s.doc]);
  useEffect(() => { const p = ui.get().parts; if (!p || !s.doc) return; const have = new Set(s.doc.objects.map((o) => o.id)), left = p.filter((i) => have.has(i)); if (left.length !== p.length) ui.set({ parts: left.length ? left : null }); }, [s.doc]);
  // Leaving the cut view ends the partial cut, so that nobody cuts half a design later by accident.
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

  if (!s.doc) return <main className="boot"><img src="./icon.svg" alt="" width={56} />{s.online ? '' : t('Verbinde mit PlotStudio …', 'Connecting to PlotStudio …')}</main>;
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void take([...e.dataTransfer.files]); };
  return (
    <div className="app" onDragOver={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) setOver(true); }} onDragLeave={(e) => { if (!e.relatedTarget) setOver(false); }} onDrop={drop}>
      <Tabs />
      <Header />
      {u.home ? <Home onOpen={() => pickFiles(IMPORT)} /> : <div className="work" key={s.tab}>
        {u.mode === 'design' && <ToolRail />}
        <main className="stage">
          <Canvas plan={plan} />
          {u.mode === 'design' && !s.doc.objects.length && <div className="empty">
            <h1>{t('Was möchtest du schneiden?', 'What would you like to cut?')}</h1>
            <p>{t('Zieh eine SVG-, PDF-, DXF-, STUDIO3- oder Bilddatei hierher oder fang direkt an.', 'Drop an SVG, PDF, DXF, STUDIO3 or image file here, or start right away.')}</p>
            <div><button type="button" className="primary" onClick={() => pickFiles(IMPORT)}><FolderOpen />{t('Datei öffnen', 'Open file')}</button><button type="button" onClick={async () => { const ids = await run({ type: 'add', objects: [{ type: 'text', text: { text: t('Hallo', 'Hello'), size: Math.min(60, Math.round(s.doc!.job.media.h / 4)) } as never }] }); if (ids.length) { await dispatch({ type: 'align', ids, edge: 'center', to: 'media' }); ui.set((x) => ({ focusText: x.focusText + 1 })); } }}><Type />{t('Text schreiben', 'Write text')}</button><button type="button" onClick={() => ui.set({ dialog: 'labels' })}><Tags />{t('Etiketten und Schilder', 'Labels and signs')}</button><button type="button" onClick={() => ui.set({ dialog: 'box' })}><Package />{t('Schachteln', 'Boxes')}</button></div>
          </div>}
          {u.mode === 'cut' && s.doc.job.mirror && <p className="badge">{t('Gespiegelte Ansicht, so schneidet der Plotter', 'Mirrored view, as the cutter cuts it')}</p>}
          <div className="zoom"><IconBtn label={t('Alles zeigen', 'Fit view')} keys="0" onClick={() => ui.set((x) => ({ fit: x.fit + 1 }))}><Maximize /></IconBtn></div>
          {over && <div className="dropzone">{t('Loslassen zum Einfügen', 'Drop to add')}</div>}
        </main>
        {u.mode === 'design' ? <DesignPanel /> : plan && <CutPanel plan={plan} issues={issues} colour={colour} />}
        <ContextMenu onImport={() => pickFiles(IMPORT)} />
      </div>}
      {u.home && over && <div className="dropzone">{t('Loslassen zum Öffnen', 'Drop to open')}</div>}
      <div className="toasts" role="status">{list.map((x) => <p key={x.id} className={x.kind}>{x.text}</p>)}</div>
      {(u.dialog === 'settings' || u.dialog === 'calibrate') && <SettingsDialog start={u.dialog === 'calibrate' ? 'calibrate' : 'machine'} />}
      {u.dialog === 'qr' && <QrDialog />}
      {u.dialog === 'labels' && <LabelsDialog />}
      {u.dialog === 'box' && <BoxDialog />}
      {u.dialog === 'tee' && <TeeDialog />}
      {u.dialog === 'motif' && <MotifDialog />}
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

function Header() {
  const s = app.use(), doc = s.doc!, { mode, home } = ui.use(), m = s.machine, update = useUpdate();
  // A cutter that was there and went away deserves more than the quiet "none found".
  const had = useRef(false);
  if (m.status !== 'offline') had.current = m.kind !== 'simulator';
  const lost = m.status === 'offline' && had.current;
  const status = lost ? t('Plotter getrennt', 'Cutter disconnected') : m.status === 'offline' ? t('Kein Plotter gefunden', 'No cutter found') : m.status === 'no-permission' ? t('Kein Zugriff auf den Plotter', 'No access to the cutter') : `${m.model.replace('Silhouette ', '')}${m.kind === 'simulator' ? t(' (virtuell)', ' (virtual)') : ''} · ${{ ready: t('bereit', 'ready'), moving: t('in Bewegung', 'moving'), unloaded: t('kein Material', 'no material'), paused: t('angehalten', 'paused'), cancelled: t('abgebrochen', 'cancelled') }[m.status]}`;
  const printable = doc.job.regmarks || doc.layers.some((l) => l.visible && l.action === 'print' && doc.objects.some((o) => o.layerId === l.id));
  const exp = async (format: 'svg' | 'gpgl') => { const d = await act<string>('export', { format }); if (d) download(`${doc.name}.${format}`, d, format === 'svg' ? 'image/svg+xml' : 'application/octet-stream'); };
  return (
    <header className="top">
      {!home && <><Menu label={t('Datei', 'File')} button={<><img src="./icon.svg" alt="" width={26} /><span>{t('Datei', 'File')}</span><ChevronDown /></>}>
        <button type="button" role="menuitem" onClick={() => void newProject()}><FilePlus2 />{t('Neues Projekt', 'New project')}<kbd>{ctrl('T')}</kbd></button>
        <button type="button" role="menuitem" onClick={() => pickFiles(PROJECT)}><FolderOpen />{t('Projekt öffnen', 'Open project')}<kbd>{ctrl('O')}</kbd></button>
        <button type="button" role="menuitem" onClick={() => saveProject()}><Save />{t('Als Datei speichern', 'Save as file')}<kbd>{ctrl('S')}</kbd></button>
        <hr />
        <button type="button" role="menuitem" onClick={() => pickFiles(IMPORT)}><ImageDown />{t('Motiv importieren', 'Import artwork')}<kbd>{ctrl('I')}</kbd></button>
        <button type="button" role="menuitem" disabled={!doc.objects.length} onClick={() => ui.set({ dialog: 'split' })}><Grid2x2 />{t('Auf mehrere Bögen teilen', 'Split over several sheets')}</button>
        <button type="button" role="menuitem" onClick={() => void exp('svg')}><FileCode2 />{t('Als SVG exportieren', 'Export as SVG')}</button>
        <button type="button" role="menuitem" onClick={() => void exp('gpgl')}><FileCode2 />{t('Schneidedaten exportieren', 'Export cutting data')}</button>
        <button type="button" role="menuitem" disabled={!printable} title={printable ? undefined : t('Dafür braucht es eine Ebene mit „Nur drucken“ oder Passermarken', 'This needs a layer set to “Print only” or registration marks')} onClick={() => open('/print')}><Printer />{t('Druckbogen drucken', 'Print the sheet')}</button>
      </Menu>
      <IconBtn label={t('Rückgängig', 'Undo')} keys={ctrl('Z', '+')} disabled={!s.history.undo} onClick={() => void act('undo')}><Undo2 /></IconBtn>
      <IconBtn label={t('Wiederholen', 'Redo')} keys={ctrl('Umschalt+Z', '+')} disabled={!s.history.redo} onClick={() => void act('redo')}><Redo2 /></IconBtn>
      <div className="modes" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'design'} onClick={() => ui.set({ mode: 'design', playing: false, sim: null, placing: null })}>{t('Gestalten', 'Design')}</button>
        <button type="button" role="tab" aria-selected={mode === 'cut'} onClick={() => ui.set({ mode: 'cut', tool: 'select' })}>{t('Schneiden', 'Cut')}</button>
      </div></>}
      {home && <span className="brand"><img src="./icon.svg" alt="" width={26} />PlotStudio</span>}
      <span className="grow" />
      {s.unsaved && <span className="unsaved" role="alert" title={t('Der Datenträger ist voll oder schreibgeschützt. Sichere das Projekt über Datei, Als Datei speichern.', 'The disk is full or write-protected. Keep the project with File, Save as file.')}>{t('Speichern klappt nicht', 'Saving fails')}</span>}
      {s.mcpClients > 0 && <span className="ai" title={t('Ein KI-Assistent ist über MCP verbunden und kann den Entwurf bearbeiten', 'An AI assistant is connected through MCP and can edit the design')}>{t('KI verbunden', 'AI connected')}</span>}
      {s.online ? <button type="button" className={`machine ${lost ? 'lost' : m.status}`} onClick={() => ui.set(m.status === 'offline' || m.status === 'no-permission' ? { dialog: 'settings' } : { mode: 'cut', home: false })}><i />{status}</button>
        : <span className="offline" role="alert" title={t('Der Programmkern von PlotStudio antwortet nicht. Bleibt das so, starte PlotStudio neu.', 'The PlotStudio engine does not respond. If this stays, restart PlotStudio.')}>{t('PlotStudio verbindet sich neu …', 'PlotStudio is reconnecting …')}</span>}
      {update && !update.hidden && ['idle', 'done', 'error', 'cancelled'].includes(s.job.phase) && <span className="update" role="status"><a href={releasePage(update.version)} target="_blank" rel="noreferrer" title={t('Ansehen und herunterladen', 'View and download')}>{t(`Version ${update.version} ist da`, `Version ${update.version} is out`)}</a><button type="button" aria-label={t('Hinweis schließen', 'Close hint')} onClick={hideUpdate}><X /></button></span>}
      <IconBtn label={t('Einstellungen', 'Settings')} onClick={() => ui.set({ dialog: 'settings' })}><Settings /></IconBtn>
    </header>
  );
}
function ToolRail() {
  const { tool } = ui.use(), b = (id: Tool, label: string, keys: string, icon: React.ReactNode) => <IconBtn label={label} keys={keys} active={tool === id} onClick={() => ui.set({ tool: id })}>{icon}</IconBtn>;
  const more: [Tool, string, React.ReactNode][] = [['polygon', t('Vieleck', 'Polygon'), <Hexagon key="p" />], ['star', t('Stern', 'Star'), <Star key="s" />], ['heart', t('Herz', 'Heart'), <Heart key="h" />], ['line', t('Linie', 'Line'), <Minus key="l" />]];
  return (
    <nav className="rail" aria-label={t('Werkzeuge', 'Tools')}>
      {b('select', t('Auswählen', 'Select'), 'V', <MousePointer2 />)}
      {b('nodes', t('Punkte bearbeiten', 'Edit nodes'), 'A', <Spline />)}
      <hr />
      {b('text', 'Text', 'T', <Type />)}
      {b('rect', t('Rechteck', 'Rectangle'), 'R', <Square />)}
      {b('ellipse', t('Kreis', 'Circle'), 'O', <Circle />)}
      <Menu align="side" label={t('Weitere Formen', 'More shapes')} button={more.find(([x]) => x === tool)?.[2] ?? <Shapes />}>{more.map(([id, n, i]) => <button type="button" role="menuitem" key={id} onClick={() => ui.set({ tool: id })}>{i}{n}</button>)}<button type="button" role="menuitem" onClick={() => ui.set({ dialog: 'qr' })}><QrCode />{t('QR-Code', 'QR code')}</button></Menu>
      <IconBtn label={t('Motive', 'Motifs')} onClick={() => ui.set({ dialog: 'motif' })}><Sticker /></IconBtn>
      {b('pen', t('Zeichenfeder', 'Pen'), 'P', <PenTool />)}
      <hr />
      <IconBtn label={t('Motiv importieren', 'Import artwork')} keys={ctrl('I', '+')} onClick={() => pickFiles(IMPORT)}><ImageDown /></IconBtn>
    </nav>
  );
}

function useShortcuts() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as Element;
      if (el.closest('dialog')) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), typing = !!el.closest('input:not([type=range]):not([type=checkbox]),textarea,select');
      const stop = () => e.preventDefault();
      if (mod && k === 's') { stop(); saveProject(); return; }
      if (mod && k === 'o') { stop(); pickFiles(PROJECT); return; }
      if (mod && k === 'i') { stop(); pickFiles(IMPORT); return; }
      if (mod && k === 't') { stop(); void newProject(); return; }
      if (mod && k === 'w') { stop(); if (!ui.get().home) void closeTab(app.get().tab); return; }
      if (mod && k === 'tab') { stop(); const { tabs, tab } = app.get(), i = tabs.findIndex((x) => x.id === tab), next = tabs[(i + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]; if (next) void showTab(next.id); return; }
      if (typing || ui.get().home) return;
      const { sel, mode } = ui.get(), doc = app.get().doc;
      if (mod && k === 'z') { stop(); void act(e.shiftKey ? 'redo' : 'undo'); return; }
      if (mod && k === 'y') { stop(); void act('redo'); return; }
      if (k === '0') { ui.set((s) => ({ fit: s.fit + 1 })); return; }
      if (mode !== 'design' || !doc) return;
      if (mod) {
        if (k === 'a') { stop(); selectAll(); }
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
