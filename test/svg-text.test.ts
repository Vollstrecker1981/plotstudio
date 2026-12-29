import { beforeAll, describe, expect, it } from 'vitest';
import { importSvg, type ImportedItem } from '../src/core/svg-import';
import { boxOfContours } from '../src/core/geometry';
import { FontLibrary } from '../src/engine/fonts';

const fonts = new FontLibrary();
beforeAll(() => fonts.ready);
const read = (body: string) => importSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="100mm" viewBox="0 0 200 100">${body}</svg>`, fonts);
const box = (i: ImportedItem) => boxOfContours(i.contours)!;
const words = (body: string) => read(body).items.map((i) => i.words!.params.text);

describe('text in SVG files', () => {
  it('arrives as text that can be edited, in its true size and place', () => {
    const { items: [i], warnings } = read('<text x="100" y="50" font-family="Fredoka" font-size="10" text-anchor="middle" fill="#ff0000">Hallo</text>'), b = box(i);
    expect(warnings).toEqual([]);
    expect(i).toMatchObject({ color: '#ff0000', name: 'Hallo', words: { params: { text: 'Hallo', font: 'Fredoka', align: 'center' } } });
    expect(i.words!.params.size).toBeCloseTo(10);
    expect(b.x + b.w / 2).toBeCloseTo(100, 0);
    expect(b.y + b.h).toBeCloseTo(50, 0);
    expect(b.h).toBeGreaterThan(5);
  });
  it('knows the ends of a line, turning, scaling and styles from CSS', () => {
    const [start, end] = read('<text x="100" y="50" font-family="Fredoka" font-size="10">Hallo</text><text x="100" y="50" text-anchor="end" font-family="Fredoka" font-size="10">Hallo</text>').items.map(box);
    expect(start.x).toBeGreaterThan(99.5);
    expect(end.x + end.w).toBeLessThan(100.5);
    const up = box(read('<g transform="translate(50 80) scale(2)"><text transform="rotate(-90)" font-family="Fredoka" font-size="5">Hallo</text></g>').items[0]);
    expect(up.h).toBeGreaterThan(up.w * 2);
    const [css] = read('<style>.a { font: bold 8px "Nowhere", Pacifico; fill: blue }</style><text class="a" y="50">Hallo</text>').items;
    expect(css).toMatchObject({ color: '#0000ff', words: { params: { font: 'Pacifico' } } });
    expect(css.words!.params.size).toBeCloseTo(8);
  });
  it('keeps lines, words of another style and line breaks of the source apart', () => {
    expect(words('<text x="5" y="20">\n   One\n   line  <tspan font-weight="bold">bold</tspan> on\n </text>')).toEqual(['One line ', 'bold', ' on']);
    const { items } = read('<text x="5" y="20" font-size="10"><tspan x="5">Top</tspan><tspan x="5" dy="1.2em">Low</tspan></text>');
    expect(items.map((i) => i.words!.params.text)).toEqual(['Top', 'Low']);
    expect(box(items[1]).y - box(items[0]).y).toBeCloseTo(12, 0);
    expect(words('<text x="0 20 40" y="20">abc</text>')).toEqual(['a', 'b', 'c']);
    const [a, b] = read('<text x="5" y="20" font-size="10" font-family="Fredoka">Wide<tspan fill="red">next</tspan></text>').items.map(box);
    expect(b.x).toBeGreaterThan(a.x + a.w - 0.5);
  });
  it('leaves hidden and empty text out and says when a font or a part is missing', () => {
    expect(words('<text visibility="hidden">a</text><text fill="none">b</text><text>  </text><text y="9" display="none">c</text>')).toEqual([]);
    expect(read('<text y="50" font-family="Surely Not Here">Hallo</text>').warnings).toEqual(['font']);
    expect(read('<text y="50" font-family="monospace">Hallo</text>').warnings).toEqual([]);
    expect(read('<path id="p" d="M0 0H9"/><text><textPath href="#p">Hallo</textPath></text>').warnings).toEqual(['text']);
    expect(importSvg('<svg xmlns="http://www.w3.org/2000/svg"><text>a</text></svg>').warnings).toEqual(['text']);
  });
  it('stays quick with a file made to be slow', () => {
    const t = Date.now();
    read(`<text>${'<tspan>'.repeat(300)}x${'</tspan>'.repeat(300)}</text>`);
    expect(read(`<text y="50" font-family="-v">${'ab '.repeat(20000)}</text>`).warnings).toContain('text');
    expect(Date.now() - t).toBeLessThan(15000);
  });
});
