import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, AlignHorizontalSpaceAround, AlignVerticalSpaceAround,
  ChevronDown, Combine, Copy, Eye, EyeOff, FlipHorizontal2, FlipVertical2, Grid3x3, Group, LayoutDashboard, Lock, LockOpen, Plus, Route, Split, SquaresExclude, SquaresIntersect, SquaresSubtract, SquareDashedBottom, Trash2, Ungroup, Blocks, Focus, TextAlignStart, TextAlignCenter, TextAlignEnd,
  FolderOpen,
  CaseSensitive,
} from 'lucide-react';
import { canPick, wholeText } from '../core/letters';
import { glitters, showsFilm } from '../core/films';
import { editLetters, LetterEditor } from './Letters';
import type { DesignObject, Doc, Layer, LayerAction, PenFill, ShapeParams, TextParams, TextPath } from '../core/types';
import { matrixAngle, mul, rotateAbout, scaleAbout, translate } from '../core/geometry';
import { movable, selectionBox, units, type Edge } from '../core/commands';
import { fullMats, MATS, sheetMost } from '../core/machines';
import { regionInDesign } from '../core/region';
import { cleanFill, DEFAULT_FILL } from '../core/hatch';
import { isPen } from '../core/plan';
import { onlyLines } from '../core/shapes';
import { app, dispatch, len, matName, plotter, t } from './api';
import { currentLayer, expandGroups, nesting, pathActions, run, select, toLayer, ui } from './ui';
import { ShirtSection } from './Shirt';
import { StoneEditor, StoneList, StoneSection, StoneTest } from './Stones';
import { IconBtn, Num, Reach, Rename, Slider, Toggle } from './controls';

export const ACTIONS: Record<LayerAction, () => string> = { cut: () => t('Schneiden', 'Cut'), perforate: () => t('Perforieren', 'Perforate'), pen: () => t('Zeichnen', 'Draw'), print: () => t('Nur drucken', 'Print only') };

export function DesignPanel({ onOpen }: { onOpen: () => void }) {
  const doc = app.use().doc!, { sel, tool } = ui.use();
  const objs = doc.objects.filter((o) => sel.includes(o.id));
  return (
    <aside className="panel" aria-label={t('Eigenschaften', 'Properties')}>
      <Layers />
      {tool === 'letters' && wholeText(objs) ? <LetterEditor o={wholeText(objs)!} /> : tool === 'stones' && objs[0]?.stones ? <StoneEditor o={objs[0]} /> : objs.length ? <Selection objs={objs} /> : <><ShirtSection /><StoneTest /><StoneList doc={doc} /><Sheet onOpen={onOpen} /><NestAll doc={doc} /></>}
    </aside>
  );
}

/** Without a selection, too: this is where people look for it. */
function NestAll({ doc }: { doc: Doc }) {
  const pack = nesting(doc, []);
  return pack && <section><header><h3>{t('Anordnen', 'Arrange')}</h3></header><NestButton {...pack} /></section>;
}

