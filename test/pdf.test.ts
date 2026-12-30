import { describe, expect, it, vi } from 'vitest';
import { readPdf, readPdfPictures, type PdfResult } from '../src/engine/pdf';
import { boxOfContours, unionBox } from '../src/core/geometry';
import type { ImportResult } from '../src/core/svg-import';
import { Engine } from '../src/engine/engine';
import { PNG } from 'pngjs';
// @ts-expect-error plain JavaScript, shared with the browser tests
import { lockedPdf, makePdf as make, pt, rect, scanPage } from './pdf-files.mjs';

// Each reading starts a thread that compiles the sources first. The built program does not, but slow test machines need the time.
vi.setConfig({ testTimeout: 60000 });

const makePdf = make as (p: object[], o?: object, x?: object) => Buffer;
const lines = async (content: string, page = {}, objects = {}, extra = {}): Promise<ImportResult> => {
  const r = await readPdf(makePdf([{ content, ...page }], objects, extra));
  if (!('lines' in r)) throw new Error(`no lines: ${Object.keys(r)}`);
  return r.lines;
};
const boxes = (r: ImportResult) => r.items.map((i) => { const b = boxOfContours(i.contours)!; return [b.x, b.y, b.w, b.h].map((v) => Math.round(v * 100) / 100 + 0); });
const fails = (p: Promise<PdfResult>) => p.then(() => 'no error', (e: Error) => e.message);

describe.concurrent('PDF: size and place', () => {
  it('keeps a rectangle at its true size and place', async () => {
    const r = await lines(`1 0 0 rg ${rect(20, 30, 50, 80)} f`);
    expect(boxes(r)).toEqual([[20, 30, 50, 80]]);
    expect(r.items[0].color).toBe('#ff0000');
    expect([r.width, r.height].map(Math.round)).toEqual([210, 297]);
    expect(r.items[0].contours[0]).toMatchObject({ closed: true, nodes: { length: 4 } });
  });
  it('keeps curves as curves', async () => {
    const r = await lines(`0 0 m 0 ${pt(40)} ${pt(60)} ${pt(40)} ${pt(60)} 0 c h S`);
    const [c] = r.items[0].contours;
    expect(c.closed).toBe(true);
    expect(c.nodes).toHaveLength(2);
    expect(c.nodes[0].ho![1]).toBeCloseTo(257, 3);
    expect(boxes(r)[0][3]).toBeCloseTo(30, 1);
  });
  it('follows page rotation, crop box and user unit', async () => {
    expect(boxes(await lines(`${rect(20, 30, 50, 80)} f`, { more: '/Rotate 90' }))).toEqual([[187, 20, 80, 50]]);
    const crop = await lines(`${rect(20, 30, 50, 80)} f`, { more: `/CropBox [${pt(10)} ${pt(97)} ${pt(110)} ${pt(297)}]` });
    expect(boxes(crop)).toEqual([[10, 30, 50, 80]]);
    expect(Math.round(crop.width)).toBe(100);
    expect(boxes(await lines(`${pt(5)} ${pt(5)} ${pt(10)} ${pt(10)} re f`, { box: [0, 0, pt(50), pt(50)], more: '/UserUnit 2' }))).toEqual([[10, 70, 20, 20]]);
  });
  it('nests transforms and forms', async () => {
    const r = await lines(`q 2 0 0 2 0 0 cm q 1 0 0 1 ${pt(10)} ${pt(10)} cm /Fm Do Q Q ${rect(0, 0, 5, 5)} f`, { resources: '/XObject << /Fm 100 0 R >>' }, { 100: { dict: `/Type /XObject /Subtype /Form /BBox [0 0 1000 1000] /Matrix [1 0 0 1 ${pt(5)} 0]`, data: `0 0 ${pt(10)} ${pt(10)} re f` } });
    expect(boxes(r)).toEqual([[30, 257, 20, 20], [0, 0, 5, 5]]);
  });
});

