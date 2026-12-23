import type { BluetoothDevice } from '../core/bluetooth';
import { isAddress, openBluetooth } from './bluetooth';
import { offsetContours } from '../core/boolean';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import type { Doc, Pt } from '../core/types';
import { applyCommand, emptyDoc, newId, CommandError, type Command, type NewObject } from '../core/commands';
import { boxOfContours, mul, translate, unionBox } from '../core/geometry';
import { buildPlan, buildTestPlan, MATS, regSize, shiftPlan, type Printer, type TestCell, type TestKind } from '../core/plan';
import { forRun, region, runLayers, within } from '../core/region';
import { planToGpgl } from '../core/gpgl';
import { preflight } from '../core/preflight';
import type { Material } from '../core/materials';
import { importSvg, type ImportResult } from '../core/svg-import';
import { importDxf } from '../core/dxf-import';
import { trace, type TraceOptions, type Raster } from '../core/trace';
import { FontLibrary } from './fonts';
import { Machine, simulatorSource } from './machine';
import { findDevice } from './transport';
import { CONFIG_DIR, DATA_DIR } from './paths';

export interface Config {
  custom: Material[];
  simulator: boolean;
  /** What an AI client may do with the real blade */
  aiCut: 'ask' | 'allow' | 'never';
  lang: 'de' | 'en' | null;
  theme: 'light' | 'dark' | null;
  /** Unit printed at the top and left of the person's mat */
  matUnit: 'in' | 'cm';
  /** Position correction in mm, found with the measuring cross */
  offset: { x: number; y: number };
  /** Where the search for registration marks starts, relative to the usual spot */
  search: { x: number; y: number };
  /** How the printer scales print and cut sheets, null = true size */
  printer: Printer | null;
  /** Paired cutter to use while none is connected by USB */
  bluetooth: BluetoothDevice | null;
}
export const MAX_OFFSET = 20;
export interface CutRequest { id: string; kind: 'cut' | TestKind; by: string; at?: Pt; layer?: string; ids?: string[] }
export interface ImportOptions { layerMode?: 'single' | 'colors'; trace?: Omit<TraceOptions, 'width'>; asImage?: boolean; width?: number; /** With asImage: cut line around the picture at this distance in mm */ border?: number }

const DEFAULTS: Config = { custom: [], simulator: false, aiCut: 'ask', lang: null, theme: null, matUnit: 'in', offset: { x: 0, y: 0 }, search: { x: 0, y: 0 }, printer: null, bluetooth: null };
const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, 'utf8')) as T; } catch { return null; } };
function writeJson(dir: string, name: string, data: unknown) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Write then rename, so a crash can never leave half a file behind.
  writeFileSync(join(dir, `${name}.tmp`), JSON.stringify(data));
  renameSync(join(dir, `${name}.tmp`), join(dir, name));
}

const isPrinter = (p: Printer) => [p.x, p.y].every((v) => v >= 0.8 && v <= 1.2) && p.sheet?.w > 0 && p.sheet?.h > 0;
/** The one owner of the document. Windows and AI clients are equal guests that send commands. */
export class Engine extends EventEmitter {
  doc: Doc;
  revision = 0;
  dirty = false;
  config: Config;
  request: CutRequest | null = null;
  testCells: TestCell[] = [];
  /** What the current or last job was, so that the window can follow a real cut on the canvas */
  running: CutRequest['kind'] = 'cut';
  /** Colour that is or was cut on its own, and those already finished in this round */
  runLayer: string | null = null;
  /** Single objects that are or were cut on their own */
  runParts: string[] | null = null;
  cutLayers: string[] = [];
  /** Number of open windows that could show a confirmation */
  viewers = 0;
  readonly fonts = new FontLibrary();
  readonly machine: Machine;
  private past: Doc[] = [];
  private future: Doc[] = [];
  private saveTimer?: NodeJS.Timeout;
  private answer: ((ok: boolean) => void) | null = null;

  constructor(opts: { machine?: Machine; restore?: boolean } = {}) {
    super();
    this.config = { ...DEFAULTS, ...readJson<Partial<Config>>(join(CONFIG_DIR, 'config.json')) };
    const saved = opts.restore === false ? null : readJson<Doc>(join(DATA_DIR, 'autosave.json'));
    this.doc = saved && isDoc(saved) ? saved : emptyDoc();
    // Version 0.1.6 kept the measured print in the project.
    const { printed, ...job } = this.doc.job as Doc['job'] & { printed?: { w: number; h: number } | null };
    if (printed) {
      const size = regSize(job), printer = { x: printed.w / size.w, y: printed.h / size.h, sheet: job.media };
      this.doc = { ...this.doc, job };
      if (!this.config.printer && isPrinter(printer)) { this.config.printer = printer; writeJson(CONFIG_DIR, 'config.json', this.config); }
    }
    this.machine = opts.machine ?? new Machine(this.source());
    this.machine.on('change', () => this.emit('machine'));
  }