function Layers() {
  const { doc, config } = app.use(), { layers, objects } = doc!, u = ui.use(), [naming, setNaming] = useState<string | null>(null), [open, setOpen] = useState<string[]>([]);
  const current = currentLayer(layers, u.layer)!, elsewhere = !current.locked && !objects.some((o) => o.layerId === current.id && u.sel.includes(o.id)) && movable(doc!, u.sel, current.id).length > 0;
  return (
    <section>
      <header><h3>{t('Ebenen', 'Layers')}</h3><IconBtn label={t('Neue Ebene', 'New layer')} onClick={async () => { const [id] = await dispatch({ type: 'layer.add', layer: { name: t(`Ebene ${layers.length + 1}`, `Layer ${layers.length + 1}`) } }); if (id) ui.set({ layer: id }); }}><Plus /></IconBtn></header>
      <ul className="layers">
        {layers.map((l) => {
          const own = objects.filter((o) => o.layerId === l.id), n = own.length, unfold = n > 0 && open.includes(l.id);
          return (
            <Fragment key={l.id}><li className={`${l === current ? 'on' : ''}${l.visible ? '' : ' off'}`}>
              <input type="color" value={l.color} aria-label={t('Farbe', 'Colour')} onChange={(e) => void dispatch({ type: 'layer.update', id: l.id, patch: { color: e.target.value } })} />
              {naming === l.id ? <Rename value={l.name} label={t('Name der Ebene', 'Layer name')} onDone={(name) => { setNaming(null); if (name) void dispatch({ type: 'layer.update', id: l.id, patch: { name } }); }} /> : <button type="button" className="layer-name" onClick={() => ui.set({ layer: l.id })} onDoubleClick={() => setNaming(l.id)}><span>{l.name}</span></button>}
              {n > 0 && <button type="button" className="layer-count" aria-expanded={unfold} aria-label={t(`Objekte auf „${l.name}“: ${n}`, `Objects on “${l.name}”: ${n}`)} title={t('Objekte zeigen', 'Show objects')} onClick={() => setOpen(unfold ? open.filter((x) => x !== l.id) : [...open, l.id])}>{n}<ChevronDown /></button>}
              <select aria-label={t('Aktion der Ebene', 'Layer action')} value={l.action} onChange={(e) => void dispatch({ type: 'layer.update', id: l.id, patch: { action: e.target.value as LayerAction } })}>{Object.entries(ACTIONS).map(([k, f]) => <option key={k} value={k}>{f()}</option>)}</select>
              <IconBtn label={l.locked ? t('Entsperren', 'Unlock') : t('Sperren', 'Lock')} onClick={() => void dispatch({ type: 'layer.update', id: l.id, patch: { locked: !l.locked } })}>{l.locked ? <Lock /> : <LockOpen className="faint" />}</IconBtn>
              <IconBtn label={l.visible ? t('Ausblenden', 'Hide') : t('Einblenden', 'Show')} onClick={() => void dispatch({ type: 'layer.update', id: l.id, patch: { visible: !l.visible } })}>{l.visible ? <Eye /> : <EyeOff />}</IconBtn>
            </li>
            {unfold && <LayerObjects layer={l} objs={own} sel={u.sel} />}</Fragment>
          );
        })}
      </ul>
      {elsewhere && <button type="button" className="link" onClick={() => toLayer(current.id, u.sel)}>{t(`Auswahl auf „${current.name}“ legen`, `Move selection to “${current.name}”`)}</button>}
      {config?.showCutFill && showsFilm(doc!, current) && <label className="check"><input type="checkbox" checked={glitters(doc!, current)} onChange={(e) => void dispatch({ type: 'layer.update', id: current.id, patch: { finish: e.target.checked ? 'glitter' : 'plain' } })} />{t(`„${current.name}“ ist Glitzerfolie`, `“${current.name}” is glitter film`)}</label>}
      {layers.length > 1 && !objects.some((o) => o.layerId === current.id) && <button type="button" className="link" onClick={() => void dispatch({ type: 'layer.delete', id: current.id })}>{t(`Leere Ebene „${current.name}“ löschen`, `Delete empty layer “${current.name}”`)}</button>}
    </section>
  );
}

const KINDS: Record<DesignObject['type'], () => string> = { text: () => t('Text', 'Text'), shape: () => t('Form', 'Shape'), path: () => t('Pfad', 'Path'), image: () => t('Bild', 'Picture') };
const nameOf = (o: DesignObject) => (o.type === 'text' && o.text.text.trim().split('\n')[0]) || (o.name === 'Kontur' ? t('Kontur', 'Outline') : o.name) || KINDS[o.type]();
/** What lies on a layer, the topmost first as on the mat. A group is one entry. */
function LayerObjects({ layer, objs, sel }: { layer: Layer; objs: DesignObject[]; sel: string[] }) {
  return <li className="layer-objects"><ul aria-label={t(`Auf „${layer.name}“`, `On “${layer.name}”`)}>
    {units(objs).reverse().map((part) => {
      const ids = part.map((o) => o.id), on = ids.every((i) => sel.includes(i));
      return <li key={ids[0]}><button type="button" aria-pressed={on} disabled={layer.locked || !layer.visible} onClick={(e) => { const more = e.shiftKey || e.ctrlKey || e.metaKey, all = expandGroups(ids); ui.set({ layer: layer.id }); select(!more ? ids : on ? sel.filter((i) => !all.includes(i)) : [...sel, ...ids]); }}><span>{nameOf(part[0])}</span>{part.length > 1 && <small>+{part.length - 1}</small>}</button></li>;
    })}
  </ul></li>;
}

