import type { PdfPage } from '../engine/pdf';
import type { Box, DesignObject, Doc, Layer, Pt, Scrap, ShapeParams } from '../core/types';
import type { Tried } from '../core/advice';
import { movable, selectionBox, units } from '../core/commands';
import { mul, translate } from '../core/geometry';
import { isPen, workOf, wrongTool, type Plan, type Work } from '../core/plan';
import { forRun, runLayers } from '../core/region';
import type { ProjectInfo } from '../engine/library';
import { act, app, plotter, createStore, t, dispatch, download, toast } from './api';

export type Tool = 'select' | 'nodes' | 'stones' | 'letters' | 'text' | 'pen' | ShapeParams['kind'];
export interface UiState {
  /** The start page is in front of the project */
  home: boolean;
  /** Where the context menu is open */
  menu: { x: number; y: number } | null;
  mode: 'design' | 'cut';
  tool: Tool;
  sel: string[];
  nest: { gap: number; rotate: boolean };
  layer: string | null;
  view: { x: number; y: number; k: number };
  fit: number;
  /** 0..1 position of the cut simulation, null = everything */
  sim: number | null;
  playing: boolean;
  dialog: null | 'settings' | 'cutter' | 'calibrate' | 'backside' | 'qr' | 'banner' | 'box' | 'puzzle' | 'cards' | 'stickers' | 'update' | 'tee' | 'motif' | 'motif.keep' | 'shirt' | 'press' | 'phone' | 'split' | { fill: ProjectInfo } | { photo: File } | { file: File; /** True width in mm if it is known */ width?: number } | { pdf: File; pages: PdfPage[] };
  focusText: number;
  /** Top left corner of the next test cut */
  testAt: Pt;
  /** What is being placed on the mat with the mouse */
  placing: null | 'test' | 'scrap' | 'locate';
  /** Corners of the leftover piece shown with the cutter, where its tool is sent, and which of the three steps the arrows take */
  corners: Pt[];
  aim: Pt | null;
  stride: number;
  /** A leftover piece is wanted, but PlotStudio does not know yet where it lies */
  scrapping: boolean;
  /** Layer picked for the next run of a colour by colour job */
  colour: string | null;
  /** Flattened photo of the mat and the pieces of material found on it */
  photo: { url: string; w: number; h: number; pieces: Scrap[] } | null;
  /** Objects picked for a run of their own, null = the whole design */
  parts: string[] | null;
  tried: (Tried & { key: string })[];
  /** While stones are set by hand: the picked ones, and the size for the next */
  gems: number[];
  gemSize: string;
  /** null = like the rest of the object */
  gemColor: string | null;
  /** While single letters are edited: the picked ones, by their place in the text */
  letters: number[];
}
export const ui = createStore<UiState>({ letters: [], gems: [], gemSize: 'ss10', gemColor: null, home: false, menu: null, mode: 'design', tool: 'select', sel: [], nest: { gap: 2, rotate: true }, layer: null, view: { x: -20, y: -20, k: 2 }, fit: 0, sim: null, playing: false, scrapping: false, dialog: null, focusText: 0, testAt: [5, 5], placing: null, corners: [], aim: null, stride: 0, colour: null, parts: null, photo: null, tried: [] });

/** What a run of the document would do, or of one layer or single objects of it */
export const workIn = (doc: Doc, layer?: string | null, ids?: string[] | null): Work => { const run = forRun(doc, layer, ids); return workOf(runLayers(run).map((l) => isPen(run, l, app.get().config?.custom))); };

/** The colour that is cut next: the picked one, else the first that is not done yet. */
export function nextColour(doc: Doc, picked: string | null, done: string[]): Layer | null {
  const runs = runLayers(doc);
  return !doc.job.separate || runs.length < 2 ? null : runs.find((l) => l.id === picked) ?? runs.find((l) => !done.includes(l.id)) ?? runs[0];
}

/** Makes a layer the current one and puts the given objects on it. */
export function toLayer(id: string, ids: string[]) {
  ui.set({ layer: id });
  const { doc } = app.get(), move = doc ? movable(doc, ids, id) : [];
  if (!move.length) return;
  void dispatch({ type: 'update', ids: move, patch: { layerId: id } });
  if (move.length < ids.length) toast(t('Was nur gedruckt wird, bleibt auf seiner Ebene.', 'What is only printed stays on its layer.'));
}
/** Objects that the machine could cut or draw */
export const cuttableIds = (doc: Doc) => { const l = new Set(runLayers(doc).map((x) => x.id)); return doc.objects.filter((o) => l.has(o.layerId) && o.type !== 'image' && o.contours.length).map((o) => o.id); };

/** Selecting one member of a group selects all of it. */
export function expandGroups(ids: string[]): string[] {
  const objs = app.get().doc?.objects ?? [], s = new Set(ids), g = new Set(objs.filter((o) => s.has(o.id) && o.groupId).map((o) => o.groupId));
  return objs.filter((o) => s.has(o.id) || (o.groupId && g.has(o.groupId))).map((o) => o.id);
}
/** Object selection ends the editing of nodes or stones, which targets a single object even inside a group. */
export const select = (ids: string[]) => ui.set((s) => ({ sel: expandGroups(ids), tool: s.tool === 'nodes' || s.tool === 'stones' || s.tool === 'letters' ? 'select' : s.tool }));
/** Starts setting the stones of one object by hand. */
export const editStones = (o: DesignObject, gems: number[] = []) => ui.set({ sel: [o.id], tool: 'stones', gems, gemSize: o.stones!.size, gemColor: null });

