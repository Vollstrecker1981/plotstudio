import type { Box, Doc, Layer, Pt, Scrap, ShapeParams } from '../core/types';
import type { Tried } from '../core/advice';
import { selectionBox } from '../core/commands';
import { translate } from '../core/geometry';
import { runLayers } from '../core/region';
import { app, createStore, dispatch, download } from './api';

export type Tool = 'select' | 'nodes' | 'text' | 'pen' | ShapeParams['kind'];
export interface UiState {
  mode: 'design' | 'cut';
  tool: Tool;
  sel: string[];
  layer: string | null;
  view: { x: number; y: number; k: number };
  fit: number;
  /** 0..1 position of the cut simulation, null = everything */
  sim: number | null;
  playing: boolean;
  dialog: null | 'settings' | 'calibrate' | 'qr' | { photo: File } | { file: File };
  focusText: number;
  /** Top left corner of the next test cut */
  testAt: Pt;
  /** What is being placed on the mat with the mouse */
  placing: null | 'test' | 'scrap';
  /** Layer picked for the next run of a colour by colour job */
  colour: string | null;
  /** Flattened photo of the mat and the pieces of material found on it */
  photo: { url: string; w: number; h: number; pieces: Scrap[] } | null;
  /** Objects picked for a run of their own, null = the whole design */
  parts: string[] | null;
  tried: (Tried & { key: string })[];
}
export const ui = createStore<UiState>({ mode: 'design', tool: 'select', sel: [], layer: null, view: { x: -20, y: -20, k: 2 }, fit: 0, sim: null, playing: false, dialog: null, focusText: 0, testAt: [5, 5], placing: null, colour: null, parts: null, photo: null, tried: [] });

/** The colour that is cut next: the picked one, else the first that is not done yet. */
export function nextColour(doc: Doc, picked: string | null, done: string[]): Layer | null {
  const runs = runLayers(doc);
  return !doc.job.separate || runs.length < 2 ? null : runs.find((l) => l.id === picked) ?? runs.find((l) => !done.includes(l.id)) ?? runs[0];
}

/** Objects that the machine could cut or draw */
export const cuttableIds = (doc: Doc) => { const l = new Set(runLayers(doc).map((x) => x.id)); return doc.objects.filter((o) => l.has(o.layerId) && o.type !== 'image' && o.contours.length).map((o) => o.id); };

/** Selecting one member of a group selects all of it. */
export function expandGroups(ids: string[]): string[] {
  const objs = app.get().doc?.objects ?? [], s = new Set(ids), g = new Set(objs.filter((o) => s.has(o.id) && o.groupId).map((o) => o.groupId));
  return objs.filter((o) => s.has(o.id) || (o.groupId && g.has(o.groupId))).map((o) => o.id);
}
export const select = (ids: string[]) => ui.set({ sel: expandGroups(ids) });
export function activeLayer(): string | undefined {
  const { doc } = app.get(), id = ui.get().layer;
  return (doc?.layers.find((l) => l.id === id && !l.locked && l.visible) ?? doc?.layers.find((l) => !l.locked && l.visible))?.id;
}
export async function run(...c: Parameters<typeof dispatch>) { const ids = await dispatch(...c); if (ids.length) select(ids); return ids; }
/** Keeps new objects in place but picks up the active layer. */
export async function centreNew(ids: string[]) {
  const { doc } = app.get();
  if (!doc || !ids.length) return;
  const b = selectionBox(doc, ids);
  if (b) await dispatch({ type: 'transform', ids, matrix: translate((doc.job.media.w - b.w) / 2 - b.x, (doc.job.media.h - b.h) / 2 - b.y) });
}
export function saveProject() {
  const { doc } = app.get();
  if (doc) download(`${doc.name.replace(/[^\p{L}\p{N} _-]/gu, '') || 'PlotStudio'}.plotstudio`, JSON.stringify(doc), 'application/json');
}