function Sheet({ onOpen }: { onOpen: () => void }) {
  const { doc, config } = app.use(), { job } = doc!, { tool } = ui.use();
  return (
    <section>
      <header><h3>{t('Material', 'Material')}</h3></header>
      <SheetSize />
      {(tool === 'pen' || (tool === 'line' && config?.snap !== false)) && <p className="note">{tool === 'pen' && t('Ein Klick setzt einen Punkt, Ziehen macht eine Kurve daraus, Enter beendet. ', 'Click to set a point, drag to make it a curve, Enter to finish. ')}{config?.snap !== false && t('Nahe an einem Pfad rastet der Punkt ein, mit Alt bleibt er frei.', 'Near a path the point snaps to it, hold Alt to keep it free.')}</p>}
      {doc!.objects.length ? <p className="note">{t('Wähle ein Objekt, um es zu bearbeiten. Mit gedrückter Leertaste verschiebst du die Ansicht, mit dem Mausrad zoomst du.', 'Select an object to edit it. Hold space to pan, use the wheel to zoom.')}</p>
        : <><p className="note">{t('Zieh eine Datei (SVG, PDF, PNG …) auf die Matte oder wähle links ein Werkzeug.', 'Drop a file (SVG, PDF, PNG …) onto the mat, or pick a tool on the left.')}</p><button type="button" onClick={onOpen}><FolderOpen />{t('Datei öffnen', 'Open file')}</button></>}
      {job.regmarks && <p className="note">{t('Halte die drei Ecken mit den Passermarken frei.', 'Keep the three corners with the registration marks clear.')}</p>}
    </section>
  );
}
/** Size of the loaded material. `children` share its row. */
export function SheetSize({ children }: { children?: ReactNode }) {
  const { job } = app.use().doc!, set = (w: number, h: number) => void dispatch({ type: 'job', patch: { media: { w, h } } });
  const mine = plotter(), widest = Math.max(mine.feed, ...mine.mats.map((m) => MATS[m].w));
  const presets = [['A4', 210, 297], [t('A4 quer', 'A4 landscape'), 297, 210], [t('Umschlag DL', 'Envelope DL'), 220, 110], [t('Umschlag C6', 'Envelope C6'), 162, 114], ...mine.mats.filter((m) => m === job.mat || fullMats(mine).includes(m)).map((m) => [matName(m), MATS[m].w, MATS[m].h] as const)].filter(([, w]) => (w as number) <= widest) as [string, number, number][];
  const at = presets.findIndex(([, w, h]) => Math.abs(job.media.w - w) < 0.05 && Math.abs(job.media.h - h) < 0.05), [own, setOwn] = useState(false), free = own || at < 0;
  return <>
    <div className="row2">
      <label className="field stack"><span>{t('Größe', 'Size')}</span><select value={free ? -1 : at} onChange={(e) => { const p = presets[Number(e.target.value)]; setOwn(!p); if (p) set(p[1], p[2]); }}>{presets.map(([n], i) => <option key={n} value={i}>{n}</option>)}<option value={-1}>{t('Eigene Größe', 'Custom size')}</option></select></label>
      {children}
    </div>
    {free && <div className="row2"><Num label={t('Breite', 'Width')} value={job.media.w} min={10} max={Math.max(widest, sheetMost(job.mat, mine).w)} onChange={(v) => set(v, job.media.h)} /><Num label={t('Länge', 'Length')} value={job.media.h} min={10} max={3000} onChange={(v) => set(job.media.w, v)} /></div>}
  </>;
}

function NestButton({ all, label, run }: NonNullable<ReturnType<typeof nesting>>) {
  const { nest } = ui.use();
  const options = t('Anordnung einstellen', 'Nest options');
  const hint = all
    ? t('Alle sichtbaren, nicht gesperrten Teile platzsparend anordnen. Zusammengehörige Linien vorher gruppieren.', 'Pack all visible, unlocked parts to save material. Group related paths first.')
    : t('Ausgewählte Teile platzsparend anordnen. Zusammengehörige Linien vorher gruppieren.', 'Pack selected parts to save material. Group related paths first.');
  return (
    <div className="nest">
      <button type="button" aria-label={label} title={hint} onClick={run}>
        <LayoutDashboard />{label}<small>{len(nest.gap)}</small>
      </button>
      <button type="button" popoverTarget="nest-options" aria-label={options} title={options}><ChevronDown /></button>
      <div id="nest-options" popover="auto" role="group" aria-label={options}>
        <Num label={t('Teileabstand', 'Nest gap')} min={0} step={0.5} value={nest.gap} onChange={(gap) => ui.set({ nest: { ...nest, gap } })} />
        <Toggle label={t('Drehen erlauben', 'Allow rotation')} hint={t('In 90°-Schritten', 'In 90° increments')} checked={nest.rotate} onChange={(rotate) => ui.set({ nest: { ...nest, rotate } })} />
      </div>
    </div>
  );
}

