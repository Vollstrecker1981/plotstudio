import { useMemo, useState } from 'react';
import { Check, Copy, FileDown, Gem, SquarePen, Target, Trash2 } from 'lucide-react';
import type { DesignObject, Doc } from '../core/types';
import type { Command } from '../core/commands';
import type { StoneKind } from '../engine/engine';
import { boxOfContours, contoursToPath } from '../core/geometry';
import { shapeContours } from '../core/shapes';
import { circle, cleanStones, countStones, findStone, holeFor, layStones, MAX_STONES, MIN_GAP, otherSize, ownStones, resizeStones, stonesOf, STONE_COLORS, STONES, THIN_GAP, withSpare, type Stone, type Stones } from '../core/stones';
import { listPdf } from '../core/list-pdf';
import { act, app, dispatch, download, lang, len, say, t, toast } from './api';
import { editStones, select, ui } from './ui';
import { Num, Swatches, Toggle } from './controls';

const amount = (n: number) => n.toLocaleString(lang());
/** Starts a project with a word in stones and puts the cursor into it. */
export async function newStones() {
  const r = await act<{ tab: string; text: string }>('stones.new');
  if (!r) return;
  ui.set({ home: false });
  // Showing another project clears the selection, so this waits until it is there.
  for (let i = 0; i < 250 && (app.get().tab !== r.tab || !app.get().doc?.objects.some((o) => o.id === r.text)); i++) await new Promise((ok) => setTimeout(ok, 20));
  setTimeout(() => { select([r.text]); ui.set((s) => ({ focusText: s.focusText + 1 })); }, 50);
}

/** From now on these stones of an object are set by hand. */
export const saveStones = (o: DesignObject, l: Stone[]) => dispatch({ type: 'stones', ids: [o.id], stones: { own: ownStones(o, l) } });
const testHole = async (size: string, hole: number) => { if (await act('stones.test', { size, hole })) ui.set({ home: false }); };
// One hole fits all stones of a size, so it changes in the whole project and is kept for the next one.
const setHole = (size: string, hole: number) => { void dispatch({ type: 'stones.hole', size, hole }); void act('config', { stoneHoles: { ...app.get().config?.stoneHoles, [size]: hole } }); };
/** The sizes that are there, with how many of each */
const sizesIn = (l: Stone[]) => [...new Set(l.map((q) => q.size))].map((id) => { const x = findStone(id), same = l.filter((q) => q.size === id); return { ...x, name: nameOf(id), n: same.length, hole: same[0].hole }; }).sort((a, b) => a.d - b.d);
/** SS10, or the diameter in the unit of the window */
const usual = (id: string) => STONES.some((s) => s.id === id), nameOf = (id: string) => (usual(id) ? findStone(id).name : len(findStone(id).d));

