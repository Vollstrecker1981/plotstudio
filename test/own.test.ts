import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { describe, expect, it, vi } from 'vitest';
import { emptyDoc, objectBox } from '../src/core/commands';
import { boxOfContours, unionBox } from '../src/core/geometry';
import { stonesOf } from '../src/core/stones';
import type { Doc } from '../src/core/types';
import { Engine } from '../src/engine/engine';
import { upright } from '../src/engine/photo';
import { printPdf } from '../src/engine/print-pdf';
import { readPdf, readPdfPictures } from '../src/engine/pdf';
import { svgPng } from '../src/engine/render';

// Before the imports: whoever loads the folders first decides where they are, and other tests run at the same time.
vi.hoisted(() => { const { mkdtempSync } = process.getBuiltinModule('node:fs'), { join } = process.getBuiltinModule('node:path'); process.env.PLOTSTUDIO_HOME = mkdtempSync(join(process.getBuiltinModule('node:os').tmpdir(), 'plotstudio-own-')); });
vi.setConfig({ testTimeout: 60000 });
const png = (w: number, h: number, alpha = 255) => { const p = new PNG({ width: w, height: h }); for (let i = 0; i < w * h; i++) p.data.set([200, 30, 40, i < w ? alpha : 255], i * 4); return PNG.sync.write(p); };
const boxes = (r: { items: { contours: Parameters<typeof boxOfContours>[0]; color?: string }[] }) => r.items.map((i) => { const b = boxOfContours(i.contours)!; return [b.x, b.y, b.w, b.h].map((v) => Math.round(v * 10) / 10 + 0); });
const sheet = (): Doc => {
  const d = emptyDoc('Bogen'), contours = [{ closed: true, nodes: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 25 }, { x: 0, y: 25 }] }];
  return { ...d, layers: [{ ...d.layers[0], id: 'c', action: 'cut' }, { ...d.layers[0], id: 'p', action: 'print', color: '#1f62c4' }, { ...d.layers[0], id: 'b', action: 'print', side: 'back', color: '#d4202f' }],
    objects: [{ id: 'x', type: 'path', name: '', layerId: 'p', matrix: [1, 0, 0, 1, 30, 50], contours }, { id: 'cut', type: 'path', name: '', layerId: 'c', matrix: [1, 0, 0, 1, 28, 48], contours }], job: { ...d.job, media: { w: 210, h: 297 }, regmarks: false } };
};
const lines = async (pdf: Buffer, page?: number) => { const r = await readPdf(pdf, page); if (!('lines' in r)) throw new Error(Object.keys(r).join()); return r.lines; };

describe('print sheet as PDF', () => {
  it('keeps size and place, and leaves the cut lines out', async () => {
    const r = await lines(printPdf(sheet()));
    expect([r.width, r.height].map(Math.round)).toEqual([210, 297]);
    expect(boxes(r)).toEqual([[30, 50, 40, 25]]);
    expect(r.items[0].color).toBe('#1f62c4');
  });
  it('mirrors the picture but never the marks', async () => {
    const d = sheet(), plain = boxes(await lines(printPdf({ ...d, job: { ...d.job, regmarks: true, regInset: 10 } }))), r = boxes(await lines(printPdf({ ...d, job: { ...d.job, regmarks: true, regInset: 10, mirror: true } })));
    expect(r).toContainEqual([140, 50, 40, 25]);
    expect(r).toContainEqual([10, 10, 5, 5]);
    expect(r.slice(1)).toEqual(plain.slice(1));
    expect(plain.length).toBeGreaterThan(1);
  });
  it('has the back as second page, turned at the long edge', async () => {
    const d = sheet(), pdf = printPdf({ ...d, objects: [...d.objects, { ...d.objects[0], id: 'y', layerId: 'b' } as Doc['objects'][0]] });
    expect(await readPdf(pdf)).toMatchObject({ pages: { length: 2 } });
    expect(boxes(await lines(pdf, 2))).toEqual([[140, 50, 40, 25]]);
  });
  it('keeps every dot of a picture, clear ones too', async () => {
    const d = sheet(), image = (data: Buffer, kind: string) => printPdf({ ...d, objects: [{ id: 'i', type: 'image', name: '', layerId: 'p', matrix: [1, 0, 0, 1, 20, 20], contours: [], image: { href: `data:image/${kind};base64,${data.toString('base64')}`, w: 60, h: 40 } }] });
    const photo = jpeg.encode({ width: 300, height: 200, data: Buffer.alloc(240000, 200) }, 90).data;
    expect(image(photo, 'jpeg').includes(photo), 'a JPEG goes in as it is').toBe(true);
    expect(image(png(300, 200, 0), 'png').toString('latin1')).toContain('/SMask');
    expect(image(png(300, 200), 'png').toString('latin1')).not.toContain('/SMask');
    const [back] = await readPdfPictures(image(png(300, 200), 'png'));
    expect(PNG.sync.read(back).data.subarray(0, 3)).toEqual(Buffer.from([200, 30, 40]));
  });
  it('writes numbers a printer can read', () => {
    const d = sheet(), pdf = printPdf({ ...d, objects: [{ ...d.objects[0], matrix: [1e-9, 1, -1, 1e-9, 100, 100] }] as Doc['objects'] }).toString('latin1');
    expect(pdf).toMatch(/\/MediaBox\[0 0 595\.2756 841\.8898\]/);
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(Number(/startxref\n(\d+)/.exec(pdf)![1])).toBe(pdf.lastIndexOf('xref\n0 '));
  });
});