function Selection({ objs }: { objs: DesignObject[] }) {
  const doc = app.use().doc!, ids = objs.map((o) => o.id), b = selectionBox(doc, ids), one = objs.length === 1 ? objs[0] : null, groups = units(objs).length;
  // The one text of a label can be changed without taking the label apart.
  const texts = objs.filter((o) => o.type === 'text'), word = one ?? (groups === 1 ? wholeText(texts) : null);
  const actions = pathActions(objs), ungroup = groups === 1 && !!objs[0].groupId;
  const guide = objs.length === texts.length + 1 && wholeText(texts) ? objs.find((o) => o.type !== 'text' && o.type !== 'image' && o.contours.length) : undefined;
  const [ratio, setRatio] = useState(true);
  const [gap, setGap] = useState(2), [cols, setCols] = useState(3), [rows, setRows] = useState(3), [off, setOff] = useState(3);
  const hasArrangeActions = groups > 1 || ungroup || actions.split || guide;
  const pack = nesting(doc, objs);
  const tr = (matrix: Parameters<typeof mul>[0]) => void dispatch({ type: 'transform', ids, matrix });
  const align = (edge: Edge) => void dispatch({ type: 'align', ids, edge, to: groups > 1 ? 'selection' : 'media' });
  const { media } = doc.job;
  return <>
    {word?.type === 'text' && <TextProps key={word.id} id={word.id} p={word.text} />}
    {one?.type === 'shape' && <ShapeProps id={one.id} s={one.shape} />}
    <SeamCut objs={objs} />
    <Fill objs={objs} />
    <StoneSection objs={objs} />
    {b && <section>
      <header><h3>{t('Größe und Lage', 'Size and position')}</h3></header>
      <div className="row2">
        <Num label={t('Breite', 'Width')} value={b.w} min={0.1} max={5000} onChange={(v) => { const k = v / b.w; tr(scaleAbout(k, ratio || b.h < 1e-6 ? k : 1, b.x, b.y)); }} disabled={b.w < 1e-6} />
        <Num label={t('Höhe', 'Height')} value={b.h} min={0.1} max={5000} onChange={(v) => { const k = v / b.h; tr(scaleAbout(ratio || b.w < 1e-6 ? k : 1, k, b.x, b.y)); }} disabled={b.h < 1e-6} />
        <Num label={t('Links', 'Left')} value={b.x} onChange={(v) => tr(translate(v - b.x, 0))} />
        <Num label={t('Oben', 'Top')} value={b.y} onChange={(v) => tr(translate(0, v - b.y))} />
        <Num label={t('Drehung', 'Rotation')} unit="°" value={one ? matrixAngle(one.matrix) : 0} step={1} onChange={(v) => tr(rotateAbout(v - (one ? matrixAngle(one.matrix) : 0), b.x + b.w / 2, b.y + b.h / 2))} />
        <div className="btn-row end">
          <IconBtn label={t('Horizontal spiegeln', 'Flip horizontally')} onClick={() => tr(scaleAbout(-1, 1, b.x + b.w / 2, 0))}><FlipHorizontal2 /></IconBtn>
          <IconBtn label={t('Vertikal spiegeln', 'Flip vertically')} onClick={() => tr(scaleAbout(1, -1, 0, b.y + b.h / 2))}><FlipVertical2 /></IconBtn>
          <IconBtn label={t('Mittig aufs Material', 'Centre on material')} onClick={() => void dispatch({ type: 'align', ids, edge: 'center', to: 'media' })}><Focus /></IconBtn>
        </div>
      </div>
      <label className="check"><input type="checkbox" checked={ratio} onChange={(e) => setRatio(e.target.checked)} />{t('Seitenverhältnis beibehalten', 'Keep proportions')}</label>
      <div className="btn-row" role="group" aria-label={t('Ausrichten', 'Align')}>
        <IconBtn label={t('Links ausrichten', 'Align left')} onClick={() => align('left')}><AlignStartVertical /></IconBtn>
        <IconBtn label={t('Mittig ausrichten', 'Align centre')} onClick={() => align('hcenter')}><AlignCenterVertical /></IconBtn>
        <IconBtn label={t('Rechts ausrichten', 'Align right')} onClick={() => align('right')}><AlignEndVertical /></IconBtn>
        <IconBtn label={t('Oben ausrichten', 'Align top')} onClick={() => align('top')}><AlignStartHorizontal /></IconBtn>
        <IconBtn label={t('Vertikal mittig ausrichten', 'Align middle')} onClick={() => align('vcenter')}><AlignCenterHorizontal /></IconBtn>
        <IconBtn label={t('Unten ausrichten', 'Align bottom')} onClick={() => align('bottom')}><AlignEndHorizontal /></IconBtn>
        <IconBtn label={t('Waagerecht verteilen', 'Distribute horizontally')} disabled={groups < 3} onClick={() => void dispatch({ type: 'distribute', ids, axis: 'x' })}><AlignHorizontalSpaceAround /></IconBtn>
        <IconBtn label={t('Senkrecht verteilen', 'Distribute vertically')} disabled={groups < 3} onClick={() => void dispatch({ type: 'distribute', ids, axis: 'y' })}><AlignVerticalSpaceAround /></IconBtn>
      </div>
    </section>}
    {actions.outline && <section>
      <header><h3>{t('Kontur', 'Outline')}</h3></header>
      <div className="inline"><Num label={t('Kontur mit Abstand', 'Offset outline')} value={off} min={-50} max={50} step={0.5} onChange={setOff} /><button type="button" onClick={() => void run({ type: 'offset', ids, distance: off, outerOnly: off >= 0 })}><SquareDashedBottom />{t('Erstellen', 'Create')}</button></div>
      <Reach label={t('Abstand der Kontur', 'Distance of the outline')} value={off} onChange={setOff} />
    </section>}
    {actions.weld && <section>
      <header><h3>{t('Boolesche Operationen', 'Boolean Operations')}</h3></header>
      <div className={actions.combineAreas ? 'acts' : 'acts one'}>
        <button type="button" onClick={() => void run({ type: 'boolean', op: 'union', ids })}><Combine />{t('Verschmelzen', 'Weld')}</button>
        {actions.combineAreas && <>
          <button type="button" title={t('Das obere Objekt schneidet ein Loch in das untere', 'The upper object cuts a hole into the lower one')} onClick={() => void run({ type: 'boolean', op: 'subtract', ids })}><SquaresSubtract />{t('Ausstanzen', 'Subtract')}</button>
          <button type="button" title={t('Nur die Überlappung bleibt', 'Keeps only the overlap')} onClick={() => void run({ type: 'boolean', op: 'intersect', ids })}><SquaresIntersect />{t('Schnittmenge', 'Intersect')}</button>
          <button type="button" title={t('Nur die Überlappung verschwindet', 'Removes only the overlap')} onClick={() => void run({ type: 'boolean', op: 'xor', ids })}><SquaresExclude />{t('Ausschließen', 'Exclude')}</button>
        </>}
      </div>
    </section>}
    {(hasArrangeActions || pack) && <section>
      <header><h3>{t('Anordnen', 'Arrange')}</h3></header>
      {hasArrangeActions && <div className="acts">
        {groups > 1 && <button type="button" onClick={() => void dispatch({ type: 'group', ids })}><Group />{t('Gruppieren', 'Group')}</button>}
        {ungroup && <button type="button" onClick={() => void dispatch({ type: 'ungroup', ids })}><Ungroup />{t('Gruppe lösen', 'Ungroup')}</button>}
        {actions.split && <button type="button" onClick={() => void run({ type: 'split', ids })}><Split />{t('Zerlegen', 'Break apart')}</button>}
        {guide && <button type="button" title={t('Die Buchstaben folgen dann der Linie', 'The letters then follow the line')} onClick={() => void dispatch({ type: 'along', id: texts[0].id, shape: guide.id }).then(() => select([texts[0].id]))}><Route />{t('Text an Linie setzen', 'Put text on line')}</button>}
      </div>}
      {pack && <NestButton {...pack} />}
    </section>}
    <section>
      <header><h3>{t('Vervielfältigen', 'Copies')}</h3></header>
      <div className="row3"><Num label={t('Spalten', 'Columns')} unit="" digits={0} min={1} max={200} value={cols} onChange={setCols} /><Num label={t('Reihen', 'Rows')} unit="" digits={0} min={1} max={200} value={rows} onChange={setRows} /><Num label={t('Abstand', 'Gap')} min={0} value={gap} onChange={setGap} /></div>
      <div className="acts">
        <button type="button" disabled={cols * rows < 2} onClick={async () => { const c = await dispatch({ type: 'grid', ids, cols, rows, gap }); select([...ids, ...c]); }}><Grid3x3 />{t('Raster', 'Grid')}</button>
        <button type="button" disabled={!b} onClick={async () => { const pad = 5, room = regionInDesign({ ...doc.job, scrap: null }), c = Math.max(1, Math.floor((room.w - 2 * pad + gap) / (b!.w + gap))), r = Math.max(1, Math.floor((room.h - 2 * pad + gap) / (b!.h + gap))); const add = await dispatch({ type: 'transform', ids, matrix: translate(room.x + pad - b!.x, pad - b!.y) }, { type: 'grid', ids, cols: c, rows: r, gap }); select([...ids, ...add]); }}><Blocks />{t('Material füllen', 'Fill sheet')}</button>
        <button type="button" onClick={() => void run({ type: 'duplicate', ids, dx: 5, dy: 5 })}><Copy />{t('Duplizieren', 'Duplicate')}</button>
      </div>
    </section>
    <section><button type="button" className="danger" onClick={() => { select([]); void dispatch({ type: 'delete', ids }); }}><Trash2 />{t('Löschen', 'Delete')}</button></section>
  </>;
}

