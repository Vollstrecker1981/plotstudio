import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { FontLibrary } from '../src/engine/fonts';
import { boxOfContours, flatten, polyArea, polyToContour, transformContours, translate } from '../src/core/geometry';
import { booleanRings } from '../src/core/boolean';
import { applyCommand, DEFAULT_TEXT, emptyDoc, objectBox } from '../src/core/commands';
import { shapeContours, objectContours } from '../src/core/shapes';
import { knockOut, overlaps } from '../src/core/knockout';
import { forRun, runLayers } from '../src/core/region';
import { buildPlan } from '../src/core/plan';
import { preflight } from '../src/core/preflight';
import { motifFilms, searchMotifs, type MotifData } from '../src/core/motifs';
import { TEES, TEE_FIELDS, teeDoc, teePicture, teeSpec } from '../src/core/tees';
import { parsePlayers, teamDocs } from '../src/core/team';
import { findMaterial } from '../src/core/materials';
import { pressFilms, pressOf, pressSteps } from '../src/core/press';
import { findShirt, pressBox, SHIRTS, wearers } from '../src/core/shirt';
import type { Contour, Doc, TextParams } from '../src/core/types';

const fonts = new FontLibrary(), motifs: MotifData[] = JSON.parse(gunzipSync(readFileSync(new URL('../assets/motifs.json.gz', import.meta.url))).toString()), byId = new Map(motifs.map((m) => [m.id, m])), motif = (id: string) => byId.get(id);
beforeAll(() => fonts.ready);
const area = (cs: Contour[]) => Math.abs(booleanRings('union', cs, []).reduce((s, p) => s + polyArea(p), 0));
const common = (a: Contour[], b: Contour[]) => area(booleanRings('intersect', a, [b]).map((p) => polyToContour(p, true)));
const square = (x: number, s: number): Contour[] => transformContours(shapeContours({ kind: 'rect', w: s, h: s, radius: 0 }), translate(x, 100));
const layerArt = (d: Doc, id: string) => d.objects.filter((o) => o.layerId === id).flatMap(objectContours);
const job = emptyDoc().job;

describe('text along a line', () => {
  const t = (p: Partial<TextParams>) => fonts.layout({ ...DEFAULT_TEXT, font: 'Bebas Neue', text: 'IIIIIIIIIIII', size: 20, weld: false, align: 'center', ...p });
  const feet = (cs: Contour[]) => cs.flatMap((c) => flatten(c, 0.05));
  it('puts letters on the outside of a circle, or upright on its lower half', () => {
    const r = (cs: Contour[]) => feet(cs).map(([x, y]) => Math.hypot(x, y)), top = t({ path: { kind: 'circle', d: 100 } }), low = t({ path: { kind: 'circle', d: 100, bottom: true } });
    expect(Math.min(...r(top))).toBeGreaterThan(49.5); expect(boxOfContours(top)!.y).toBeLessThan(-60);
    expect(Math.max(...r(low))).toBeLessThan(50.5); expect(boxOfContours(low)!.y).toBeGreaterThan(0);
  });
  it('rides up and down on a wave, starting where a straight line starts', () => {
    const b = boxOfContours(t({ path: { kind: 'wave', height: 30, length: 60 } }))!, s = boxOfContours(t({}))!;
    expect(b.h).toBeGreaterThan(s.h + 20); expect(b.w).toBeLessThan(s.w); expect(b.x + b.w / 2).toBeCloseTo(0, -1);
  });
  it('follows any line, reads left to right whichever way it was drawn, and has another side', () => {
    const a = t({ path: { kind: 'own', d: 'M0 0L300 0' } }), b = t({ path: { kind: 'own', d: 'M300 0L0 0' } }), c = t({ path: { kind: 'own', d: 'M0 0L300 0', flip: true } });
    expect(boxOfContours(a)).toEqual(boxOfContours(b)); expect(boxOfContours(a)!.y + boxOfContours(a)!.h).toBeCloseTo(0, 1); expect(boxOfContours(c)!.y).toBeCloseTo(0, 1);
    expect(boxOfContours(t({ path: { kind: 'own', d: 'M0 0L300 0', gap: 5, shift: 10 } }))!.x - boxOfContours(a)!.x).toBeCloseTo(10, 1);
  });
  it('stays straight when the line is unusable', () => { expect(t({ path: { kind: 'own', d: 'M1 1' } })).toEqual(t({})); });
  it('uses up an open line, keeps a closed shape and makes long text fit', () => {
    const ctx = { layoutText: fonts.layout }, open = applyCommand(emptyDoc(), { type: 'add', objects: [{ type: 'text', text: { text: 'Ein ziemlich langer Text', font: 'Fredoka', size: 30 } as never }, { type: 'path', contours: [{ closed: false, nodes: [{ x: 10, y: 50 }, { x: 110, y: 50 }] }] }, { type: 'shape', shape: { kind: 'ellipse', w: 80, h: 80 } }] }, ctx).doc, [text, line, ring] = open.objects;
    const a = applyCommand(open, { type: 'along', id: text.id, shape: line.id }, ctx).doc;
    expect(a.objects.map((o) => o.id)).toEqual([text.id, ring.id]);
    const b = objectBox(a.objects[0])!; expect(b.x).toBeGreaterThan(9); expect(b.x + b.w).toBeLessThan(111);
    const c = applyCommand(open, { type: 'along', id: text.id, shape: ring.id }, ctx).doc;
    expect(c.objects).toHaveLength(3); expect(common(objectContours(c.objects[0]), objectContours(ring))).toBeLessThan(1);
  });
  it('stays in place when the kind of line changes', () => {
    const ctx = { layoutText: fonts.layout }, d = applyCommand(emptyDoc(), { type: 'add', objects: [{ type: 'text', matrix: translate(80, 90), text: { text: 'Hallo', size: 30 } as never }] }, ctx).doc, mid = (x: Doc) => { const b = objectBox(x.objects[0])!; return [b.x + b.w / 2, b.y + b.h / 2]; };
    const e = applyCommand(d, { type: 'text', id: d.objects[0].id, patch: { path: { kind: 'circle', d: 60 } } }, ctx).doc;
    expect(mid(e)[0]).toBeCloseTo(mid(d)[0], 3); expect(mid(e)[1]).toBeCloseTo(mid(d)[1], 3);
  });
});