describe('pictures', () => {
  it('turns a photo the way the camera was held', () => {
    // 2 blocks side by side, left dark and right light, held so that the right side is the top
    const w = 32, h = 16, data = Buffer.alloc(w * h * 4, 255);
    for (let y = 0; y < h; y++) for (let x = 0; x < 16; x++) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
    const raw = jpeg.encode({ width: w, height: h, data }, 95).data, exif = Buffer.from('ffe10022457869660000' + '4d4d002a00000008' + '0001' + '011200030000000100080000' + '00000000', 'hex');
    const p = upright(Buffer.concat([raw.subarray(0, 2), exif, raw.subarray(2)]))!;
    expect([p.width, p.height]).toEqual([16, 32]);
    expect(p.data[4 * (16 * 2 + 8)]).toBeGreaterThan(200);
    expect(p.data[4 * (16 * 29 + 8)]).toBeLessThan(50);
    expect(upright(raw)).toBeNull();
  });
  it('makes a picture with plenty of dots of a small drawing', () => {
    const r = svgPng('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="10" height="10" fill="#f00"/></svg>'), p = PNG.sync.read(r.png);
    expect([r.w, r.h]).toEqual([2400, 1200]);
    expect([...p.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    expect(p.data[4 * 2000 + 3], 'clear where nothing is').toBe(0);
    expect(() => svgPng('no drawing')).toThrow();
  });
  it('takes drawings for stickers', async () => {
    const e = new Engine(), f = join(process.env.PLOTSTUDIO_HOME!, 'herz.svg');
    writeFileSync(f, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="30" fill="#1f62c4"/></svg>');
    const [s] = await e.readStickers(f, 'contour', 50, 2);
    expect(s.cut.length).toBeGreaterThan(0);
    expect(s.href).toMatch(/^data:image\/png/);
  });
});

describe('own motifs', () => {
  it('come back in another project with layers, size and stones', async () => {
    const e = new Engine({ restore: false }); await e.fonts.ready;
    e.dispatch({ type: 'layer.add', layer: { name: 'Gold', color: '#c39a3b', action: 'cut' } });
    const gold = e.doc.layers.find((l) => l.name === 'Gold')!.id;
    const [heart] = e.dispatch({ type: 'add', objects: [{ type: 'shape', layerId: gold, shape: { kind: 'heart', w: 50, h: 45 }, stones: { size: 'd3.2', hole: 3.4, gap: 0.6, layout: 'rings', color: '#e0287d' } }] }).created;
    const [word] = e.dispatch({ type: 'add', objects: [{ type: 'text', text: { text: 'Hallo' } as never }] }).created;
    e.dispatch({ type: 'group', ids: [heart, word] });
    const was = unionBox(e.doc.objects.map((o) => objectBox(o)!))!, stones = stonesOf(e.doc.objects[0]).length, id = e.keepMotif({ ids: [heart, word], name: ' Mein Herz ' });
    expect(stones).toBeGreaterThan(20);
    expect(e.ownMotifs.list()).toMatchObject([{ id, name: 'Mein Herz', objects: 2 }]);
    e.newDoc('Anderes');
    const ids = e.addOwnMotif({ id }), now = unionBox(e.doc.objects.map((o) => objectBox(o)!))!, h = e.doc.objects[0];
    expect(ids).toEqual(e.doc.objects.map((o) => o.id));
    expect(now.w).toBeCloseTo(was.w, 3);
    expect(now.x + now.w / 2).toBeCloseTo(e.doc.job.media.w / 2, 3);
    expect(e.doc.layers.find((l) => l.id === h.layerId)).toMatchObject({ name: 'Gold', color: '#c39a3b' });
    expect(stonesOf(h).length).toBe(stones);
    expect(h.groupId).toBe(e.doc.objects[1].groupId);
    // Twice means two groups, and one step back takes one of them.
    e.addOwnMotif({ id, width: 20 });
    expect(new Set(e.doc.objects.map((o) => o.groupId)).size).toBe(2);
    expect(unionBox(e.doc.objects.slice(2).map((o) => objectBox(o)!))!.w).toBeCloseTo(20, 0);
    e.undo(); expect(e.doc.objects.length).toBe(2);
    e.renameMotif(id, 'Herz'); expect(e.ownMotifs.list()[0].name).toBe('Herz');
    expect(e.ownMotifs.thumb(id)!.length).toBeGreaterThan(500);
    e.ownMotifs.remove(id); expect(() => e.addOwnMotif({ id })).toThrow();
    expect(e.projects().some((p) => p.name === 'Herz'), 'not among the projects').toBe(false);
  });
  it('need something selected and a name', () => {
    const e = new Engine();
    expect(() => e.keepMotif({ ids: [], name: 'x' })).toThrow();
  });
  it('kept stones are checked and stay', () => {
    const e = new Engine(), k = { name: 'Kristall AB', size: 'ss10', color: '#e3edf2' };
    e.setConfig({ stoneKinds: [k] });
    expect(new Engine().config.stoneKinds).toEqual([k]);
    expect(() => e.setConfig({ stoneKinds: [{ ...k, color: 'red' }] })).toThrow();
    expect(() => e.setConfig({ stoneKinds: [{ ...k, size: 'ss999' }] })).toThrow();
  });
});