/** The pen fonts share a prefix that says nothing to a person. */
const short = (font: string) => font.replace(/^EMS /, '');
/** Wide enough to hold, narrow enough to read */
const bridgeFor = (size: number) => Math.round(Math.max(0.6, Math.min(4, size * 0.045)) * 10) / 10;

function TextProps({ id, p }: { id: string; p: TextParams }) {
  const { fonts } = app.use(), { focusText } = ui.use(), ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(p.text), [query, setQuery] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (document.activeElement !== ref.current) setText(p.text); }, [p.text]);
  // The counter is a one-shot request and is reset here, so selecting a text later does not steal the focus.
  useEffect(() => { if (focusText) { ref.current?.focus(); ref.current?.select(); ui.set({ focusText: 0 }); } }, [focusText]);
  const set = (patch: Partial<TextParams>) => void dispatch({ type: 'text', id, patch });
  const type = (v: string) => { setText(v); clearTimeout(timer.current); timer.current = setTimeout(() => { if (v.trim()) set({ text: v }); }, 250); };
  const { doc, config } = app.use(), o = doc!.objects.find((x) => x.id === id)!, layer = doc!.layers.find((l) => l.id === o.layerId)!, pen = isPen(doc!, layer, config?.custom), lines = onlyLines(o);
  const found = fonts.filter((f) => !query || f.name.toLowerCase().includes(query.toLowerCase())), forPen: [string, typeof fonts] = [t('Für den Stift, aus einer Linie', 'For a pen, single line'), found.filter((f) => f.pen)];
  const own: [string, typeof fonts] = [t('Mitgeliefert', 'Included'), found.filter((f) => f.bundled && !f.pen)], groups = [...(pen ? [forPen, own] : [own, forPen]), [t('Auf diesem Computer', 'On this computer'), found.filter((f) => !f.bundled).slice(0, 80)] as typeof own].filter(([, l]) => l.length);
  const list = groups.flatMap(([, l]) => l), [at, setAt] = useState(-1), ul = useRef<HTMLUListElement>(null);
  useEffect(() => { setAt(-1); }, [query]);
  useEffect(() => { ul.current?.querySelector('.at')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const take = (font: string) => { set({ font }); setQuery(null); (document.activeElement as HTMLElement)?.blur(); };
  return (
    <section>
      <header><h3>{t('Text', 'Text')}</h3></header>
      <textarea ref={ref} rows={Math.min(5, text.split('\n').length + 1)} value={text} aria-label={t('Text', 'Text')} onChange={(e) => type(e.target.value)} onBlur={() => { clearTimeout(timer.current); if (text.trim() && text !== p.text) set({ text }); }} />
      <div className="font-pick">
        <input aria-label={t('Schriftart suchen', 'Search fonts')} value={query ?? short(p.font)} style={lines ? undefined : { fontFamily: `"${p.font}"` }} onFocus={(e) => { clearTimeout(closing.current); setQuery(''); e.target.select(); }} onBlur={() => { closing.current = setTimeout(() => setQuery(null), 150); }} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + list.length) % (list.length || 1)); } else if (e.key === 'Enter') { const f = list[Math.max(0, at)]; if (f && (query || at >= 0)) take(f.name); } else if (e.key === 'Escape') { setQuery(null); e.currentTarget.blur(); } }} placeholder={t('Schriftart suchen', 'Search fonts')} />
        {query !== null && <ul ref={ul}>{groups.map(([title, l]) => <Fragment key={title}><li><h4>{title}</h4></li>{l.map((f) => <li key={f.name}><button type="button" tabIndex={-1} className={f === list[at] ? 'at' : ''} aria-label={short(f.name)} onPointerDown={(e) => { e.preventDefault(); take(f.name); }} style={f.pen ? undefined : { fontFamily: `"${f.name}", sans-serif` }}>{f.pen ? <svg viewBox={`-1 -20 ${f.pen.w + 2} 28`} aria-hidden><path d={f.pen.d} vectorEffect="non-scaling-stroke" /></svg> : f.name}</button></li>)}</Fragment>)}{!list.length && <li className="note">{t('Keine Schrift gefunden', 'No font found')}</li>}</ul>}
      </div>
      {lines && !pen && !o.stones && layer.action !== 'print' && <div className="note warn">{t('Diese Schrift ist zum Schreiben mit dem Stift. Ihre Ebene wird aber geschnitten.', 'This font is for writing with a pen, but its layer will be cut.')} <button type="button" className="link" onClick={() => void dispatch({ type: 'draw', ids: [id] })}>{t('Mit dem Stift zeichnen', 'Draw it with the pen')}</button></div>}
      {!lines && pen && !o.fill && fonts.some((f) => f.pen) && <p className="note">{t('Der Stift zieht hier nur den Rand der Buchstaben nach. In der Liste gibt es Schriften, die er wie von Hand schreibt.', 'The pen only traces the edge of these letters. The list has fonts that it writes like a hand.')}</p>}
      <div className="row2">
        <Num label={t('Schriftgröße', 'Font size')} value={p.size} min={1} max={1000} onChange={(size) => set({ size })} />
        <Num label={t('Zeichenabstand', 'Letter spacing')} value={p.letterSpacing} step={0.1} digits={2} min={-50} max={200} onChange={(letterSpacing) => set({ letterSpacing })} />
        <Num label={t('Zeilenabstand', 'Line height')} unit="×" value={p.lineHeight} step={0.1} digits={2} min={0.3} max={5} onChange={(lineHeight) => set({ lineHeight })} />
        <div className="btn-row end">{([['left', TextAlignStart], ['center', TextAlignCenter], ['right', TextAlignEnd]] as const).map(([a, I]) => <IconBtn key={a} active={p.align === a} label={{ left: t('Linksbündig', 'Left'), center: t('Zentriert', 'Centred'), right: t('Rechtsbündig', 'Right') }[a]} onClick={() => set({ align: a })}><I /></IconBtn>)}</div>
      </div>
      <Course p={p} set={set} />
      {o.type === 'text' && !o.stones && canPick(p.text) && <button type="button" onClick={() => editLetters(o)}><CaseSensitive />{t('Buchstaben einzeln bearbeiten', 'Edit single letters')}</button>}
      {!lines && !o.stones && <><Toggle label={t('Buchstaben verschmelzen', 'Weld letters')} hint={pen ? undefined : t('Schreibschrift wird in einem Stück geschnitten', 'Script fonts cut as one piece')} checked={p.weld} onChange={(weld) => set({ weld })} />
      {(!pen || !!p.bridge) && <Toggle label={t('Stege für Schablonen', 'Stencil bridges')} hint={t('Das Innere von a, e und o bleibt hängen', 'The inside of a, e and o stays attached')} checked={!!p.bridge} onChange={(on) => set({ bridge: on ? bridgeFor(p.size) : 0 })} />}
      {!!p.bridge && <Num label={t('Breite der Stege', 'Bridge width')} value={p.bridge} step={0.1} min={0.3} max={20} onChange={(bridge) => set({ bridge })} />}</>}
    </section>
  );
}