describe.concurrent('PDF: what counts as a line', () => {
  it('knows RGB, CMYK and grey, and treats black ink as black', async () => {
    const r = await lines(`0 0 0 1 k ${rect(10, 10, 10, 10)} f 0 1 1 0 k ${rect(30, 10, 10, 10)} f 0.5 g ${rect(50, 10, 10, 10)} f 0 0 1 RG ${rect(70, 10, 10, 10)} S`);
    const c = r.items.map((i) => i.color);
    expect(c[0]).toBe('#000000');
    expect(parseInt(c[1].slice(1, 3), 16)).toBeGreaterThan(180);
    expect(parseInt(c[1].slice(5, 7), 16)).toBeLessThan(80);
    expect(c.slice(2)).toEqual(['#808080', '#0000ff']);
  });
  it('drops the paper: white always, coloured if there is more', async () => {
    expect(boxes(await lines(`1 g ${rect(0, 0, 210, 297)} f 0 g ${rect(10, 10, 10, 10)} f`))).toEqual([[10, 10, 10, 10]]);
    expect(boxes(await lines(`0.9 0.8 0.7 rg ${rect(-5, -5, 220, 307)} f 0 g ${rect(10, 10, 10, 10)} f`))).toEqual([[10, 10, 10, 10]]);
    expect(await fails(readPdf(makePdf([{ content: `1 g ${rect(0, 0, 210, 297)} f` }])))).toContain('nichts zu schneiden');
  });
  it('cuts an outline once even if it is painted twice', async () => {
    const r = await lines(`1 0 0 rg 0 0 1 RG ${rect(10, 10, 20, 20)} f ${rect(10, 10, 20, 20)} S`);
    expect(r.items.map((i) => i.color)).toEqual(['#0000ff']);
  });
  it('joins loose strokes to one outline', async () => {
    const p = [[10, 10], [60, 10], [60, 40], [10, 40], [10, 10]].map(([x, y]) => `${pt(x).toFixed(3)} ${pt(y).toFixed(3)}`);
    const r = await lines(p.slice(1).map((q, i) => `${p[i]} m ${q} l S`).join(' '));
    expect(r.items).toHaveLength(1);
    expect(r.items[0].contours[0]).toMatchObject({ closed: true, nodes: { length: 4 } });
  });
  it('shows what a clip leaves over, but never cuts along the clip itself', async () => {
    const r = await lines(`q ${rect(10, 10, 50, 50)} W n ${rect(20, 20, 10, 10)} f ${rect(40, 20, 100, 10)} f ${rect(100, 100, 10, 10)} f Q ${rect(150, 150, 10, 10)} f`);
    expect(boxes(r)).toEqual([[20, 20, 10, 10], [40, 20, 20, 10], [150, 150, 10, 10]]);
    // Gradients are areas behind a stencil: the stencil is the motif, with its curves.
    const g = await lines(`q ${pt(50)} ${pt(50)} m ${pt(50)} ${pt(90)} ${pt(110)} ${pt(90)} ${pt(110)} ${pt(50)} c h W n /Sh sh Q`, { resources: `/Shading << /Sh << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 500 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [1 0 0] /N 1 >> /Extend [true true] >> >>` });
    expect(g.items).toHaveLength(1);
    expect(g.items[0]).toMatchObject({ color: '#ff0000', contours: [{ closed: true, nodes: { length: 2 } }] });
  });
  it('cuts off lines at the edge of the page', async () => {
    expect(boxes(await lines(`${pt(-100)} ${pt(100)} m ${pt(100)} ${pt(100)} l S ${rect(-80, 10, 20, 20)} f`))).toEqual([[-0.5, 197, 100.5, 0]]);
  });
  it('leaves out hidden layers and invisible text', async () => {
    const r = await lines(`/OC /L1 BDC ${rect(10, 10, 10, 10)} f EMC /OC /L2 BDC ${rect(30, 10, 10, 10)} f EMC BT 3 Tr /F1 40 Tf 100 100 Td (Hi) Tj ET`, { resources: '/Properties << /L1 100 0 R /L2 101 0 R >>' }, { 100: '<< /Type /OCG /Name (Weg) >>', 101: '<< /Type /OCG /Name (Da) >>' }, { root: '/OCProperties << /OCGs [100 0 R 101 0 R] /D << /OFF [100 0 R] >> >>' });
    expect(boxes(r)).toEqual([[30, 10, 10, 10]]);
  });
  it('turns text into outlines in the right place and size', async () => {
    const r = await lines(`BT /F1 ${pt(100)} Tf 1 0 0 1 ${pt(20)} ${pt(197)} Tm (H) Tj (o) Tj ET`);
    expect(r.items.map((i) => i.name)).toEqual(['H', 'o']);
    const [h, o] = boxes(r);
    expect(h[1] + h[3]).toBeCloseTo(100, 1); // stands on the baseline
    expect(h[3]).toBeGreaterThan(66); expect(h[3]).toBeLessThan(74); // capital height of Helvetica is 0.7 em
    expect(h[0]).toBeGreaterThan(25); expect(o[0]).toBeGreaterThan(h[0] + h[2]);
    expect(r.items[1].contours).toHaveLength(2);
    expect(r.warnings).toEqual([]);
    const p = await readPdf(makePdf([{ content: 'BT /F1 20 Tf 100 500 Td (Anleitung) Tj ET' }, { content: `${rect(10, 10, 10, 10)} f` }]));
    expect('pages' in p && p.pages.map((x) => x.text)).toEqual([true, false]);
  });
  it('reads fonts that are drawn with paths (Type 3)', async () => {
    const r = await lines(`BT /T3 ${pt(10)} Tf ${pt(20)} ${pt(100)} Td (aa) Tj ET`, { resources: '/Font << /T3 100 0 R >>' }, {
      100: '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /sq 101 0 R >> /Encoding << /Type /Encoding /Differences [97 /sq] >> /FirstChar 97 /LastChar 97 /Widths [1000] /Resources << >> >>',
      101: { dict: '', data: '1000 0 0 0 750 750 d1 0 0 750 750 re f' },
    });
    expect(r.items).toHaveLength(1);
    expect(r.items[0].contours).toHaveLength(2);
    expect(boxes(r)).toEqual([[20, 189.5, 17.5, 7.5]]);
  });
});