function Sizes({ on, onPick }: { on: string[]; onPick: (id: string) => void }) {
  const { doc } = app.use(), other = on.find((id) => !usual(id)), known = other ?? doc!.objects.flatMap((o) => (o.stones ? stonesOf(o).map((q) => q.size) : [])).find((id) => !usual(id));
  return <>
    <div className="chips" role="group" aria-label={t('Größe der Steine', 'Stone size')}>
      {STONES.map((x) => <button type="button" key={x.id} title={len(x.d)} aria-pressed={on.includes(x.id)} className={on.includes(x.id) ? 'on' : ''} onClick={() => onPick(x.id)}>{x.name}</button>)}
      <button type="button" title={t('Für alle anderen Steine, zum Beispiel SS8 oder SS34', 'For all other stones, for example SS8 or SS34')} aria-pressed={!!other} className={other ? 'on' : ''} onClick={() => { if (!other) onPick(known ?? 'd3.2'); }}>{t('Eigene', 'Custom')}</button>
    </div>
    {other && on.length === 1 && <Num label={t('Durchmesser der Steine', 'Diameter of the stones')} value={findStone(other).d} step={0.1} min={1} max={12} onChange={(d) => onPick(otherSize(d))} />}
  </>;
}
/** The layer comes first if its colour is none of the usual ones, so that there is a way back to it. */
function Colors({ value, layer, label, onPick }: { value: string; layer: { name: string; color: string }; label: string; onPick: (hex: string) => void }) {
  const own = layer.color.toLowerCase(), list = STONE_COLORS.some((c) => c.hex === own) ? STONE_COLORS : [{ hex: own, de: layer.name, en: layer.name }, ...STONE_COLORS];
  return <div className="field stack"><span>{label}</span><Swatches free list={list} value={value} label={label} onPick={(c) => onPick(c.toLowerCase())} /></div>;
}
/** Stones from the drawer at home: size and colour in one click, under the name on their bag. Nothing but a link as long as there are none. */
function Kinds({ size, color, onPick }: { /** What is set now, empty if it differs */ size?: string; color?: string; onPick: (k: StoneKind) => void }) {
  const list = app.use().config?.stoneKinds ?? [], now = list.find((k) => k.size === size && k.color === color), [name, setName] = useState<string | null>(null), save = (stoneKinds: StoneKind[]) => act('config', { stoneKinds });
  const known = STONE_COLORS.find((c) => c.hex === color);
  return <div className="stone-kinds">
    {list.length > 0 && <div className="chips" role="group" aria-label={t('Meine Steine', 'My stones')}>{list.map((k, i) => <button type="button" key={i} title={`${nameOf(k.size)}, ${len(findStone(k.size).d)}`} aria-pressed={k === now} className={k === now ? 'on' : ''} onClick={() => onPick(k)}><i style={{ background: k.color }} />{k.name}</button>)}</div>}
    {name !== null ? <form className="naming" onSubmit={(e) => { e.preventDefault(); if (!name.trim() || !size || !color) return; setName(null); void save([...list, { name: name.trim(), size, color }]); }}>
      <label className="field stack"><span>{t('Name des Steins', 'Name of the stone')}</span><input autoFocus value={name} maxLength={60} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setName(null); }} /></label>
      <div className="acts"><button type="submit" className="primary" disabled={!name.trim()}>{t('Merken', 'Keep')}</button><button type="button" onClick={() => setName(null)}>{t('Verwerfen', 'Discard')}</button></div>
    </form> : now ? <button type="button" className="link" onClick={() => void save(list.filter((k) => k !== now))}>{t(`„${now.name}“ entfernen`, `Remove “${now.name}”`)}</button>
      : size && color && <button type="button" className="link" title={t('Größe und Farbe stehen dann in jedem Projekt mit einem Klick bereit', 'Size and colour are then one click away in every project')} onClick={() => setName(`${known ? `${say(known)} ` : ''}${nameOf(size)}`)}>{t('Diesen Stein merken', 'Keep this stone')}</button>}
  </div>;
}
function Count({ stones }: { stones: Stone[] }) {
  const l = sizesIn(stones), n = stones.length;
  return <p className="stone-count" role="status"><Gem /><b>{n === 1 ? t('1 Stein', '1 stone') : t(`${amount(n)} Steine`, `${amount(n)} stones`)}</b><span>{l.length === 1 ? (usual(l[0].id) ? `${l[0].name}, ${len(l[0].d)}` : l[0].name) : l.map((x) => `${amount(x.n)} × ${x.name}`).join(', ')}</span></p>;
}