/** The line the letters stand on */
function Course({ p, set }: { p: TextParams; set: (patch: Partial<TextParams>) => void }) {
  const [asking, setAsking] = useState(false), path = p.path, kind = asking ? 'own' : path?.kind ?? 'line', round = (v: number) => Math.max(5, Math.round(v));
  const pick = (k: string) => {
    setAsking(k === 'own' && path?.kind !== 'own');
    // A guess at the width is enough to start with something that can be seen.
    const long = Math.max(...p.text.split('\n').map((l) => l.length)) * p.size * 0.55;
    if (k === 'line') set({ path: undefined }); else if (k === 'wave') set({ path: { kind: 'wave', height: round(p.size * 0.6), length: round(Math.max(p.size * 3, long / 1.5)) } }); else if (k === 'circle') set({ path: { kind: 'circle', d: round(Math.max(p.size * 2, (long * 1.5) / Math.PI)) } });
  };
  const on = (patch: Partial<TextPath>) => set({ path: { ...path, ...patch } as TextPath });
  return <>
    <label className="field"><span>{t('Verlauf', 'Path')}</span><select value={kind} onChange={(e) => pick(e.target.value)}><option value="line">{t('Gerade oder Bogen', 'Straight or arc')}</option><option value="wave">{t('Welle', 'Wave')}</option><option value="circle">{t('Kreis', 'Circle')}</option><option value="own">{t('Eigene Linie', 'Own line')}</option></select></label>
    {asking ? <p className="note">{t('Zeichne eine Linie oder Form. Wähle sie dann zusammen mit dem Text aus und klick auf „Text an Linie setzen“.', 'Draw a line or shape. Then select it together with the text and click “Put text on line”.')}</p>
      : !path ? <Slider label={t('Text biegen', 'Curve text')} unit="°" min={-340} max={340} value={p.bend} onChange={(bend) => set({ bend })} />
      : path.kind === 'wave' ? <div className="row2"><Num label={t('Wellenhöhe', 'Wave height')} value={path.height} min={-500} max={500} onChange={(height) => on({ height })} /><Num label={t('Wellenlänge', 'Wavelength')} value={path.length} step={5} min={5} max={5000} onChange={(length) => on({ length })} /></div>
      : path.kind === 'circle' ? <><Num label={t('Durchmesser', 'Diameter')} value={path.d} step={5} min={5} max={5000} onChange={(d) => on({ d })} /><div className="chips" role="group" aria-label={t('Lage am Kreis', 'Side of the circle')}>{([[false, t('Oben herum', 'Around the top')], [true, t('Unten herum', 'Around the bottom')]] as const).map(([b, label]) => <button type="button" key={label} className={!!path.bottom === b ? 'on' : ''} aria-pressed={!!path.bottom === b} onClick={() => on({ bottom: b })}>{label}</button>)}</div></>
      : <><div className="row2"><Num label={t('Verschieben', 'Move along')} value={path.shift ?? 0} min={-5000} max={5000} onChange={(shift) => on({ shift })} /><Num label={t('Abstand', 'Distance')} value={path.gap ?? 0} step={0.5} min={-500} max={500} onChange={(gap) => on({ gap })} /></div><Toggle label={t('Andere Seite der Linie', 'Other side of the line')} checked={!!path.flip} onChange={(flip) => on({ flip })} /></>}
  </>;
}

