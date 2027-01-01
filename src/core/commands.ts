import { regionInDesign } from './region';
import type { Box, Contour, DesignObject, Doc, JobSetup, Layer, Letter, Matrix, PenFill, Pt, ShapeParams, TextParams } from './types';
import { applyPt, boxOfContours, boxOfPts, contoursToPath, flatten, IDENTITY, insideRings, invert, matrixScale, mul, polyLength, rotateAbout, transformContours, translate, unionBox } from './geometry';
import { booleanOp, offsetContours, type BooleanOp } from './boolean';
import { objectContours, onlyLines, ownContours, shapeContours } from './shapes';
import { STONE_FILM } from './materials';
import { cleanStones, findStone, settle, stoneHoles, withHole, type Stones } from './stones';
import { nest } from './nest';
import { cleanText, isText, partsOf, patchParts, unite } from './letters';
import { guideLine } from './text-path';
import { cleanFill, sheetAngle } from './hatch';
import { problem, type Text } from './i18n/message';

export type Edge = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'center' | 'inside';
export type NewObject = Partial<DesignObject> & { type: DesignObject['type'] };

/** Every change to a document is one of these. The window, the undo history and the MCP server all speak this language. */
export type Command =
  /** `layers`: where the objects came from, when they are pasted from another project */
  | { type: 'add'; objects: NewObject[]; layers?: Layer[] }
  | { type: 'update'; ids: string[]; patch: { name?: string; layerId?: string } }
  /** Colour in with the pen; null = only the outline */
  | { type: 'fill'; ids: string[]; fill: Partial<PenFill> | null }
  /** Set with rhinestones; null = the outline again */
  | { type: 'stones'; ids: string[]; stones: (Partial<Omit<Stones, 'own' | 'color'>> & { /** null = the colour of the layer */ color?: string | null; /** null lays them out again */ own?: Stones['own'] | null }) | null }
  /** Turns the holes into plain circles. What they came from stays on a hidden layer, ready to be edited. */
  | { type: 'stones.circles'; ids: string[]; name?: string }
  | { type: 'stones.hole'; size: string; hole: number }
  /** Get ready to cut the holes for the stones and nothing else: they go into template film, all the rest is hidden. */
  | { type: 'template'; name?: string }
  /** Draw with the pen from now on. The layer turns into a pen layer, unless something else on it is still to be cut. */
  | { type: 'draw'; ids: string[]; name?: string }
  | { type: 'transform'; ids: string[]; matrix: Matrix }
  | { type: 'text'; id: string; patch: Partial<TextParams> }
  | { type: 'shape'; id: string; shape: ShapeParams }
  /** Single letters of a text by their place in it. `set` moves, resizes or turns them, null makes them plain again. `to` cuts them from the film of another layer, or from one of a colour that gets a layer of its own if there is none. */
  | { type: 'letters'; id: string; set?: Record<number, Letter | null>; at?: number[]; to?: { layerId: string } | { color: string; name: string } }
  /** Sets a text onto the outline of another object. A plain line is used up, a closed shape stays. */
  | { type: 'along'; id: string; shape: string }
  | { type: 'contours'; id: string; contours: Contour[] }
  | { type: 'delete'; ids: string[] }
  | { type: 'duplicate'; ids: string[]; dx: number; dy: number }
  | { type: 'order'; ids: string[]; to: 'front' | 'back' }
  | { type: 'group'; ids: string[] }
  | { type: 'ungroup'; ids: string[] }
  | { type: 'boolean'; op: BooleanOp; ids: string[] }
  | { type: 'offset'; ids: string[]; distance: number; outerOnly?: boolean; sharp?: boolean }
  /** Makes the cut smaller (negative) or larger than the seam it follows, holes the other way round. 0 is the seam itself. */
  | { type: 'seam'; ids: string[]; by: number }
  | { type: 'split'; ids: string[] }
  | { type: 'align'; ids: string[]; edge: Edge; to: 'selection' | 'media' }
  | { type: 'distribute'; ids: string[]; axis: 'x' | 'y' }
  | { type: 'grid'; ids: string[]; cols: number; rows: number; gap: number }
  | { type: 'nest'; ids: string[]; gap: number; rotate: boolean }
  | { type: 'layer.add'; layer: Partial<Layer> }
  | { type: 'layer.update'; id: string; patch: Partial<Layer> }
  | { type: 'layer.delete'; id: string }
  | { type: 'layer.move'; id: string; index: number }
  | { type: 'job'; patch: Partial<JobSetup> }
  | { type: 'rename'; name: string };

export interface CommandContext {
  /** Lays out text; supplied by the engine because fonts live on disk */
  layoutText(t: TextParams): Contour[];
}
export interface CommandResult { doc: Doc; created: string[]; note?: Text }