/** Takes the place of the properties while single stones are set, moved or deleted on the canvas. */
export function StoneEditor({ o }: { o: DesignObject }) {
  const { doc, config } = app.use(), { gems, gemSize, gemColor } = ui.use(), layer = doc!.layers.find((x) => x.id === o.layerId)!, l = stonesOf(o), picked = gems.filter((i) => i < l.length), n = picked.length;
  const size = (id: string) => {
    ui.set({ gemSize: id });
    if (!n) return;
    const r = resizeStones(l, picked, id, holeFor(doc!, id, config?.stoneHoles), cleanStones(o.stones!).gap);
    ui.set({ gems: r.picked }); void saveStones(o, r.stones);
  };
  const rest = (o.stones!.color ?? layer.color).toLowerCase(), color = (hex: string) => {
    const own = hex === rest ? o.stones!.color : hex;
    ui.set({ gemColor: own ?? null });
    if (n) void saveStones(o, l.map((q, i) => (picked.includes(i) ? { p: q.p, size: q.size, hole: q.hole, ...(own ? { color: own } : {}) } : q)));
  };
  const take = (k: StoneKind) => {
    const own = k.color === rest ? o.stones!.color : k.color;
    ui.set({ gemSize: k.size, gemColor: own ?? null });
    if (!n) return;
    const r = resizeStones(l, picked, k.size, holeFor(doc!, k.size, config?.stoneHoles), cleanStones(o.stones!).gap);
    ui.set({ gems: r.picked }); void saveStones(o, r.stones.map((q, i) => (r.picked.includes(i) ? { p: q.p, size: q.size, hole: q.hole, ...(own ? { color: own } : {}) } : q)));
  };
  const on = n ? [...new Set(picked.map((i) => l[i].size))] : [gemSize], colors = new Set(picked.map((i) => l[i].color ?? rest));
  return (
    <section className="stone-set">
      <header><h3>{t('Steine einzeln bearbeiten', 'Edit single stones')}</h3></header>
      <p className="note">{t('Ein Klick setzt einen Stein, Ziehen verschiebt ihn. Im Rahmen wählst du mehrere aus.', 'Click to set a stone, drag to move it. Draw a frame to pick several.')}</p>
      <Count stones={l} />
      <div className="field stack"><span>{n > 1 ? t(`Größe der ${n} ausgewählten Steine`, `Size of the ${n} picked stones`) : n ? t('Größe des ausgewählten Steins', 'Size of the picked stone') : t('Größe für neue Steine', 'Size for new stones')}</span>
        <Sizes on={on} onPick={size} /></div>
      <Colors label={n > 1 ? t(`Farbe der ${n} ausgewählten Steine`, `Colour of the ${n} picked stones`) : n ? t('Farbe des ausgewählten Steins', 'Colour of the picked stone') : t('Farbe für neue Steine', 'Colour for new stones')} value={n ? (colors.size === 1 ? [...colors][0] : '') : gemColor ?? rest} layer={layer} onPick={color} />
      <Kinds size={on.length === 1 ? on[0] : undefined} color={n ? (colors.size === 1 ? [...colors][0] : undefined) : gemColor ?? rest} onPick={(k) => take(k)} />
      <div className="row2">
        <button type="button" disabled={!n} onClick={() => { ui.set({ gems: [] }); void saveStones(o, l.filter((_, i) => !picked.includes(i))); }}><Trash2 />{t('Löschen', 'Delete')}</button>
        <button type="button" className="primary" onClick={() => ui.set({ tool: 'select', gems: [] })}><Check />{t('Fertig', 'Done')}</button>
      </div>
    </section>
  );
}