/** Colouring in. It only shows where a pen draws and there is something closed to fill. */
/** Fabric for an appliqué is cut on the first seam, or a little inside or outside of it. */
function SeamCut({ objs }: { objs: DesignObject[] }) {
  const l = objs.filter((o) => o.seam);
  if (!l.length) return null;
  return <section>
    <header><h3>{t('Schnitt an der Naht', 'Cut along the seam')}</h3></header>
    <Num label={t('Kleiner oder größer', 'Smaller or larger')} value={l[0].seam!.by} step={0.5} min={-20} max={20} onChange={(by) => void run({ type: 'seam', ids: l.map((o) => o.id), by })} />
    <p className="note">{t('Mit Minus wird der Stoff kleiner geschnitten, mit Plus größer. 0 liegt genau auf der ersten Naht.', 'Minus cuts the fabric smaller, plus larger. 0 is exactly on the first seam.')}</p>
  </section>;
}

function Fill({ objs }: { objs: DesignObject[] }) {
  const { doc, config } = app.use(), pens = new Set(doc!.layers.filter((l) => isPen(doc!, l, config?.custom)).map((l) => l.id));
  const l = objs.filter((o) => pens.has(o.layerId) && o.type !== 'image' && o.contours.some((c) => c.closed));
  if (!l.length) return null;
  const ids = l.map((o) => o.id), first = l.find((o) => o.fill)?.fill, f = first && cleanFill(first), set = (fill: Partial<PenFill> | null) => void dispatch({ type: 'fill', ids, fill });
  const kinds: [PenFill['kind'], string][] = [['lines', t('Linien', 'Lines')], ['cross', t('Gitter', 'Crossed')], ['rings', t('Ringe', 'Rings')]];
  return (
    <section>
      <Toggle label={t('Ausmalen', 'Colour in')} hint={t('Der Stift füllt die Fläche mit Linien', 'The pen fills the area with lines')} checked={!!f} onChange={(on) => set(on ? DEFAULT_FILL : null)} />
      {f && <div className="sub">
        <div className="chips" role="group" aria-label={t('Muster', 'Pattern')}>{kinds.map(([k, name]) => <button type="button" key={k} aria-pressed={f.kind === k} className={f.kind === k ? 'on' : ''} onClick={() => set({ kind: k })}>{name}</button>)}</div>
        <div className="row2">
          <Num label={t('Abstand', 'Distance')} value={f.gap} step={0.1} digits={2} min={0.2} max={50} onChange={(gap) => set({ gap })} />
          {f.kind !== 'rings' && <Num label={t('Winkel', 'Angle')} unit="°" value={f.angle} step={15} min={-360} max={360} onChange={(angle) => set({ angle })} />}
        </div>
        <label className="check"><input type="checkbox" checked={f.outline} onChange={(e) => set({ outline: e.target.checked })} />{t('Rand mitzeichnen', 'Draw the edge too')}</label>
      </div>}
    </section>
  );
}