describe('cutting out overlaps', () => {
  const doc = (): Doc => { const d = emptyDoc(), layer = (id: string) => ({ id, name: id, color: '#d6006d', action: 'cut' as const, visible: true, locked: false }), o = (id: string, layerId: string, contours: Contour[]) => ({ id, name: id, layerId, type: 'path' as const, matrix: translate(50, 0), contours }); return { ...d, layers: [layer('top'), layer('low')], objects: [o('a', 'top', square(50, 40)), o('b', 'low', square(50, 80))], job: { ...d.job, separate: true, knockout: 1 } }; };
  it('leaves only an edge of the lower film under the upper one, and the design alone', () => {
    const d = doc(), k = knockOut(d);
    expect(overlaps(d)).toBe(true);
    expect(area(layerArt(k, 'top'))).toBeCloseTo(1600, 0);
    expect(area(layerArt(k, 'low'))).toBeCloseTo(6400 - 38 * 38, 0);
    expect(area(layerArt(d, 'low'))).toBeCloseTo(6400, 0);
  });
  it('counts when a single colour is cut, although the other one is hidden then', () => {
    const p = buildPlan(forRun(doc(), 'low')); expect(p.steps).toHaveLength(1); expect(p.steps[0].paths).toHaveLength(2);
    expect(buildPlan(forRun({ ...doc(), job: { ...doc().job, knockout: undefined } }, 'low')).steps[0].paths).toHaveLength(1);
  });
  it('leaves lines alone that are too thin to hold two edges', () => {
    const d = doc(); d.objects[0] = { ...d.objects[0], contours: transformContours(shapeContours({ kind: 'rect', w: 60, h: 1.5, radius: 0 }), translate(50, 100)) } as never;
    expect(area(layerArt(knockOut(d), 'low'))).toBeCloseTo(6400, 0);
  });
  it('has nothing to do side by side or when everything is cut in one go', () => {
    const d = doc(), one = { ...d, job: { ...d.job, separate: false } }; expect(knockOut(one)).toBe(one);
    d.objects[0] = { ...d.objects[0], matrix: translate(200, 0) }; expect(overlaps(d)).toBe(false); expect(knockOut(d).objects).toEqual(d.objects);
  });
});

describe('motifs', () => {
  it('has a name in both languages and a drawing for each, without doubles', () => {
    expect(motifs.length).toBeGreaterThan(1400); expect(byId.size).toBe(motifs.length);
    expect(motifs.filter((m) => !m.de || !m.en || m.d.length < 20)).toEqual([]);
  });
  it('is found in German and English, with and without umlauts', () => {
    expect(searchMotifs(motifs, 'Hund', null, 'de').slice(0, 5).map((m) => m.id)).toContain('dog'); expect(searchMotifs(motifs, 'Hund', null, 'de').slice(0, 5).map((m) => m.id)).not.toContain('hundred-points');
    expect(searchMotifs(motifs, 'dog')[0].id).toMatch(/dog/); expect(searchMotifs(motifs, 'fussball').map((m) => m.id)).toContain('soccer-ball'); expect(searchMotifs(motifs, 'xyzzy')).toEqual([]);
  });
  it.each(['unicorn', 'sauropod', 'rocket', 'dog', 'pizza', 'butterfly'])('becomes at most three films without gaps: %s', (id) => {
    const f = motifFilms(motif(id)!);
    expect(f.length).toBeGreaterThan(1); expect(f.length).toBeLessThanOrEqual(3); expect(new Set(f.map((x) => x.color)).size).toBe(f.length);
    // Together they cover what the coloured picture covers.
    const all = booleanRings('union', f[0].contours, f.slice(1).map((x) => x.contours)).map((p) => polyToContour(p, true)), b = boxOfContours(all)!;
    expect(b.w).toBeGreaterThan(40); expect(common(f[0].contours, f[f.length - 1].contours) + area(f[f.length - 1].contours)).toBeGreaterThan(area(all) * 0.3);
  });
});

