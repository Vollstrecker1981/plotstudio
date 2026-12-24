import { BringToFront, ClipboardPaste, Combine, Copy, CopyPlus, Group, ImageDown, Maximize, Scissors, SendToBack, Spline, Split, SquareDashedBottom, SquareDashedMousePointer, SquaresSubtract, Trash2, Type, Ungroup } from 'lucide-react';
import { units } from '../core/commands';
import { app, dispatch, t } from './api';
import { canPaste, copy, cuttableIds, paste, removeSelected, run, select, selectAll, ui } from './ui';
import { Popup } from './controls';

/** Only what fits the selection; everything else stays in the panel. */
export function ContextMenu({ onImport }: { onImport: () => void }) {
  const doc = app.use().doc!, { menu, sel } = ui.use();
  if (!menu) return null;
  const objs = doc.objects.filter((o) => sel.includes(o.id)), ids = objs.map((o) => o.id), one = objs.length === 1 ? objs[0] : null;
  const item = (icon: React.ReactNode, text: string, fn: () => void, keys?: string) => <button type="button" role="menuitem" onClick={fn}>{icon}{text}{keys && <kbd>{keys}</kbd>}</button>;
  const pop = (children: React.ReactNode) => <Popup key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y} label={t('Aktionen', 'Actions')} onClose={() => ui.set({ menu: null })}>{children}</Popup>;
  if (!objs.length) return pop(<>
    {canPaste() && item(<ClipboardPaste />, t('Einfügen', 'Paste'), () => void paste(), t('Strg V', 'Ctrl V'))}
    {doc.objects.length > 0 && item(<SquareDashedMousePointer />, t('Alles auswählen', 'Select all'), selectAll, t('Strg A', 'Ctrl A'))}
    {item(<ImageDown />, t('Motiv importieren', 'Import artwork'), onImport, t('Strg I', 'Ctrl I'))}
    {item(<Maximize />, t('Alles zeigen', 'Fit view'), () => ui.set((s) => ({ fit: s.fit + 1 })), '0')}
  </>);
  const groups = units(objs).length, lines = objs.every((o) => o.type !== 'image'), can = new Set(cuttableIds(doc)), cut = ids.filter((i) => can.has(i));
  const layers = doc.layers.filter((l) => !l.locked), on = one || objs.every((o) => o.layerId === objs[0].layerId) ? objs[0].layerId : null;
  return pop(<>
    {one?.type === 'text' && item(<Type />, t('Text bearbeiten', 'Edit text'), () => ui.set((s) => ({ focusText: s.focusText + 1 })))}
    {one && lines && one.type !== 'text' && item(<Spline />, t('Punkte bearbeiten', 'Edit nodes'), () => ui.set({ tool: 'nodes' }), 'A')}
    {groups > 1 && lines && item(<Combine />, t('Verschmelzen', 'Weld'), () => void run({ type: 'boolean', op: 'union', ids }))}
    {groups > 1 && lines && item(<SquaresSubtract />, t('Oberes ausstanzen', 'Subtract the upper one'), () => void run({ type: 'boolean', op: 'subtract', ids }))}
    {groups > 1 && item(<Group />, t('Gruppieren', 'Group'), () => void dispatch({ type: 'group', ids }), t('Strg G', 'Ctrl G'))}
    {objs.some((o) => o.groupId) && groups === 1 && item(<Ungroup />, t('Gruppe lösen', 'Ungroup'), () => void dispatch({ type: 'ungroup', ids }))}
    {lines && item(<SquareDashedBottom />, t('Kontur mit 3 mm Abstand', 'Outline 3 mm around it'), () => void run({ type: 'offset', ids, distance: 3, outerOnly: true }))}
    {one && lines && one.contours.length > 1 && item(<Split />, t('Zerlegen', 'Break apart'), () => void run({ type: 'split', ids }))}
    <hr />
    {item(<Copy />, t('Kopieren', 'Copy'), () => copy(ids), t('Strg C', 'Ctrl C'))}
    {canPaste() && item(<ClipboardPaste />, t('Einfügen', 'Paste'), () => void paste(), t('Strg V', 'Ctrl V'))}
    {item(<CopyPlus />, t('Duplizieren', 'Duplicate'), () => void run({ type: 'duplicate', ids, dx: 5, dy: 5 }), t('Strg D', 'Ctrl D'))}
    {doc.objects.length > objs.length && <>
      {item(<BringToFront />, t('Nach vorn', 'Bring to front'), () => void dispatch({ type: 'order', ids, to: 'front' }))}
      {item(<SendToBack />, t('Nach hinten', 'Send to back'), () => void dispatch({ type: 'order', ids, to: 'back' }))}
    </>}
    {layers.length > 1 && <div className="menu-layers" role="group" aria-label={t('Ebene', 'Layer')}><span>{t('Ebene', 'Layer')}</span>{layers.map((l) => <button type="button" role="menuitemradio" aria-checked={l.id === on} key={l.id} aria-label={l.name} title={l.name} style={{ background: l.color }} onClick={() => { ui.set({ layer: l.id }); void dispatch({ type: 'update', ids, patch: { layerId: l.id } }); }} />)}</div>}
    <hr />
    {cut.length > 0 && cut.length < can.size && item(<Scissors />, t('Nur das schneiden', 'Cut only this'), () => { select([]); ui.set({ mode: 'cut', tool: 'select', parts: cut, sim: null, playing: false }); })}
    {item(<Trash2 />, t('Löschen', 'Delete'), removeSelected, t('Entf', 'Del'))}
  </>);
}