  private commit(doc: Doc) {
    this.past.push(this.doc);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.set(doc);
  }
  private set(doc: Doc, dirty = true) {
    this.doc = doc; this.dirty = dirty; this.revision++;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 800);
    this.saveTimer.unref();
    this.emit('doc');
  }
  flush() { clearTimeout(this.saveTimer); try { writeJson(DATA_DIR, 'autosave.json', this.doc); } catch (e) { console.error('autosave:', (e as Error).message); } }

  /** Several commands count as a single undo step and are applied all or nothing. */
  dispatch(cmds: Command | Command[]): { created: string[]; notes: string[] } {
    let doc = this.doc;
    const created: string[] = [], notes: string[] = [];
    for (const c of Array.isArray(cmds) ? cmds : [cmds]) {
      const r = applyCommand(doc, c, { layoutText: this.fonts.layout });
      doc = r.doc; created.push(...r.created);
      if (r.note) notes.push(r.note);
    }
    this.commit(doc);
    return { created, notes };
  }
  undo() { const d = this.past.pop(); if (d) { this.future.push(this.doc); this.set(d); } return !!d; }
  redo() { const d = this.future.pop(); if (d) { this.past.push(this.doc); this.set(d); } return !!d; }
  get history() { return { undo: this.past.length > 0, redo: this.future.length > 0 }; }

  newDoc(name?: string) { this.commit({ ...emptyDoc(name), job: { ...this.doc.job, overrides: undefined, scrap: null, separate: false, colorMarks: false } }); this.dirty = false; this.resetColours(); }
  /** Starts the colour by colour job over. */
  resetColours() { this.cutLayers = []; this.runLayer = null; this.emit('machine'); }
  openDoc(data: unknown) {
    if (!isDoc(data)) throw new CommandError('Das ist keine PlotStudio-Datei / not a PlotStudio project');
    this.commit(data); this.dirty = false; this.resetColours();
  }
  markSaved() { this.dirty = false; this.emit('doc'); }

  /** USB comes first, Bluetooth only fills in. */
  private source = () => (this.config.simulator ? simulatorSource() : async () => (await findDevice()) ?? (this.config.bluetooth ? openBluetooth(this.config.bluetooth) : null));
  setConfig(p: Partial<Config>) {
    const sim = this.config.simulator;
    for (const o of [p.offset, p.search]) if (o && ![o.x, o.y].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_OFFSET)) throw new CommandError('Ungültige Korrektur / invalid correction');
    if (p.printer && !isPrinter(p.printer)) throw new CommandError('Der gemessene Abstand weicht zu stark ab. Prüfe die Papiergröße im Druckdialog und drucke noch einmal. / the measured distance is too far off, check the paper size in the print dialog and print again');
    if (p.simulator !== undefined && p.simulator !== sim && this.machine.busy) throw new Error('Während des Schneidens nicht möglich / not possible while cutting');
    const bt = p.bluetooth !== undefined && p.bluetooth?.address !== this.config.bluetooth?.address;
    if (p.bluetooth && !(isAddress(p.bluetooth.address) && typeof p.bluetooth.name === 'string')) throw new CommandError('Ungültige Bluetooth-Adresse / invalid Bluetooth address');
    if (bt && this.machine.busy) throw new Error('Während des Schneidens nicht möglich / not possible while cutting');
    this.config = { ...this.config, ...p };
    writeJson(CONFIG_DIR, 'config.json', this.config);
    this.emit('machine');
    if (this.config.simulator !== sim || (bt && !this.config.simulator)) void this.machine.setSource(this.source());
  }

  /** SVG, DXF and pixel images. Everything lands on the sheet, scaled down only if it would not fit. */
  importFile(name: string, data: Buffer, o: ImportOptions = {}): { created: string[]; warnings: string[] } {
    const ext = name.toLowerCase().split('.').pop() ?? '', title = name.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '');
    const { media, regmarks, regInset } = this.doc.job, pad = regmarks ? regInset + 2 : 5;
    let res: ImportResult, objects: NewObject[] = [], single = false;
    if (ext === 'svg') res = importSvg(data.toString('utf8'));
    else if (ext === 'dxf') res = importDxf(data.toString('utf8'));
    else if (['png', 'jpg', 'jpeg'].includes(ext)) {
      const img = ext === 'png' ? PNG.sync.read(data) : jpeg.decode(data, { useTArray: true, maxMemoryUsageInMB: 1024 });
      const width = o.width ?? Math.min(100, media.w - 2 * pad);
      if (o.asImage) {
        if (o.border !== undefined) return this.importSticker(title, img, `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${data.toString('base64')}`, width, o);
        const layer = this.doc.layers.find((l) => l.action === 'print');
        const h = (width * img.height) / img.width, id = layer?.id;
        const cmds: Command[] = id ? [] : [{ type: 'layer.add', layer: { name: 'Druck', color: '#5b6470', action: 'print' } }];
        const image: NewObject = { type: 'image', name: title, layerId: id, matrix: [1, 0, 0, 1, (media.w - width) / 2, Math.max(pad, (media.h - h) / 2)], image: { href: `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${data.toString('base64')}`, w: width, h } };
        if (cmds.length) return { created: this.addOnNewLayers(cmds, [{ ...image, layerId: '0' }]), warnings: [] };
        return { created: this.dispatch({ type: 'add', objects: [image] }).created, warnings: [] };
      }
      const items = trace(img, { mode: 'silhouette', ...o.trace, width });
      res = { items: items.map((i) => ({ ...i, name: title })), width, height: (width * img.height) / img.width, warnings: [] };
      single = o.trace?.mode !== 'colors';
    } else throw new CommandError(`Dateityp .${ext} wird nicht unterstützt (SVG, DXF, PNG, JPG) / unsupported file type`);
    if (!res.items.length) throw new CommandError('Keine Konturen gefunden / no outlines found');

    const box = unionBox(res.items.map((i) => boxOfContours(i.contours)))!;
    const mw = media.w - 2 * pad, mh = media.h - 2 * pad, warnings = [...res.warnings];
    let k = Math.min(1, mw / box.w, mh / box.h);
    if (!Number.isFinite(k)) k = 1;
    if (k < 1) warnings.push('scaled');
    const inPlace = k === 1 && box.x >= 0 && box.y >= 0 && box.x + box.w <= media.w && box.y + box.h <= media.h && (ext === 'svg');
    const m = inPlace ? translate(0, 0) : mul(translate(pad + (mw - box.w * k) / 2, pad + (mh - box.h * k) / 2), [k, 0, 0, k, -box.x * k, -box.y * k]);
    const colors = [...new Set(res.items.map((i) => i.color))];
    const split = !single && (o.layerMode ?? 'colors') === 'colors' && colors.length > 1 && colors.length <= 12;
    const groupId = res.items.length > 1 && !split ? newId('g') : undefined;
    objects = res.items.map((i) => ({ type: 'path', name: i.name || title, matrix: m, contours: i.contours, groupId, layerId: split ? String(colors.indexOf(i.color)) : undefined }));
    if (!split) return { created: this.dispatch({ type: 'add', objects }).created, warnings };
    return { created: this.addOnNewLayers(colors.map((c) => ({ type: 'layer.add', layer: { name: colorName(c), color: c === '#ffffff' ? '#9aa3ad' : c } })), objects), warnings };
  }
  /** A picture to print with a cut line around it, on a sheet with registration marks. */
  private importSticker(name: string, img: Raster, href: string, width: number, o: ImportOptions) {
    const ctx = { layoutText: this.fonts.layout }, h = (width * img.height) / img.width, border = o.border!;
    if (!(border >= 0 && border <= 50)) throw new CommandError('Ungültiger Rand / invalid border');
    let doc = this.doc;
    const step = (c: Command) => { const r = applyCommand(doc, c, ctx); doc = r.doc; return r.created; };
    if (!doc.job.regmarks) step({ type: 'job', patch: { regmarks: true, scrap: null, separate: false, colorMarks: false, ...(doc.job.mat === 'none' ? { mat: '12x12' as const } : {}), ...(doc.job.media.w > 297 || doc.job.media.h > 297 ? { media: { w: 210, h: 297 } } : {}) } });
    const print = doc.layers.find((l) => l.action === 'print' && !l.locked)?.id ?? step({ type: 'layer.add', layer: { name: 'Druck', color: '#5b6470', action: 'print' } })[0];
    const cut = doc.layers.find((l) => l.action === 'cut' && l.visible && !l.locked)?.id ?? step({ type: 'layer.add', layer: { name: 'Schneiden', action: 'cut' } })[0];
    const found = trace(img, { ...o.trace, mode: 'outline', width }).flatMap((t) => t.contours);
    // A picture without a clear background gets a straight cut along its edge.
    const shape = found.length ? found : [{ closed: true, nodes: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: h }, { x: 0, y: h }] }];
    const contours = border > 0 ? offsetContours(shape, border, 'round', true) : shape, { media } = doc.job, groupId = newId('g'), matrix = translate((media.w - width) / 2, (media.h - h) / 2);
    const created = step({ type: 'add', objects: [{ type: 'image', name, layerId: print, groupId, matrix, image: { href, w: width, h } }, { type: 'path', name: `${name} Kontur`, layerId: cut, groupId, matrix, contours }] });
    this.commit(doc);
    return { created, warnings: [] };
  }
  /** Objects reference the new layers by position because their ids do not exist yet. */
  private addOnNewLayers(cmds: Command[], objects: NewObject[]): string[] {
    const ctx = { layoutText: this.fonts.layout }, ids: string[] = [];
    let doc = this.doc;
    for (const c of cmds) { const r = applyCommand(doc, c, ctx); doc = r.doc; ids.push(...r.created); }
    const r = applyCommand(doc, { type: 'add', objects: objects.map((o) => ({ ...o, layerId: ids[Number(o.layerId)] })) }, ctx);
    this.commit(r.doc);
    return r.created;
  }

  /** In a colour by colour job every run needs to say which colour it is. */
  private runDoc(layer?: string, ids?: string[]) {
    if (ids && (!Array.isArray(ids) || !ids.length || !ids.every((i) => this.doc.objects.some((o) => o.id === i)))) throw new CommandError('Objekt nicht gefunden / object not found');
    const runs = runLayers(forRun(this.doc, null, ids));
    if (layer && !runs.some((l) => l.id === layer)) throw new CommandError('Diese Ebene hat nichts zu schneiden oder ist ausgeblendet / this layer has nothing to cut or is hidden');
    if (!layer && this.doc.job.separate && runs.length > 1) throw new CommandError(`Farbe für Farbe: Wähle eine Ebene (${runs.map((l) => `${l.id} = ${l.name}`).join(', ')}) / colour by colour job: choose one of these layers`);
  }
  check(layer?: string, ids?: string[]) { return preflight(forRun(this.doc, layer, ids), this.config.custom, this.machine.state.tool, this.config.offset, this.config.printer); }
  plan(layer?: string, ids?: string[]) { return buildPlan(forRun(this.doc, layer, ids), this.config.custom, this.config.printer); }
  /** The sensor sits on the same carriage as the blade, so the position correction holds for it as well. */
  private get search() { const { offset: o, search: s } = this.config; return { x: o.x + s.x, y: o.y + s.y }; }
  gpgl() { return planToGpgl(shiftPlan(this.plan(), this.config.offset), this.search); }

  /** Starts in the background; progress arrives through the machine state. */
  cut(kind: CutRequest['kind'] = 'cut', at?: Pt, layer?: string, ids?: string[]) {
    if (kind === 'cut') {
      this.runDoc(layer, ids);
      const stop = this.check(layer, ids).find((i) => i.level === 'error');
      if (stop) throw new CommandError(`${stop.text.de} / ${stop.text.en}`);
      this.launch(this.plan(layer, ids), kind, layer, ids);
      return;
    }
    const misfit = new CommandError('Der Test passt an dieser Stelle nicht auf das Material. Wähle eine andere Stelle. / the test does not fit on the material here, choose another spot');
    const r = region(this.doc.job), spot = at ?? [r.x + (this.doc.job.scrap ? 3 : 5), r.y + (this.doc.job.scrap ? 3 : 5)] as Pt;
    if (spot.length !== 2 || !spot.every((v) => Number.isFinite(v) && v >= 0)) throw misfit;
    const t = buildTestPlan(this.doc, this.config.custom, kind, spot);
    if (!within(t.plan.bounds!, r) || !within(shiftPlan(t.plan, this.config.offset).bounds!, { x: 0, y: 0, ...MATS[this.doc.job.mat] })) throw misfit;
    this.testCells = t.cells;
    this.launch(t.plan, kind);
  }
  private launch(plan: ReturnType<Engine['plan']>, kind: CutRequest['kind'], layer: string | null = null, ids: string[] | null = null) {
    const { state } = this.machine;
    if (this.machine.busy) throw new Error('Es läuft bereits ein Auftrag / a job is already running');
    if (state.kind === null) throw new Error('Keine Maschine verbunden / no machine connected');
    if (state.status === 'unloaded') throw new Error('Bitte erst Material einlegen / load material first');
    this.running = kind; this.runLayer = layer; this.runParts = ids;
    this.machine.run(shiftPlan(plan, this.config.offset), this.search).then(() => {
      if (layer && !ids && this.machine.job.phase === 'done' && !this.cutLayers.includes(layer)) { this.cutLayers = [...this.cutLayers, layer]; this.emit('machine'); }
    }).catch((e: Error) => console.error('cut:', e.message));
  }

  /** An AI client never moves the blade without a person saying yes, unless that person changed the setting. */
  async requestCut(kind: CutRequest['kind'], by: string, at?: Pt, layer?: string, ids?: string[], timeoutMs = 120000): Promise<'started' | 'denied' | 'timeout'> {
    if (this.config.aiCut === 'never') throw new Error('Schneiden per KI ist in den Einstellungen gesperrt / cutting by AI is disabled in the settings');
    if (kind === 'cut') { this.runDoc(layer, ids); const stop = this.check(layer, ids).find((i) => i.level === 'error'); if (stop) throw new CommandError(`${stop.text.de} / ${stop.text.en}`); }
    if (this.config.aiCut === 'ask') {
      if (!this.viewers) throw new Error('Kein PlotStudio-Fenster offen, das den Schnitt bestätigen könnte / no PlotStudio window is open to confirm the cut');
      if (this.request) throw new Error('Es wartet bereits eine Anfrage / another request is pending');
      const revision = this.revision;
      this.request = { id: newId('r'), kind, by, at, layer, ids };
      this.emit('machine');
      const r = await new Promise<boolean | null>((res) => {
        const t = setTimeout(() => res(null), timeoutMs);
        this.answer = (ok) => { clearTimeout(t); res(ok); };
      });
      this.request = null; this.answer = null;
      this.emit('machine');
      if (r === null) return 'timeout';
      if (!r) return 'denied';
      // The person approved what was on screen, not whatever was changed since.
      if (revision !== this.revision) throw new Error('Der Entwurf wurde nach der Anfrage geändert / the design changed after the request');
    }
    this.cut(kind, at, layer, ids);
    return 'started';
  }
  answerRequest(id: string, ok: boolean) { if (this.request?.id === id) this.answer?.(ok); }

  async close() { this.flush(); this.answer?.(false); await this.machine.stop(); }
}