export const LAYER_COLORS = ['#d6006d', '#0077c8', '#e07800', '#1a8f4c', '#7a3fd1', '#c0392b', '#00868b', '#5b6470'];
let counter = 0;
export const newId = (p: string) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const DEFAULT_TEXT: TextParams = { text: 'Text', font: 'Pacifico', size: 25, letterSpacing: 0, lineHeight: 1.2, align: 'left', weld: true, bend: 0 };

export function emptyDoc(name = 'Unbenannt'): Doc {
  return {
    version: 1, name, objects: [],
    layers: [{ id: 'cut', name: 'Motiv', color: LAYER_COLORS[0], action: 'cut', visible: true, locked: false }],
    job: { materialId: 'vinyl-gloss', mirror: false, mat: '12x12', media: { w: 304.8, h: 304.8 }, weedBox: false, weedMargin: 5, weedLines: 0, regmarks: false, regInset: 10, perforation: { cut: 3, gap: 1 } },
  };
}

/** An image has no cutting path, but its transformed rectangle can be selected. */
export const selectionContours = (o: DesignObject): Contour[] => {
  // Stones set by hand may lie beside the outline.
  if (o.type !== 'image') return o.stones?.own ? [...ownContours(o), ...stoneHoles(o)] : ownContours(o);
  const { w, h } = o.image;
  return [{ closed: true, nodes: ([[0, 0], [w, 0], [w, h], [0, h]] as Pt[]).map(([x, y]) => { const p = applyPt(o.matrix, x, y); return { x: p[0], y: p[1] }; }) }];
};
export const objectBox = (o: DesignObject): Box | null => boxOfContours(selectionContours(o));
export const selectionBox = (doc: Doc, ids: string[]) => { const s = new Set(ids); return unionBox(doc.objects.filter((o) => s.has(o.id)).map(objectBox)); };
/** Groups move as one, everything else stands alone. */
export function units(objs: DesignObject[]): DesignObject[][] {
  const g = new Map<string, DesignObject[]>();
  for (const o of objs) { const k = o.groupId ?? o.id; const l = g.get(k); if (l) l.push(o); else g.set(k, [o]); }
  return [...g.values()];
}

/** Fill and stones for outlines that have the turn of the object baked in */
export const flat = (o: DesignObject) => ({ ...(o.fill ? { fill: { ...o.fill, angle: sheetAngle(o, o.fill.angle) } } : {}), ...(o.stones ? { stones: cleanStones({ ...o.stones, own: undefined }) } : {}) });
/** Stones that were set by hand on an outline that is another one now would lie anywhere, so they are laid out again. */
function relay(doc: Doc, r: CommandResult): CommandResult {
  const by = new Map(doc.objects.filter((o) => o.stones?.own).map((o) => [o.id, o]));
  if (!by.size) return r;
  const gone = new Set(r.doc.objects.filter((o) => { const was = by.get(o.id); return was && o.stones?.own && o.contours !== was.contours && contoursToPath(o.contours) !== contoursToPath(was.contours); }));
  if (!gone.size) return r;
  return { ...r, doc: { ...r.doc, objects: r.doc.objects.map((o) => (gone.has(o) ? { ...o, stones: cleanStones({ ...o.stones, own: undefined }) } : o)) }, note: r.note ?? { de: 'Der Umriss ist jetzt ein anderer, deshalb sind die Steine neu angeordnet. Rückgängig holt die von Hand gesetzten zurück.', en: 'The outline has changed, so the stones have been laid out again. Undo brings back those set by hand.' } };
}
/** The distance counts on the mat, whatever size the object was given. */
function alongSeam(o: DesignObject, by = o.seam!.by): DesignObject {
  const seam = o.seam!.contours;
  if (!by) return { ...o, contours: seam, seam: { contours: seam, by } };
  const contours = transformContours(offsetContours(transformContours(seam, o.matrix), by, 'miter'), invert(o.matrix));
  if (!contours.length) throw problem('edit.empty');
  return { ...o, contours, seam: { contours: seam, by } };
}
const finite = (m: Matrix) => { if (!Array.isArray(m) || m.length !== 6 || !m.every(Number.isFinite) || Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-9) throw problem('edit.transform'); return m; };
function relink(o: DesignObject, links: Map<string, string>): DesignObject {
  if (!isText(o) || !o.text.link) return o;
  const k = `text ${o.text.link}`;
  if (!links.has(k)) links.set(k, newId('t'));
  return { ...o, text: { ...o.text, link: links.get(k) } };
}
const clone = (o: DesignObject, groups: Map<string, string>): DesignObject => {
  let groupId = o.groupId;
  if (groupId) { if (!groups.has(groupId)) groups.set(groupId, newId('g')); groupId = groups.get(groupId); }
  // The parts of a copied text belong together, but no longer to the first one.
  return relink({ ...o, id: newId('o'), groupId }, groups);
};