describe('T-shirt templates', () => {
  it.each(TEES.map((x) => x.id))('%s can be made and cut', (id) => {
    const x = TEES.find((t) => t.id === id)!;
    for (const lang of ['de', 'en'] as const) {
      const d = teeDoc({ ...teeSpec(x, lang), width: x.place === 'left' ? 90 : 250 }, fonts.layout, motif, job, '12x12', 'Test');
      expect(d.job).toMatchObject({ mirror: true, materialId: 'htv-smooth', separate: d.layers.length > 1, shirt: { color: x.shirt } });
      expect(runLayers(d)).toHaveLength(d.layers.length);
      for (const l of d.layers) expect(preflight(forRun(d, d.job.separate ? l.id : null)).filter((i) => i.level === 'error').map((i) => i.id)).toEqual([]);
      expect(d.objects.filter((o) => o.type === 'text').length).toBeLessThanOrEqual(TEE_FIELDS[x.layout].texts.length);
    }
  });
  it('gives parts of one colour a common film and keeps them apart', () => {
    const x = TEES.find((t) => t.id === 'mama')!, two = teePicture(teeSpec(x, 'de'), fonts.layout, motif), one = teePicture({ ...teeSpec(x, 'de'), colors: { shape: '#ffffff', text: '#ffffff' } }, fonts.layout, motif);
    expect(two.films).toHaveLength(2); expect(one.films).toHaveLength(1); expect(two.films[0].roles).toEqual(['text']);
    const d = teeDoc({ ...teeSpec(x, 'de'), colors: { shape: '#ffffff', text: '#ffffff' } }, fonts.layout, motif, job, '12x12', 'x'), heart = d.objects.find((o) => o.name === 'Herz')!;
    for (const o of d.objects) if (o !== heart) expect(common(objectContours(o), objectContours(heart))).toBeLessThan(0.01);
  });
  it('never puts an area above the writing on it, even if the motif has its colour', () => {
    const p = teePicture(teeSpec(TEES.find((t) => t.id === 'grad')!, 'de'), fonts.layout, motif);
    expect(p.films.findIndex((f) => f.roles.includes('text'))).toBeLessThan(p.films.findIndex((f) => f.roles.includes('shape')));
  });
  it('says what is wrong with an empty design', () => { expect(() => teePicture({ template: 'mama', texts: [] }, fonts.layout, motif)).not.toThrow(); expect(() => teePicture({ template: 'coffee', texts: ['', '', ''], motif: null }, fonts.layout, motif)).toThrow(/leer/); });
});

describe('names and numbers', () => {
  it('reads lists the way people write them', () => {
    expect(parsePlayers('Emma, 7, 128\nLukas;10;L\nJana\t23\nTom 4 XL\nAnna Lena\n\n12')).toEqual([
      { name: 'Emma', number: '7', size: '122/128' }, { name: 'Lukas', number: '10', size: 'L' }, { name: 'Jana', number: '23', size: '' }, { name: 'Tom', number: '4', size: 'XL' }, { name: 'Anna Lena', number: '', size: '' }, { name: '', number: '12', size: '' }]);
    expect(parsePlayers('Emma, 128')).toEqual([{ name: 'Emma', number: '', size: '122/128' }]);
  });
  it('knows every size by its name', () => { for (const s of SHIRTS) expect(findShirt(s.id)).toBe(s); expect(findShirt('2xl')?.id).toBe('XXL'); expect(findShirt('77')).toBeUndefined(); });
  it('fills sheets with everything on them, smaller for children', () => {
    const q = { players: parsePlayers('Emma,7,128\nLukas,10,L\nMia,3,128\nBen,5,128'), font: 'Bebas Neue', color: '#ffffff', border: '#111111', height: 120 }, docs = teamDocs(q, fonts.layout, job, '12x12', 'Team');
    const all = docs.flatMap((d) => d.objects), h = (n: string) => objectBox(all.find((o) => o.type === 'text' && o.text.text === n)!)!.h;
    expect(all).toHaveLength(16); expect(docs.length).toBeLessThan(4); expect(h('10')).toBeGreaterThan(h('7') * 1.3);
    for (const d of docs) for (const l of d.layers) expect(preflight(forRun(d, l.id)).filter((i) => i.level === 'error')).toEqual([]);
  });
  it('makes a number fit a small mat instead of failing', () => {
    const [d] = teamDocs({ players: [{ name: 'Maximiliane', number: '88', size: '3XL' }], font: 'Alfa Slab One', color: '#ffffff', height: 400 }, fonts.layout, job, '8.5x12', 'T');
    expect(preflight(d).filter((i) => i.level === 'error')).toEqual([]);
  });
});

