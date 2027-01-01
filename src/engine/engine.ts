import type { BluetoothDevice } from '../core/bluetooth';
import { UNITS, type Unit } from '../core/units';
import { isAddress, isMacId, openBluetooth } from './bluetooth';
import { offsetContours } from '../core/boolean';
import { EventEmitter } from 'node:events';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import type { JobSetup, Doc, MatKind, Matrix, Pt, ShirtSetup, TextParams } from '../core/types';
import { findMaterial, STONE_FILM } from '../core/materials';
import { cleanStones, findStone, isStone } from '../core/stones';
import { LANGS, isLang, pick, tr, type Lang } from '../core/i18n';
import { applyCommand, DEFAULT_TEXT, emptyDoc, newId, objectBox, type Command, type NewObject } from '../core/commands';
import { boxOfContours, boxOfPts, contoursToPath, mul, polyToContour, transformContours, translate, unionBox } from '../core/geometry';
import { buildPlan, buildTestPlan, regSize, shiftPlan, type Printer, type TestCell, type TestKind, wrongTool } from '../core/plan';
import { forRun, region, regionInDesign, runLayers, within } from '../core/region';
import { buildBox, FOLD_DASH, type BoxPrint, type BoxSpec } from '../core/boxes';
import { isInk, patternSvg, type PatternId } from '../core/pattern';
import { BANNER_FONTS, bannerDocs, bannerPicture, bannerSheets, planBanner, type BannerSpec } from '../core/banner';
import { motifSheet } from '../core/motifsheet';
import { cutOut, planStickers, stickerDocs, stickerForm, stickerOutline, type StickerPiece, type StickerShape } from '../core/stickers';
import { cardDocs, pictureTiles, planCards, printBox, type CardFit, type CardSize } from '../core/cards';
import { fillBox, planPuzzle, puzzleDocs, type PuzzleSpec } from '../core/puzzle';
import { buildTiles, hasPrint, MAX_TILES, planTiles } from '../core/tiles';
import { planToGpgl } from '../core/gpgl';
import { findPlotter, matSize, PLOTTERS, reach, sheetLimit } from '../core/machines';
import { preflight } from '../core/preflight';
import type { Material } from '../core/materials';
import { importSvg, type ImportedItem, type ImportResult } from '../core/svg-import';
import { importDst } from '../core/dst-import';
import { importDxf } from '../core/dxf-import';
import { importStudio } from '../core/studio-import';
import { readPdf, readPdfPictures, type PdfPage } from './pdf';
import { trace, type TraceOptions, type Raster } from '../core/trace';
import { FontLibrary } from './fonts';
import { paintMotif, paintSvg, svgPng } from './render';
import { upright } from './photo';
import { buildLabels, countLabels, fillProject, fitName, MAX_NAMES, namePath, type LabelItem } from '../core/labels';
import { report, type Trouble } from './report';
import { Library, readJson, writeText } from './library';
import { Machine, simulatorSource } from './machine';
import { findDevice } from './transport';
import { CONFIG_DIR, DATA_DIR, ROOT } from './paths';
import { motifFilms, motifOutline, type MotifData } from '../core/motifs';
import { FILMS, nearestFilm } from '../core/films';
import { filmJob, roomFor, teeDoc, teePicture, type TeeSpec } from '../core/tees';
import { MAX_PLAYERS, playerPicture, teamDocs, type Roll, type TeamSpec } from '../core/team';

import type { Choice, Choices } from './machine';
import { both, Problem, problem, type Text } from '../core/i18n/message';
export interface Config {
  custom: Material[];
  simulator: boolean;
  /** What an AI client may do with the real blade */
  aiCut: 'ask' | 'allow' | 'never';
  lang: Lang | null;
  theme: 'light' | 'dark' | null;
  /** Colour of the mat and the controls as #rrggbb, null = the usual green */
  accent: string | null;
  /** Points catch on paths nearby while drawing and editing */
  snap: boolean;
  /** Tint closed cut paths in Design without changing the toolpaths. */
  showCutFill: boolean;
  /** Unit printed at the top and left of the person's mat */
  /** Unit of every length that is shown or typed */
  unit: Unit;
  /** Numbers on the rim of the mat, only for the drawing of it */
  matUnit: 'in' | 'cm';
  /** Holes for rhinestones that the person has found out by trying, by size */
  stoneHoles: Record<string, number>;
  /** Rhinestones the person has at home, under a name of their own */
  stoneKinds: StoneKind[];
  /** Ask GitHub once a day whether there is a newer version */
  updates: boolean;
  /** Position correction in mm, found with the measuring cross */
  offset: { x: number; y: number };
  /** Where the search for registration marks starts, relative to the usual spot */
  search: { x: number; y: number };
  /** How the printer scales print and cut sheets, null = true size */
  printer: Printer | null;
  /** How far right and down the back of a sheet was, seen from the front, when printing on both sides */
  duplex: { x: number; y: number } | null;
  /** Paired cutter to use while none is connected by USB */
  bluetooth: BluetoothDevice | null;
  /** Over Bluetooth nothing is sent ahead while the cutter is at work, for links that break off */
  gentle: boolean;
  /** What the person has put into holders that the cutter cannot read */
  holders: Choices;
  /** Id of the cutter that was connected last, or that the person chose while none is connected */
  plotter: string | null;
}
export const MAX_OFFSET = 20;
/** `color` as #rrggbb, `size` as in STONES or an own diameter like d3.2 */
export interface StoneKind { name: string; size: string; color: string }
/** A picture with its size in pixels */
interface Picture { href: string; w: number; h: number }
export interface CutRequest { id: string; kind: 'cut' | TestKind; by: string; at?: Pt; layer?: string; ids?: string[] }
export interface ImportOptions { layerMode?: 'single' | 'colors'; trace?: Omit<TraceOptions, 'width'>; asImage?: boolean; width?: number; /** With asImage: cut line around the picture at this distance in mm */ border?: number; /** Page of a PDF, from 1 */ page?: number; /** Never made smaller, even if it is larger than the sheet */ trueSize?: boolean; /** Takes away the layers of the new project that stay empty */ alone?: boolean }
/** A PDF can come back with a question instead: which page, or how to trace a page that is only a picture (PNG in base64, true width in mm). */
export interface ImportAnswer { created: string[]; warnings: string[]; pages?: PdfPage[]; picture?: { data: string; width: number } }

const cleanChoices = (v: unknown): Choices => [0, 1].map((i) => { const c = Array.isArray(v) ? v[i] as Partial<Choice> | null : null; return c && (c.as === 'pen' || c.as === 'blade') && typeof c.reported === 'string' ? { as: c.as, reported: c.reported } : null; }) as Choices;
const DEFAULTS: Config = { custom: [], simulator: false, aiCut: 'ask', lang: null, theme: null, accent: null, snap: true, showCutFill: false, unit: 'mm', matUnit: 'in', updates: true, offset: { x: 0, y: 0 }, search: { x: 0, y: 0 }, printer: null, stoneHoles: {}, stoneKinds: [], duplex: null, holders: [null, null], bluetooth: null, gentle: false, plotter: null };
const writeJson = (dir: string, name: string, data: unknown) => writeText(dir, name, JSON.stringify(data));

