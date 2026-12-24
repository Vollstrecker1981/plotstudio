import { describe, expect, it } from 'vitest';
import { importSvg, type ImportResult, type ImportedItem } from '../src/core/svg-import';
import { importDxf } from '../src/core/dxf-import';
import { exportSvg } from '../src/core/svg-export';
import { boxOfContours, flatten, parsePath, polyArea } from '../src/core/geometry';
import type { Doc, Layer } from '../src/core/types';

const svg = (body: string, root = 'width="100mm" height="100mm" viewBox="0 0 100 100"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ${root}>${body}</svg>`;
const box = (i: ImportedItem) => boxOfContours(i.contours)!;
const expectBox = (i: ImportedItem, x: number, y: number, w: number, h: number) => {
  const b = box(i);
  for (const [got, want] of [[b.x, x], [b.y, y], [b.w, w], [b.h, h]]) expect(got).toBeCloseTo(want, 2);
};
const area = (i: ImportedItem) => Math.abs(polyArea(flatten(i.contours[0], 0.001)));

describe('svg units', () => {
  it.each([
    ['width="1in" height="1in" viewBox="0 0 10 10"', 10],
    ['width="25.4mm" height="25.4mm" viewBox="0 0 1000 1000"', 1000],
    ['width="2.54cm" height="2.54cm" viewBox="0 0 1 1"', 1],
    ['width="72pt" height="72pt" viewBox="0 0 72 72"', 72],
    ['width="6pc" height="6pc" viewBox="0 0 5 5"', 5],
    ['width="96px" height="96px"', 96],
    ['width="96" height="96"', 96],
    ['', 96],
    ['width="100%" height="100%" viewBox="0 0 96 96"', 96],
  ])('1in square with %s', (root, size) => {
    const r = importSvg(svg(`<rect width="${size}" height="${size}"/>`, root));
    expectBox(r.items[0], 0, 0, 25.4, 25.4);
    expect(r.width).toBeCloseTo(25.4, 6);
    expect(r.height).toBeCloseTo(25.4, 6);
  });
  it('honours viewBox origin and centres with meet', () => {
    const r = importSvg(svg('<rect x="10" y="20" width="10" height="10"/>', 'width="200mm" height="100mm" viewBox="10 20 10 10"'));
    expectBox(r.items[0], 50, 0, 100, 100);
    const n = importSvg(svg('<rect width="10" height="10"/>', 'width="200mm" height="100mm" viewBox="0 0 10 10" preserveAspectRatio="none"'));
    expectBox(n.items[0], 0, 0, 200, 100);
  });
});

describe('svg structure', () => {
  it('chains nested transforms', () => {
    const r = importSvg(svg('<g transform="translate(10,20)"><g transform="scale(2)"><rect width="5" height="5" transform="rotate(90)"/></g></g>'));
    expectBox(r.items[0], 0, 20, 10, 10);
    const s = importSvg(svg('<rect width="10" height="10" transform="translate(5 5) skewX(45)"/><rect width="2" height="2" transform="rotate(180 10 10)"/>'));
    expectBox(s.items[0], 5, 5, 20, 10);
    expectBox(s.items[1], 18, 18, 2, 2);
  });
  it('resolves use, symbol and nested svg', () => {
    const r = importSvg(svg(`<defs><rect id="a" width="4" height="4"/></defs>
      <symbol id="s" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></symbol>
      <use href="#a" x="10" y="10"/><use xlink:href="#s" x="20" y="30" width="40" height="40"/>
      <svg x="50" y="60" width="20" height="20" viewBox="0 0 2 2"><rect width="1" height="1"/></svg>`));
    expect(r.items).toHaveLength(3);
    expectBox(r.items[0], 10, 10, 4, 4);
    expect(r.items[0].name).toBe('a');
    expectBox(r.items[1], 20, 30, 40, 40);
    expectBox(r.items[2], 50, 60, 10, 10);
  });
  it('skips hidden content and takes the first switch child', () => {
    const r = importSvg(svg(`<clipPath><rect width="1" height="1"/></clipPath><g display="none"><rect width="1" height="1"/></g>
      <rect width="1" height="1" style="visibility:hidden"/><rect width="1" height="1" fill="none"/>
      <switch><rect id="first" width="1" height="1"/><rect width="2" height="2"/></switch><text>x</text><text>y</text><image/>`));
    expect(r.items.map((i) => i.name)).toEqual(['first']);
    expect(r.warnings).toEqual(['text', 'image']);
  });
  it('limits recursive and exponential use', () => {
    const rec = importSvg(svg('<g id="g"><rect width="1" height="1"/><use href="#g"/></g>'));
    expect(rec.warnings).toContain('limit');
    expect(rec.items.length).toBeLessThan(5);
    let bomb = '<defs><g id="l0"><rect width="1" height="1"/></g>';
    for (let i = 1; i < 15; i++) bomb += `<g id="l${i}">${`<use href="#l${i - 1}"/>`.repeat(10)}</g>`;
    const r = importSvg(svg(`${bomb}</defs><use href="#l14"/>`));
    expect(r.items.length).toBeLessThanOrEqual(20000);
    expect(r.warnings).toContain('limit');
  });
  it('throws a short error on malformed XML', () => {
    expect(() => importSvg('<svg><g></svg>')).toThrow(/^Invalid SVG/);
    expect(() => importSvg('not xml')).toThrow(/^Invalid SVG/);
  });
});

describe('svg styles and shapes', () => {
  it('applies css with specificity and inline precedence', () => {
    const r = importSvg(svg(`<style>/* c */ rect { fill: #0F0 } .b, .c { fill: rgb(0, 0, 255) } #d { fill: orange }</style>
      <rect width="1" height="1"/><rect class="b" width="1" height="1"/><rect id="d" class="b" width="1" height="1"/>
      <rect class="c" style="fill:rgb(100%,0%,0%)" width="1" height="1"/><g stroke="#abc"><rect width="1" height="1"/></g>
      <rect width="1" height="1" stroke="currentColor"/><path d="M0 0H1V1" fill="url(#x)"/>`));
    expect(r.items.map((i) => i.color)).toEqual(['#00ff00', '#0000ff', '#ffa500', '#ff0000', '#aabbcc', '#000000', '#000000']);
  });
  it('closes filled open paths only', () => {
    const r = importSvg(svg('<path d="M0 0H1V1"/><path d="M0 0H1V1" fill="none" stroke="red" inkscape:label="L"/><line x2="5" stroke="red"/><line x2="5"/>'));
    expect(r.items.map((i) => i.contours[0].closed)).toEqual([true, false, false]);
    expect(r.items[1].name).toBe('L');
  });
  it('builds rounded rects, arcs, ellipses and polygons', () => {
    const r = importSvg(svg(`<rect width="20" height="10" rx="2"/><path d="M0 50A10 10 0 0 1 20 50Z"/>
      <ellipse cx="50" cy="50" rx="10" ry="5"/><polygon points="0,0 4,0 4,4"/><polyline points="0,0 4,0 4,4" fill="none" stroke="blue"/>`));
    expectBox(r.items[0], 0, 0, 20, 10);
    expect(area(r.items[0])).toBeCloseTo(200 - (4 - Math.PI) * 4, 1);
    expectBox(r.items[1], 0, 40, 20, 10);
    expect(area(r.items[1])).toBeCloseTo(50 * Math.PI, 0);
    expectBox(r.items[2], 40, 45, 20, 10);
    expect(r.items[3].contours[0].closed).toBe(true);
    expect(r.items[4].contours[0].closed).toBe(false);
  });
});

/** Builds DXF text from "code value code value ..." records. */
const g = (...v: (string | number)[]) => v.join('\n');
const section = (name: string, ...body: string[]) => g(0, 'SECTION', 2, name, ...body, 0, 'ENDSEC');
const dxf = (entities: string[], extra: string[] = []) => [...extra, section('ENTITIES', ...entities), g(0, 'EOF')].join('\n');
const line = (x1: number, y1: number, x2: number, y2: number, ...more: (string | number)[]) => g(0, 'LINE', ...more, 10, x1, 20, y1, 11, x2, 21, y2);
const inches = section('HEADER', g(9, '$INSUNITS', 70, 1));

describe('dxf', () => {
  it('chains four loose lines into one closed 1in square', () => {
    const r = importDxf(dxf([line(0, 0, 1, 0), line(1, 1, 0, 1), line(1, 0, 1, 1), line(0, 0, 0, 1)], [inches]));
    expect(r.items).toHaveLength(1);
    expect(r.items[0].contours[0].closed).toBe(true);
    expect(r.items[0].contours[0].nodes).toHaveLength(4);
    expectBox(r.items[0], 0, 0, 25.4, 25.4);
    expect(r.width).toBeCloseTo(25.4, 6);
  });
  it('keeps colours apart, flips y and reads layer colours', () => {
    const tables = section('TABLES', g(0, 'TABLE', 2, 'LAYER', 0, 'LAYER', 2, 'L', 62, 3, 0, 'ENDTAB'));
    const r = importDxf(dxf([line(0, 0, 10, 0, 62, 1), line(10, 0, 10, 10, 8, 'L')], [tables]));
    expect(r.items.map((i) => i.color)).toEqual(['#ff0000', '#00ff00']);
    expectBox(r.items[0], 0, 10, 10, 0);
    expectBox(r.items[1], 10, 0, 0, 10);
  });
  it('turns bulges into semicircles on the correct side', () => {
    // Counterclockwise from (0,0) to (10,0) runs below the chord in DXF, i.e. downwards on screen
    const r = importDxf(dxf([line(0, 0, 0, 0.001, 62, 1), g(0, 'LWPOLYLINE', 70, 0, 10, 0, 20, 0, 42, 1, 10, 10, 20, 0)]));
    const arc = r.items.find((i) => i.color === '#000000')!;
    expectBox(arc, 0, 0.001, 10, 5);
    expect(r.height).toBeCloseTo(5.001, 2);
  });
  it('reads old style polylines with bulges', () => {
    const v = (x: number, bulge: number) => g(0, 'VERTEX', 10, x, 20, 0, 42, bulge);
    const r = importDxf(dxf([g(0, 'POLYLINE', 66, 1, 70, 1), v(0, 1), v(10, 1), g(0, 'SEQEND')]));
    expectBox(r.items[0], 0, 0, 10, 10);
    expect(area(r.items[0])).toBeCloseTo(25 * Math.PI, 0);
  });
  it('reads circle, arc, ellipse', () => {
    const r = importDxf(dxf([
      g(0, 'CIRCLE', 10, 0, 20, 0, 40, 5),
      g(0, 'ARC', 10, 20, 20, 0, 40, 5, 50, 0, 51, 180),
      g(0, 'ELLIPSE', 10, 40, 20, 0, 11, 8, 21, 0, 40, 0.5),
    ]));
    expectBox(r.items[0], 0, 0, 10, 10);
    expectBox(r.items.find((i) => !i.contours[0].closed)!, 20, 0, 10, 5);
    expectBox(r.items[1], 37, 1, 16, 8);
  });
  it('closes an arc with its chord line', () => {
    const r = importDxf(dxf([g(0, 'ARC', 10, 0, 20, 0, 40, 5, 50, 0, 51, 180), line(-5, 0, 5, 0)]));
    expect(r.items).toHaveLength(1);
    expect(r.items[0].contours[0].closed).toBe(true);
    expect(area(r.items[0])).toBeCloseTo(12.5 * Math.PI, 0);
  });
  it('evaluates a rational NURBS circle quadrant and fit point splines', () => {
    const q = g(0, 'SPLINE', 70, 4, 71, 2, ...[0, 0, 0, 1, 1, 1].flatMap((k) => [40, k]),
      10, 10, 20, 0, 41, 1, 10, 10, 20, 10, 41, Math.SQRT1_2, 10, 0, 20, 10, 41, 1);
    const r = importDxf(dxf([q]));
    expectBox(r.items[0], 0, 0, 10, 10);
    for (const [x, y] of flatten(r.items[0].contours[0], 0.001)) expect(Math.hypot(x, y - 10)).toBeCloseTo(10, 1);
    const f = importDxf(dxf([g(0, 'SPLINE', 71, 3, 11, 0, 21, 0, 11, 5, 21, 5, 11, 10, 21, 0)]));
    expect(f.width).toBeCloseTo(10, 1);
    expect(f.height).toBeCloseTo(5, 1);
  });
  it('places blocks with scale, rotation and base point', () => {
    const blocks = section('BLOCKS', g(0, 'BLOCK', 2, 'B', 10, 1, 20, 1), line(1, 1, 3, 1), g(0, 'ENDBLK'));
    const r = importDxf(dxf([g(0, 'INSERT', 2, 'B', 10, 100, 20, 100, 41, 3, 50, 90), line(100, 100, 101, 100, 62, 1)], [blocks]));
    expectBox(r.items[0], 0, 0, 0, 6);
  });
  it('survives self referencing blocks', () => {
    const blocks = section('BLOCKS', g(0, 'BLOCK', 2, 'B'), line(0, 0, 1, 1), g(0, 'INSERT', 2, 'B', 10, 2), g(0, 'ENDBLK'));
    expect(importDxf(dxf([g(0, 'INSERT', 2, 'B')], [blocks])).warnings).toContain('limit');
  });
  it('warns and throws', () => {
    expect(importDxf(dxf([line(0, 0, 1, 1), g(0, 'MTEXT', 1, 'hi')])).warnings).toEqual(['entity:MTEXT']);
    expect(() => importDxf(dxf([]))).toThrow(/no supported/);
    expect(() => importDxf('AutoCAD Binary DXF\r\n\x1a\0')).toThrow(/Binary/);
    expect(() => importDxf('hello\nworld')).toThrow(/Invalid DXF/);
  });
});

describe('svg export', () => {
  const layer = (id: string, action: Layer['action'], visible = true): Layer => ({ id, name: `${id} <&">`, color: '#ff0000', action, visible, locked: false });
  const doc: Doc = {
    version: 1, name: 'd',
    layers: [layer('cut', 'cut'), layer('print', 'print'), layer('hidden', 'cut', false)],
    objects: [
      { id: 'a', name: 'a"<', layerId: 'cut', type: 'path', matrix: [1, 0, 0, 1, 10, 20], contours: parsePath('M0 0H25.4V25.4H0Z') },
      { id: 'b', name: 'b', layerId: 'print', type: 'path', matrix: [2, 0, 0, 2, 50, 50], contours: parsePath('M0 0A5 5 0 0 1 10 0Z') },
      { id: 'c', name: 'c', layerId: 'hidden', type: 'path', matrix: [1, 0, 0, 1, 0, 0], contours: parsePath('M0 0H1V1Z') },
      { id: 'i', name: 'i', layerId: 'print', type: 'image', matrix: [1, 0, 0, 1, 1, 1], contours: [], image: { href: 'data:image/png;base64,AA==', w: 3, h: 4 } },
    ],
    job: { materialId: 'm', mirror: false, mat: '12x12', media: { w: 210, h: 297 }, weedBox: false, weedMargin: 5, weedLines: 0, regmarks: false, regInset: 10, perforation: { cut: 3, gap: 1 } },
  };
  const check = (r: ImportResult) => {
    expect(r.width).toBeCloseTo(210, 6);
    expect(r.height).toBeCloseTo(297, 6);
  };
  it('round trips sizes and escapes text', () => {
    const out = exportSvg(doc);
    expect(out).toContain('width="210mm"');
    expect(out).toContain('inkscape:groupmode="layer"');
    expect(out).toContain('fill-rule="evenodd"');
    const r = importSvg(out);
    check(r);
    expect(r.items.map((i) => i.name)).toEqual(['b', 'a"<']); // The first layer lies on top, so it is drawn last.
    expectBox(r.items[1], 10, 20, 25.4, 25.4);
    expectBox(r.items[0], 50, 40, 20, 10);
    expect(r.warnings).toEqual(['image']);
  });
  it('mirrors and filters', () => {
    const r = importSvg(exportSvg(doc, { mirror: true, onlyIds: ['a'] }));
    check(r);
    expect(r.items).toHaveLength(1);
    expectBox(r.items[0], 210 - 35.4, 20, 25.4, 25.4);
  });
});