function ShapeProps({ id, s }: { id: string; s: ShapeParams }) {
  const set = (shape: ShapeParams) => void dispatch({ type: 'shape', id, shape });
  if (s.kind === 'ellipse' || s.kind === 'heart' || s.kind === 'line') return null;
  return (
    <section>
      <header><h3>{{ rect: t('Rechteck', 'Rectangle'), polygon: t('Vieleck', 'Polygon'), star: t('Stern', 'Star') }[s.kind]}</h3></header>
      <div className="row2">
        {s.kind === 'rect' && <Num label={t('Eckenradius', 'Corner radius')} value={s.radius} min={0} onChange={(radius) => set({ ...s, radius })} />}
        {s.kind === 'polygon' && <Num label={t('Ecken', 'Sides')} unit="" digits={0} min={3} max={100} value={s.sides} onChange={(sides) => set({ ...s, sides })} />}
        {s.kind === 'star' && <><Num label={t('Zacken', 'Points')} unit="" digits={0} min={3} max={100} value={s.points} onChange={(points) => set({ ...s, points })} /><Num label={t('Innenradius', 'Inner radius')} unit="%" digits={0} min={5} max={99} value={s.inner * 100} onChange={(v) => set({ ...s, inner: v / 100 })} /></>}
      </div>
    </section>
  );
}