/** Rhinestones on what is selected. The outline stays editable, so there is nothing to take apart or to start over. */
export function StoneSection({ objs }: { objs: DesignObject[] }) {
  const { doc, config } = app.use(), prints = new Set(doc!.layers.filter((l) => l.action === 'print').map((l) => l.id));
  const l = objs.filter((o) => o.type !== 'image' && o.contours.length && !prints.has(o.layerId)), set = l.filter((o) => o.stones), count = set.reduce((n, o) => n + stonesOf(o).length, 0);
  if (!l.length) return null;
  const ids = l.map((o) => o.id), holes = config?.stoneHoles, s = set[0]?.stones && cleanStones(set[0].stones), put = (stones: Extract<Command, { type: 'stones' }>['stones']) => void dispatch({ type: 'stones', ids, stones });
  const kinds: [Stones['layout'], string, string][] = [
    ['center', t('Eine Reihe', 'Single row'), t('In der Mitte der Striche, gut für Schrift', 'Along the middle of the strokes, good for lettering')], ['rings', t('Gefüllt', 'Filled'), t('Reihen, die dem Umriss folgen', 'Rows that follow the outline')],
    ['rows', t('In Reihen', 'In rows'), t('Gerade, versetzte Reihen', 'Straight, staggered rows')], ['edge', t('Nur am Rand', 'Outline only'), t('Eine Reihe auf dem Umriss', 'One row on the outline')],
  ];
  const layer = doc!.layers.find((x) => x.id === (set[0] ?? l[0]).layerId)!, hand = set.some((o) => o.stones!.own), stones = set.flatMap(stonesOf), one = objs.length === 1 ? set[0] : undefined;
  const edit = one && <button type="button" onClick={() => editStones(one)}><SquarePen />{t('Steine einzeln bearbeiten', 'Edit single stones')}</button>;
  return (
    <section className="stone-set">
      <Toggle label={t('Strasssteine', 'Rhinestones')} hint={s ? undefined : t('Setzt Steine auf die Form und schneidet dafür eine Schablone', 'Sets stones on the shape and cuts a template for them')} checked={!!s} onChange={(on) => put(on ? cleanStones(l.every((o) => o.type === 'text') ? { layout: 'center' } : l.some((o) => o.type !== 'text' && !o.contours.some((c) => c.closed)) ? { layout: 'edge' } : {}, holes) : null)} />
      {s && <>
        <Count stones={stones} />
        {count >= MAX_STONES && <p className="note warn">{t('Mehr Steine setzt PlotStudio nicht. Nimm größere Steine oder eine kleinere Form.', 'PlotStudio does not set more stones than this. Use larger stones or a smaller shape.')}</p>}
        {hand ? <>
          <p className="note">{t('Diese Steine sind von Hand gesetzt.', 'These stones are set by hand.')} <button type="button" className="link" onClick={() => put({ own: null })}>{t('Neu anordnen', 'Lay out again')}</button></p>
          {edit}
          {sizesIn(stones).map((x) => <div className="row2" key={x.id}><Num label={t(`Loch für ${x.name}`, `Hole for ${x.name}`)} value={x.hole} step={0.1} digits={2} min={1} max={15} onChange={(v) => setHole(x.id, v)} /><button type="button" onClick={() => void testHole(x.id, x.hole)}><Target />{t('Testen', 'Test')}</button></div>)}
        </> : <>
        <Sizes on={[s.size]} onPick={(size) => put({ size, hole: cleanStones({ size }, holes).hole })} />
        {set.some((o) => o.contours.some((c) => c.closed)) && <div className="chips" role="group" aria-label={t('Anordnung der Steine', 'Stone layout')}>{kinds.map(([k, name, hint]) => <button type="button" key={k} title={hint} aria-pressed={s.layout === k} className={s.layout === k ? 'on' : ''} onClick={() => put({ layout: k })}>{name}</button>)}</div>}
        <div className="row2">
          <Num label={t('Abstand', 'Distance')} value={s.gap} step={0.1} digits={2} min={MIN_GAP} max={50} onChange={(gap) => put({ gap })} />
          <Num label={t('Lochgröße', 'Hole size')} value={s.hole} step={0.1} digits={2} min={1} max={15} onChange={(v) => setHole(s.size, v)} />
        </div>
        {s.gap < THIN_GAP && <p className="note">{t('Zwischen den Löchern bleibt nur ein sehr schmaler Steg. Er kann beim Abziehen reißen.', 'Only a very thin strip of film is left between the holes. It may tear when you peel it off.')}</p>}
        <button type="button" onClick={() => void testHole(s.size, s.hole)}><Target />{t('Lochgröße testen', 'Test the hole size')}</button>
        </>}
        <Colors label={t('Farbe der Steine', 'Colour of the stones')} value={s.color ?? layer.color} layer={layer} onPick={(c) => put({ color: c === layer.color.toLowerCase() ? null : c })} />
        {!hand && <Kinds size={s.size} color={(s.color ?? layer.color).toLowerCase()} onPick={(k) => put({ size: k.size, hole: cleanStones({ size: k.size }, holes).hole, color: k.color === layer.color.toLowerCase() ? null : k.color })} />}
        {!hand && edit}
      </>}
    </section>
  );
}

/** On the sheet for trying holes: the answer goes straight back to the design. */
export function StoneTest() {
  const { doc, config } = app.use(), q = doc!.job.stoneTest;
  if (!q) return null;
  const pick = async (hole: number) => { const r = await act<{ back: boolean }>('stones.hole', { size: q.size, hole }); if (r) toast(t(`${nameOf(q.size)} bekommt ab jetzt Löcher mit ${len(hole)}.`, `${nameOf(q.size)} now gets holes of ${len(hole)}.`)); };
  return (
    <section className="stone-set">
      <header><h3>{t('Welches Loch passt?', 'Which hole fits?')}</h3></header>
      <p className="note">{t(`Schneide den Bogen und leg in jede Spalte Steine der Größe ${nameOf(q.size)}. Gut ist das Loch, in das der Stein leicht fällt, ohne darin zu kippen.`, `Cut the sheet and put stones of size ${nameOf(q.size)} into each column. The right hole is the one that the stone drops into easily without tilting.`)}</p>
      <div className="chips" role="group" aria-label={t('Lochgröße', 'Hole size')}>{q.holes.map((h) => <button type="button" key={h} aria-pressed={config?.stoneHoles[q.size] === h} className={config?.stoneHoles[q.size] === h ? 'on' : ''} onClick={() => void pick(h)}>{len(h)}</button>)}</div>
    </section>
  );
}