/** What comes from outside, brought into range */
const cleanBanner = (q: BannerSpec): BannerSpec => {
  const colors = (Array.isArray(q.colors) ? q.colors : []).filter(isInk).slice(0, 12), num = (v: number | undefined, a: number, b: number) => (v === undefined || !Number.isFinite(v) ? undefined : Math.max(a, Math.min(b, v)));
  return { ...q, text: String(q.text ?? '').slice(0, 200), font: q.font || BANNER_FONTS[0], colors: colors.length ? colors : ['#d4202f'], ink: isInk(q.ink) ? q.ink : '#ffffff', hole: num(q.hole, 1.5, 15), edge: num(q.edge, 1.5, 20) };
};
const MAX_SHEETS = 12, MAX_TEAM_SHEETS = 30, MOTIF_FILE = join(ROOT, 'assets/motifs.json.gz');
const isColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
/** What comes from outside is cut down to what the templates know. */
const cleanTee = (q: TeeSpec): TeeSpec => ({ ...q, texts: (q.texts ?? []).slice(0, 4).map((x) => String(x ?? '').slice(0, 60)), colors: Object.fromEntries(Object.entries(q.colors ?? {}).filter(([, c]) => isColor(c))), shirt: isColor(q.shirt) ? q.shirt : undefined, width: q.width !== undefined && q.width >= 10 && q.width <= 1000 ? q.width : undefined });
/** An open project with its own undo history. `born`: its first name, to tell an untouched one */
interface Tab { id: string; born: string; doc: Doc; past: Doc[]; future: Doc[]; cutLayers: string[]; /** changed since it was last written */ dirty: boolean }
const tabOf = (doc: Doc, id = Library.id(), dirty = true): Tab => ({ id, born: doc.name, doc, past: [], future: [], cutLayers: [], dirty });
interface Session { open: string[]; active: string }
const isPrinter = (p: Printer) => [p.x, p.y].every((v) => v >= 0.8 && v <= 1.2) && p.sheet?.w > 0 && p.sheet?.h > 0;
/** Layers for colours to print that one file may add */
const MAX_INKS = 200;
/** The one owner of the document. Windows and AI clients are equal guests that send commands. */
export class Engine extends EventEmitter {
  readonly library: Library;
  /** Motifs the person keeps for other projects, each a small project of its own */
  readonly ownMotifs: Library;
  private open: Tab[] = [];
  private cur: Tab;
  /** Project that the machine is or was working on; the others can be edited meanwhile */
  jobTab: string | null = null;
  /** The last attempt to save failed, for example because the disk is full */
  unsaved = false;
  revision = 0;
  config: Config;
  request: CutRequest | null = null;
  testCells: TestCell[] = [];
  /** What the current or last job was, so that the window can follow a real cut on the canvas */
  running: CutRequest['kind'] = 'cut';
  /** Colour that is or was cut on its own, and those already finished in this round */
  runLayer: string | null = null;
  /** Single objects that are or were cut on their own */
  runParts: string[] | null = null;
  get doc() { return this.cur.doc; }
  set doc(d: Doc) { this.cur.doc = d; }
  get cutLayers() { return this.cur.cutLayers; }
  /** Number of open windows that could show a confirmation */
  viewers = 0;
  readonly fonts = new FontLibrary();
  readonly machine: Machine;
  private saveTimer?: NodeJS.Timeout;
  get plotter() { return findPlotter(this.config.plotter); }
  /** Settings for a sheet of paper or card. The mat follows from the sheet. */
  private paperJob(q: { sheet: { w: number; h: number }; material?: string }): JobSetup {
    const { mat: now } = this.doc.job, all = this.plotter.mats, holds = (m: MatKind) => { const s = sheetLimit(m, this.plotter); return q.sheet.w <= s.w + 0.01 && q.sheet.h <= s.h + 0.01; };
    const mat = [now, ...all].find((m) => m !== 'none' && all.includes(m) && holds(m));
    if (!mat) throw problem('sheet.noMat', { cutter: this.plotter.name });
    return { ...emptyDoc().job, materialId: findMaterial(q.material ?? 'cardstock', this.config.custom).id, mat, media: { w: q.sheet.w, h: q.sheet.h }, perforation: FOLD_DASH };
  }
  /** The parts of a folded box, one project per sheet */
  createBox(q: { box: BoxSpec; sheet: { w: number; h: number }; material?: string; title: string; print?: BoxPrint }) {
    const print = q.print && (q.print.pattern || q.print.name?.trim()) ? q.print : undefined;
    if (print && !isInk(print.color)) throw problem('edit.colour');
    const job = this.paperJob(q);
    const docs = buildBox(q.box, job, String(q.title).slice(0, 180), this.lang, print && { ...print, layout: this.fonts.layout, paint: paintSvg });
    return { sheets: this.openSheets(docs), mat: job.mat };
  }
  /** Letters or pennants for a string, one project per sheet of card */
  createBanner(q: { banner: BannerSpec; sheet: { w: number; h: number }; material?: string; title: string }) {
    const job = this.paperJob(q), banner = cleanBanner(q.banner);
    let docs: Doc[], plan;
    plan = planBanner(banner, this.fonts.layout); docs = bannerDocs(bannerSheets(plan, q.sheet), job, String(q.title).slice(0, 150), this.lang);
    if (docs.length > MAX_TEAM_SHEETS) throw problem('banner.tooManySheets', { n: docs.length });
    return { sheets: this.openSheets(docs), mat: job.mat, length: Math.round(plan.length), hole: plan.hole, notes: plan.notes.map((n) => pick(this.lang, n)) };
  }
  bannerPicture(q: { banner: BannerSpec; sheet: { w: number; h: number } }) {
    const plan = planBanner(cleanBanner(q.banner), this.fonts.layout); return bannerPicture(plan, bannerSheets(plan, q.sheet));
  }
  /** A project that starts with a word in stones, ready to be typed over */
  newStones(q: { text?: string } = {}) {
    const { mat, media } = this.sheet(), text: TextParams = { ...DEFAULT_TEXT, font: 'Fredoka', text: String(q.text || this.word('Glitzer')).slice(0, 200), size: 60 }, b = boxOfContours(this.fonts.layout(text));
    const k = b ? Math.min(1, (media.w - 20) / b.w, (media.h - 20) / b.h) : 1; text.size *= k;
    const at = b ? translate(media.w / 2 - (b.x + b.w / 2) * k, media.h / 2 - (b.y + b.h / 2) * k) : undefined;
    const { doc, created } = applyCommand({ ...emptyDoc(this.word('Strass')), job: { ...emptyDoc().job, materialId: STONE_FILM, mat, media } }, { type: 'add', objects: [{ type: 'text', text, matrix: at, stones: cleanStones({ layout: 'center' }, this.config.stoneHoles) }] }, { layoutText: this.fonts.layout });
    this.openSheets([doc]);
    return { tab: this.tab, text: created[0] };
  }
  /** A small sheet with holes of five sizes around the current one, to find out which holds the stones best */
  stoneTest(q: { size: string; hole?: number }) {
    const { id, name } = findStone(q.size), { hole } = cleanStones({ size: id, hole: q.hole }, this.config.stoneHoles), sizes = [-2, -1, 0, 1, 2].map((k) => Math.max(1, Math.round(hole * 10 + k) / 10)), step = Math.max(17, hole * 2);
    const base = { layerId: 'cut' }, objects = sizes.flatMap((d, i): NewObject[] => {
      const x = 12 + step / 2 + i * step, label = this.lang === 'en' ? String(d.toFixed(1)) : d.toFixed(1).replace('.', ','), text = { ...DEFAULT_TEXT, text: label, font: 'Lilita One', size: 9 }, b = boxOfContours(this.fonts.layout(text))!;
      return [{ ...base, type: 'text', name: label, text, matrix: translate(x - b.x - b.w / 2, 12 - b.y) },
        ...[0, 1, 2].map((k): NewObject => ({ ...base, type: 'shape', name: label, shape: { kind: 'ellipse', w: d, h: d }, matrix: translate(x, 25 + d / 2 + k * (d + 2)) }))];
    });
    const { mat, media } = this.sheet(), doc = applyCommand({ ...emptyDoc(`${this.word('Lochtest')} ${name}`), job: { ...emptyDoc().job, materialId: STONE_FILM, mat, media, stoneTest: { size: id, holes: sizes, tab: this.tab } } }, { type: 'add', objects }, { layoutText: this.fonts.layout }).doc;
    this.openSheets([doc]);
    return { sizes };
  }
  /** The hole that has turned out best. It is kept for this size, and the project that asked for the test goes on with it. */
  setHole(q: { size: string; hole: number }) {
    const from = this.doc.job.stoneTest?.tab;
    this.setConfig({ stoneHoles: { ...this.config.stoneHoles, [q.size]: q.hole } });
    if (!from || !this.open.some((x) => x.id === from)) return { back: false };
    this.showTab(from);
    this.dispatch({ type: 'stones.hole', size: q.size, hole: q.hole });
    return { back: true };
  }
  /** Phones note how they were held instead of turning the photo. Here it gets turned, so that everything shows it the same way. */
  private turned(data: Buffer): Buffer { const r = data[0] === 0xff && data[1] === 0xd8 ? upright(data) : null; return r ? Buffer.from(jpeg.encode({ width: r.width, height: r.height, data: r.data }, 95).data) : data; }
  /** A picture from this computer with its size in pixels. Drawings become one with plenty of dots. */
  readPhoto(path: string) {
    const ext = /\.(png|jpe?g|svg)$/i.exec(path)?.[1].toLowerCase();
    if (!ext) throw problem('import.pictureType');
    if (statSync(path).size > 40e6) throw problem('import.pictureLarge');
    if (ext === 'svg') { const r = svgPng(readFileSync(path, 'utf8')); return { href: `data:image/png;base64,${r.png.toString('base64')}`, w: r.w, h: r.h }; }
    const data = this.turned(readFileSync(path)), img = ext === 'png' ? PNG.sync.read(data) : jpeg.decode(data, { useTArray: true, maxMemoryUsageInMB: 1024 });
    return { href: `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${data.toString('base64')}`, w: img.width, h: img.height };
  }
  /** A jigsaw puzzle, one project per sheet. `pictures` are ready cut to size, `photo` is a whole picture as a data URL. */
  createPuzzle(q: { puzzle: PuzzleSpec; sheet: { w: number; h: number }; material?: string; title: string; pictures?: string[]; photo?: { href: string; w: number; h: number } }) {
    const job = this.paperJob(q), { photo } = q, given = q.pictures?.length ? q.pictures : undefined, printed = !!photo || !!given;
    if (given?.some((p) => !/^data:image\/(png|jpeg);base64,/.test(p))) throw problem('import.pictureBroken');
    const plan = planPuzzle(q.puzzle, q.sheet, printed, job.regInset), at = photo && fillBox(plan.size, photo);
    const pictures = given ?? (photo && at ? plan.sheets.filter((s) => s.kind === 'puzzle').map((s) => {
      const clip = contoursToPath(s.cover!.map((r) => polyToContour(r, true)));
      return paintSvg(`<clipPath id="c"><path d="${clip}"/></clipPath><image clip-path="url(#c)" href="${photo.href}" x="${at.x}" y="${at.y}" width="${at.w}" height="${at.h}"/>`, boxOfPts(s.cover!)!);
    }) : []);
    const sheets = this.openSheets(puzzleDocs(plan, job, String(q.title).slice(0, 150), pictures, this.lang));
    return { sheets, mat: job.mat, pieces: plan.count, columns: plan.cols, rows: plan.rows, piece: { w: Math.round(plan.cell.w), h: Math.round(plan.cell.h) } };
  }
  /**
   * Cards with pictures on one or both sides, several to a sheet. `painted` faces come ready from the window, just over the edge of the card;
   * photos are painted here. `back` is the same for all cards that have none of their own.
   */
  createCards(q: { card: CardSize; cards: { front: string | Picture; back?: string | Picture; count?: number; name?: string }[]; back?: string | Picture | { pattern: PatternId; color: string }; fit?: CardFit; sheet: { w: number; h: number }; material?: string; title: string }) {
    const job = this.paperJob(q), card = { w: Number(q.card.w), h: Number(q.card.h), radius: Number(q.card.radius) || 0 }, box = printBox(card), done = new Map<unknown, string>();
    if (!q.cards?.length) throw problem('card.noPictures');
    const counts = q.cards.map((c) => Math.round(Number(c.count ?? 1)));
    if (!counts.every((n) => n >= 1 && n <= 500)) throw problem('sheet.amount');
    const plan = planCards(card, counts.reduce((a, b) => a + b, 0), q.sheet, job.regInset);
    const paint = (p: string | Picture | { pattern: PatternId; color: string }): string => {
      const known = done.get(p);
      if (known) return known;
      if (typeof p === 'string') { if (!/^data:image\/(png|jpeg);base64,/.test(p)) throw problem('import.pictureBroken'); return p; }
      const art = 'pattern' in p ? patternSvg(p.pattern, isInk(p.color) ? p.color : '#222222', card.w / 2, card.h / 2, Math.hypot(box.w, box.h) / 2)
        : `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="#fff"/>${pictureTiles(card, p, q.fit ?? 'fill').map((t) => `<image href="${p.href}" x="${t.box.x}" y="${t.box.y}" width="${t.box.w}" height="${t.box.h}" transform="matrix(${t.m.join(' ')})"/>`).join('')}`;
      const url = paintSvg(art, box);
      done.set(p, url);
      return url;
    };
    const faces = q.cards.flatMap((c, i) => { const b = c.back ?? q.back, face = { front: paint(c.front), back: b && paint(b), name: c.name?.slice(0, 80) }; return Array.from({ length: counts[i] }, () => face); });
    const sheets = this.openSheets(cardDocs(card, faces, plan, job, String(q.title).slice(0, 150), this.lang));
    return { sheets, mat: job.mat, cards: faces.length, perSheet: plan.places.length };
  }
  /**
   * Pictures from this computer as stickers: freed from their background, each with its cut line. `size` is the longest side in mm.
   * A picture with several motifs gives several stickers, if it clearly is a sheet of them or if `apart` says so.
   */
  async readStickers(path: string, shape: StickerShape, size: number, border: number, apart?: boolean): Promise<StickerPiece[]> {
    const pdf = /\.pdf$/i.test(path) ? await readPdfPictures(readFileSync(path)) : null, name = path.replace(/^.*[\\/]/, '').replace(/\.\w+$/, ''), out: StickerPiece[] = [];
    const png = (r: Raster) => { const p = new PNG({ width: r.width, height: r.height }); p.data = Buffer.from(r.data); return `data:image/png;base64,${PNG.sync.write(p).toString('base64')}`; };
    for (const page of pdf ?? [null]) {
      const photo = page ? null : this.readPhoto(path), bytes = page ?? Buffer.from(photo!.href.slice(photo!.href.indexOf(',') + 1), 'base64'), img: Raster = !photo || /^data:image\/png/.test(photo.href) ? PNG.sync.read(bytes) : jpeg.decode(bytes, { useTArray: true, maxMemoryUsageInMB: 1024 });
      const found = cutOut(img), sheet = found && motifSheet(found.img), parts = sheet && (apart ?? sheet.sure) ? sheet.parts : [];
      for (const free of parts.length ? parts : [sheet?.clean ?? null]) {
        const look = free ?? img;
        const f = stickerForm({ w: look.width, h: look.height, bare: found?.bare || parts.length > 0, outline: free ? stickerOutline(free) : undefined }, shape, size, border), all = f.clip && !parts.length && !found?.bare ? img : look;
        const clip = f.clip ? ['<clipPath id="c"><path d="' + contoursToPath(f.clip) + '"/></clipPath>', ' clip-path="url(#c)"'] : ['', ''];
        out.push({ href: paintSvg(`${clip[0]}<g${clip[1]}><image href="${all === img && photo ? photo.href : png(all)}" x="${f.at.x}" y="${f.at.y}" width="${f.at.w}" height="${f.at.h}"/></g>`, f.print), print: f.print, cut: f.cut, name: parts.length ? `${name} ${out.length + 1}` : name });
      }
    }
    return out;
  }
  /** Stickers to print and cut, several to a sheet. The pieces come ready painted, with their cut lines. */
  createStickers(q: { stickers: StickerPiece[]; /** One sheet, as full as it gets. The amounts do not count then. */ fill?: boolean; sheet: { w: number; h: number }; material?: string; title: string }) {
    const job = this.paperJob({ ...q, material: q.material ?? 'sticker-paper' });
    if (!Array.isArray(q.stickers) || !q.stickers.length) throw problem('sticker.noPictures');
    const counts = q.stickers.map((s) => Math.round(Number(s.count ?? 1)));
    if (!counts.every((n) => n >= 1 && n <= 500)) throw problem('sheet.amount');
    if (!q.stickers.every((s) => /^data:image\/(png|jpeg);base64,/.test(s.href) && [s.print?.x, s.print?.y, s.print?.w, s.print?.h].every(Number.isFinite) && s.print.w > 0 && s.print.h > 0)) throw problem('import.pictureBroken');
    if (!q.stickers.every((s) => Array.isArray(s.cut) && s.cut.length && s.cut.every((c) => c.closed && c.nodes.length > 1 && c.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))))) throw problem('import.noOutlines');
    const plan = planStickers(q.stickers.map((s) => s.cut), q.fill ? 'fill' : counts, q.sheet, job.regInset), made = q.stickers.map((_, i) => plan.sheets.flat().filter((x) => x.index === i).length);
    const sheets = this.openSheets(stickerDocs(q.stickers.map((s) => ({ ...s, name: s.name?.slice(0, 80) })), plan, job, String(q.title).slice(0, 150), this.lang));
    return { sheets, mat: job.mat, stickers: made.reduce((a, b) => a + b, 0), each: made };
  }
  /** Spreads a design that is larger than the sheet over several, each in a tab of its own. The original stays as it is. */
  splitDesign(q: { width?: number; overlap?: number; sheet?: Pick<JobSetup, 'mat' | 'media'> }) {
    const doc = q.sheet ? applyCommand(this.doc, { type: 'job', patch: { mat: q.sheet.mat, media: q.sheet.media, scrap: null } }, { layoutText: this.fonts.layout }).doc : this.doc;
    if (hasPrint(this.doc)) throw problem('split.printed');
    if (q.width !== undefined && !(q.width >= 20 && q.width <= 5000)) throw problem('split.width');
    const plan = planTiles(doc, q.width, Math.max(0, Math.min(50, q.overlap ?? 10)), reach(doc.job.mat, this.plotter));
    if (!plan) throw problem('split.nothing');
    if (plan.tiles.length > MAX_TILES) throw problem('split.tooMany', { n: plan.tiles.length });
    const docs = buildTiles(doc, plan);
    return { sheets: this.openSheets(docs), rows: plan.ys.length + 1, cols: plan.xs.length + 1, turned: plan.turned };
  }
  private motifList: MotifData[] | null = null;
  private motifMap = new Map<string, MotifData>();
  /** The collection is only unpacked when somebody wants a motif. */
  motifs(): MotifData[] {
    if (!this.motifList) { this.motifList = JSON.parse(gunzipSync(readFileSync(MOTIF_FILE)).toString()) as MotifData[]; this.motifMap = new Map(this.motifList.map((m) => [m.id, m])); }
    return this.motifList;
  }
  readonly motif = (id: string) => { this.motifs(); return this.motifMap.get(id); };
  /** Puts a motif into the open design, in one colour onto the given layer or with a layer for each of its films */
  addMotif(q: { id: string; colourful?: boolean; width?: number; layerId?: string }) {
    const m = this.motif(q.id);
    if (!m) throw problem('edit.noMotif');
    const { media } = this.doc.job, films = q.colourful && m.s ? motifFilms(m) : null, all = films ? films.flatMap((f) => f.contours) : motifOutline(m), b = boxOfContours(all)!;
    const k = Math.max(5, Math.min(q.width ?? Math.min(80, media.w * 0.4), 2000)) / b.w, matrix: Matrix = [k, 0, 0, k, media.w / 2 - (b.x + b.w / 2) * k, media.h / 2 - (b.y + b.h / 2) * k], name = pick(this.lang, m);
    if (!films) return this.dispatch({ type: 'add', objects: [{ type: 'path', name, layerId: q.layerId, contours: all, matrix } as NewObject] }).created;
    const groupId = newId('g'), taken = new Set(this.doc.layers.map((l) => l.name)), cmds = films.map((f): Command => {
      const name = this.word(nearestFilm(f.color).de); let l = name;
      for (let n = 2; taken.has(l); n++) l = `${name} ${n}`;
      taken.add(l);
      return { type: 'layer.add', layer: { name: l, color: f.color, action: 'cut' } };
    });
    return this.addOnNewLayers(cmds, films.map((f, i) => ({ type: 'path', name, layerId: String(i), groupId, contours: f.contours, matrix } as NewObject)));
  }
  /** Keeps objects with their layers, stones and sizes for every other project. */
  keepMotif(q: { ids: string[]; name: string }): string {
    const s = new Set(q.ids), objects = this.doc.objects.filter((o) => s.has(o.id)), used = new Set(objects.map((o) => o.layerId)), name = String(q.name ?? '').replace(/\p{Cc}/gu, '').trim().slice(0, 100);
    if (!objects.length) throw problem('motif.empty');
    if (!name) throw problem('motif.name');
    const id = Library.id(), blank = emptyDoc(name);
    this.ownMotifs.save(id, { ...blank, layers: this.doc.layers.filter((l) => used.has(l.id)).map((l) => ({ ...l, visible: true, locked: false })), objects, job: { ...blank.job, media: this.doc.job.media } });
    return id;
  }
  renameMotif(id: string, name: string) {
    const doc = this.ownMotifs.read(id), to = name.replace(/\p{Cc}/gu, '').trim().slice(0, 100);
    if (!doc) throw problem('edit.noMotif');
    if (!to) throw problem('motif.name');
    this.ownMotifs.save(id, { ...doc, name: to });
  }
  /** Puts a kept motif into the middle of the sheet, in the size it was kept in unless `width` says otherwise. */
  addOwnMotif(q: { id: string; width?: number }): string[] {
    const doc = this.ownMotifs.read(q.id);
    if (!doc) throw problem('edit.noMotif');
    const b = unionBox(doc.objects.map((o) => objectBox(o)).filter((x) => x !== null)), { media } = this.doc.job;
    if (!b) throw problem('motif.empty');
    const k = q.width && b.w ? Math.max(1, Math.min(2000, q.width)) / b.w : 1, ctx = { layoutText: this.fonts.layout }, { doc: added, created } = applyCommand(this.doc, { type: 'add', objects: doc.objects, layers: doc.layers }, ctx);
    this.commit(applyCommand(added, { type: 'transform', ids: created, matrix: [k, 0, 0, k, media.w / 2 - (b.x + b.w / 2) * k, media.h / 2 - (b.y + b.h / 2) * k] }, ctx).doc);
    return created;
  }
  private filmMat = () => { const now = this.doc.job.mat; return now === 'none' ? this.plotter.mats[0] : now; };
  /** Outlines of a shirt design for the preview, and how wide this cutter can make it */
  teePicture(q: TeeSpec) {
    const p = teePicture(cleanTee(q), this.fonts.layout, this.motif); return { ...p, films: p.films.map((f) => ({ ...f, name: this.word(f.name) })), max: roomFor({ ...this.doc.job, mat: this.filmMat() }, p.h / p.w, p.films.length) };
  }
  createTee(q: TeeSpec & { title: string }) {
    const doc = teeDoc(cleanTee(q), this.fonts.layout, this.motif, this.doc.job, this.filmMat(), String(q.title).slice(0, 180), this.config.custom);
    this.openSheets([doc]);
    return { films: doc.layers.map((l) => ({ name: this.word(l.name), color: l.color })) };
  }
  /** An empty project for a shirt */
  blankShirt(q: { shirt: ShirtSetup; title: string }) {
    const d = this.fresh(String(q.title).slice(0, 180)), mat = this.filmMat();
    this.openSheets([{ ...d, job: { ...filmJob(this.doc.job, d.job, 1, mat, this.config.custom), shirt: q.shirt } }]);
  }
  teamPictures(q: TeamSpec) { return q.players.slice(0, 12).map((p) => playerPicture(q, p, this.fonts.layout)); }
  createTeam(q: TeamSpec & { title: string; mat?: MatKind; roll?: Roll }) {
    if (!(q.height >= 20 && q.height <= 400)) throw problem('team.height');
    const most = sheetLimit('none', this.plotter), roll = q.roll && { w: q.roll.w, l: q.roll.l };
    if (roll && !(roll.w >= 50 && roll.w <= most.w + 0.01 && roll.l >= 100 && roll.l <= most.h)) throw problem('team.film', { w: Math.floor(most.w) / 10, l: most.h / 10 });
    const docs = teamDocs({ ...q, players: q.players.slice(0, MAX_PLAYERS) }, this.fonts.layout, this.doc.job, roll ? roll : q.mat && q.mat !== 'none' && this.plotter.mats.includes(q.mat) ? q.mat : this.filmMat(), String(q.title).slice(0, 150), this.config.custom);
    if (docs.length > MAX_TEAM_SHEETS) throw problem('team.tooManySheets', { n: docs.length });
    return { sheets: this.openSheets(docs), players: q.players.length, ...(roll ? { film: docs.reduce((s, d) => s + d.job.media.h, 0) } : {}) };
  }
  /** Opens one tab per sheet and shows the first one */
  private lastSheets: Tab[] = [];
  /** Projects an assistant has created, with their first state */
  private byAssistant = new Map<string, Doc>();
  /** The sheets opened last belong to an assistant, which may throw them away while nobody has changed them. */
  claimSheets(): string[] { for (const x of this.lastSheets) this.byAssistant.set(x.id, x.doc); return this.lastSheets.map((x) => x.id); }
  discard(id: string) {
    const x = this.open.find((y) => y.id === id);
    if (!x || this.byAssistant.get(id) !== x.doc) throw problem('project.notYours');
    this.deleteProject(id);
    this.byAssistant.delete(id);
  }
  private openSheets(docs: Doc[]) {
    const tabs = docs.map((d) => tabOf({ ...d, layers: d.layers.map((l) => ({ ...l, name: this.word(l.name) })) }));
    this.lastSheets = tabs;
    for (const x of tabs) this.activate(x);
    if (tabs.length > 1) this.activate(tabs[0]);
    return tabs.length;
  }
  private answer: ((ok: boolean) => void) | null = null;

  constructor(opts: { machine?: Machine; restore?: boolean } = {}) {
    super();
    this.config = { ...DEFAULTS, ...readJson<Partial<Config>>(join(CONFIG_DIR, 'config.json')) };
    if (!isLang(this.config.lang)) this.config.lang = null; // from a newer version
    this.library = new Library(join(DATA_DIR, 'projects'), isDoc);
    this.ownMotifs = new Library(join(DATA_DIR, 'motifs'), isDoc);
    const session = opts.restore === false ? null : readJson<Session>(join(DATA_DIR, 'session.json'));
    for (const id of Array.isArray(session?.open) ? session.open : []) { const doc = this.library.read(id); if (doc) this.open.push(tabOf(doc, id, false)); }
    if (!session && opts.restore !== false) { const d = this.beforeTabs(); if (d) this.open.push(tabOf(d)); }
    if (!this.open.length) this.open.push(tabOf(this.fresh()));
    this.cur = this.open.find((x) => x.id === session?.active) ?? this.open[0];
    if (!session && opts.restore !== false) this.flush();
    this.machine = opts.machine ?? new Machine(this.source());
    this.machine.choices = cleanChoices(this.config.holders);
    this.machine.on('change', () => {
      // Kept over a restart, and dropped as soon as the cutter reads something else.
      if (JSON.stringify(this.machine.choices) !== JSON.stringify(this.config.holders)) { this.config = { ...this.config, holders: this.machine.choices }; writeJson(CONFIG_DIR, 'config.json', this.config); }
      const wrong = this.machine.job.error ?? this.machine.state.problem;
      this.note(wrong ? both(wrong) : '');
      // The program works for the cutter that is really there, also after it has been unplugged.
      const { plotter, kind } = this.machine.state;
      if (plotter && kind !== 'simulator' && plotter !== this.config.plotter) this.setConfig({ plotter });
      else this.emit('machine');
    });
  }

  /** Up to version 0.2.0 there was one project, kept in autosave.json. */
  private beforeTabs(): Doc | null {
    const saved = readJson<Doc>(join(DATA_DIR, 'autosave.json'));
    if (!isDoc(saved)) return null;
    // Version 0.1.6 kept the measured print in the project.
    const { printed, ...job } = saved.job as Doc['job'] & { printed?: { w: number; h: number } | null };
    if (printed) {
      const size = regSize(job), printer = { x: printed.w / size.w, y: printed.h / size.h, sheet: job.media };
      if (!this.config.printer && isPrinter(printer)) { this.config.printer = printer; writeJson(CONFIG_DIR, 'config.json', this.config); }
    }
    return { ...saved, job };
  }

  private commit(doc: Doc) {
    this.cur.past.push(this.doc);
    if (this.cur.past.length > 200) this.cur.past.shift();
    this.cur.future = [];
    this.set(doc);
  }
  private set(doc: Doc) {
    this.doc = doc; this.cur.dirty = true; this.revision++;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 800);
    this.saveTimer.unref();
    this.emit('doc');
  }
  /** Nothing was ever drawn in it, so it is not worth keeping. */
  private blank = (x: Tab) => !this.library.has(x.id) && !x.doc.objects.length && x.doc.name === x.born;
  flush() {
    clearTimeout(this.saveTimer);
    const before = this.unsaved;
    try {
      for (const x of this.open) if (x.dirty && !this.blank(x)) { this.library.save(x.id, x.doc); x.dirty = false; }
      writeJson(DATA_DIR, 'session.json', { open: this.open.filter((x) => !this.blank(x)).map((x) => x.id), active: this.cur.id } satisfies Session);
      this.unsaved = false;
    } catch (e) { this.unsaved = true; console.error('save:', (e as Error).message); }
    if (before !== this.unsaved) this.emit('doc');
  }

  get tab() { return this.cur.id; }
  get tabs() { return this.open.map((x) => ({ id: x.id, name: x.doc.name, blank: this.blank(x) })); }
  private activate(x: Tab) {
    if (x !== this.cur) { this.flush(); if (this.blank(this.cur) && !this.cutting(this.cur.id)) { this.forget(this.cur.id); this.open = this.open.filter((y) => y !== this.cur); } }
    if (!this.open.includes(x)) this.open = [...this.open, x];
    this.cur = x; this.revision++;
    this.flush();
    this.emit('doc'); this.emit('machine');
  }
  showTab(id: string) { const x = this.open.find((y) => y.id === id); if (x) this.activate(x); }
  /** True when that was the last one. The window cannot know: with quick clicks its list is older than this one. */
  closeTab(id: string): boolean {
    const i = this.open.findIndex((y) => y.id === id);
    if (i < 0) return false;
    this.release(id);
    this.forget(id);
    const x = this.open[i], rest = this.open.filter((y) => y !== x);
    this.flush();
    if (x.dirty && !this.blank(x)) throw problem('project.notSaved');
    this.open = rest;
    if (x !== this.cur) { this.flush(); this.emit('doc'); return false; }
    this.activate(rest[Math.min(i, rest.length - 1)] ?? tabOf(this.blankDoc()));
    return !rest.length;
  }
  private cutting = (id: string) => this.jobTab === id && this.machine.busy;
  /** The result of a finished job goes away together with its project. */
  private forget(id: string) { if (this.jobTab !== id) return; this.jobTab = null; this.testCells = []; this.machine.dismiss(); }
  private release(id: string) { if (this.cutting(id)) throw problem('project.cutting'); }

  projects() { this.flush(); return this.library.list(); }
  openProject(id: string) {
    if (this.open.some((x) => x.id === id)) { this.showTab(id); return; }
    const doc = this.library.read(id);
    if (!doc) throw problem('project.broken');
    this.activate(tabOf(doc, id, false));
  }
  copyProject(id: string, name: string) {
    this.flush();
    const doc = this.library.read(id);
    if (!doc) throw problem('project.broken');
    const copy = Library.id();
    this.library.save(copy, { ...doc, name: name.slice(0, 200) });
    return copy;
  }
  renameProject(id: string, name: string) {
    const x = this.open.find((y) => y.id === id), n = name.trim().slice(0, 200);
    if (!n) return;
    if (x) { x.doc = { ...x.doc, name: n }; x.dirty = true; this.flush(); this.emit('doc'); return; }
    const doc = this.library.read(id);
    if (doc) this.library.save(id, { ...doc, name: n });
  }
  deleteProject(id: string) {
    this.release(id);
    if (this.open.some((x) => x.id === id)) this.closeTab(id);
    this.library.remove(id);
    this.emit('doc');
  }

  /** Several commands count as a single undo step and are applied all or nothing. */
  dispatch(cmds: Command | Command[]): { created: string[]; notes: Text[] } {
    let doc = this.doc;
    const created: string[] = [], notes: Text[] = [];
    for (const c of Array.isArray(cmds) ? cmds : [cmds]) {
      const r = applyCommand(doc, c.type === 'draw' && !c.name ? { ...c, name: this.word('Stift') } : c.type === 'template' ? { ...c, name: this.word('Strass') } : c.type === 'stones.circles' ? { ...c, name: this.word('Strass zum Bearbeiten') } : c, { layoutText: this.fonts.layout });
      doc = r.doc; created.push(...r.created);
      if (r.note) notes.push(r.note);
    }
    this.commit(doc);
    return { created, notes };
  }
  undo() { const d = this.cur.past.pop(); if (d) { this.cur.future.push(this.doc); this.set(d); } return !!d; }
  redo() { const d = this.cur.future.pop(); if (d) { this.cur.past.push(this.doc); this.set(d); } return !!d; }
  get history() { return { undo: this.cur.past.length > 0, redo: this.cur.future.length > 0 }; }

  /** Generated layer names in the language of the person. „Rand Weiß“ is said word by word, but only if every word is ours: people name layers too. */
  private word = (de: string) => {
    if (this.lang === 'de') return de;
    const ours = (w: string) => Object.hasOwn(WORDS, w), parts = de.split(' ');
    if (ours(de)) return tr(this.lang, de, WORDS[de]);
    return parts.every((w) => ours(w) || /^\d+$/.test(w)) ? parts.map((w) => (ours(w) ? tr(this.lang, w, WORDS[w]) : w)).join(' ') : de;
  };
  /** What the window shows when the settings follow the system. Only the window knows that. */
  private shown: Lang = 'de';
  private get lang() { return this.config.lang ?? this.shown; }
  get speaks() { return this.lang; }
  /** The window tells its language. A project that nobody has touched yet gets its names in it. */
  speak(lang: Lang) {
    if (!isLang(lang)) throw problem('settings.language');
    this.shown = lang;
    let changed = false;
    for (const x of this.open) {
      const [layer, ...more] = x.doc.layers, names = LANGS.map((l) => pick(l, { de: 'Motiv', en: WORDS.Motiv })), untitled = LANGS.map((l) => pick(l, UNTITLED));
      if (!this.blank(x) || x.past.length || more.length || !untitled.includes(x.doc.name) || !names.includes(layer.name)) continue;
      const name = pick(this.lang, UNTITLED), own = this.word('Motiv');
      if (x.doc.name === name && layer.name === own) continue;
      x.doc = { ...x.doc, name, layers: [{ ...layer, name: own }] }; x.born = name; changed = true;
    }
    if (changed) { this.revision++; this.emit('doc'); }
  }
  private fresh(name?: string): Doc { const d = emptyDoc(name), mat = this.plotter.mats[0]; return { ...d, layers: [{ ...d.layers[0], name: this.word(d.layers[0].name) }], job: { ...d.job, mat, media: matSize(mat) } }; }
  /** Mat and sheet for another project: as before, but the paper of a print and cut sheet stays with its project */
  private sheet() { const { mat, media, regmarks } = this.doc.job, on = mat === 'none' ? this.plotter.mats[0] : mat; return regmarks ? { mat: on, media: matSize(on) } : { mat, media }; }
  /** Same material and sheet as before, everything else fresh */
  private blankDoc = (name = pick(this.lang, UNTITLED)): Doc => ({ ...this.fresh(name), job: { ...this.doc.job, ...this.sheet(), overrides: undefined, scrap: null, separate: false, colorMarks: false, regmarks: false, knockout: undefined, shirt: undefined } });
  newDoc(name?: string) { this.activate(tabOf(this.blankDoc(name))); }
  /** Opens one project per sheet with a label for every name, either from the motifs or from a project of the person. */
  createLabels(q: { items?: LabelItem[]; size?: number; project?: string; textId?: string; names?: string[]; title: string; colour?: boolean }) {
    const title = String(q.title).slice(0, 180), layout = this.fonts.layout;
    let docs: Doc[];
    if (q.project) {
      this.flush();
      const doc = this.library.read(q.project);
      if (!doc) throw problem('project.broken');
      docs = fillProject(doc, q.textId, (q.names ?? []).slice(0, MAX_NAMES), layout, title);
    } else docs = buildLabels((q.items ?? []).slice(0, MAX_NAMES), q.size ?? 50, layout, { ...this.doc.job, mat: this.doc.job.mat === 'none' ? this.plotter.mats[0] : this.doc.job.mat }, title, q.colour ? paintMotif : undefined);
    if (docs.length > MAX_SHEETS) throw problem('labels.tooManySheets', { n: docs.length });
    return { sheets: this.openSheets(docs), labels: q.project ? q.names!.length : countLabels(q.items!) };
  }
  /** A text as large as it fits into the given room, centred on 0 / 0, for previews */
  fitText(q: { text: string; font: string; w: number; h: number }) {
    const f = fitName(String(q.text).slice(0, 60), { font: q.font, x: 0, y: 0, w: q.w, h: q.h, white: false }, this.fonts.layout), b = f && boxOfContours(f.contours);
    return f && b ? { d: contoursToPath(transformContours(f.contours, f.matrix)), w: b.w, h: b.h } : null;
  }
  /** Outlines of the names for the preview */
  labelNames(items: LabelItem[]) { return items.slice(0, MAX_NAMES).map((i) => namePath(i, this.fonts.layout)); }

  /** Starts the colour by colour job over. */
  resetColours() { this.cur.cutLayers = []; this.runLayer = null; this.emit('machine'); }
  /** Opens a file's content as a project of its own. */
  openDoc(data: unknown) {
    if (!isDoc(data)) throw problem('project.notProject');
    this.flush();
    const same = this.library.find(data);
    if (same) this.openProject(same); else this.activate({ ...tabOf(data), born: '' });
  }

  /** Makes the settings of this project the usual ones for its material. */
  rememberSettings() {
    const { materialId, overrides } = this.doc.job, now = findMaterial(materialId, this.config.custom);
    if (!overrides || !Object.keys(overrides).length) return;
    const m: Material = { ...now, settings: { ...now.settings, ...overrides } };
    this.setConfig({ custom: [...this.config.custom.filter((x) => x.id !== m.id), m] });
    this.dispatch({ type: 'job', patch: { overrides: undefined } });
  }
  private troubles: Trouble[] = [];
  private lastTrouble = '';
  /** Remembers the last few problems, each one once in a row. */
  /** Something went wrong in the window; ends up in the report for testers */
  problem(text: string) { this.note(`Window: ${text.replace(/\s+/g, ' ').slice(0, 300)}`); }
  private note(text: string) {
    if (text && text !== this.lastTrouble) this.troubles = [...this.troubles.slice(-4), { at: Date.now(), text }];
    this.lastTrouble = text;
  }
  /** Facts about cutter and computer that somebody can post when asking for help */
  report() {
    const { custom, plotter, offset, search, printer, bluetooth, gentle } = this.config;
    return report({ timing: this.machine.timing, machine: this.machine.state, job: this.machine.job, running: this.running, doc: (this.open.find((x) => x.id === this.jobTab) ?? this.cur).doc, custom, plotter, offset, search, printer, troubles: this.troubles, hasBluetooth: !!bluetooth, gentle });
  }

  /** USB comes first, Bluetooth only fills in. */
  private source = () => (this.config.simulator ? simulatorSource(1, this.plotter) : async () => (await findDevice()) ?? (this.config.bluetooth ? openBluetooth(this.config.bluetooth, undefined, !this.config.gentle) : null));
  setConfig(p: Partial<Config>) {
    const sim = this.config.simulator;
    for (const o of [p.offset, p.search]) if (o && ![o.x, o.y].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_OFFSET)) throw problem('settings.offset');
    if (p.duplex && ![p.duplex.x, p.duplex.y].every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_OFFSET)) throw problem('settings.offset');
    if (p.printer && !isPrinter(p.printer)) throw problem('settings.printer');
    if (p.simulator !== undefined && p.simulator !== sim && this.machine.busy) throw problem('cutter.busy');
    if (p.stoneHoles && !Object.entries(p.stoneHoles).every(([k, v]) => isStone(k) && v >= 1 && v <= 15)) throw problem('stones.hole');
    if (p.stoneKinds && !(Array.isArray(p.stoneKinds) && p.stoneKinds.length <= 100 && p.stoneKinds.every((k) => typeof k?.name === 'string' && k.name.trim() && k.name.length <= 60 && isStone(k.size) && isColor(k.color)))) throw problem('stones.kind');
    if (p.lang != null && !isLang(p.lang)) throw problem('settings.language');
    if (p.unit !== undefined && !Object.hasOwn(UNITS, p.unit)) throw problem('settings.unit');
    if (p.accent != null && !isColor(p.accent)) throw problem('edit.colour');
    if (p.plotter && !PLOTTERS.some((m) => m.id === p.plotter)) throw problem('settings.cutter');
    const model = p.plotter !== undefined && p.plotter !== this.config.plotter;
    if (model && this.config.simulator && this.machine.busy) throw problem('cutter.busy');
    const bt = (p.bluetooth !== undefined && p.bluetooth?.address !== this.config.bluetooth?.address) || (p.gentle !== undefined && p.gentle !== this.config.gentle);
    if (p.bluetooth && !((isAddress(p.bluetooth.address) || isMacId(p.bluetooth.address)) && typeof p.bluetooth.name === 'string')) throw problem('bluetooth.address');
    if (bt && this.machine.busy) throw problem('cutter.busy');
    this.config = { ...this.config, ...p };
    writeJson(CONFIG_DIR, 'config.json', this.config);
    this.emit('machine');
    if (this.config.simulator !== sim || (model && sim) || (bt && !this.config.simulator)) void this.machine.setSource(this.source());
  }

  /** A drawing from Inkscape as a project of its own. If nothing in it can be cut, everything stays as it was. */
  async openSvg(name: string, data: Buffer) {
    await this.fonts.ready;
    const title = name.replace(/\p{Cc}/gu, '').trim().slice(0, 80) || pick(this.lang, UNTITLED), back = this.tab;
    // It has nothing to do with the project that happens to be open, so neither its material nor its mirroring comes along.
    const blank = this.fresh(title);
    this.activate(tabOf({ ...blank, job: { ...blank.job, ...this.sheet() } }));
    const tab = this.tab;
    try { return this.place(`${title.replace(/[\\/]/g, '-')}.svg`, data, { trueSize: true, alone: true }); } catch (e) { this.showTab(back); this.closeTab(tab); throw e; }
  }

  /** Outlines of all letters of a text, in its own coordinates */
  letters(id: string) { const o = this.doc.objects.find((x) => x.id === id); if (o?.type !== 'text') throw problem('edit.notText'); return this.fonts.letters(o.text); }

  /** SVG, PDF, DXF and pixel images. Everything lands on the sheet, scaled down only if it would not fit. */
  async importFile(name: string, data: Buffer, o: ImportOptions = {}): Promise<ImportAnswer> {
    if (!/\.pdf$/i.test(name)) return this.place(name, data, o);
    const tab = this.tab, r = await readPdf(data, o.page);
    if ('pages' in r) return { created: [], warnings: [], pages: r.pages };
    if (tab !== this.tab) throw problem('import.switched');
    if ('lines' in r) return this.place(name, data, o, r.lines);
    if (!o.trace) return { created: [], warnings: [], picture: { data: r.picture.png.toString('base64'), width: r.picture.width } };
    return this.place(name.replace(/\.\w+$/, '.png'), r.picture.png, { ...o, width: o.width ?? r.picture.width });
  }
  private place(name: string, data: Buffer, o: ImportOptions, read?: ImportResult): ImportAnswer {
    const ext = name.toLowerCase().split('.').pop() ?? '', title = name.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '');
    const { media, regmarks, regInset } = this.doc.job, pad = regmarks ? regInset + 2 : 5;
    let res: ImportResult, objects: NewObject[] = [], single = false;
    if (read) res = read;
    else if (ext === 'svg') res = importSvg(data.toString('utf8'), this.fonts);
    else if (ext === 'dxf') res = importDxf(data.toString('utf8'));
    else if (ext === 'dst') res = importDst(data);
    else if (ext === 'studio3' || ext === 'studio') res = importStudio(data);
    else if (['png', 'jpg', 'jpeg'].includes(ext)) {
      if (ext !== 'png') data = this.turned(data);
      const img = ext === 'png' ? PNG.sync.read(data) : jpeg.decode(data, { useTArray: true, maxMemoryUsageInMB: 1024 });
      const width = o.width ?? Math.min(100, media.w - 2 * pad);
      if (o.asImage) {
        if (o.border !== undefined) return this.importSticker(title, img, `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${data.toString('base64')}`, width, o);
        const layer = this.doc.layers.find((l) => l.action === 'print');
        const h = (width * img.height) / img.width, id = layer?.id;
        const cmds: Command[] = id ? [] : [{ type: 'layer.add', layer: { name: this.word('Druck'), color: '#5b6470', action: 'print' } }];
        const image: NewObject = { type: 'image', name: title, layerId: id, matrix: [1, 0, 0, 1, (media.w - width) / 2, Math.max(pad, (media.h - h) / 2)], image: { href: `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${data.toString('base64')}`, w: width, h } };
        if (cmds.length) return { created: this.addOnNewLayers(cmds, [{ ...image, layerId: '0' }]), warnings: [] };
        return { created: this.dispatch({ type: 'add', objects: [image] }).created, warnings: [] };
      }
      const items = trace(img, { mode: 'silhouette', ...o.trace, width });
      res = { items: items.map((i) => ({ ...i, name: title })), width, height: (width * img.height) / img.width, warnings: [] };
      single = o.trace?.mode !== 'colors';
    } else throw problem('import.fileType', { ext });
    if (!res.items.length) throw problem('import.noOutlines');

    // Hidden lines must not shrink the design.
    const seen = res.items.filter((i) => i.action !== 'off'), plain = res.items.filter((i) => !i.action), prints = res.items.filter((i) => i.action === 'print');
    const box = unionBox((seen.length ? seen : res.items).map((i) => boxOfContours(i.contours)))!;
    const room = regionInDesign({ ...this.doc.job, scrap: null }), mw = room.w - 2 * pad, mh = room.h - 2 * pad, warnings = [...res.warnings];
    if (plain.length < res.items.length && ext !== 'dst') warnings.push('uncut');
    // What is cut has to match the embroidery, so that keeps its size.
    let k = o.trueSize || ext === 'dst' ? 1 : Math.min(1, mw / box.w, mh / box.h);
    if (!Number.isFinite(k)) k = 1;
    if (k < 1) warnings.push('scaled');
    const inPlace = k === 1 && box.x >= 0 && box.y >= 0 && box.x + box.w <= media.w && box.y + box.h <= media.h && ['svg', 'pdf', 'studio3', 'studio'].includes(ext);
    const m = inPlace ? translate(0, 0) : mul(translate(room.x + pad + Math.max(0, mw - box.w * k) / 2, pad + Math.max(0, mh - box.h * k) / 2), [k, 0, 0, k, -box.x * k, -box.y * k]);
    const several = (c: string[]) => !single && (o.layerMode ?? 'colors') === 'colors' && c.length > 1 && c.length <= 12;
    const colors = [...new Set(plain.map((i) => i.color))], split = several(colors), all = [...new Set(prints.map((i) => i.color))], inks = all.slice(0, MAX_INKS), ink = new Map(all.map((c, i) => [c, Math.min(i, MAX_INKS - 1)]));
    if (all.length > inks.length) warnings.push('inks');
    // The usual place may be a pen layer. A file that tells what to cut and what not gets a layer that cuts.
    const usual = this.doc.layers.find((l) => l.action !== 'print' && l.visible) ?? this.doc.layers[0], own = split || (plain.length > 0 && plain.length < res.items.length && usual.action !== 'cut');
    const groupId = seen.length > 1 && !split ? newId('g') : undefined;
    const cmds: Command[] = own ? (split ? colors : colors.slice(0, 1)).map((c) => ({ type: 'layer.add', layer: { name: this.word(colorName(c)), color: c === '#ffffff' ? '#9aa3ad' : c } })) : [], first = cmds.length;
    // What is not cut never shares a layer with what is. The layer holds the colour to print, so each one needs its own.
    for (const c of inks) { const thread = prints.find((i) => i.color === c)?.thread; cmds.push({ type: 'layer.add', layer: { name: thread ? `${this.word('Stickerei')}${inks.length > 1 ? ` ${thread}` : ''}` : inks.length > 1 ? `${this.word('Druck')} ${this.word(colorName(c))}` : this.word('Druck'), color: c, action: 'print' } }); }
    const hidden = cmds.length;
    if (plain.length + prints.length < res.items.length) cmds.push({ type: 'layer.add', layer: { name: this.word('Ohne Schnitt'), color: '#9aa3ad', action: 'print', visible: false } });
    const layerOf = (i: ImportedItem) => (i.action === 'off' ? String(hidden) : i.action === 'print' ? String(first + ink.get(i.color)!) : own ? String(split ? colors.indexOf(i.color) : 0) : undefined);
    objects = res.items.map((i) => ({ ...(i.words
      ? { type: 'text' as const, matrix: mul(mul(m, i.words.matrix), [1 / k, 0, 0, 1 / k, 0, 0]), text: { ...i.words.params, size: i.words.params.size * k, letterSpacing: i.words.params.letterSpacing * k } }
      : { type: 'path' as const, matrix: m, contours: i.contours, ...(ext === 'dst' && !i.action ? { seam: { contours: i.contours, by: 0 } } : {}) }), name: i.name || title, groupId: i.action === 'off' ? undefined : groupId, layerId: layerOf(i) }));
    if (!cmds.length) return { created: this.dispatch({ type: 'add', objects }).created, warnings };
    const created = this.addOnNewLayers(cmds, objects, o.alone);
    // The window selects what it gets; hidden lines would move along unseen, for example onto a layer that is cut.
    return { created: created.filter((_, i) => res.items[i].action !== 'off'), warnings };
  }
  /** A picture to print with a cut line around it, on a sheet with registration marks. */
  private importSticker(name: string, img: Raster, href: string, width: number, o: ImportOptions) {
    const ctx = { layoutText: this.fonts.layout }, h = (width * img.height) / img.width, border = o.border!;
    if (!(border >= 0 && border <= 50)) throw problem('import.border');
    let doc = this.doc;
    const step = (c: Command) => { const r = applyCommand(doc, c, ctx); doc = r.doc; return r.created; };
    if (!doc.job.regmarks) step({ type: 'job', patch: { regmarks: true, scrap: null, separate: false, colorMarks: false, ...(doc.job.mat === 'none' ? { mat: this.plotter.mats[0] } : {}), ...(doc.job.media.w > 297 || doc.job.media.h > 297 ? { media: { w: 210, h: 297 } } : {}) } });
    const print = doc.layers.find((l) => l.action === 'print' && !l.locked)?.id ?? step({ type: 'layer.add', layer: { name: this.word('Druck'), color: '#5b6470', action: 'print' } })[0];
    const cut = doc.layers.find((l) => l.action === 'cut' && l.visible && !l.locked)?.id ?? step({ type: 'layer.add', layer: { name: this.word('Kontur'), action: 'cut' } })[0];
    const found = trace(img, { ...o.trace, mode: 'outline', width }).flatMap((t) => t.contours);
    // A picture without a clear background gets a straight cut along its edge.
    const shape = found.length ? found : [{ closed: true, nodes: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: h }, { x: 0, y: h }] }];
    const contours = border > 0 ? offsetContours(shape, border, 'round', true) : shape, { media } = doc.job, groupId = newId('g'), matrix = translate((media.w - width) / 2, (media.h - h) / 2);
    const created = step({ type: 'add', objects: [{ type: 'image', name, layerId: print, groupId, matrix, image: { href, w: width, h } }, { type: 'path', name: `${name} Kontur`, layerId: cut, groupId, matrix, contours }] });
    this.commit(doc);
    return { created, warnings: [] };
  }
  /** Objects reference the new layers by position because their ids do not exist yet. */
  private addOnNewLayers(cmds: Command[], objects: NewObject[], alone = false): string[] {
    const ctx = { layoutText: this.fonts.layout }, ids: string[] = [];
    let doc = this.doc;
    for (const c of cmds) { const r = applyCommand(doc, c, ctx); doc = r.doc; ids.push(...r.created); }
    const r = applyCommand(doc, { type: 'add', objects: objects.map((o) => ({ ...o, layerId: ids[Number(o.layerId)] })) }, ctx), used = new Set(r.doc.objects.map((o) => o.layerId));
    this.commit(alone ? { ...r.doc, layers: r.doc.layers.filter((l) => used.has(l.id)) } : r.doc);
    return r.created;
  }

  /** In a colour by colour job every run needs to say which colour it is. */
  private runDoc(layer?: string, ids?: string[]) {
    if (ids && (!Array.isArray(ids) || !ids.length || !ids.every((i) => this.doc.objects.some((o) => o.id === i)))) throw problem('edit.noObject');
    const runs = runLayers(forRun(this.doc, null, ids));
    if (layer && !runs.some((l) => l.id === layer)) throw problem('cut.layerEmpty');
    if (!layer && this.doc.job.separate && runs.length > 1) throw problem('cut.oneLayer', { layers: runs.map((l) => `${l.id} = ${l.name}`).join(', ') });
  }
  check(layer?: string, ids?: string[]) { return preflight(forRun(this.doc, layer, ids), this.config.custom, this.machine.state.tool, this.config.offset, this.config.printer, this.plotter, this.machine.state.tools, this.config.matUnit); }
  plan(layer?: string, ids?: string[]) { return buildPlan(forRun(this.doc, layer, ids), this.config.custom, this.config.printer); }
  /** The sensor sits on the same carriage as the blade, so the position correction holds for it as well. */
  private get search() { const { offset: o, search: s } = this.config; return { x: o.x + s.x, y: o.y + s.y }; }
  gpgl() { return planToGpgl(shiftPlan(this.plan(), this.config.offset), this.search, this.plotter); }

  /** Starts in the background; progress arrives through the machine state. */
  cut(kind: CutRequest['kind'] = 'cut', at?: Pt, layer?: string, ids?: string[], /** The person has been asked about a blade in place of the pen */ sure = false) {
    if (kind === 'cut') {
      this.runDoc(layer, ids);
      const stop = this.check(layer, ids).find((i) => i.level === 'error');
      if (stop) throw new Problem(stop.text);
      const plan = this.plan(layer, ids), { kind: link, tools } = this.machine.state, wrong = sure || link === 'simulator' ? null : wrongTool(plan.steps, this.plotter, tools);
      if (wrong) throw wrong === 'pen' ? problem('cut.bladeInPenHolder') : problem('cut.penInBladeHolder');
      this.launch(plan, kind, layer, ids);
      return;
    }
    const misfit = problem('cut.testNoRoom');
    const r = region(this.doc.job), spot = at ?? [r.x + (this.doc.job.scrap ? 3 : 5), r.y + (this.doc.job.scrap ? 3 : 5)] as Pt;
    if (spot.length !== 2 || !spot.every((v) => Number.isFinite(v) && v >= 0)) throw misfit;
    const t = buildTestPlan(this.doc, this.config.custom, kind, spot, this.plotter.maxSpeed);
    if (!within(t.plan.bounds!, r) || !within(shiftPlan(t.plan, this.config.offset).bounds!, { x: 0, y: 0, ...reach(this.doc.job.mat, this.plotter) })) throw misfit;
    this.testCells = t.cells;
    this.launch(t.plan, kind);
  }
  /**
   * Moves the raised tool over the mat, so that a person can point at things with it. Only the window asks for this,
   * where somebody holds the arrow and sees the machine; an assistant has no tool for it.
   */
  async locate(to: 'home' | 'end' | Pt) {
    const { mat } = this.doc.job;
    if (to === 'end') return this.machine.park();
    if (mat === 'none') throw problem('cut.needsMat');
    if (this.machine.state.status === 'unloaded') throw problem('cut.loadFirst');
    if (to === 'home') return this.machine.home(mat);
    if (!Array.isArray(to) || to.length !== 2 || !to.every(Number.isFinite)) throw problem('cut.spot');
    const r = reach(mat, this.plotter), { x, y } = this.config.offset, c = (v: number, hi: number) => Math.max(0, Math.min(hi, v));
    return this.machine.moveTo([c(to[0] + x, r.w), c(to[1] + y, r.h)]);
  }
  private launch(plan: ReturnType<Engine['plan']>, kind: CutRequest['kind'], layer: string | null = null, ids: string[] | null = null) {
    const { state } = this.machine;
    if (this.machine.busy) throw problem('cut.running');
    if (state.kind === null) throw problem('cutter.none');
    if (state.status === 'unloaded') throw problem('cut.loadFirst');
    const tab = this.cur;
    this.jobTab = tab.id; this.running = kind; this.runLayer = layer; this.runParts = ids;
    this.machine.run(shiftPlan(plan, this.config.offset), this.search).then(() => {
      if (layer && !ids && this.machine.job.phase === 'done' && !tab.cutLayers.includes(layer)) { tab.cutLayers = [...tab.cutLayers, layer]; this.emit('machine'); }
    }).catch((e: Error) => console.error('cut:', e.message));
  }

  /** An AI client never moves the blade without a person saying yes, unless that person changed the setting. */
  async requestCut(kind: CutRequest['kind'], by: string, at?: Pt, layer?: string, ids?: string[], timeoutMs = 120000): Promise<'started' | 'denied' | 'timeout'> {
    if (this.config.aiCut === 'never') throw problem('ai.off');
    if (kind === 'cut') { this.runDoc(layer, ids); const stop = this.check(layer, ids).find((i) => i.level === 'error'); if (stop) throw new Problem(stop.text); }
    if (this.config.aiCut === 'ask') {
      if (!this.viewers) throw problem('ai.noWindow');
      if (this.request) throw problem('ai.pending');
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
      if (revision !== this.revision) throw problem('ai.changed');
    }
    // The window that asked has pointed out a wrong tool, too.
    this.cut(kind, at, layer, ids, this.config.aiCut === 'ask');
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
    && x.objects.every((o) => Array.isArray(o.matrix) && o.matrix.length === 6 && o.matrix.every(Number.isFinite) && Array.isArray(o.contours) && (o.seam === undefined || Array.isArray(o.seam?.contours) && Number.isFinite(o.seam.by))
      // Pictures must travel inside the file; links could make the app fetch or read something else.
      && (o.type !== 'image' || /^data:image\/(png|jpeg);base64,/.test(o.image?.href)));
}