/** Welding keeps open strokes. The other boolean operations need an area on each object. */
/** What nesting would arrange: the selection if it has several parts, otherwise everything on the mat. Null if there is nothing to arrange. */
export function nesting(doc: Doc, objs: DesignObject[]) {
  const all = units(objs).length < 2, free = new Set(doc.layers.filter((l) => l.visible && !l.locked).map((l) => l.id));
  const parts = units(all ? doc.objects : objs).filter((part) => part.every((o) => o.type !== 'image' && free.has(o.layerId)));
  return parts.length < 2 ? null : { label: all ? t('Alle anordnen', 'Nest all') : t('Platz sparen', 'Nest'), all, run: () => void dispatch({ type: 'nest', ids: parts.flat().map((o) => o.id), ...ui.get().nest }) };
}
/** A real cutter reports a blade where the pen belongs, or the other way round. */
export function useWrongTool(steps: Plan['steps']) {
  const { machine: m } = app.use();
  return m.kind === null || m.kind === 'simulator' ? null : wrongTool(steps, plotter(), m.tools);
}
export function pathActions(objs: DesignObject[]) {
  const paths = objs.filter((o) => o.type !== 'image' && o.contours.length > 0);
  const weld = paths.length >= 2 && paths.length === objs.length;
  return {
    outline: paths.length > 0,
    weld,
    combineAreas: weld && paths.every((o) => o.contours.some((c) => c.closed)),
    split: paths.some((o) => o.contours.length > 1),
  };
}

/** The picked layer, else one that is cut: new things should not end up on a layer that is only printed. */
export function currentLayer(layers: Layer[], id: string | null, usable = false): Layer | undefined {
  const l = usable ? layers.filter((x) => !x.locked && x.visible) : layers;
  return l.find((x) => x.id === id) ?? l.find((x) => x.action !== 'print') ?? l[0];
}
export function activeLayer(): string | undefined {
  const { doc } = app.get();
  return doc ? currentLayer(doc.layers, ui.get().layer, true)?.id : undefined;
}
export async function run(...c: Parameters<typeof dispatch>) { const ids = await dispatch(...c); if (ids.length) select(ids); return ids; }
/** Keeps new objects in place but picks up the active layer. */
export async function centreNew(ids: string[]) {
  const { doc } = app.get();
  if (!doc || !ids.length) return;
  const b = selectionBox(doc, ids);
  if (b) await dispatch({ type: 'transform', ids, matrix: translate((doc.job.media.w - b.w) / 2 - b.x, (doc.job.media.h - b.h) / 2 - b.y) });
}
/** What was copied, together with the layers it lay on, so that it can go into another project */
let clip: { objects: DesignObject[]; layers: Layer[]; tab: string; n: number } | null = null;
export const canPaste = () => !!clip;
export function copy(ids: string[]) { const { doc, tab } = app.get(), s = new Set(ids), objects = doc?.objects.filter((o) => s.has(o.id)) ?? []; if (objects.length) clip = { objects, layers: doc!.layers, tab, n: 0 }; }
export async function paste() {
  if (!clip) return;
  // A copy on top of its original could not be seen.
  const d = clip.tab === app.get().tab ? 5 * ++clip.n : 0;
  await run({ type: 'add', objects: clip.objects.map((o) => ({ ...o, matrix: mul(translate(d, d), o.matrix) })), layers: clip.layers });
}
export function selectAll() { const { doc } = app.get(); if (!doc) return; const ok = new Set(doc.layers.filter((l) => l.visible && !l.locked).map((l) => l.id)); select(doc.objects.filter((o) => ok.has(o.layerId)).map((o) => o.id)); }
export const removeSelected = () => { const ids = ui.get().sel; select([]); void dispatch({ type: 'delete', ids }); };

const modes = new Map<string, UiState['mode']>();
/** A different project came to the front: nothing that referred to the old one may stay. */
export function resetFor(tab: string, before: string) {
  modes.set(before, ui.get().mode);
  ui.set({ mode: modes.get(tab) ?? 'design', tool: 'select', sel: [], layer: null, sim: null, playing: false, placing: null, corners: [], scrapping: false, colour: null, parts: null, photo: null, menu: null, focusText: 0 });
}
export async function showTab(id: string) { ui.set({ home: false }); if (id !== app.get().tab) await act('tab.show', { id }); }
export async function closeTab(id: string) { if (await act<boolean>('tab.close', { id })) ui.set({ home: true }); }
export async function newProject(name = t('Unbenannt', 'Untitled')) { await act('new', { name }); ui.set({ home: false }); }

export function saveProject(d?: Doc | null) {
  const doc = d ?? app.get().doc;
  if (doc) download(`${doc.name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'PlotStudio'}.plotstudio`, JSON.stringify(doc), 'application/json');
}