describe('several shirts on one piece of film', () => {
  const q = { players: parsePlayers('Laurenz,10,XS\nPeter,1,XS\nKaren,2,128'), font: 'Permanent Marker', color: '#ffffff', border: '#111111', height: 200 };
  it('cuts from the roll without a mat, only as long as needed', () => {
    const [d, ...more] = teamDocs(q, fonts.layout, job, { w: 300, l: 3000 }, 'T'), b = pressBox(d.objects)!;
    expect(more).toEqual([]); expect(d.job).toMatchObject({ mat: 'none', media: { w: 300 }, separate: true, colorMarks: false });
    expect(d.job.media.h).toBeLessThan(b.y + b.h + 25); expect(d.job.media.h).toBeGreaterThan(b.y + b.h);
    for (const l of d.layers) expect(preflight(forRun(d, l.id)).filter((i) => i.level !== 'info').map((i) => i.id)).toEqual([]);
  });
  it('splits the roll at the longest piece and keeps every shirt whole and apart', () => {
    const docs = teamDocs(q, fonts.layout, job, { w: 300, l: 500 }, 'T'); expect(docs.length).toBeGreaterThan(1);
    for (const d of docs) { expect(d.job.media.h).toBeLessThanOrEqual(500); expect(preflight(forRun(d, d.layers[0].id)).filter((i) => i.level === 'error')).toEqual([]); }
    expect(docs.flatMap((d) => d.objects)).toHaveLength(12);
  });
  it('puts small ones beside each other', () => {
    const small = { ...q, players: parsePlayers('1\n2\n3\n4\n5\n6'), border: null, height: 60 }, [d] = teamDocs(small, fonts.layout, job, { w: 300, l: 1000 }, 'T'), b = d.objects.map((o) => objectBox(o)!);
    expect(d.job.media.h).toBeLessThan(100);
    b.forEach((p, i) => b.slice(i + 1).forEach((r) => expect(p.x + p.w <= r.x || r.x + r.w <= p.x || p.y + p.h <= r.y || r.y + r.h <= p.y).toBe(true)));
  });
  it('knows which part belongs to whom, also when something is added', () => {
    const [d] = teamDocs(q, fonts.layout, job, { w: 300, l: 3000 }, 'T'), w = wearers(d);
    expect(w.map((x) => [x.label, x.size, x.objects.length])).toEqual([['Laurenz 10', 'XS', 4], ['Peter 1', 'XS', 4], ['Karen 2', '122/128', 4]]);
    const at = pressBox(w[1].objects)!, more = { ...d, objects: [...d.objects, { id: 'ball', name: 'Ball', layerId: d.layers[0].id, type: 'path' as const, matrix: translate(at.x, at.y + at.h - 100), contours: square(0, 10) }] };
    expect(wearers(more).map((x) => x.objects.length)).toEqual([4, 5, 4]);
  });
  it('sees one shirt in every other design', () => {
    for (const x of TEES) expect(wearers(teeDoc(teeSpec(x, 'de'), fonts.layout, motif, job, '12x12', 'x'))).toEqual([]);
  });
});

describe('pressing', () => {
  it('starts with the lowest film and ends with the full time', () => {
    const d = teeDoc(teeSpec(TEES[0], 'de'), fonts.layout, motif, job, '12x12', 'x'), m = findMaterial('htv-smooth'), s = pressSteps(m, pressOf(m)!, pressFilms(d), true), f = s.filter((x) => x.film);
    expect(f.map((x) => x.film!.id)).toEqual([...d.layers].reverse().map((l) => l.id)); expect(f[0].text.de).toContain('4 Sekunden'); expect(f[f.length - 1].text.de).toContain('15 Sekunden');
    expect(s.map((x) => x.text.de + x.text.en).join()).not.toMatch(/undefined|object Object/);
  });
  it('is only offered for film, with values of one’s own first', () => {
    expect(pressOf(findMaterial('vinyl-gloss'))).toBeNull(); expect(pressOf({ ...findMaterial('htv-flock'), press: { temp: 140, time: 9, peel: 'hot' } })).toEqual({ temp: 140, time: 9, peel: 'hot' });
  });
});
