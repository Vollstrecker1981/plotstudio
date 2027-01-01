import { qrContours, wifiText } from '../core/qr';
import { BLEED, PATTERNS, type PatternId } from '../core/pattern';
import { advise } from '../core/advice';
import { VERSION } from '../version';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { homedir } from 'node:os';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { DesignObject, Layer, ShapeParams } from '../core/types';
import { applyCommand, movable, objectBox, selectionBox, type Command } from '../core/commands';
import { contoursToPath, rotateAbout, scaleAbout, translate, mul, parsePath, boxOfContours, IDENTITY } from '../core/geometry';
import { allMaterials, findMaterial } from '../core/materials';
import { DEFAULT_FILL, FILL_KINDS } from '../core/hatch';
import { addStones, cleanStones, countStones, DEFAULT_STONES, far, findStone, holeFor, isStone, MAX_STONES, MIN_GAP, ownStones, STONE_LAYOUTS, STONES, stonesOf, THIN_GAP, withSpare } from '../core/stones';
import { hasBack, layerSettings } from '../core/plan';
import { BOXES, findBox, PAPERS, type BoxKind } from '../core/boxes';
import { BANNER_FONTS, BANNER_HEIGHT, PENNANTS, type PennantShape } from '../core/banner';
import { MAX_BORDER, MAX_STICKER, MAX_STICKER_SHEETS, MIN_STICKER, STICKER_PEEL, STICKER_SINGLE, type StickerPiece } from '../core/stickers';
import { MAX_CARD, MAX_CARD_SHEETS, MIN_CARD } from '../core/cards';
import { MAX_PIECES, MIN_PIECE } from '../core/puzzle';
import { motifOutline } from '../core/motifs';
import { MAT_KINDS, matSize } from '../core/machines';
import { isText, partsOf } from '../core/letters';
import { nearestFilm } from '../core/films';
import { pick as pickText } from '../core/i18n';
import { problem } from '../core/i18n/message';
import { nameTexts, TEMPLATES, TOPICS, type Template } from '../core/labels';
import type { ShirtPlace } from '../core/types';
import { searchMotifs } from '../core/motifs';
import { both, type Text } from '../core/i18n/message';
import { PLACES, SHIRTS } from '../core/shirt';
import { findTee, TEE_FIELDS, TEE_FONTS, TEES, teeSpec } from '../core/tees';
import { exportSvg } from '../core/svg-export';
import type { Engine } from './engine';
import { printPdf } from './print-pdf';
import { backPng, previewPng } from './render';

const INSTRUCTIONS = `PlotStudio is a cutting studio for Silhouette plotters. You share one live document with the person at the screen: they see each of your changes immediately and can undo it.
Units are millimetres. The origin is the top left corner of the material, y points down. x/y arguments always mean the top left corner of an object's bounding box.
Typical flow: get_document -> set_job (material, sheet size) -> add_text / add_shape / import_file -> arrange -> render_preview (look at it!) -> check_job -> test_cut -> start_cut.
Layers decide what happens: "cut", "perforate", "pen" (draw) or "print" (never cut). Use one layer per vinyl colour.
Writing with a pen: add_text with one of the pen fonts from list_fonts on a layer with action "pen". Those letters are single strokes; other fonts are drawn as outlines, which edit_objects penFill can colour in. Pen and cut layers go in one job: drawing comes first, then the machine waits for the person to swap pen and blade.
For a T-shirt start with create_tshirt. Heat transfer film (htv-*) must be mirrored: use set_job mirror=true, never mirror the design itself.
Several projects can be open as tabs. All tools work on the one the person is looking at; use the projects tool to list, open or start one.
start_cut and test_cut move a real blade. The person confirms them in the app; never retry after a refusal.`;

/** What went wrong as one text with German and English, without the parts for the window */
const plain = <T extends { problem?: Text; error?: Text }>(o: T) => ({ ...o, ...(o.problem && { problem: both(o.problem) }), ...(o.error && { error: both(o.error) }) });
const round = (n: number) => Math.round(n * 100) / 100;
const ids = z.array(z.string()).min(1).describe('Object ids; members of a group may be addressed by the group id');
const settings = z.object({ force: z.number().min(1).max(33), speed: z.number().min(1).max(30), passes: z.number().int().min(1).max(10), depth: z.number().int().min(0).max(10).nullable(), bladeOffset: z.number().min(0).max(2), overcut: z.number().min(0).max(5) }).partial();

const hex = z.string().regex(/^#[0-9a-f]{6}$/i), stoneSize = z.string().refine(isStone, 'Unknown stone size'), PLACE_IDS = Object.keys(PLACES) as [ShirtPlace, ...ShirtPlace[]];
const textPath = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('wave'), height: z.number().min(-500).max(500), length: z.number().min(5).max(5000) }),
  z.object({ kind: z.literal('circle'), d: z.number().min(5).max(5000), bottom: z.boolean().optional() }),
  z.object({ kind: z.literal('own'), d: z.string().min(3).max(200_000).describe('SVG path data in mm, relative to the text'), flip: z.boolean().optional(), shift: z.number().optional(), gap: z.number().optional() }),
]).optional().describe('Line the letters stand on instead of a straight one: wave, circle (bottom = upright along the lower half) or own path. Replaces bend');