/** What to buy or count out, for the whole project */
export function StoneList({ doc }: { doc: Doc }) {
  const kinds = app.use().config?.stoneKinds ?? [], list = useMemo(() => countStones(doc), [doc]), [times, setTimes] = useState(1);
  if (!list.length) return null;
  const kindOf = (size: string, color: string) => kinds.find((k) => k.size === size && k.color === color.toLowerCase());
  const rows = list.map((c) => {
    const l = doc.layers.find((x) => x.id === c.layerId), known = STONE_COLORS.find((x) => x.hex === c.color);
    return { ...c, hex: c.color ?? l!.color, size: nameOf(c.size), d: findStone(c.size).d, name: kindOf(c.size, c.color ?? l!.color)?.name ?? (l ? l.name : known ? say(known) : c.color!), count: c.count * times };
  });
  const total = rows.reduce((n, r) => n + r.count, 0), spare = rows.reduce((n, r) => n + withSpare(r.count), 0);
  const pdf = () => download(`${doc.name} ${t('Strasssteine', 'Rhinestones')}.pdf`, listPdf({
    title: t('Bestellliste für Strasssteine', 'Order list for rhinestones'), sub: `${doc.name}${times > 1 ? `, ${times} ×` : ''}, ${new Date().toLocaleDateString(lang())}`,
    head: [t('Größe', 'Size'), t('Durchmesser', 'Diameter'), t('Farbe', 'Colour'), t('Anzahl', 'Number'), t('Mit 10 % Reserve', 'With 10% spare')],
    rows: rows.map((r) => ({ color: r.hex, cells: [r.size, len(r.d), r.name, amount(r.count), amount(withSpare(r.count))] })), total: [t('Zusammen', 'Total'), '', '', amount(total), amount(spare)],
    note: t('Ein paar Steine gehen immer verloren, deshalb die Reserve.', 'A few stones always get lost, hence the spare ones.'), foot: 'PlotStudio, github.com/Vollstrecker1981/plotstudio',
  }) as Uint8Array<ArrayBuffer>, 'application/pdf');
  const copy = () => void navigator.clipboard.writeText(rows.map((r) => `${amount(withSpare(r.count))} × ${r.size}${r.size === len(r.d) ? '' : ` (${len(r.d)})`}, ${r.name}`).join('\n')).then(() => toast(t('Kopiert, mit 10 % Reserve', 'Copied, with 10% spare')));
  return (
    <section className="stone-set">
      <header><h3>{t('Strasssteine', 'Rhinestones')}</h3></header>
      <ul className="stone-list">{rows.map((r) => <li key={`${r.size}${r.color ?? r.layerId}`}><i style={{ background: r.hex }} /><span>{r.size}<small>{r.name}</small></span><b>{amount(r.count)}</b></li>)}</ul>
      <Num label={t('Für wie viele Stücke?', 'For how many pieces?')} value={times} unit="" digits={0} min={1} max={9999} onChange={(v) => setTimes(Math.round(v))} />
      <div className="row2">
        <button type="button" onClick={pdf}><FileDown />{t('Bestellliste', 'Order list')}</button>
        <button type="button" onClick={copy}><Copy />{t('Kopieren', 'Copy')}</button>
      </div>
    </section>
  );
}

/** A heart in stones for the start page */
export function StoneSample() {
  const { d, b } = useMemo(() => { const c = shapeContours({ kind: 'heart', w: 62, h: 56 }), s = cleanStones({ size: 'ss16', layout: 'rings' }); return { d: contoursToPath(layStones(c, s).map((p) => circle(p, 2))), b: boxOfContours(c)! }; }, []);
  return <svg viewBox={`${b.x - 3} ${b.y - 3} ${b.w + 6} ${b.h + 6}`} className="stone-sample" aria-hidden="true"><path d={d} /></svg>;
}
