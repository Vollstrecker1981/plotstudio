import { findPlotter, matLabel } from '../core/machines';
import { systemLang, tr, type Lang } from '../core/i18n';
import { message, Problem, problem, shown, textOf, type MsgId, type Rest, type Text } from '../core/i18n/message';
import { keepSame } from '../core/same';
import { inUnit, lengths, type Unit } from '../core/units';
import { useSyncExternalStore } from 'react';
import type { Doc, MatKind } from '../core/types';
import type { Command } from '../core/commands';
import type { TestCell } from '../core/plan';
import type { Config, CutRequest, ImportAnswer, ImportOptions } from '../engine/engine';
import type { JobState, MachineState } from '../engine/machine';

export interface AppState {
  online: boolean;
  doc: Doc | null;
  revision: number;
  /** Project in front, and all open ones */
  tab: string;
  tabs: { id: string; name: string; blank: boolean }[];
  unsaved: boolean;
  history: { undo: boolean; redo: boolean };
  machine: MachineState;
  /** Job of the project in front; idle while the machine works on another one */
  job: JobState;
  /** What the machine really does, and for which project */
  anyJob: JobState;
  /** When another program last opened something here */
  front?: number;
  jobTab: string | null;
  pausing: boolean;
  request: CutRequest | null;
  testCells: TestCell[];
  running: CutRequest['kind'];
  runLayer: string | null;
  runParts: string[] | null;
  cutLayers: string[];
  config: Config | null;
  mcpClients: number;
  fonts: { name: string; bundled?: string; pen?: { d: string; w: number } }[];
}

export function createStore<T extends object>(init: T) {
  let s = init;
  const subs = new Set<() => void>();
  const get = () => s;
  return {
    get,
    set(p: Partial<T> | ((s: T) => Partial<T>)) { s = { ...s, ...(typeof p === 'function' ? p(s) : p) }; subs.forEach((f) => f()); },
    use: () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, get),
  };
}

const IDLE: JobState = { phase: 'idle', progress: 0, label: '', step: 0, steps: 0 };
export const app = createStore<AppState>({
  online: false, doc: null, revision: 0, tab: '', tabs: [], unsaved: false, history: { undo: false, redo: false },
  machine: { status: 'offline', model: '', kind: null, version: '', tool: null, tools: [], reported: [], plotter: null }, job: IDLE, anyJob: IDLE, jobTab: null,
  pausing: false, request: null, testCells: [], running: 'cut', runLayer: null, runParts: null, cutLayers: [], config: null, mcpClients: 0, fonts: [],
});

/** The cutter the program works for: the connected one, else the last or chosen one */
export const plotter = () => findPlotter(app.get().config?.plotter);
/** The engine runs on the same computer as the window */
export const MAC = /^Mac/.test(globalThis.navigator?.platform ?? ''), WIN = /^Win/.test(globalThis.navigator?.platform ?? '');
/** Bluetooth works on Linux and on the Mac so far. */
export const USB_ONLY = WIN;
/** Shortcut in the words of the keyboard */
export const ctrl = (keys: string, sep = ' ') => MAC ? keys.replace(/Umschalt\+?/, '⇧').replace(/^(⇧?)/, '$1⌘') : `${t('Strg', 'Ctrl')}${sep}${keys.replace('Umschalt', t('Umschalt', 'Shift'))}`;

export type ToastKind = 'info' | 'error';
export const toasts = createStore<{ list: { id: number; kind: ToastKind; text: string }[] }>({ list: [] });
let tid = 0;
export function toast(text: string, kind: ToastKind = 'info') {
  const id = ++tid;
  toasts.set((s) => ({ list: [...s.list.slice(-3), { id, kind, text }] }));
  setTimeout(() => toasts.set((s) => ({ list: s.list.filter((t) => t.id !== id) })), kind === 'error' ? 7000 : 3500);
}