export function createMcpServer(engine: Engine): McpServer {
  const server = new McpServer({ name: 'plotstudio', version: VERSION }, { instructions: INSTRUCTIONS });
  const text = (v: unknown): CallToolResult => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v) }] });
  const describe = (o: DesignObject) => {
    const b = objectBox(o);
    return {
      id: o.id, type: o.type, name: o.name || undefined, layer: o.layerId, group: o.groupId, penFill: o.fill, stones: o.stones && { ...o.stones, own: undefined, skip: undefined, byHand: !!o.stones.own || undefined, count: stonesOf(o).length, sizes: o.stones.own && stonesOf(o).reduce<Record<string, number>>((n, q) => ({ ...n, [q.size]: (n[q.size] ?? 0) + 1 }), {}) },
      box: b && { x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h) },
      ...(o.type === 'text' ? { text: o.text } : o.type === 'shape' ? { shape: o.shape } : {}),
    };
  };
  const show = (list: string[]) => { const s = new Set(list); return engine.doc.objects.filter((o) => s.has(o.id)).slice(0, 60).map(describe); };
  const expand = (list: string[]) => {
    const s = new Set(list), out = engine.doc.objects.filter((o) => s.has(o.id) || (o.groupId && s.has(o.groupId))).map((o) => o.id);
    if (!out.length) throw new Error('No such object. Call get_document for current ids.');
    return out;
  };
  /** Moving part of a group would tear it apart, so arranging always takes whole groups, as the window does. */
  const expandGroups = (list: string[]) => {
    const l = expand(list), s = new Set(l), g = new Set(engine.doc.objects.filter((o) => s.has(o.id) && o.groupId).map((o) => o.groupId));
    return engine.doc.objects.filter((o) => s.has(o.id) || (o.groupId && g.has(o.groupId))).map((o) => o.id);
  };
  const run = (c: Command | Command[]) => {
    const r = engine.dispatch(c);
    return text({ ok: true, created: r.created.length ? show(r.created) : undefined, createdCount: r.created.length || undefined, notes: r.notes.length ? r.notes.map(both) : undefined });
  };
  /** Project this assistant last looked at. Without it, a change of tab would send its work into the wrong project. */
  let seen: string | null = null;
  const FREE = new Set(['machine_status', 'control_job', 'list_materials', 'list_fonts', 'projects']), OPENS = new Set(['projects', 'project_file']);
  // Whatever creates projects of its own depends on no open one, and the assistant is in the new project afterwards.
  const creates = (name: string) => name.startsWith('create_');
  type Schema = z.ZodRawShape;
  const tool = <S extends Schema>(name: string, description: string, input: S, fn: (a: z.infer<z.ZodObject<S>>) => CallToolResult | Promise<CallToolResult>, hints: { readOnlyHint?: boolean; destructiveHint?: boolean } = {}) => {
    const cb = async (a: unknown): Promise<CallToolResult> => {
      try {
        if (name === 'get_document') seen = engine.tab;
        else if (!FREE.has(name) && !creates(name) && seen && seen !== engine.tab) throw new Error(`The person switched to another project, "${engine.doc.name}". Nothing was changed. Call get_document to continue there, or projects to go back.`);
        const r = await fn(a as z.infer<z.ZodObject<S>>);
        seen = OPENS.has(name) || creates(name) || (!seen && !FREE.has(name)) ? engine.tab : seen;
        return r;
      } catch (e) { return { isError: true, content: [{ type: 'text', text: (e as Error).message }] }; }
    };
    server.registerTool(name, { description, inputSchema: input as Schema, annotations: { openWorldHint: false, destructiveHint: false, ...hints } }, cb as never);
  };
  const RO = { readOnlyHint: true };

  /** What the document would look like, without changing it. */
  const preview = (cmds: Command[]) => cmds.reduce((r, c) => { const n = applyCommand(r.doc, c, { layoutText: engine.fonts.layout }); return { doc: n.doc, created: [...r.created, ...n.created] }; }, { doc: engine.doc, created: [] as string[] });
  /** Adds objects with their bounding box at x/y, or centred on the sheet, as one undo step. */
  const add = (objects: Extract<Command, { type: 'add' }>['objects'], x?: number, y?: number) => {
    const probe = preview([{ type: 'add', objects }]), b = selectionBox(probe.doc, probe.created), { media } = engine.doc.job;
    const m = b ? translate((x ?? (media.w - b.w) / 2) - b.x, (y ?? (media.h - b.h) / 2) - b.y) : translate(0, 0);
    const { created } = engine.dispatch({ type: 'add', objects: objects.map((o) => ({ ...o, matrix: mul(m, o.matrix ?? IDENTITY) })) });
    return text({ ok: true, created: show(created) });
  };

  tool('get_document', 'Read the current design: layers, objects with bounding boxes, material and job setup, machine status. Call this first.', {}, () => {
    const { doc, machine, config } = engine;
    return text({
      name: doc.name, job: doc.job, mat: matSize(doc.job.mat, engine.plotter), cutter: { name: engine.plotter.name, widthMm: engine.plotter.width, mats: [...engine.plotter.mats, 'none'], maxSpeed: engine.plotter.maxSpeed, testedWithPlotStudio: !!engine.plotter.tested },
      layers: doc.layers.map((l) => ({ ...l, effectiveSettings: l.action === 'print' ? undefined : layerSettings(doc, l, config.custom) })),
      stonesToBuy: doc.objects.some((o) => o.stones) ? countStones(doc).map((c) => ({ size: findStone(c.size).name, mm: findStone(c.size).d, color: c.color ?? doc.layers.find((l) => l.id === c.layerId)!.color, layer: c.layerId, count: c.count, withSpare: withSpare(c.count) })) : undefined,
      objectCount: doc.objects.length, objects: doc.objects.slice(0, 200).map(describe),
      machine: { ...plain(machine.state), job: machine.job.phase },
    });
  }, RO);

  tool('render_preview', 'Look at the design as a picture: mat, rulers in mm, colours, object ids. Use it after changes to verify placement. toolpath=true shows the real blade path with start points, back=true the other side of a sheet printed on both sides, upright as it comes out of the printer. Members of a group share one label with the id of the group.', { back: z.boolean().optional(), labels: z.boolean().optional(), toolpath: z.boolean().optional(), width: z.number().int().min(300).max(2400).optional() },
    (a) => { if (a.back && !hasBack(engine.doc)) throw new Error('This design has no back'); return { content: [{ type: 'image', mimeType: 'image/png', data: (a.back ? backPng(engine.doc, a.width) : previewPng(engine.doc, engine.config.custom, engine.config.printer, a)).toString('base64') }] }; }, RO);

  tool('list_materials', 'All materials with their cut settings and hints.', {}, () => text(allMaterials(engine.config.custom).map((m) => ({ id: m.id, name: m.name.en, group: m.group, mirrored: m.mirrored, needsMat: m.needsMat, ...m.settings }))), RO);

  tool('list_fonts', 'Installed fonts. Bundled ones work on every computer. Pen fonts are single strokes for writing with a pen; use them on layers with action "pen".', { query: z.string().optional() }, async ({ query }) => {
    await engine.fonts.ready;
    const l = engine.fonts.list().filter((f) => !query || f.name.toLowerCase().includes(query.toLowerCase()));
    return text({ total: l.length, bundled: l.filter((f) => f.bundled && !f.pen).map((f) => f.name), pen: l.filter((f) => f.pen).map((f) => f.name), installed: l.filter((f) => !f.bundled).slice(0, 150).map((f) => f.name) });
  }, RO);

  tool('set_job', 'Choose material, sheet size, mat, mirroring, weeding help and registration marks.', {
    material: z.string().optional().describe('Material id from list_materials'),
    sheet: z.object({ w: z.number(), h: z.number() }).optional().describe('Size of the loaded material in mm. It may stick out of the mat by 16 mm on the right and 50 mm at the end; nothing can be cut there'),
    mat: z.enum(MAT_KINDS).optional().describe('Inches. get_document lists the mats that fit the cutter'), mirror: z.boolean().optional(),
    weedBox: z.boolean().optional(), weedMargin: z.number().min(0).optional(), weedLines: z.number().min(0).optional().describe('Spacing of helper cuts, 0 = off'),
    regmarks: z.boolean().optional().describe('Print and cut with registration marks'),
    separate: z.boolean().optional().describe('Colour by colour: every layer is cut on its own from its own vinyl, see start_cut'),
    knockout: z.number().min(0).max(10).optional().describe('With separate: cut holes into lower films where upper ones cover them, leaving this much overlap in mm (1 is good); 0 = off. The design itself stays whole'),
    shirt: z.object({ size: z.enum(SHIRTS.map((s) => s.id) as [string, ...string[]]), place: z.enum(PLACE_IDS), color: hex, top: z.number().min(0).max(600).optional().describe('Distance from the collar in mm') }).optional().describe('What the design is pressed onto, for the preview'),
    colorMarks: z.boolean().optional().describe('Alignment crosses at the same place on every cut layer, for layering vinyl colours'),
    scrap: z.object({ x: z.number().min(0), y: z.number().min(0), w: z.number().min(10), h: z.number().min(10) }).nullable().optional().describe('Leftover piece of material on the mat in mm from the top left corner of the mat; null = whole sheet. check_job then reports "place" if the cut misses it, and its repair moves the design onto it'), overrides: settings.nullable().optional().describe('Settings that replace those of the material; null clears them'),
    remember: z.boolean().optional().describe('Keep the current settings for this material from now on, in all projects. Only after the person said the cut was good'),
  }, ({ material, sheet, overrides, remember, ...rest }) => {
    if (material && !allMaterials(engine.config.custom).some((m) => m.id === material)) throw new Error('Unknown material, see list_materials');
    const patch = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    engine.dispatch({ type: 'job', patch: { ...patch, ...(material ? { materialId: material, overrides: undefined } : {}), ...(sheet ? { media: sheet } : {}), ...(overrides !== undefined ? { overrides: overrides ?? undefined } : {}) } });
    if (remember) engine.rememberSettings();
    return text({ ok: true, job: engine.doc.job });
  });

  tool('add_text', 'Add editable text. Letters are welded by default so script fonts cut in one piece. bend curves the line (degrees, positive = arch).', {
    text: z.string().min(1).max(2000), font: z.string().optional().describe('Default Pacifico. For writing with a pen use a pen font from list_fonts'), size: z.number().positive().max(1000).optional().describe('Font size (em) in mm, default 25'),
    letterSpacing: z.number().optional(), align: z.enum(['left', 'center', 'right']).optional(), bend: z.number().min(-350).max(350).optional(), path: textPath, weld: z.boolean().optional(), bridge: z.number().min(0).max(20).optional().describe('Width in mm of stencil bridges, so that the inside of a, e or o does not fall out when the letters are cut out of a sheet; 0 = none'),
    x: z.number().optional(), y: z.number().optional(), layer: z.string().optional(),
  }, async ({ x, y, layer, font, ...t }) => {
    await engine.fonts.ready;
    const f = font ? engine.fonts.find(font) : undefined;
    if (font && !f) throw new Error(`Font "${font}" is not installed. See list_fonts.`);
    return add([{ type: 'text', layerId: layer, text: { ...defined(t), ...(f ? { font: f.name } : {}) } as never }], x, y);
  });

  tool('add_shape', 'Add a basic shape. polygon/star sizes are outer radii, inner is the ratio of the inner star radius.', {
    shape: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('rect'), w: z.number().positive(), h: z.number().positive(), radius: z.number().min(0).default(0) }),
      z.object({ kind: z.literal('ellipse'), w: z.number().positive(), h: z.number().positive() }),
      z.object({ kind: z.literal('polygon'), sides: z.number().int().min(3).max(100), r: z.number().positive() }),
      z.object({ kind: z.literal('star'), points: z.number().int().min(3).max(100), r: z.number().positive(), inner: z.number().min(0.05).max(0.99).default(0.5) }),
      z.object({ kind: z.literal('heart'), w: z.number().positive(), h: z.number().positive() }),
      z.object({ kind: z.literal('line'), length: z.number().positive() }),
    ]), x: z.number().optional(), y: z.number().optional(), layer: z.string().optional(), name: z.string().optional(),
  }, ({ shape, x, y, layer, name }) => add([{ type: 'shape', shape: shape as ShapeParams, layerId: layer, name }], x, y));

  tool('add_qr', 'Add a QR code for a text, a link or a Wi-Fi network. Cut it from dark material on a light surface and keep a margin of four modules clear. Modules below 1.5 mm are hard to weed.', {
    text: z.string().min(1).max(1500).optional(), wifi: z.object({ ssid: z.string().min(1).max(32), password: z.string().max(63).default('') }).optional(), size: z.number().min(10).max(600).default(60).describe('Width in mm'),
    x: z.number().optional(), y: z.number().optional(), layer: z.string().optional(),
  }, ({ text: content, wifi, size, x, y, layer }) => {
    if (!content === !wifi) throw new Error('Pass either text or wifi');
    return add([{ type: 'path', layerId: layer, name: 'QR-Code', contours: qrContours(wifi ? wifiText(wifi) : content!, size).contours }], x, y);
  });

  tool('add_path', 'Draw your own artwork from SVG path data. Holes are subpaths (even-odd rule). width scales the result to that many mm.', {
    d: z.string().min(2).max(500000), width: z.number().positive().optional(), x: z.number().optional(), y: z.number().optional(), layer: z.string().optional(), name: z.string().optional(),
  }, ({ d, width, x, y, layer, name }) => {
    const contours = parsePath(d), b = boxOfContours(contours);
    if (!b) throw new Error('The path is empty');
    const k = width ? width / b.w : 1;
    if (!Number.isFinite(k)) throw new Error('Cannot scale a path without width');
    return add([{ type: 'path', contours, matrix: [k, 0, 0, k, 0, 0], layerId: layer, name }], x, y);
  });

  tool('import_file', 'Import SVG, PDF, DXF, DST embroidery (the first seam of an appliqué becomes the cut line in true size, the visible embroidery a guide on a print layer), Silhouette Studio (.studio3, unprotected), PNG or JPG, either from a path on this computer or from inline SVG source. A PDF with several pages answers with a list of its pages; call again with page. Pixel images, also scanned PDF pages, are traced: silhouette (shape with holes), outline (outer edge only) or colors (one layer per colour). Warnings: uncut = the file has shapes that are not cut, filled ones are on print layers and bare lines on a hidden layer, neither is cut; hidden lines are not listed in created. pattern = patterns such as sketch, emboss or engrave are missing and those shapes would be cut along their outline, so tell the user. inks = more than 200 colours to print, the rest got the colour of the last one.', {
    path: z.string().optional(), svg: z.string().optional(), page: z.number().int().min(1).optional().describe('Page of a PDF'), traceMode: z.enum(['silhouette', 'outline', 'colors']).optional(), colors: z.number().int().min(2).max(8).optional(), threshold: z.number().min(0).max(255).optional(), invert: z.boolean().optional(), width: z.number().positive().optional().describe('Target width in mm for pixel images'), asPrintImage: z.boolean().optional().describe('Place the picture for print and cut instead of tracing it'), border: z.number().min(0).max(50).optional().describe('Sticker: with asPrintImage, adds a cut line around the picture at this distance in mm and turns on registration marks'),
  }, async ({ path, svg, page, traceMode, colors, threshold, invert, width, asPrintImage, border }) => {
    let name = 'import.svg', data: Buffer;
    if (svg) data = Buffer.from(svg);
    else {
      if (!path) throw new Error('Give either path or svg');
      name = userPath(path);
      if (!/\.(svg|pdf|dxf|dst|studio3?|png|jpe?g)$/i.test(name)) throw new Error('Only .svg, .pdf, .dxf, .dst, .studio3, .studio, .png and .jpg can be imported');
      if (statSync(name).size > 60e6) throw new Error('File is larger than 60 MB');
      data = readFileSync(name);
    }
    const r = await engine.importFile(name, data, { page, width, asImage: asPrintImage || border !== undefined, border, trace: { mode: traceMode ?? 'silhouette', ...defined({ colors, threshold, invert }) } });
    if (r.pages) return text({ ok: false, reason: 'Nothing imported yet: the PDF has several pages. Call import_file again with page.', pages: r.pages.map((p) => ({ page: p.page, content: { lines: 'vector lines', picture: 'only a picture, will be traced', empty: 'nothing to cut', unknown: 'not checked' }[p.kind], ...(p.width ? { width: round(p.width), height: round(p.height!) } : {}) })) });
    return text({ ok: true, warnings: r.warnings, count: r.created.length, created: show(r.created) });
  });

  tool('edit_objects', 'Move, resize, rotate, rename objects, put them on another layer or colour them in with the pen. Position and size refer to the common bounding box of all given objects. Giving only width or height keeps the proportions.', {
    ids, x: z.number().optional(), y: z.number().optional(), dx: z.number().optional(), dy: z.number().optional(), width: z.number().positive().optional(), height: z.number().positive().optional(), rotate: z.number().optional().describe('Degrees clockwise around the centre'), flip: z.enum(['horizontal', 'vertical']).optional(), layer: z.string().optional(), name: z.string().optional(),
    penFill: z.object({
      kind: z.enum(FILL_KINDS).optional().describe('lines = parallel, cross = crossed lines, rings = outlines inside each other'), gap: z.number().min(0.2).max(50).optional().describe(`Distance of the lines in mm, about the width of the pen, default ${DEFAULT_FILL.gap}`),
      angle: z.number().min(-360).max(360).optional().describe(`Degrees, default ${DEFAULT_FILL.angle}`), outline: z.boolean().optional().describe('Also draw the edge, default true'),
    }).nullable().optional().describe('Fill closed shapes with pen lines. Stays editable and only works on layers with action "pen"; null removes it'),
    stones: z.object({
      size: stoneSize.optional().describe(`Stone size: ${STONES.map((s) => `${s.id} = ${s.d} mm`).join(', ')}, or d and the diameter in mm for any other, e.g. d3.2 (1 to 12). Default ${DEFAULT_STONES.size}`),
      color: hex.nullable().optional().describe('Colour of all stones of the object that have none of their own. null = the colour of the layer. Does not matter for the cut'),
      layout: z.enum(STONE_LAYOUTS).optional().describe('rings = filled along the outline (default), rows = filled in straight rows, center = one row in the middle of each stroke, good for lettering, edge = one row on the outline. Open lines always carry one row'),
      gap: z.number().min(MIN_GAP).max(50).optional().describe(`Film between two holes in mm, default ${DEFAULT_STONES.gap}. Under ${THIN_GAP} it may tear`), hole: z.number().min(1).max(15).optional().describe('Diameter of the holes in mm. Leave it out to use the size the person has found by trying'),
      set: z.array(z.object({ x: z.number(), y: z.number(), size: stoneSize.optional(), color: hex.optional() })).max(MAX_STONES).optional().describe('Set single stones by hand, in mm on the sheet, also in another size than the rest. Stones in their way go. Needs one object that has stones already'),
      remove: z.array(z.object({ x: z.number(), y: z.number() })).max(MAX_STONES).optional().describe('Take away the stone nearest to each point'),
      paint: z.array(z.object({ x: z.number(), y: z.number(), color: hex.nullable() })).max(MAX_STONES).optional().describe('Give the stone nearest to each point another colour, null = like the rest'),
      circles: z.boolean().optional().describe('Turn the stones into plain circles for good. The editable original is kept on a hidden layer'),
      relay: z.boolean().optional().describe('Lay all stones out automatically again, dropping what was set by hand'),
    }).nullable().optional().describe('Rhinestones: set shapes, lines or text with stones. What gets cut are the holes of a template from rhinestone-film, not mirrored. The object stays editable and the stones are laid anew after every change. Stones set by hand stay when the object moves, turns or is resized, but another outline, text, size, layout or gap lays them anew; the answer tells their number. null removes them'),
  }, (a) => {
    const l = expand(a.ids), b = selectionBox(engine.doc, l), cmds: Command[] = [];
    const go = a.layer ? movable(engine.doc, l, a.layer) : l, moved = new Set(go), stay = l.filter((id) => !moved.has(id));
    if (a.layer) cmds.push({ type: 'update', ids: go, patch: { layerId: a.layer } });
    if (a.name !== undefined) cmds.push({ type: 'update', ids: l, patch: { name: a.name } });
    if (a.penFill !== undefined) cmds.push({ type: 'fill', ids: l, fill: a.penFill && defined(a.penFill) });
    if (a.stones) {
      const { set, remove, paint, circles, relay, ...look } = a.stones, { size, hole } = look, known = new Map(engine.doc.objects.map((o) => [o.id, o.stones?.size]));
      // Each object keeps what is not mentioned, but a new size takes the hole that belongs to it.
      for (const id of l) { const to = size ?? known.get(id) ?? DEFAULT_STONES.size; cmds.push({ type: 'stones', ids: [id], stones: { ...defined(look), ...(relay ? { own: null } : {}), size: to, ...(hole || to === known.get(id) ? {} : { hole: cleanStones({ size: to }, engine.config.stoneHoles).hole }) } }); }
      if (set || remove || paint) {
        const o = engine.doc.objects.find((x) => x.id === l[0])!;
        if (l.length > 1 || !o.stones) throw new Error('Single stones can only be set, removed or painted on one object that already has stones.');
        const now = preview(cmds).doc.objects.find((x) => x.id === o.id)!, { gap, size: usual } = cleanStones(now.stones!);
        let list = stonesOf(now);
        const nearest = (q: { x: number; y: number }) => { let best = -1, d = Infinity; list.forEach((s, i) => { const f = far(s.p, [q.x, q.y]); if (f < d && f <= s.hole) { best = i; d = f; } }); return best; }, usually = now.stones!.color;
        for (const q of remove ?? []) { const at = nearest(q); if (at >= 0) list = list.filter((_, i) => i !== at); }
        for (const q of paint ?? []) { const at = nearest(q), color = q.color ?? usually; if (at >= 0) list = list.map((s, i) => (i === at ? { p: s.p, size: s.size, hole: s.hole, ...(color ? { color } : {}) } : s)); }
        list = addStones(list, (set ?? []).map((q) => ({ p: [q.x, q.y], size: q.size ?? usual, hole: holeFor(engine.doc, q.size ?? usual, engine.config.stoneHoles), ...(q.color ?? usually ? { color: q.color ?? usually } : {}) })), gap);
        cmds.push({ type: 'stones', ids: [o.id], stones: { own: ownStones(now, list) } });
      }
      if (circles) cmds.push({ type: 'stones.circles', ids: l });
    } else if (a.stones === null) cmds.push({ type: 'stones', ids: l, stones: null });
    if (b) {
      let m = translate(0, 0);
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      if (a.width || a.height) { const k = a.width ? a.width / b.w : a.height! / b.h; m = scaleAbout(k, a.height ? a.height / b.h : k, b.x, b.y); }
      if (a.flip) m = mul(scaleAbout(a.flip === 'horizontal' ? -1 : 1, a.flip === 'vertical' ? -1 : 1, cx, cy), m);
      if (a.rotate) m = mul(rotateAbout(a.rotate, cx, cy), m);
      cmds.push({ type: 'transform', ids: l, matrix: m });
    }
    if (a.x !== undefined || a.y !== undefined || a.dx || a.dy) {
      const n = selectionBox(preview(cmds).doc, l)!;
      cmds.push({ type: 'transform', ids: l, matrix: translate((a.x ?? n.x) - n.x + (a.dx ?? 0), (a.y ?? n.y) - n.y + (a.dy ?? 0)) });
    }
    if (cmds.length) engine.dispatch(cmds);
    return text({ ok: true, ...(stay.length ? { notMoved: stay, reason: 'Printed shapes stay on their layer when they are moved together with others, so that they are not cut. Give only them to move them anyway.' } : {}), objects: show(l) });
  });

  tool('create_stone_test', 'Opens a new project with holes of five sizes, 0.1 mm apart, to find out which one holds the stones best. The person cuts it from template film, tries the stones and tells the size; then pass it as stones.hole.', {
    size: z.enum(STONES.map((s) => s.id) as [string, ...string[]]).default(DEFAULT_STONES.size), hole: z.number().min(1).max(15).optional().describe('Middle of the five sizes, by default the one in use'),
  }, async (q) => { await engine.fonts.ready; return text({ ok: true, ...engine.stoneTest(q), created: engine.claimSheets(), id: engine.tab, open: engine.tabs }); });

  tool('edit_text', 'Change wording, font or layout of a text object.', { id: z.string(), text: z.string().optional(), font: z.string().optional(), size: z.number().positive().optional(), letterSpacing: z.number().optional(), lineHeight: z.number().positive().optional(), align: z.enum(['left', 'center', 'right']).optional(), bend: z.number().min(-350).max(350).optional(), path: textPath, weld: z.boolean().optional(), bridge: z.number().min(0).max(20).optional().describe('Width in mm of stencil bridges, so that the inside of a, e or o does not fall out when the letters are cut out of a sheet; 0 = none') },
    ({ id, ...patch }) => { engine.dispatch({ type: 'text', id, patch: defined(patch) }); return text({ ok: true, object: show([id])[0] }); });

  tool('edit_letters', 'Move, resize, turn or colour single letters of a text. The wording stays editable with edit_text. A letter in another colour is cut from its own film, so it goes to a layer of that colour; the text is then several objects that share text.link and change together.',
    { id: z.string().describe('Text'), at: z.array(z.number().int().min(0)).min(1).describe('Places in the text from 0; spaces and line breaks count'), dx: z.number().optional().describe('mm from its usual place, to the right'), dy: z.number().optional().describe('mm from its usual place, down'), scale: z.number().min(0.1).max(10).optional().describe('1 = as large as the rest'), angle: z.number().min(-360).max(360).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('Film colour'), reset: z.boolean().optional().describe('Back to the usual place, size and angle first') },
    ({ id, at, dx, dy, scale, angle, color, reset }) => {
      const o = engine.doc.objects.find((x) => x.id === id);
      if (!o || !isText(o)) throw problem('edit.notText');
      const patch = defined({ dx: dx === undefined ? undefined : dx / o.text.size, dy: dy === undefined ? undefined : dy / o.text.size, scale, angle }), set = Object.fromEntries(at.map((i) => [i, { ...(reset ? {} : o.text.letters?.[i]), ...patch }]));
      const { created } = engine.dispatch({ type: 'letters', id, set, at, ...(color ? { to: { color, name: pickText(engine.speaks, nearestFilm(color)) } } : {}) }), now = engine.doc.objects.filter(isText);
      const first = now.find((x) => x.id === id) ?? now.find((x) => created.includes(x.id)) ?? now.find((x) => x.text.link && x.text.link === o.text.link);
      return text({ ok: true, objects: first ? show(partsOf(engine.doc.objects, first).map((x) => x.id)) : [] });
    });

  tool('text_on_line', 'Set a text onto the outline of another object. An open line is used up, a closed shape stays. Fine-tune with edit_text path.', { id: z.string().describe('Text'), line: z.string().describe('Line or shape') }, ({ id, line }) => { engine.dispatch({ type: 'along', id, shape: line }); return text({ ok: true, object: show([id])[0] }); });

  tool('delete_objects', 'Delete objects (can be undone).', { ids }, ({ ids: l }) => run({ type: 'delete', ids: expand(l) }), { destructiveHint: true });

  tool('combine', 'Combine outlines. union welds, subtract cuts the later objects out of the first one in stacking order, intersect keeps the shared area, xor removes it. split separates one object into its pieces; group/ungroup keep objects together without changing them.', { ids, operation: z.enum(['union', 'subtract', 'intersect', 'xor', 'split', 'group', 'ungroup']) },
    ({ ids: l, operation }) => { const e = expand(l); return run(operation === 'split' || operation === 'group' || operation === 'ungroup' ? { type: operation, ids: e } : { type: 'boolean', op: operation, ids: e }); });

  tool('offset_outline', 'Create a contour around objects (positive distance: sticker border, shadow layer), inside them (negative) or exactly on their edge (0, for example to draw and cut the same line: put it on another layer).', { ids, distance: z.number(), outerOnly: z.boolean().optional().describe('Ignore holes'), sharp: z.boolean().optional(), layer: z.string().optional() },
    ({ ids: l, distance, outerOnly, sharp, layer }) => {
      const r = engine.dispatch({ type: 'offset', ids: expand(l), distance, outerOnly, sharp });
      if (layer) engine.dispatch({ type: 'update', ids: r.created, patch: { layerId: layer } });
      return text({ ok: true, created: show(r.created) });
    });

  tool('cut_allowance', 'Make the cut line of an imported embroidery (DST) smaller or larger than the seam it follows, in mm: negative is smaller, positive larger, 0 exactly on the seam. Always counts from the seam, not from the last value.', { ids, by: z.number().min(-20).max(20) }, ({ ids: l, by }) => run({ type: 'seam', ids: expand(l), by }));

  tool('arrange', 'align: line objects up with each other or with the sheet. distribute: equal gaps. grid: fill rows and columns with copies. nest: pack objects tightly to save material. Groups always move as a whole.', {
    ids, action: z.enum(['align', 'distribute', 'grid', 'nest', 'duplicate', 'front', 'back']),
    edge: z.enum(['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom', 'center', 'inside']).optional(), to: z.enum(['selection', 'media']).optional(), axis: z.enum(['x', 'y']).optional(),
    cols: z.number().int().min(1).optional(), rows: z.number().int().min(1).optional(), gap: z.number().min(0).optional(), rotate: z.boolean().optional(),
  }, (a) => {
    const l = expandGroups(a.ids), gap = a.gap ?? 3;
    switch (a.action) {
      case 'align': return run({ type: 'align', ids: l, edge: a.edge ?? 'center', to: a.to ?? 'media' });
      case 'distribute': return run({ type: 'distribute', ids: l, axis: a.axis ?? 'x' });
      case 'grid': return run({ type: 'grid', ids: l, cols: a.cols ?? 1, rows: a.rows ?? 1, gap });
      case 'nest': return run({ type: 'nest', ids: l, gap, rotate: a.rotate ?? true });
      case 'duplicate': return run({ type: 'duplicate', ids: l, dx: 5, dy: 5 });
      default: return run({ type: 'order', ids: l, to: a.action });
    }
  });

  tool('set_layer', 'Create a layer (no id) or change one. Settings override the material for this layer only.', { id: z.string().optional(), name: z.string().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), action: z.enum(['cut', 'perforate', 'pen', 'print']).optional(), visible: z.boolean().optional(), finish: z.enum(['plain', 'glitter']).optional().describe('Look of the film on the screen'), settings: settings.extend({ tool: z.union([z.literal(1), z.literal(2)]).optional().describe('Tool holder: 1 = left (usual), 2 = right. A pen in 2 and the blade in 1 need no swap in between; only for cutters with two holders') }).optional(), delete: z.boolean().optional() },
    ({ id, delete: del, ...p }) => {
      const patch = defined(p) as Partial<Layer>;
      if (id && del) engine.dispatch({ type: 'layer.delete', id });
      else if (id) engine.dispatch({ type: 'layer.update', id, patch });
      else engine.dispatch({ type: 'layer.add', layer: patch });
      return text({ ok: true, layers: engine.doc.layers });
    }, { destructiveHint: true });

  tool('split_design', 'Spread a design that is larger than the sheet (wall decals) over several sheets, each opened as a new project. Seams run through gaps between shapes where possible; where they cut a shape, neighbours overlap. Tiles are numbered row by row from the top left. A long sheet without a mat gives fewer seams.', { width: z.number().min(20).max(5000).optional().describe('Final width of the whole design in mm; default is its current size'), overlap: z.number().min(0).max(50).default(10), sheet: z.object({ mat: z.enum(MAT_KINDS), width: z.number().min(20), length: z.number().min(20).max(3000) }).optional().describe('Sheet for the parts, default is the one already set') }, ({ sheet, ...q }) => text({ ok: true, ...engine.splitDesign({ ...q, ...(sheet ? { sheet: { mat: sheet.mat, media: { w: sheet.width, h: sheet.length } } } : {}) }), open: engine.tabs }));
  tool('undo', 'Undo or redo the last change.', { redo: z.boolean().optional() }, ({ redo }) => text({ ok: redo ? engine.redo() : engine.undo() }));

  tool('check_job', 'Check the job before cutting: problems, warnings, one-click repairs, estimated time. fix applies all available repairs for the given issue ids.', { fix: z.array(z.string()).optional(), layer: z.string().optional().describe('Check only this layer, for colour by colour jobs') }, ({ fix, layer }) => {
    for (const id of fix ?? []) { const i = engine.check(layer).find((x) => x.id === id); if (i?.fix) engine.dispatch(i.fix.commands); }
    const { stats, steps } = engine.plan(layer);
    return text({
      issues: engine.check(layer).map((i) => ({ id: i.id, level: i.level, text: i.text.en, objects: i.objects, repair: i.fix?.open ? 'use split_design' : i.fix?.label.en })),
      steps: steps.map((s) => ({ layer: s.name, kind: s.kind, paths: s.paths.length, ...s.settings })),
      estimate: { seconds: Math.round(stats.seconds), cutLengthMm: Math.round(stats.cutLength) },
    });
  });

  const cut = async (kind: 'cut' | 'test' | 'matrix' | 'fine', at?: [number, number], layer?: string, ids?: string[]) => {
    const r = await engine.requestCut(kind, server.server.getClientVersion()?.name ?? 'KI', at, layer, ids);
    return text({ started: 'Confirmed by the person, cutting has started. Follow it with machine_status.', denied: 'The person declined. Do not ask again unless they want you to.', timeout: 'Nobody confirmed within two minutes. Ask the person to look at the PlotStudio window.' }[r]);
  };
  tool('test_cut', 'Cut a small test figure (square with triangle, 10 mm). mode compare cuts a grid of force and speed combinations (56 x 42 mm), fine cuts six single steps of force around the current value (42 x 28 mm). x/y is the top left corner on the material, by default near the top left corner of the material; choose a spot the design does not need. The person confirms in the app. Afterwards ask what the cut looks like and call test_advice.', {
    mode: z.enum(['single', 'compare', 'fine']).optional(), matrix: z.boolean().optional().describe('Old name for mode compare'), x: z.number().min(0).optional(), y: z.number().min(0).optional(),
  }, ({ mode, matrix, x, y }) => cut(mode === 'fine' ? 'fine' : mode === 'compare' || (matrix && !mode) ? 'matrix' : 'test', x === undefined && y === undefined ? undefined : [x ?? 5, y ?? 5]), { destructiveHint: true });
  tool('test_advice', 'Suggest the next settings from what the person saw after a test cut: none = no mark at all, partial = not cut through, clean = peels off and the backing is whole, deep = backing scored. Pass earlier results with the same speed, depth and passes in tried. Changes nothing; apply the suggestion with set_job.', {
    outcome: z.enum(['none', 'partial', 'clean', 'deep']), tried: z.array(z.object({ force: z.number(), outcome: z.enum(['none', 'partial', 'clean', 'deep']) })).optional(),
  }, ({ outcome, tried }) => {
    const { job } = engine.doc, cur = { ...findMaterial(job.materialId, engine.config.custom).settings, ...job.overrides }, a = advise(outcome, cur, tried, engine.machine.state.tool === 'ratchet');
    return text({ current: cur, advice: a.text.en, change: a.change });
  }, RO);
  tool('start_cut', 'Cut the design on the real machine. The person confirms in the app. Run check_job first. In a colour by colour job (set_job separate) pass the layer id: one run per colour, and the person changes the vinyl in between.', { layer: z.string().optional(), objects: z.array(z.string()).min(1).optional().describe('Cut only these objects, for example to repeat a part that went wrong') }, ({ layer, objects }) => cut('cut', undefined, layer, objects), { destructiveHint: true });
  tool('machine_status', 'Machine state, inserted tool and job progress.', {}, () => text({ machine: plain(engine.machine.state), job: plain(engine.machine.job), testCells: engine.testCells, finishedLayers: engine.cutLayers }), RO);
  tool('report', 'Plain text with facts for a bug report or a compatibility note: version, system, cutter, firmware, connection, settings, last problems. Contains no names. Show it to the person before posting it anywhere.', {}, () => text(engine.report()));
  tool('control_job', 'Pause or cancel the running job. Resuming is left to the person at the machine.', { action: z.enum(['pause', 'cancel']) }, async ({ action }) => { if (action === 'pause') engine.machine.pause(); else await engine.machine.cancel(); return text({ ok: true, job: plain(engine.machine.job) }); }, { destructiveHint: true });

  tool('projects', 'Projects are kept automatically. list shows all of them, open brings one to the front, new starts an empty one in a new tab with the same material. discard removes a project that a create_ tool has just made (see created in its answer), for example to make it again with other values; it cannot be undone and only works while nobody has changed the project. Other projects are deleted by the person on the start page.', { action: z.enum(['list', 'open', 'new', 'discard']), id: z.string().optional(), name: z.string().max(200).optional() }, ({ action, id, name }) => {
    if (action === 'open') { if (!id) throw new Error('id is missing, see list'); engine.openProject(id); }
    if (action === 'discard') { if (!id) throw new Error('id is missing'); engine.discard(id); }
    if (action === 'new') engine.newDoc(name);
    return text(action === 'list' ? { active: engine.tab, open: engine.tabs.map((x) => x.id), projects: engine.projects().slice(0, 100).map((p) => ({ ...p, updated: new Date(p.updated).toISOString() })) } : { ok: true, id: engine.tab, name: engine.doc.name });
  }, { destructiveHint: true });

  tool('create_labels', `Labels, tags and signs with the person's own texts (names, jam, herbs). Opens one new project per sheet. Printed motifs get registration marks, vinyl lettering is cut directly without them. Printed motifs are pure black and white, or in colour with colour=true (ask which printer the person has if unknown). Either name a motif per label, or pass project to use any project of the person as the template: one of its texts is replaced by each name. Motifs: ${(Object.keys(TOPICS) as Template['group'][]).map((g) => `${TOPICS[g].en}: ${TEMPLATES.filter((x) => x.group === g).map((x) => `${x.id} (${x.name.en})`).join(', ')}`).join('; ')}. Names stay editable with edit_text.`, {
    names: z.array(z.string().min(1).max(60)).min(1).max(300), motifs: z.array(z.string()).min(1).optional().describe('Given to the names in turn; with as many motifs as names each name gets its own'),
    size: z.number().min(15).max(280).default(50).describe('Longest side in mm, only for motifs'), colour: z.boolean().default(false).describe('Motifs in colour'), line2: z.string().max(60).optional().describe('Small second line on the motifs for jars and pots, for example the year'), counts: z.array(z.number().int().min(1).max(300)).optional().describe('Copies per name, in the order of names; default 1 each'), project: z.string().optional().describe('Project id from projects'), textId: z.string().optional().describe('Text to replace, default the largest one'), title: z.string().max(180).default('Labels'),
  }, async ({ names, motifs, size, project, textId, title, colour, line2, counts }) => {
    await engine.fonts.ready;
    if (!motifs === !project) throw new Error('Pass either motifs or project');
    const r = engine.createLabels(project ? { project, textId, names: names.flatMap((n, i) => Array<string>(counts?.[i] ?? 1).fill(n)), title } : { items: names.map((name, i) => ({ name, template: motifs![i % motifs!.length], line2, count: counts?.[i] })), size, title, colour });
    return text({ ok: true, ...r, created: engine.claimSheets(), id: engine.tab, open: engine.tabs, texts: project ? nameTexts(engine.doc).slice(0, 20) : undefined });
  });

  tool('motifs', 'The person\'s own kept motifs (own: list; save: keep the objects in ids under name, with their layers and rhinestones; an id from that list puts one into the design) and a collection of about 1400 ready motifs (animals, sports, food, travel, symbols and more, free to use, also for things that are sold). Pass query to find some, or id to put one into the design at the centre of the sheet. In one colour by default; colourful gives up to three films, each on a layer of its own.', {
    query: z.string().max(100).optional().describe('English or German words, e.g. "dog" or "Fußball"'), id: z.string().optional(), colourful: z.boolean().optional(), width: z.number().min(5).max(2000).optional().describe('mm'), layer: z.string().optional().describe('Only in one colour'),
    own: z.enum(['list', 'save']).optional(), ids: ids.optional(), name: z.string().max(100).optional(),
  }, ({ query, id, colourful, width, layer, own, ids: chosen, name }) => {
    if (own === 'list') return text(engine.ownMotifs.list().map((m) => ({ id: m.id, name: m.name, objects: m.objects })));
    if (own === 'save') return text({ ok: true, id: engine.keepMotif({ ids: expand(chosen ?? []), name: name ?? '' }) });
    if (id && engine.ownMotifs.has(id)) return text({ ok: true, created: show(engine.addOwnMotif({ id, width })) });
    if (id) return text({ ok: true, created: show(engine.addMotif({ id, colourful, width, layerId: layer })) });
    if (!query) throw new Error('Pass query or id');
    const l = searchMotifs(engine.motifs(), query);
    return text({ total: l.length, motifs: l.slice(0, 40).map((m) => ({ id: m.id, name: m.en, colourful: !!m.s })) });
  });

  tool('create_tshirt', `A design for a T-shirt from heat transfer film, as a new project with one layer per film, mirrored, at the usual size for the shirt. Either from a template, or with players: names and numbers for a team, one project per sheet. Templates: ${TEES.map((x) => `${x.id} (${x.name.en}; texts: ${TEE_FIELDS[x.layout].texts.map((f) => f.en).join(', ') || 'none'}${TEE_FIELDS[x.layout].motif ? '; motif' : ''})`).join('; ')}. Fonts that suit fabric: ${TEE_FONTS.join(', ')}.`, {
    template: z.enum(TEES.map((x) => x.id) as [string, ...string[]]).optional(), texts: z.array(z.string().max(60)).max(4).optional().describe('In the order of the template; empty string = leave out'), motif: z.string().nullable().optional().describe('Id from motifs; null = none'), colourful: z.boolean().optional().describe('Motif in up to three colours'),
    colors: z.object({ motif: hex, m0: hex, m1: hex, m2: hex, text: hex, second: hex, shape: hex }).partial().optional().describe('Film colours. Parts of the same colour share one film. m0 to m2 belong to a colourful motif'),
    players: z.array(z.object({ name: z.string().max(30).default(''), number: z.string().max(3).default(''), size: z.string().default('') })).min(1).max(60).optional(), color: hex.optional().describe('Film for players, default white'), border: hex.optional().describe('Second film around names and numbers'), roll: z.object({ w: z.number().min(50), l: z.number().min(100).max(3000).default(1000).describe('Longest piece to cut at once') }).optional().describe('For players: film from the roll in mm, cut without a mat. Good for many shirts'), height: z.number().min(20).max(400).default(200).describe('Height of the numbers in mm on size M, children get smaller ones'),
    font: z.enum(TEE_FONTS as [string, ...string[]]).optional(), size: z.enum(SHIRTS.map((s) => s.id) as [string, ...string[]]).optional().describe('Shirt size, default M'), place: z.enum(PLACE_IDS).optional(), shirt: hex.optional().describe('Colour of the fabric'), width: z.number().min(10).max(600).optional().describe('Width of the design in mm, default as usual for size and place'), title: z.string().max(150).optional(),
  }, async ({ template, players, texts, motif, colors, height, color, border, title, size, roll, ...rest }) => {
    await engine.fonts.ready;
    if (!template === !players) throw new Error('Pass either template or players');
    if (players) { const r = engine.createTeam({ players, font: rest.font ?? 'Bebas Neue', color: color ?? '#ffffff', border, height, size, roll, shirt: rest.shirt, title: title ?? 'Jersey' }); return text({ ok: true, ...r, created: engine.claimSheets(), id: engine.tab, open: engine.tabs }); }
    const x = findTee(template!)!, base = teeSpec(x, 'en');
    if (motif && !engine.motif(motif)) throw new Error('Unknown motif, see motifs');
    const r = engine.createTee({ ...base, ...defined(rest), ...(size ? { size } : {}), texts: texts ?? base.texts, motif: motif === undefined ? base.motif : motif, colors: { ...base.colors, ...defined(colors ?? {}) }, title: title ?? ((texts ?? base.texts).filter(Boolean).join(' ') || x.name.en) });
    return text({ ok: true, ...r, created: engine.claimSheets(), id: engine.tab, open: engine.tabs, layers: engine.doc.layers.map((l) => ({ id: l.id, name: l.name, color: l.color })), objects: show(engine.doc.objects.map((o) => o.id)) });
  });

  tool('create_box', `A folded paper box to glue and fill, with cut lines and perforated folds. Opens one new project per sheet. Sizes are inside sizes in mm. Kinds: ${BOXES.map((b) => `${b.id} (${b.name.en}: ${b.hint.en}; uses ${b.fields.join(', ')}${b.window ? ', window' : ''}; e.g. ${b.start.w} × ${b.start.d} × ${b.start.h})`).join('; ')}. The gable box may not be deeper than wide, the pillow box at most half as thick (d) as wide.`, {
    kind: z.enum(BOXES.map((b) => b.id) as [BoxKind, ...BoxKind[]]), w: z.number().min(15).max(500), d: z.number().min(3).max(500).optional().describe('Depth; same as w where the kind has none. At least 15, except the thickness of a card wallet (3 to 30)'), h: z.number().min(15).max(500).optional().describe('Height; needed unless the kind has none'), lid: z.number().min(8).optional().describe('Height of the lid'),
    window: z.enum(['none', 'rect', 'circle', 'heart']).default('none'), sides: z.number().int().min(5).max(8).optional(), layers: z.number().int().min(1).max(3).optional().describe('Boxes inside each other, explosion only'),
    sheet: z.object({ w: z.number().positive(), h: z.number().positive() }).default({ w: 210, h: 297 }).describe('Paper size in mm, default A4'), material: z.enum(PAPERS.map((p) => p[0]) as ['paper-medium', ...typeof PAPERS[number][0][]]).default('cardstock'), title: z.string().max(180).default('Box'),
    print: z.object({ pattern: z.enum(PATTERNS.map((p) => p.id) as [PatternId, ...PatternId[]]).optional(), name: z.string().max(60).optional().describe('Name on the front, stays editable text'), color: z.string().regex(/^#[0-9a-f]{6}$/i).default('#c22f3d') }).optional().describe('Pattern and/or name printed on the outside. The sheet gets registration marks: print it at 100 %, then cut. Needs more room, so use A4 or A3 and smaller boxes'),
  }, ({ sheet, material, title, print, ...b }) => {
    const r = engine.createBox({ box: { ...b, d: b.d ?? b.w, h: b.h ?? b.w, paper: PAPERS.find((p) => p[0] === material)![1] }, sheet, material, title, print });
    return text({ ok: true, ...r, created: engine.claimSheets(), id: engine.tab, open: engine.tabs, assembly: findBox(b.kind)!.how.en });
  });

  const paper = { sheet: z.object({ w: z.number().positive(), h: z.number().positive() }).default({ w: 210, h: 297 }).describe('Size of the card in mm, default A4'), material: z.enum(PAPERS.map((p) => p[0]) as ['paper-medium', ...typeof PAPERS[number][0][]]).default('cardstock') };
  tool('create_banner', `A banner (garland) of card to hang on a string: single letters, or pennants with letters to glue on. Opens one new project per sheet, sorted by colour. Holes or a fold-over flap for the string are placed so that everything hangs straight. ♥ and ★ work in the text; a space is a gap between letters and an empty pennant between pennants. Dots of an Ä or i stay attached. Fonts that hold in card: ${BANNER_FONTS.join(', ')}. Capitals look best.`, {
    text: z.string().max(200).default('').describe('Empty only for plain pennants, see count'), kind: z.enum(['letters', 'pennants']).default('letters'), shape: z.enum(PENNANTS.map((p) => p.id) as [PennantShape, ...PennantShape[]]).default('triangle').describe('Only for pennants'),
    height: z.number().min(BANNER_HEIGHT.min).max(BANNER_HEIGHT.max).default(100).describe('Height of a capital letter or of a pennant in mm'), hang: z.enum(['holes', 'tab']).default('holes').describe('tab: a flap folded over the string and glued'),
    colors: z.array(hex).min(1).max(12).default(['#d4202f']).describe('Colours of the card, taken in turn'), ink: hex.default('#ffffff').describe('Card for the letters on pennants'), count: z.number().int().min(1).max(60).default(10).describe('Number of plain pennants'),
    font: z.string().default(BANNER_FONTS[0]), hole: z.number().min(1.5).max(15).optional().describe('Diameter in mm, default follows the height'), edge: z.number().min(1.5).max(20).optional().describe('Card left around a hole'), ...paper, title: z.string().max(150).default('Banner'),
  }, async ({ sheet, material, title, ...banner }) => {
    await engine.fonts.ready;
    return text({ ok: true, ...engine.createBanner({ banner, sheet, material, title }), created: engine.claimSheets(), id: engine.tab, open: engine.tabs });
  });

  tool('create_puzzle', `A jigsaw puzzle from card, plain or with a photo that is printed first (the sheet gets registration marks: print at 100 %, then cut). Every line between two pieces is cut once, first inside, then the edge. What does not fit one sheet is spread over several. Pieces have to be at least ${MIN_PIECE} mm large.`, {
    w: z.number().min(30).max(1500).default(180), h: z.number().min(30).max(1500).default(130), count: z.number().int().min(2).max(MAX_PIECES).default(24).describe('Wanted number of pieces, the real one is in the answer'), shape: z.enum(['rect', 'circle', 'heart', 'motif']).default('rect'), motif: z.string().optional().describe('Id from motifs, for shape motif'),
    nose: z.enum(['classic', 'playful', 'angular']).default('classic'), seed: z.number().int().min(0).max(1e9).default(1).describe('Another number gives another pattern'), photo: z.string().optional().describe('Path of an upright PNG, JPG or SVG on this computer. It fills the whole puzzle, what is too much gets cut off'),
    frame: z.boolean().default(false).describe('A frame around it and a base plate; only for puzzles on one sheet'), back: z.boolean().default(false).describe('All pieces once more, mirrored, to glue on for thicker pieces'), ...paper, title: z.string().max(150).default('Puzzle'),
  }, ({ sheet, material, title, motif, photo, ...puzzle }) => {
    const m = motif ? engine.motif(motif) : undefined;
    if (puzzle.shape === 'motif' && !m) throw new Error('Pass the id of a motif, see motifs');
    return text({ ok: true, ...engine.createPuzzle({ puzzle: { ...puzzle, d: m && contoursToPath(motifOutline(m)) }, sheet, material, title, photo: photo ? engine.readPhoto(userPath(photo)) : undefined }), created: engine.claimSheets(), id: engine.tab, open: engine.tabs });
  });

  tool('create_stickers', `A sheet of stickers from pictures. Each picture gets a cut line of its own: around the motif if the background is transparent or of one colour (that background is not printed), otherwise square with slightly rounded corners. Everything is laid out to save paper, with registration marks: print first at 100 %, then cut. Opens one new project per sheet (an empty project in front is used up), at most ${MAX_STICKER_SHEETS}. Good pictures are PNG files with a transparent background, about 600 pixels per 5 cm. No white edge or bleed needed in the picture, PlotStudio adds the white edge. For a single picture in the open project use import_file with border instead.`, {
    stickers: z.array(z.object({ picture: z.string().describe('Path of an upright PNG, JPG or SVG on this computer, or of a PDF with pictures'), count: z.number().int().min(1).max(500).default(1), size: z.number().min(MIN_STICKER).max(MAX_STICKER).optional().describe('Only if this one has another size') })).min(1).max(100),
    size: z.number().min(MIN_STICKER).max(MAX_STICKER).default(50).describe('Longest side of the finished sticker in mm, white edge included'), border: z.number().min(0).max(MAX_BORDER).default(2).describe('White edge in mm. 0 cuts right at the picture'),
    shape: z.enum(['contour', 'rect', 'circle']).default('contour'), apart: z.boolean().optional().describe('One picture with several motifs, such as a whole sheet from an image generator: true makes a sticker of each motif, false keeps them together. Left out, PlotStudio decides. Dashed cut lines printed in the picture are removed'), fill: z.boolean().default(false).describe('Fill one sheet with all pictures in turn, ignoring count'), sheet: paper.sheet,
    material: z.enum([...STICKER_PEEL, ...STICKER_SINGLE] as [string, ...string[]]).default('sticker-paper').describe(`To peel off, only the top layer is cut: ${STICKER_PEEL.join(', ')}. Single stickers, cut all the way through: ${STICKER_SINGLE.join(', ')}`), title: z.string().max(150).default('Sticker'),
  }, async ({ stickers, size, border, shape, fill, sheet, material, title, apart }) => {
    const pieces: StickerPiece[] = [];
    for (const s of stickers) for (const p of await engine.readStickers(userPath(s.picture), shape, s.size ?? size, border, apart)) pieces.push({ ...p, count: s.count });
    return text({ ok: true, ...engine.createStickers({ stickers: pieces, fill, sheet, material, title }), created: engine.claimSheets(), id: engine.tab, open: engine.tabs });
  });
  tool('create_cards', `Cards from pictures: playing cards, memory games, business cards, flash cards. Printed first (the sheets get registration marks: print at 100 %, on both sides turned at the long edge if there is a back), then cut out. Opens one new project per sheet (an empty project in front is used up). At most ${MAX_CARD_SHEETS} sheets at once. Pictures: give them the proportions of the card, w:h, at 300 dpi or more (63 × 88 mm: 744 × 1039 pixels). Such a picture is shown completely, from cut edge to cut edge. Do not add a bleed: PlotStudio puts ${BLEED} mm of mirrored picture around it by itself. Other proportions are cropped evenly on two sides. Keep text and frames at least 3 mm inside the edge, because print and cut can be off by a little.`, {
    cards: z.array(z.object({ front: z.string().describe('Path of an upright PNG, JPG or SVG on this computer'), back: z.string().optional().describe('Picture for the back of this card'), count: z.number().int().min(1).max(500).default(1) })).min(1).max(200),
    w: z.number().min(MIN_CARD).max(MAX_CARD).default(63), h: z.number().min(MIN_CARD).max(MAX_CARD).default(88), radius: z.number().min(0).max(50).default(3).describe('Radius of the corners'),
    back: z.string().optional().describe('Picture for the back of all cards that have none of their own'), backPattern: z.enum(PATTERNS.map((p) => p.id) as [PatternId, ...PatternId[]]).optional().describe('A pattern for the back instead of a picture'), backColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2b6ca8'),
    fit: z.enum(['fill', 'whole']).default('fill').describe('fill: the picture covers the card, what is too much gets cut off; whole: all of the picture with a white edge'), ...paper, title: z.string().max(150).default('Karten'),
  }, ({ cards, w, h, radius, back, backPattern, backColor, fit, sheet, material, title }) => {
    const seen = new Map<string, ReturnType<typeof engine.readPhoto>>(), read = (p: string) => { const f = userPath(p), r = seen.get(f) ?? engine.readPhoto(f); seen.set(f, r); return r; };
    return text({ ok: true, ...engine.createCards({ card: { w, h, radius }, cards: cards.map((c) => ({ front: read(c.front), back: c.back ? read(c.back) : undefined, count: c.count, name: basename(c.front).replace(/\.[^.]+$/, '') })), back: back ? read(back) : backPattern && { pattern: backPattern, color: backColor }, fit, sheet, material, title }), created: engine.claimSheets(), id: engine.tab, open: engine.tabs });
  });

  tool('project_file', 'Save the design as a .plotstudio project, export it as .svg, export the print sheet as .pdf in true size (with the back as second page, to print elsewhere at 100 %), or open a .plotstudio project. Existing files are only replaced with overwrite=true.', { action: z.enum(['save', 'export_svg', 'export_print_pdf', 'open']), path: z.string(), overwrite: z.boolean().optional() }, ({ action, path, overwrite }) => {
    const ext = action === 'export_svg' ? '.svg' : action === 'export_print_pdf' ? '.pdf' : '.plotstudio', file = userPath(path);
    if (!file.endsWith(ext) && !(action === 'open' && file.endsWith('.klinge'))) throw new Error(`The path has to end in ${ext}`);
    if (action === 'open') { engine.openDoc(JSON.parse(readFileSync(file, 'utf8'))); return text({ ok: true, name: engine.doc.name }); }
    writeFileSync(file, action === 'save' ? JSON.stringify(engine.doc) : action === 'export_print_pdf' ? printPdf(engine.doc) : exportSvg(engine.doc), { flag: overwrite ? 'w' : 'wx' });
    return text({ ok: true, path: file });
  }, { destructiveHint: true });

  return server;
}
const userPath = (p: string) => resolve(p.replace(/^~(?=[\\/]|$)/, homedir()));
const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