describe.concurrent('PDF: pages, pictures and trouble', () => {
  const two = () => makePdf([{ content: `${rect(10, 10, 10, 10)} f` }, { content: '1 0 0 RG 40 40 200 100 re S', box: [0, 0, 400, 300] }, { content: '' }]);
  it('asks for the page only if there is a choice', async () => {
    const r = await readPdf(two());
    if (!('pages' in r)) throw new Error('no pages');
    expect(r.pages.map((p) => p.kind)).toEqual(['lines', 'lines', 'empty']);
    expect(r.pages[1].shapes![0]).toMatchObject({ stroke: '#ff0000' });
    const second = await readPdf(two(), 2);
    expect('lines' in second && second.lines.items).toHaveLength(1);
    expect(await fails(readPdf(two(), 9))).toContain('nur 3 Seiten');
    expect('lines' in (await readPdf(makePdf([{ content: '' }, { content: `${rect(10, 10, 10, 10)} f` }])))).toBe(true);
  });
  it('hands over a scanned page as a picture in its true size', async () => {
    const s = scanPage(), r = await readPdf(makePdf([s.page], s.objects));
    if (!('picture' in r)) throw new Error('no picture');
    expect(r.picture.width).toBeCloseTo(100, 1);
    const png = PNG.sync.read(r.picture.png), at = (x: number, y: number) => png.data[(Math.floor(y * png.height) * png.width + Math.floor(x * png.width)) * 4];
    expect([at(0.1, 0.1), at(0.5, 0.5), at(0.3, 0.5), at(0.2, 0.5)]).toEqual([255, 0, 0, 255]);
  });
  it('explains protected, broken and empty files', async () => {
    const content = `${rect(10, 10, 10, 10)} f`;
    expect(await fails(readPdf(lockedPdf('geheim', content)))).toContain('Passwort');
    const open = await readPdf(lockedPdf('', content));
    expect('lines' in open && boxes(open.lines)).toEqual([[10, 10, 10, 10]]);
    expect(await fails(readPdf(Buffer.alloc(0)))).toContain('leer');
    expect(await fails(readPdf(Buffer.from('Hallo, ich bin keine PDF')))).toContain('beschädigt');
    expect(await fails(readPdf(Buffer.from(`%PDF-1.7\n${'\x01garbage<<'.repeat(500)}`)))).toContain('beschädigt');
    expect(await fails(readPdf(two().subarray(0, 60)))).toContain('beschädigt');
    expect(await fails(readPdf(makePdf([{ content: '' }])))).toContain('nichts zu schneiden');
  });
  it('gives up in time and survives a form that contains itself', async () => {
    const heavy = makePdf([{ content: `${rect(10, 10, 10, 10)} f\n`.repeat(400000) }]), t = Date.now();
    expect(await fails(readPdf(heavy, undefined, 50))).toContain('aufwendig');
    expect(Date.now() - t).toBeLessThan(3000);
    const loop = await lines(`/Fm Do ${rect(10, 10, 10, 10)} f`, { resources: '/XObject << /Fm 100 0 R >>' }, { 100: { dict: '/Type /XObject /Subtype /Form /BBox [0 0 900 900] /Resources << /XObject << /Fm 100 0 R >> >>', data: '/Fm Do' } });
    expect(loop.items).toHaveLength(1);
  });
  it('lands on the sheet through the engine, one layer per colour', async () => {
    const e = new Engine({ restore: false });
    const r = await e.importFile('Vorlage.PDF', makePdf([{ content: `1 0 0 rg ${rect(20, 30, 50, 80)} f 0 0 1 rg ${rect(100, 30, 20, 20)} f` }]));
    expect(r.created).toHaveLength(2);
    expect(new Set(e.doc.objects.map((o) => o.layerId)).size).toBe(2);
    const b = unionBox(e.doc.objects.map((o) => boxOfContours(o.contours)))!;
    expect([b.w, b.h].map(Math.round)).toEqual([100, 80]);
    const s = scanPage(), pdf = makePdf([s.page], s.objects), asked = await e.importFile('scan.pdf', pdf);
    expect(asked.created).toEqual([]);
    expect(asked.picture!.width).toBeCloseTo(100, 1);
    expect((await e.importFile('scan.pdf', pdf, { trace: { mode: 'silhouette' } })).created).toHaveLength(1);
    expect((await e.importFile('zwei.pdf', two())).pages).toHaveLength(3);
    const late = e.importFile('Vorlage.pdf', two(), { page: 1 });
    e.newDoc('Anderes');
    await expect(late).rejects.toThrow('gewechselt');
    await e.close();
  }, 30000);
});

describe('pictures of a PDF', () => {
  it('come without the writing around them, and a PDF without any says so', async () => {
    const s = scanPage(), pics = await readPdfPictures(makePdf([s.page, { content: `${rect(10, 10, 10, 10)} f` }], s.objects));
    expect(pics).toHaveLength(1); expect(PNG.sync.read(pics[0]).width).toBeGreaterThan(10);
    await expect(readPdfPictures(makePdf([{ content: `${rect(10, 10, 10, 10)} f` }]))).rejects.toThrow(/there is no picture in this PDF/);
  });
});