const UNTITLED = { de: 'Unbenannt', en: 'Untitled' };
const WORDS: Record<string, string> = { ...Object.fromEntries(FILMS.map((f) => [f.de, f.en])), Motiv: 'Design', Stickerei: 'Embroidery', Lochtest: 'Hole test', Strass: 'Rhinestones', 'Strass zum Bearbeiten': 'Rhinestones to edit', Glitzer: 'Glitter', Druck: 'Print', Kontur: 'Outline', Schrift: 'Lettering', 'Weiße Schrift': 'White lettering', Rand: 'Border', Schwarz: 'Black', Weiß: 'White', Grau: 'Grey', Braun: 'Brown', Rot: 'Red', Gelb: 'Yellow', Grün: 'Green', Türkis: 'Turquoise', Blau: 'Blue', Violett: 'Purple', Falzen: 'Fold', 'Innenlinien': 'Inner lines', Puzzlerand: 'Puzzle edge', Kartenrand: 'Card edge', Vorderseite: 'Front', 'Rückseite': 'Back', Bild: 'Picture', Muster: 'Pattern', Stift: 'Pen', 'Ohne Schnitt': 'Not cut', Name: 'Name' };
/** Readable layer names for imported colours; people can rename them. */
function colorName(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo;
  if (d < 0.12) return hi < 0.25 ? 'Schwarz' : hi > 0.9 ? 'Weiß' : 'Grau';
  const h = 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4);
  if (h >= 15 && h < 45 && hi < 0.65) return 'Braun';
  if (h >= 15 && h < 65 && hi > 0.8 && d / hi < 0.4) return 'Beige';
  return ([[15, 'Rot'], [45, 'Orange'], [70, 'Gelb'], [165, 'Grün'], [195, 'Türkis'], [255, 'Blau'], [290, 'Violett'], [340, 'Pink'], [361, 'Rot']] as const).find(([m]) => h < m)![1];
}
