import { BookmarkPlus, Gem, BringToFront, CircleDashed, ClipboardPaste, Combine, Copy, CopyPlus, Group, ImageDown, LayoutDashboard, Maximize, PenLine, Scissors, SendToBack, Spline, Split, SquareDashedBottom, SquareDashedMousePointer, SquaresSubtract, Trash2, Type, Ungroup, CaseSensitive } from 'lucide-react';
import { units } from '../core/commands';
import { app, ctrl, dispatch, t } from './api';
import { editStones, canPaste, copy, cuttableIds, nesting, paste, pathActions, removeSelected, run, select, selectAll, toLayer, ui, workIn } from './ui';
import { canPick, wholeText } from '../core/letters';
import { editLetters } from './Letters';
import { Popup } from './controls';

/** Only what fits the selection; everything else stays in the panel. */
export function ContextMenu({ onImport }: { onImport: () => void }) {
  const doc = app.use().doc!, { menu, sel } = ui.use();
  if (!menu) return null;
  const objs = doc.objects.filter((o) => sel.includes(o.id)), ids = objs.map((o) => o.id), one = objs.length === 1 ? objs[0] : null;
  const item = (icon: React.ReactNode, text: string, fn: () => void, keys?: string) => <button type="button" role="menuitem" onClick={fn}>{icon}{text}{keys && <kbd>{keys}</kbd>}</button>;
  const pop = (children: React.ReactNode) => <Popup key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y} label={t('Aktionen', 'Actions')} onClose={() => ui.set({ menu: null })}>{children}</Popup>;
  const pack = nesting(doc, objs), nest = pack && item(<LayoutDashboard />, pack.label, pack.run);
  if (!objs.length) return pop(<>
    {canPaste() && item(<ClipboardPaste />, t('Einfügen', 'Paste'), () => void paste(), ctrl('V'))}
    {doc.objects.length > 0 && item(<SquareDashedMousePointer />, t('Alles auswählen', 'Select all'), selectAll, ctrl('A'))}
    {nest}
    {item(<ImageDown />, t('Importieren (SVG, PDF, PNG …)', 'Import (SVG, PDF, PNG …)'), onImport, ctrl('I'))}
    {item(<Maximize />, t('Alles zeigen', 'Fit view'), () => ui.set((s) => ({ fit: s.fit + 1 })), '0')}
  </>);
  const word = wholeText(objs), groups = units(objs).length, actions = pathActions(objs), can = new Set(cuttableIds(doc)), cut = ids.filter((i) => can.has(i)), work = workIn(doc, null, cut);
  const layers = doc.layers.filter((l) => !l.locked), on = one || objs.every((o) => o.layerId === objs[0].layerId) ? objs[0].layerId : null;
  return pop(<>
    {word && item(<Type />, t('Text bearbeiten', 'Edit text'), () => ui.set((s) => ({ focusText: s.focusText + 1 })))}
    {word && !word.stones && canPick(word.text.text) && item(<CaseSensitive />, t('Buchstaben einzeln bearbeiten', 'Edit single letters'), () => editLetters(word))}
    {one && actions.outline && one.type !== 'text' && item(<Spline />, t('Punkte bearbeiten', 'Edit nodes'), () => ui.set({ tool: 'nodes' }), 'A')}
    {one?.stones && item(<Gem />, t('Steine einzeln bearbeiten', 'Edit single stones'), () => editStones(one))}
    {objs.some((o) => o.stones) && item(<CircleDashed />, t('In Kreise umwandeln', 'Turn into circles'), () => void run({ type: 'stones.circles', ids }))}
    {actions.weld && item(<Combine />, t('Verschmelzen', 'Weld'), () => void run({ type: 'boolean', op: 'union', ids }))}
    {actions.combineAreas && item(<SquaresSubtract />, t('Oberes ausstanzen', 'Subtract the upper one'), () => void run({ type: 'boolean', op: 'subtract', ids }))}
    {groups > 1 && item(<Group />, t('Gruppieren', 'Group'), () => void dispatch({ type: 'group', ids }), ctrl('G'))}
    {objs.some((o) => o.groupId) && groups === 1 && item(<Ungroup />, t('Gruppe lösen', 'Ungroup'), () => void dispatch({ type: 'ungroup', ids }))}
    {nest}
    {actions.outline && item(<SquareDashedBottom />, t('Kontur mit 3 mm Abstand', 'Outline 3 mm around it'), () => void run({ type: 'offset', ids, distance: 3, outerOnly: true }))}
    {one && actions.split && item(<Split />, t('Zerlegen', 'Break apart'), () => void run({ type: 'split', ids }))}
    <hr />
    {item(<Copy />, t('Kopieren', 'Copy'), () => copy(ids), ctrl('C'))}
    {canPaste() && item(<ClipboardPaste />, t('Einfügen', 'Paste'), () => void paste(), ctrl('V'))}
    {item(<BookmarkPlus />, t('Als eigenes Motiv merken', 'Keep as my own motif'), () => ui.set({ dialog: 'motif.keep' }))}
    {item(<CopyPlus />, t('Duplizieren', 'Duplicate'), () => void run({ type: 'duplicate', ids, dx: 5, dy: 5 }), ctrl('D'))}
    {doc.objects.length > objs.length && <>
      {item(<BringToFront />, t('Nach vorn', 'Bring to front'), () => void dispatch({ type: 'order', ids, to: 'front' }))}
      {item(<SendToBack />, t('Nach hinten', 'Send to back'), () => void dispatch({ type: 'order', ids, to: 'back' }))}
    </>}
    {layers.length > 1 && <div className="menu-layers" role="group" aria-label={t('Ebene', 'Layer')}><span>{t('Ebene', 'Layer')}</span>{layers.map((l) => <button type="button" role="menuitemradio" aria-checked={l.id === on} key={l.id} aria-label={l.name} title={l.name} style={{ background: l.color }} onClick={() => toLayer(l.id, ids)} />)}</div>}
    <hr />
    {cut.length > 0 && cut.length < can.size && item(work === 'pen' ? <PenLine /> : <Scissors />, work === 'pen' ? t('Nur das zeichnen', 'Draw only this') : work === 'both' ? t('Nur das zeichnen und schneiden', 'Draw and cut only this') : t('Nur das schneiden', 'Cut only this'), () => { select([]); ui.set({ mode: 'cut', tool: 'select', parts: cut, sim: null, playing: false }); })}
    {item(<Trash2 />, t('Löschen', 'Delete'), removeSelected, t('Entf', 'Del'))}
  </>);
}