const isShape = (s: unknown) => Array.isArray(s) && s.length > 0 && s.length <= 200 && s.every((r) => Array.isArray(r) && r.length > 2 && r.length <= 5000 && r.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)));
export function isDoc(d: unknown): d is Doc {
  const x = d as Doc;
  return !!x && x.version === 1 && Array.isArray(x.layers) && x.layers.length > 0 && Array.isArray(x.objects) && !!x.job?.media
    && (!x.job.scrap || [x.job.scrap.x, x.job.scrap.y, x.job.scrap.w, x.job.scrap.h].every((v) => Number.isFinite(v) && v >= 0) && (x.job.scrap.shape === undefined || isShape(x.job.scrap.shape)))
    && x.objects.every((o) => Array.isArray(o.matrix) && o.matrix.length === 6 && o.matrix.every(Number.isFinite) && Array.isArray(o.contours)
      // Pictures must travel inside the file; links could make the app fetch or read something else.
      && (o.type !== 'image' || /^data:image\/(png|jpeg);base64,/.test(o.image?.href)));
}

/** Readable layer names for imported colours; people can rename them. */
function colorName(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo;
  if (d < 0.12) return hi < 0.25 ? 'Schwarz' : hi > 0.9 ? 'Weiß' : 'Grau';
  const h = 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4);
  if (h >= 15 && h < 45 && hi < 0.65) return 'Braun';
  return ([[15, 'Rot'], [45, 'Orange'], [70, 'Gelb'], [165, 'Grün'], [195, 'Türkis'], [255, 'Blau'], [290, 'Violett'], [340, 'Pink'], [361, 'Rot']] as const).find(([m]) => h < m)![1];
}