let ws: WebSocket | null = null, seq = 0;
const waiting = new Map<number, { ok: (v: never) => void; fail: (e: Error) => void }>();
let docWaiters: (() => void)[] = [];
/** The answer can be faster than the document it speaks of. Nothing can be selected before that is there. */
export async function arrived(ids: string[]) { if (ids.length && !app.get().doc?.objects.some((o) => o.id === ids[0])) await new Promise<void>((ok) => { docWaiters.push(ok); setTimeout(ok, 1500); }); }

export function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => app.set({ online: true });
  ws.onclose = () => {
    app.set({ online: false });
    waiting.forEach((w) => w.fail(problem('app.offline')));
    waiting.clear();
    setTimeout(connect, 1000);
  };
  ws.onmessage = (e) => {
    const { event, id, result, error, ...rest } = JSON.parse(e.data as string);
    if (event) {
      app.set((s) => {
        // During a job these come several times a second and only the progress is new.
        if (event === 'machine') for (const k of Object.keys(rest)) rest[k] = keepSame(s[k as keyof AppState], rest[k]);
        const n = { ...s, ...rest } as AppState, anyJob: JobState = rest.job ?? s.anyJob;
        return { ...rest, anyJob, job: n.jobTab && n.jobTab !== n.tab ? IDLE : anyJob };
      });
      if (event === 'doc') { docWaiters.forEach((f) => f()); docWaiters = []; }
      return;
    }
    const w = waiting.get(id);
    waiting.delete(id);
    if (error) w?.fail(new Problem(error as Text)); else w?.ok(result as never);
  };
}
export function call<T = unknown>(method: string, params?: unknown): Promise<T> {
  return new Promise<T>((ok, fail) => {
    if (ws?.readyState !== 1) { fail(problem('app.offline')); return; }
    const id = ++seq;
    waiting.set(id, { ok: ok as never, fail });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
/** Runs a request and reports failure where the person can see it. */
export const act = <T = unknown>(method: string, params?: unknown) => call<T>(method, params).catch((e: unknown) => { toast(explain(e), 'error'); return undefined; });

/** Resolves once the new document has arrived, so previews can hand over without a flicker. */
export async function dispatch(...cmds: Command[]): Promise<string[]> {
  const arrived = new Promise<void>((r) => { docWaiters.push(r); setTimeout(r, 1500); });
  const r = await act<{ created: string[]; notes: Text[] }>('dispatch', cmds);
  if (!r) return [];
  await arrived;
  r.notes.forEach((n) => toast(say(n)));
  return r.created;
}
/** Larger ones would break the connection to the engine. */
const MAX_FILE = 70e6;
async function base64(file: File): Promise<string> {
  if (file.size > MAX_FILE) throw problem('import.over70');
  const url = await new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => fail(r.error); r.readAsDataURL(file); });
  return url.slice(url.indexOf(',') + 1);
}
/** The pictures in a PDF, one per page */
export const pdfPictures = async (file: File) => call<string[]>('pdf.pictures', { data: await base64(file) });
export async function sendFile(file: File, options?: ImportOptions): Promise<ImportAnswer> {
  const data = await base64(file);
  const r = await call<ImportAnswer>('import', { name: file.name, data, options });
  const say: Record<string, string> = {
    text: t('Ein Teil des Textes in der Datei wurde übersprungen. Wandle ihn vorher in Pfade um (Inkscape: Pfad, Objekt in Pfad umwandeln).', 'Some of the text in the file was skipped. Convert it to paths first (Inkscape: Path, Object to Path).'),
    font: t('Eine Schrift aus der Datei fehlt auf diesem Computer. PlotStudio hat eine ähnliche genommen, prüfe die Texte.', 'A font of the file is missing on this computer. PlotStudio took a similar one, check the texts.'),
    image: t('Eingebettete Pixelbilder wurden übersprungen.', 'Embedded pixel images were skipped.'),
    scaled: t('Das Motiv war größer als das Material und wurde verkleinert.', 'The design was larger than the material and has been scaled down.'),
    stitched: t('Die erste Naht liegt als Schnittlinie auf der Matte, die Stickerei darunter dient nur als Vorlage.', 'The first seam is on the mat as the line to cut, the embroidery below it is only a guide.'),
    onlyStitches: t('Hier ist keine Naht zum Ausschneiden dabei. Für eine Schnittlinie darum: Rechtsklick auf die Stickerei, „Kontur mit 3 mm Abstand“.', 'There is no seam to cut along in here. For a line around it, right-click the embroidery and choose “Outline 3 mm around it”.'),
    uncut: t('Was nicht geschnitten wird, liegt auf eigenen Ebenen: mit Füllung zum Drucken, reine Linien ausgeblendet.', 'What is not cut is on layers of its own: filled shapes for printing, bare lines hidden.'),
    pattern: t('Muster zum Beispiel zum Skizzieren, Prägen oder Gravieren wurden nicht übernommen. Diese Formen werden an ihrem Umriss geschnitten, prüfe sie vor dem Schnitt.', 'Patterns, for example for sketching, embossing or engraving, were not imported. These shapes are cut along their outline, so check them before you cut.'),
    inks: t('Die Datei hat sehr viele Druckfarben. Nur die ersten 200 blieben erhalten, der Rest hat die Farbe der letzten.', 'The file has a great many colours to print. Only the first 200 were kept, the rest have the colour of the last one.'),
  };
  [...new Set(r.warnings)].forEach((w) => toast(say[w] ?? t(`Nicht alles wurde übernommen (${w}).`, `Some content was not imported (${w}).`)));
  // The new objects can only be selected once the document with them is here.
  await arrived(r.created);
  return r;
}
export const importFile = (file: File, options?: ImportOptions): Promise<string[]> => sendFile(file, options).then((r) => r.created, (e: unknown) => { toast(explain(e), 'error'); return []; });
export const lang = (): Lang => app.get().config?.lang ?? systemLang(navigator.language);
export const unit = (): Unit => app.get().config?.unit ?? 'mm';
/** Texts are written in millimetres or centimetres and come out in the person's unit. */
export const t = (de: string, en: string) => inUnit(tr(lang(), de, en), unit(), lang());
/** A text from `locales/`, by its ID */
export const msg = <K extends MsgId>(id: K, ...values: Rest<K>) => inUnit(message(lang(), id, ...values), unit(), lang());
export const say = (x: Text) => (x.msg ? inUnit(shown(lang(), x), unit(), lang()) : t(x.de, x.en));
/** What went wrong, in the language of the window */
export const explain = (e: unknown) => say(textOf(e));
/** One length or several, given in millimetres: "12 × 5.5 mm" */
export const len = (...mm: number[]) => lengths(mm, unit(), lang());

export function download(name: string, data: string | Uint8Array<ArrayBuffer>, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/** The print sheet in true size, for printing it somewhere else */
export async function savePrint() {
  const name = `${app.get().doc!.name} ${t('Druckbogen', 'print sheet')}.pdf`, r = await fetch('/print.pdf').catch(() => null);
  if (!r?.ok) { toast(t('Das PDF ließ sich nicht schreiben.', 'The PDF could not be written.'), 'error'); return; }
  download(name, new Uint8Array(await r.arrayBuffer()), 'application/pdf');
  toast(t('Druckbogen gespeichert. Lass ihn in Originalgröße (100 %) drucken.', 'Print sheet saved. Have it printed in true size (100 %).'));
}

/** A spot on the mat in the unit that is printed on the person's mat */
export const place = (mm: number) => { const inch = app.get().config?.matUnit !== 'cm'; return `${(mm / (inch ? 25.4 : 10)).toFixed(1).replace('.', t(',', '.'))} ${inch ? t('Zoll', 'inches') : 'cm'}`; };
/** A mat by its name: the inches that stand on the mat itself, or the same size in centimetres when those are picked for the mat. */
export const matName = (mat: MatKind) => matLabel(mat, app.get().config?.matUnit === 'cm', t(',', '.') === '.');