/** What of a selection may move to a layer. Printed shapes picked together with lines to cut must not become cuts themselves; picked on their own they go anywhere. */
export function movable(doc: Doc, ids: string[], layerId: string): string[] {
  const action = new Map(doc.layers.map((l) => [l.id, l.action])), sel = new Set(ids), objs = doc.objects.filter((o) => sel.has(o.id));
  const other = objs.filter((o) => action.get(o.layerId) !== 'print');
  return (action.get(layerId) === 'print' || !other.length ? objs : other).map((o) => o.id);
}

/** Polygon operations ignore open strokes. Keep them for welding and outward offsets. */
function combineContours(op: BooleanOp, objects: DesignObject[]): Contour[] {
  const paths = objects.map(ownContours);
  const open = (op === 'union' ? paths : [paths[0]]).flatMap((cs) => cs.filter((c) => !c.closed));
  return [...booleanOp(op, paths[0], paths.slice(1)), ...open];
}

export function applyCommand(doc: Doc, cmd: Command, ctx: CommandContext): CommandResult {
  const made = change(doc, cmd, ctx);
  if (made.doc.objects === doc.objects && made.doc.layers === doc.layers) return made;
  if (made.doc.objects !== doc.objects) made.doc = { ...made.doc, objects: unite(made.doc.objects, ctx.layoutText) };
  // A part may have joined another one at once.
  if (made.created.length && cmd.type === 'letters') { const left = new Set(made.doc.objects.map((o) => o.id)); made.created = made.created.filter((id) => left.has(id)); }
  const r = relay(doc, made);
  return { ...r, doc: settle(r.doc) };
}
function change(doc: Doc, cmd: Command, ctx: CommandContext): CommandResult {
  const created: string[] = [];
  let objects = doc.objects;
  const pick = (ids: string[], min = 1) => {
    const s = new Set(ids), l = objects.filter((o) => s.has(o.id));
    if (l.length < min) throw min > 1 ? problem('edit.tooFew', { min }) : problem('edit.noObject');
    return l;
  };
  const moveMany = (m: Map<string, Matrix>) => { objects = objects.map((o) => (m.has(o.id) ? { ...o, matrix: mul(m.get(o.id)!, o.matrix) } : o)); };
  const done = (patch: Partial<Doc> = {}): CommandResult => ({ doc: { ...doc, objects, ...patch }, created });

  switch (cmd.type) {
    case 'add': {
      const layers = [...doc.layers], from = new Map<string, string>(), groups = new Map<string, string>();
      for (const l of cmd.layers ?? []) {
        if (!cmd.objects.some((o) => o.layerId === l.id)) continue;
        let to = layers.find((x) => x.id === l.id && x.action === l.action && x.color === l.color) ?? layers.find((x) => x.action === l.action && x.color === l.color);
        if (!to || to.locked) { to = { ...l, id: newId('l'), visible: true, locked: false }; layers.push(to); }
        from.set(l.id, to.id);
      }
      const group = (g?: string) => { if (!g || !cmd.layers) return g; if (!groups.has(g)) groups.set(g, newId('g')); return groups.get(g); };
      const add = cmd.objects.map((raw): DesignObject => {
        const known = from.get(raw.layerId ?? '') ?? raw.layerId, layerId = layers.some((l) => l.id === known) ? known! : (doc.layers.find((l) => l.action !== 'print' && l.visible) ?? doc.layers[0]).id;
        const base = { id: newId('o'), name: raw.name ?? '', layerId, groupId: group(raw.groupId), matrix: finite(raw.matrix ?? IDENTITY), contours: raw.contours ?? [], ...(raw.fill ? { fill: cleanFill(raw.fill) } : {}), ...(raw.stones && raw.type !== 'image' ? { stones: cleanStones(raw.stones) } : {}), ...(raw.seam && raw.type === 'path' ? { seam: raw.seam } : {}) };
        created.push(base.id);
        if (raw.type === 'text') { const text = cleanText({ ...DEFAULT_TEXT, ...raw.text }); return relink({ ...base, type: 'text', text, contours: ctx.layoutText(text) }, groups); }
        if (raw.type === 'shape') return { ...base, type: 'shape', shape: raw.shape!, contours: shapeContours(raw.shape!) };
        if (raw.type === 'image') return { ...base, type: 'image', image: raw.image!, contours: [] };
        return { ...base, type: 'path' };
      });
      objects = [...objects, ...add];
      return done(layers.length > doc.layers.length ? { layers } : {});
    }
    case 'update': {
      pick(cmd.ids);
      if (cmd.patch.layerId && !doc.layers.some((l) => l.id === cmd.patch.layerId)) throw problem('edit.noLayer');
      const s = new Set(cmd.ids), patch: { name?: string; layerId?: string } = {};
      if (cmd.patch.name !== undefined) patch.name = cmd.patch.name;
      if (cmd.patch.layerId !== undefined) patch.layerId = cmd.patch.layerId;
      objects = objects.map((o) => (s.has(o.id) ? { ...o, ...patch } : o));
      return done();
    }
    case 'fill': {
      const s = new Set(pick(cmd.ids).filter((o) => o.type !== 'image').map((o) => o.id));
      objects = objects.map((o) => { if (!s.has(o.id)) return o; const { fill, ...rest } = o; return cmd.fill ? { ...rest, fill: cleanFill({ ...fill, ...cmd.fill }) } as DesignObject : rest as DesignObject; });
      return done();
    }
    case 'stones': {
      const s = new Set(pick(cmd.ids).filter((o) => o.type !== 'image' && o.contours.length).map((o) => o.id));
      if (!s.size) throw problem('stones.picture');
      // Another size brings its own hole.
      objects = objects.map((o) => {
        if (!s.has(o.id)) return o;
        const { stones: was, ...rest } = o;
        if (!cmd.stones) return rest as DesignObject;
        const { own: hand, color, ...set } = cmd.stones, other = !!was && (['size', 'layout', 'gap'] as const).some((k) => set[k] !== undefined && set[k] !== was[k]);
        // Set by hand they stay, until another size, layout or distance asks for new places.
        const own = hand === undefined ? other ? undefined : was?.own?.map((q): typeof q => (set.hole && q[2] === was.size ? withHole(q, set.hole) : q)) : hand ?? undefined;
        return { ...rest, stones: cleanStones({ ...was, ...(set.size && set.size !== was?.size ? { hole: undefined } : {}), ...set, ...(color === undefined ? {} : { color: color ?? undefined }), own }) } as DesignObject;
      });
      return done();
    }
    case 'stones.hole': {
      const { id } = findStone(cmd.size);
      objects = objects.map((o) => (o.stones && (o.stones.size === id || o.stones.own?.some((q) => q[2] === id)) ? { ...o, stones: cleanStones({ ...o.stones, ...(o.stones.size === id ? { hole: cmd.hole } : {}), own: o.stones.own?.map((q): typeof q => (q[2] === id ? withHole(q, cmd.hole) : q)) }) } : o));
      return done();
    }
    case 'stones.circles': {
      const l = pick(cmd.ids).filter((o) => o.stones && stoneHoles(o).length);
      if (!l.length) throw problem('stones.none');
      const name = cmd.name ?? 'Strass zum Bearbeiten', known = doc.layers.find((x) => x.name === name && !x.visible && !x.locked), keep: Layer = known ?? { id: newId('l'), name, color: doc.layers.find((x) => x.id === l[0].layerId)!.color, action: 'cut', visible: false, locked: false };
      objects = objects.flatMap((o): DesignObject[] => {
        if (!l.includes(o)) return [o];
        const { groupId, ...rest } = o, id = newId('o');
        created.push(id);
        return [{ ...rest, layerId: keep.id } as DesignObject, { type: 'path', id, name: o.name, layerId: o.layerId, ...(groupId ? { groupId } : {}), matrix: IDENTITY, contours: stoneHoles(o) }];
      });
      return { ...done(known ? {} : { layers: [...doc.layers, keep] }), note: { de: 'Die Steine sind jetzt normale Kreise. Zum Bearbeiten liegt das Original in einer ausgeblendeten Ebene.', en: 'The stones are plain circles now. The original is on a hidden layer, so you can still edit it.' } };
    }
    case 'letters': {
      const [t] = pick([cmd.id]);
      if (!isText(t)) throw problem('edit.notText');
      const lay = (o: DesignObject & { type: 'text' }, text: TextParams): DesignObject => ({ ...o, text, contours: ctx.layoutText(text) }), swap = (by: Map<string, DesignObject[]>) => { objects = objects.flatMap((o) => by.get(o.id) ?? [o]); };
      if (cmd.set) {
        const letters: Record<number, Letter> = { ...t.text.letters };
        for (const [k, l] of Object.entries(cmd.set)) if (l) letters[Number(k)] = l; else delete letters[Number(k)];
        swap(new Map(partsOf(objects, t).map((o) => [o.id, [lay(o, cleanText({ ...o.text, letters }))]])));
      }
      const { to } = cmd, at = new Set(cmd.at ?? []);
      if (!to || !at.size) return done();
      const now = objects.find((o) => o.id === t.id) as typeof t, own = doc.layers.find((l) => l.id === t.layerId)!;
      let layer = doc.layers.find((l) => ('layerId' in to ? l.id === to.layerId : l.action === own.action && l.visible && !l.locked && l.color.toLowerCase() === to.color.toLowerCase())), layers = doc.layers;
      if (!layer) {
        if (!('color' in to) || !/^#[0-9a-f]{6}$/i.test(to.color)) throw problem('edit.noLayer');
        layer = { ...own, id: newId('l'), name: to.name, color: to.color, visible: true, locked: false };
        layers = doc.layers.flatMap((l) => (l === own ? [l, layer!] : [l]));
      }
      const link = now.text.link ?? newId('t'), groupId = now.groupId ?? newId('g'), signs = [...now.text.text.normalize('NFC')], parts = partsOf(objects, now), to2: DesignObject[] = [];
      const by = new Map(parts.map((o): [string, DesignObject[]] => {
        const only = o.text.only ?? signs.map((_, i) => i), stay = only.filter((i) => !at.has(i)), go = only.filter((i) => at.has(i));
        if (o.layerId === layer!.id || !go.length) return [o.id, [{ ...o, groupId, text: { ...o.text, only, link } }]];
        const rest = stay.some((i) => signs[i].trim()), moved = lay({ ...o, layerId: layer!.id, groupId, ...(rest ? { id: newId('o') } : {}) } as typeof t, cleanText({ ...o.text, only: rest ? go : only, link }));
        if (!rest) return [o.id, [moved]];
        to2.push(moved);
        return [o.id, [lay({ ...o, groupId } as typeof t, cleanText({ ...o.text, only: stay, link }))]];
      }));
      const last = parts[parts.length - 1].id;
      by.set(last, [...by.get(last)!, ...to2]);
      created.push(...to2.map((o) => o.id));
      swap(by);
      // Trying several colours must not leave a pile of empty layers behind. The first one belongs to the project.
      const left = new Set([...parts.map((o) => o.layerId)].filter((l) => l !== layer!.id && l !== doc.layers[0].id && !objects.some((o) => o.layerId === l)));
      layers = layers.filter((l) => !left.has(l.id));
      return done({ layers });
    }
    case 'draw': {
      const l = pick(cmd.ids).filter((o) => o.type !== 'image'), s = new Set<DesignObject>(l), from = new Set(l.map((o) => o.layerId));
      let to = doc.layers.find((x) => x.action === 'pen' && x.visible && !x.locked), layers = doc.layers;
      if (!to && !objects.some((o) => from.has(o.layerId) && !s.has(o))) layers = layers.map((x) => (from.has(x.id) ? { ...x, action: 'pen', settings: undefined } : x));
      else {
        // On top, because a card below would otherwise catch every click.
        if (!to) { to = { id: newId('l'), name: cmd.name ?? 'Stift', color: LAYER_COLORS.find((c) => !layers.some((x) => x.color === c)) ?? LAYER_COLORS[1], action: 'pen', visible: true, locked: false }; layers = [to, ...layers]; }
        const { id } = to;
        objects = objects.map((o) => (s.has(o) ? { ...o, layerId: id } : o));
      }
      return done({ layers });
    }
    case 'transform': {
      const m = finite(cmd.matrix);
      moveMany(new Map(pick(cmd.ids).map((o) => [o.id, m])));
      const moved = new Set(cmd.ids);
      if (Math.abs(Math.hypot(m[0], m[1]) - 1) > 1e-6 || Math.abs(Math.hypot(m[2], m[3]) - 1) > 1e-6) objects = objects.map((o) => (moved.has(o.id) && o.seam?.by ? alongSeam(o) : o));
      return done();
    }
    case 'along': {
      const [t] = pick([cmd.id]), [s] = pick([cmd.shape]);
      if (t.type !== 'text' || s.type === 'image' || s === t) throw problem('edit.textAndPath');
      const d = contoursToPath(ownContours(s)), g = guideLine(d);
      if (!g) throw problem('edit.lineShort');
      const size = t.text.size * matrixScale(t.matrix), { only: _o, link: _k, ...whole } = t.text, length = polyLength(g.line), k = size / t.text.size;
      const text: TextParams = { ...whole, size, letterSpacing: t.text.letterSpacing * k, bend: 0, align: 'center', path: { kind: 'own', d, gap: 0 } }, straight = boxOfContours(ctx.layoutText({ ...text, path: undefined }));
      // A text that is longer than the line gets just small enough for it.
      const wide = straight?.w ?? 0, room = length * (g.closed ? 0.92 : 0.98);
      if (wide > room) { text.size *= room / wide; text.letterSpacing *= room / wide; }
      // Letters with a tail must not reach into the shape they stand on.
      const f = text.size / size, tail = g.closed && straight ? Math.max(0, straight.y + straight.h) * f : 0;
      text.path = { kind: 'own', d, gap: Math.round((tail + text.size * 0.05) * 10) / 10 };
      const parts = new Set<DesignObject>(partsOf(doc.objects, t)), next = (o: typeof t): DesignObject => { const own = o.text.link ? { ...text, only: o.text.only, link: o.text.link } : text; return { ...o, matrix: IDENTITY, text: own, contours: ctx.layoutText(own) }; };
      return done({ objects: doc.objects.filter((o) => g.closed || o !== s).map((o) => (parts.has(o) ? next(o as typeof t) : o)) });
    }
    case 'text': case 'shape': case 'contours': {
      const [t] = pick([cmd.id]);
      let next: DesignObject;
      if (cmd.type === 'text' && isText(t) && t.text.link) {
        const parts = partsOf(objects, t), now = new Map(patchParts(parts, cmd.patch).map((p) => [p.id, p.text])), kind = t.text.path?.kind;
        const all = parts.flatMap((o): DesignObject[] => { const text = now.get(o.id); return text ? [{ ...o, text, contours: ctx.layoutText(text) }] : []; });
        const a = unionBox(parts.map(objectBox)), b = unionBox(all.map(objectBox)), move = 'path' in cmd.patch && cmd.patch.path?.kind !== kind && a && b ? translate(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) : IDENTITY, by = new Map(all.map((o) => [o.id, { ...o, matrix: mul(move, o.matrix) }])), gone = new Set(parts.map((o) => o.id));
        objects = objects.flatMap((o) => (gone.has(o.id) ? by.get(o.id) ?? [] : [o]));
        return done();
      }
      if (cmd.type === 'text') {
        if (t.type !== 'text') throw problem('edit.notText');
        const [{ text }] = patchParts([t], cmd.patch);
        next = { ...t, text, contours: ctx.layoutText(text) };
        // Another kind of line starts somewhere else, the text itself should stay where it is.
        if (text.path?.kind !== t.text.path?.kind) { const a = objectBox(t), b = objectBox(next); if (a && b) next = { ...next, matrix: mul(translate(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2), next.matrix) }; }
      } else if (cmd.type === 'shape') {
        if (t.type !== 'shape') throw problem('edit.notShape');
        next = { ...t, shape: cmd.shape, contours: shapeContours(cmd.shape) };
      } else {
        const { id, name, layerId, groupId, matrix, fill, stones } = t;
        next = { id, name, layerId, groupId, matrix, ...(fill ? { fill } : {}), ...(stones ? { stones } : {}), type: 'path', contours: cmd.contours };
      }
      objects = objects.map((o) => (o === t ? next : o));
      return done();
    }
    case 'delete': { const s = new Set(cmd.ids); pick(cmd.ids); objects = objects.filter((o) => !s.has(o.id)); return done(); }
    case 'duplicate': {
      const groups = new Map<string, string>();
      const add = pick(cmd.ids).map((o) => { const c = clone(o, groups); created.push(c.id); return { ...c, matrix: mul(translate(cmd.dx, cmd.dy), o.matrix) }; });
      objects = [...objects, ...add];
      return done();
    }
    case 'order': {
      const l = pick(cmd.ids), s = new Set(l), rest = objects.filter((o) => !s.has(o));
      objects = cmd.to === 'front' ? [...rest, ...l] : [...l, ...rest];
      return done();
    }
    case 'group': case 'ungroup': {
      const s = new Set(pick(cmd.ids, cmd.type === 'group' ? 2 : 1).map((o) => o.id)), groupId = cmd.type === 'group' ? newId('g') : undefined;
      objects = objects.map((o) => (s.has(o.id) ? { ...o, groupId } : o));
      return done();
    }
    case 'boolean': {
      const l = pick(cmd.ids).filter((o) => o.type !== 'image');
      const [first, ...rest] = l;
      if (!first || (!rest.length && cmd.op !== 'union')) throw problem('edit.tooFew', { min: 2 });
      if (cmd.op !== 'union' && l.some(onlyLines)) throw problem('edit.noArea');
      const contours = combineContours(cmd.op, l);
      if (!contours.length) throw problem('edit.empty');
      const s = new Set(l.map((o) => o.id)), o: DesignObject = { type: 'path', id: newId('o'), name: first.name, layerId: first.layerId, matrix: IDENTITY, contours, ...flat(first) };
      created.push(o.id);
      objects = objects.flatMap((x) => (x === first ? [o] : s.has(x.id) ? [] : [x]));
      return done();
    }
    case 'offset': {
      const l = pick(cmd.ids).filter((o) => o.type !== 'image');
      if (!Number.isFinite(cmd.distance)) throw problem('edit.noDistance');
      if (!cmd.distance && l.length && l.every(onlyLines)) throw problem('edit.noEdge');
      const all = l.length > 1 ? combineContours('union', l) : l.flatMap(ownContours);
      const contours = offsetContours(all, cmd.distance, cmd.sharp ? 'miter' : 'round', cmd.outerOnly);
      if (!contours.length) throw problem('edit.empty');
      // Around something that is only printed the line is there to be cut.
      const works = (id: string) => { const y = doc.layers.find((x) => x.id === id); return !!y && y.action !== 'print' && y.visible && !y.locked; }, layerId = (l.find((x) => works(x.layerId))?.layerId ?? doc.layers.find((x) => works(x.id))?.id) || l[0].layerId;
      const o: DesignObject = { type: 'path', id: newId('o'), name: 'Kontur', layerId, matrix: IDENTITY, contours };
      created.push(o.id);
      const at = objects.indexOf(l[0]);
      objects = [...objects.slice(0, at), o, ...objects.slice(at)];
      return done();
    }
    case 'seam': {
      const s = new Set(pick(cmd.ids).filter((o) => o.seam));
      if (!s.size) throw problem('edit.noSeam');
      if (!Number.isFinite(cmd.by) || Math.abs(cmd.by) > 20) throw problem('edit.noDistance');
      objects = objects.map((o) => (s.has(o) ? alongSeam(o, cmd.by) : o));
      return done();
    }
    case 'split': {
      const l = pick(cmd.ids);
      objects = objects.flatMap((o): DesignObject[] => {
        if (!l.includes(o) || o.type === 'image' || o.contours.length < 2) return [o];
        const parts = islands(ownContours(o));
        if (parts.length < 2) return [o];
        return parts.map((contours, i) => { const id = newId('o'); created.push(id); return { type: 'path', id, name: `${o.name || 'Teil'} ${i + 1}`, layerId: o.layerId, matrix: IDENTITY, contours, ...flat(o) }; });
      });
      if (!created.length) throw problem('edit.onePart');
      return done();
    }
    case 'align': {
      const us = units(pick(cmd.ids)), media: Box = regionInDesign(doc.job);
      const whole = unionBox(us.flat().map(objectBox))!, moves = new Map<string, Matrix>();
      // Against the sheet a multi-selection keeps its inner arrangement.
      const list = cmd.to === 'media' ? [us.flat()] : us, ref = cmd.to === 'media' ? media : whole;
      for (const u of list) {
        const b = unionBox(u.map(objectBox));
        if (!b) continue;
        let dx = 0, dy = 0;
        if (cmd.edge === 'left') dx = ref.x - b.x;
        if (cmd.edge === 'right') dx = ref.x + ref.w - b.x - b.w;
        if (cmd.edge === 'hcenter' || cmd.edge === 'center') dx = ref.x + ref.w / 2 - b.x - b.w / 2;
        if (cmd.edge === 'top') dy = ref.y - b.y;
        if (cmd.edge === 'bottom') dy = ref.y + ref.h - b.y - b.h;
        if (cmd.edge === 'vcenter' || cmd.edge === 'center') dy = ref.y + ref.h / 2 - b.y - b.h / 2;
        if (cmd.edge === 'inside') {
          const fit = (p: number, l: number, max: number) => { const pad = Math.min(5, Math.max(0, (max - l) / 2)); return Math.max(pad, Math.min(p, max - l - pad)) - p; };
          dx = fit(b.x - media.x, b.w, media.w); dy = fit(b.y - media.y, b.h, media.h);
        }
        for (const o of u) moves.set(o.id, translate(dx, dy));
      }
      moveMany(moves);
      return done();
    }
    case 'distribute': {
      const k = cmd.axis === 'x' ? 'x' : 'y', d = k === 'x' ? 'w' : 'h';
      const us = units(pick(cmd.ids, 3)).map((u) => ({ u, b: unionBox(u.map(objectBox))! })).filter((x) => x.b).sort((a, b) => a.b[k] - b.b[k]);
      if (us.length < 3) throw problem('edit.tooFew', { min: 3 });
      const last = us[us.length - 1].b, span = last[k] + last[d] - us[0].b[k], gap = (span - us.reduce((s, x) => s + x.b[d], 0)) / (us.length - 1);
      const moves = new Map<string, Matrix>();
      let at = us[0].b[k];
      for (const { u, b } of us) { const v = at - b[k]; for (const o of u) moves.set(o.id, k === 'x' ? translate(v, 0) : translate(0, v)); at += b[d] + gap; }
      moveMany(moves);
      return done();
    }
    case 'grid': {
      const l = pick(cmd.ids), b = unionBox(l.map(objectBox));
      const cols = Math.round(cmd.cols), rows = Math.round(cmd.rows);
      if (!b || !(cols >= 1 && rows >= 1 && cols * rows * l.length <= 5000)) throw problem('edit.gridCount');
      const add: DesignObject[] = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (!r && !c) continue;
        const groups = new Map<string, string>();
        for (const o of l) { const n = clone(o, groups); created.push(n.id); add.push({ ...n, matrix: mul(translate(c * (b.w + cmd.gap), r * (b.h + cmd.gap)), o.matrix) }); }
      }
      objects = [...objects, ...add];
      return done();
    }
    case 'nest': {
      const us = units(pick(cmd.ids).filter((o) => o.type !== 'image')), { regmarks, regInset } = doc.job, area = regionInDesign(doc.job);
      const res = nest(us.map((u) => u.flatMap((o) => objectContours(o).map((c) => flatten(c, 0.1)))), area, Math.max(0, cmd.gap), regmarks ? regInset + 21 : doc.job.scrap ? 2 : 5, cmd.rotate ? [0, 90, 180, 270] : [0]);
      // Unplaced pieces would stay at their old coordinates, possibly under the new layout.
      if (res.failed.length) throw problem('edit.notPlaced', { n: res.failed.length });
      const moves = new Map<string, Matrix>();
      for (const p of res.placed) for (const o of us[p.index]) moves.set(o.id, mul(translate(p.dx + area.x, p.dy + area.y), rotateAbout(p.angle, 0, 0)));
      moveMany(moves);
      return done();
    }
    case 'layer.add': {
      const id = newId('l');
      created.push(id);
      const layer: Layer = { name: `Ebene ${doc.layers.length + 1}`, color: LAYER_COLORS[doc.layers.length % LAYER_COLORS.length], action: 'cut', visible: true, locked: false, ...cmd.layer, id };
      return done({ layers: [...doc.layers, layer] });
    }
    case 'layer.update': {
      // The force of a blade is far too much for a pen and the other way round.
      if (!doc.layers.some((l) => l.id === cmd.id)) throw problem('edit.noLayer');
      return done({ layers: doc.layers.map((l) => (l.id === cmd.id ? { ...l, ...(cmd.patch.action && (cmd.patch.action === 'pen') !== (l.action === 'pen') ? { settings: undefined } : {}), ...cmd.patch, id: l.id } : l)) });
    }
    case 'layer.delete': {
      if (!doc.layers.some((l) => l.id === cmd.id)) throw problem('edit.noLayer');
      if (doc.layers.length < 2) throw problem('edit.lastLayer');
      objects = objects.filter((o) => o.layerId !== cmd.id);
      return done({ layers: doc.layers.filter((l) => l.id !== cmd.id) });
    }
    case 'layer.move': {
      const l = doc.layers.find((x) => x.id === cmd.id);
      if (!l) throw problem('edit.noLayer');
      const rest = doc.layers.filter((x) => x !== l);
      rest.splice(Math.max(0, Math.min(rest.length, cmd.index)), 0, l);
      return done({ layers: rest });
    }
    case 'template': {
      const layers: Layer[] = [];
      for (const l of doc.layers) {
        const here = objects.filter((o) => o.layerId === l.id), set = new Set(here.filter((o) => o.stones));
        const cut = (x: Layer): Layer => (x.action === 'cut' ? x : { ...x, action: 'cut', settings: undefined });
        if (!l.visible || !here.length) layers.push(l);
        else if (set.size === here.length) layers.push(cut(l));
        else {
          layers.push({ ...l, visible: false });
          if (!set.size) continue;
          const own: Layer = { ...cut(l), id: newId('l'), name: cmd.name ?? 'Strass', color: LAYER_COLORS.find((c) => ![...doc.layers, ...layers].some((x) => x.color === c)) ?? LAYER_COLORS[0] };
          layers.push(own);
          objects = objects.map((o) => (set.has(o) ? { ...o, layerId: own.id } : o));
        }
      }
      return done({ layers, job: { ...doc.job, materialId: STONE_FILM, mirror: false, overrides: undefined } });
    }
    case 'job': {
      const job = { ...doc.job, ...cmd.patch };
      const { w, h } = job.media;
      if (!(w >= 10 && h >= 10 && w <= 700 && h <= 10000)) throw problem('edit.sheetSize');
      if (job.scrap) {
        const s = job.scrap, x = Math.max(0, s.x), y = Math.max(0, s.y), box = { x, y, w: Math.min(w, s.x + s.w) - x, h: Math.min(h, s.y + s.h) - y };
        if (box.w >= 10 && box.h >= 10) { const b = s.shape && boxOfPts(s.shape); job.scrap = b && b.x >= 0 && b.y >= 0 && b.x + b.w <= w + 0.5 && b.y + b.h <= h + 0.5 ? { ...box, shape: s.shape } : box; }
        else if (cmd.patch.scrap) throw problem('edit.scrap');
        else job.scrap = null;
      }
      return done({ job });
    }
    case 'rename': return done({ name: cmd.name.slice(0, 200) });
  }
}

/** Splits outlines into separate pieces and keeps holes with the shape that surrounds them. */
function islands(cs: Contour[]): Contour[][] {
  const r = cs.map((c) => ({ c, p: flatten(c, 0.05), b: boxOfContours([c])! }));
  const inside = (a: (typeof r)[0], b: (typeof r)[0]) => b.c.closed && a !== b && a.b.w * a.b.h < b.b.w * b.b.h && insideRings(a.p[0][0], a.p[0][1], [b.p]);
  const around = r.map((a) => r.filter((b) => inside(a, b)));
  const out = new Map<(typeof r)[0], Contour[]>();
  r.forEach((a, i) => { if (around[i].length % 2 === 0) out.set(a, [a.c]); });
  r.forEach((a, i) => { if (around[i].length % 2) { const host = around[i].sort((p, q) => p.b.w * p.b.h - q.b.w * q.b.h)[0]; (out.get(host) ?? out.set(host, []).get(host)!).push(a.c); } });
  return [...out.values()];
}
