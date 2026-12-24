import { beforeAll, describe, expect, it } from 'vitest';
import { FontLibrary } from '../src/engine/fonts';
import { boxOfContours, flatten, insideRings, polyArea, transformContours } from '../src/core/geometry';
import { applyCommand, DEFAULT_TEXT, emptyDoc, objectBox, units } from '../src/core/commands';
import { buildLabels, fillProject, findTemplate, fitName, nameTexts, parseNames, TEMPLATES } from '../src/core/labels';
import { objectContours } from '../src/core/shapes';
import { preflight } from '../src/core/preflight';
import { paintMotif, printSvg } from '../src/engine/render';
import type { Contour } from '../src/core/types';

const fonts = new FontLibrary();
beforeAll(() => fonts.ready);
const rings = (cs: Contour[]) => cs.map((c) => flatten(c, 0.02));
const holes = (cs: Contour[]) => { const r = rings(cs); return r.filter((q) => r.filter((p) => p !== q && insideRings(q[0][0], q[0][1], [p])).length % 2).length; };
const area = (cs: Contour[]) => { const r = rings(cs); return r.reduce((s, q) => s + Math.abs(polyArea(q)) * (r.filter((p) => p !== q && insideRings(q[0][0], q[0][1], [p])).length % 2 ? -1 : 1), 0); };

describe('stencil bridges', () => {
  it.each(['Fredoka', 'Bebas Neue', 'Pacifico', 'Lobster'])('leave no loose inside in %s', (font) => {
    for (const text of ['abdegopq', 'ABDOPQR', '04689&@%ß', 'Jörg\nÄnne']) {
      const plain = fonts.layout({ ...DEFAULT_TEXT, font, text }), tied = fonts.layout({ ...DEFAULT_TEXT, font, text, bridge: 1 });
      expect(holes(plain)).toBeGreaterThan(0);
      expect(holes(tied)).toBe(0);
      expect(area(tied)).toBeGreaterThan(area(plain) * 0.7);
      const a = boxOfContours(plain)!, b = boxOfContours(tied)!;
      expect(b.w).toBeCloseTo(a.w, 0);
      expect(b.h).toBeCloseTo(a.h, 0);
    }
  });
  it('change nothing without counters, and nothing when they are off', () => {
    const t = { ...DEFAULT_TEXT, font: 'Fredoka', text: 'LTVWM' };
    expect(fonts.layout({ ...t, bridge: 1 })).toEqual(fonts.layout(t));
    expect(fonts.layout({ ...t, text: 'aeo', bridge: 0 })).toEqual(fonts.layout({ ...t, text: 'aeo' }));
  });
});

describe('labels with names', () => {
  const { job } = emptyDoc();
  it('reads pasted lists', () => { expect(parseNames(' Anna\nSalz, grob\tOma Erna\n\nJörg ')).toEqual(['Anna', 'Salz, grob', 'Oma Erna', 'Jörg']); });
  it.each(TEMPLATES.filter((t) => t.group !== 'vinyl').map((t) => t.id))('%s: every name stays inside its field and the field inside the label', (id) => {
    const t = findTemplate(id)!;
    for (const name of ['Jo', 'Paul', 'Maximilian-Alexander', 'Oma Jutta', 'Ägypten Çelik']) {
      const f = fitName(name, t.slot, fonts.layout)!, b = boxOfContours(transformContours(f.contours, f.matrix))!;
      expect(b.w).toBeLessThanOrEqual(t.slot.w + 0.1);
      expect(b.h).toBeLessThanOrEqual(t.slot.h + 0.1);
      expect(b.x).toBeGreaterThan(1.5);
      expect(b.x + b.w).toBeLessThan(t.w - 1.5);
      expect(b.y).toBeGreaterThan(1);
      expect(b.y + b.h).toBeLessThan(t.h - 1);
    }
  });
  it('makes sheets that pass the check, with every motif', () => {
    const ids = TEMPLATES.filter((t) => t.group !== 'vinyl').map((t) => t.id), docs = buildLabels(ids.map((template) => ({ template, name: 'Karen' })), 50, fonts.layout, job, 'Schilder');
    expect(docs.length).toBe(Math.ceil(ids.length / 12));
    expect(docs[1].name).toBe(`Schilder 2/${docs.length}`);
    for (const d of docs) {
      expect(preflight(d).filter((i) => i.level !== 'info')).toEqual([]);
      expect(d.job.regmarks).toBe(true);
      expect(printSvg(d)).toContain('#ffffff');
      for (const u of units(d.objects)) { const b = objectBox(u.find((o) => o.layerId === 'cut')!)!; expect(Math.max(b.w, b.h)).toBeCloseTo(50, 0); expect(u.filter((o) => o.type === 'text')).toHaveLength(1); }
    }
    expect(docs.flatMap((d) => units(d.objects))).toHaveLength(ids.length);
  });
  it('repeats labels and writes a second line where there is room', () => {
    const [d] = buildLabels([{ template: 'etikett-kirsche', name: 'Kirsche', line2: '2026', count: 3 }, { template: 'katze', name: 'Minka', line2: '2026' }], 50, fonts.layout, job, 'x'), us = units(d.objects);
    expect(us.map((u) => u.filter((o) => o.type === 'text').map((o) => o.name))).toEqual([['Kirsche', '2026'], ['Kirsche', '2026'], ['Kirsche', '2026'], ['Minka']]);
    expect(() => buildLabels([{ template: 'katze', name: 'A', count: 301 }], 50, fonts.layout, job, 'x')).toThrow('300');
    for (const t of TEMPLATES.filter((x) => x.sub)) for (const s of ['2026', 'Mindestens haltbar bis Dezember 2027']) {
      const f = fitName(s, t.sub!, fonts.layout)!, b = boxOfContours(transformContours(f.contours, f.matrix))!;
      expect(b.w).toBeLessThanOrEqual(t.sub!.w + 0.1); expect(b.y + b.h).toBeLessThan(t.h - 1); expect(b.y, t.id).toBeGreaterThan(t.slot.y);
      expect(t.slot.y + t.slot.h / 2, t.id).toBeLessThanOrEqual(t.sub!.y - t.sub!.h / 2 + 0.6);
    }
  });
  it('prints in colour with a picture that project files accept', () => {
    const [d] = buildLabels([{ template: 'hund', name: 'Bello' }, { template: 'folie', name: 'x' }].slice(0, 1), 50, fonts.layout, job, 'x', paintMotif), o = d.objects.find((x) => x.type === 'image')!;
    expect(o.type === 'image' && o.image.href).toMatch(/^data:image\/png;base64,/);
    const png = Buffer.from((o as { image: { href: string } }).image.href.split(',')[1], 'base64');
    expect(Math.max(png.readUInt32BE(16), png.readUInt32BE(20))).toBeGreaterThan(1150);
    expect(printSvg(d)).toContain('<image');
    expect(preflight(d).filter((i) => i.level !== 'info')).toEqual([]);
    expect(TEMPLATES.filter((t) => t.group !== 'vinyl' && !t.art)).toEqual([]);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });
  it('keeps the name in place when it is edited later', () => {
    const [d] = buildLabels([{ template: 'kugel', name: 'Paul' }], 50, fonts.layout, job, 'x'), text = d.objects.find((o) => o.type === 'text')!, before = objectBox(text)!;
    const after = applyCommand(d, { type: 'text', id: text.id, patch: { text: 'Paula' } }, { layoutText: fonts.layout }).doc.objects.find((o) => o.id === text.id)!, b = objectBox(after)!;
    expect(b.x + b.w / 2).toBeCloseTo(before.x + before.w / 2, -1);
  });
  it('cuts vinyl names, with a border in a second colour', () => {
    const [d] = buildLabels(['Anna', 'Ben'].map((name) => ({ name, template: 'folie-rand' })), 80, fonts.layout, job, 'x');
    expect(d.job).toMatchObject({ regmarks: false, separate: true, materialId: 'vinyl-gloss' });
    expect(d.layers).toHaveLength(2);
    expect(preflight(d).filter((i) => i.level !== 'info')).toEqual([]);
  });
  it('explains what does not work', () => {
    expect(() => buildLabels([], 50, fonts.layout, job, 'x')).toThrow('Texte');
    expect(() => buildLabels([{ template: 'nope', name: 'A' }], 50, fonts.layout, job, 'x')).toThrow('nope');
    expect(() => buildLabels([{ template: 'kugel', name: 'A' }], 270, fonts.layout, job, 'x')).toThrow('größer als das Blatt');
    expect(() => buildLabels([{ template: 'kugel', name: 'A' }, { template: 'folie', name: 'A' }], 50, fonts.layout, job, 'x')).toThrow('Folie');
  });
  it('fills any project with names and leaves it untouched', () => {
    const ctx = { layoutText: fonts.layout };
    let doc = emptyDoc('Marmelade');
    doc = applyCommand(doc, { type: 'add', objects: [{ type: 'shape', shape: { kind: 'rect', w: 60, h: 30, radius: 4 }, matrix: [1, 0, 0, 1, 80, 80] }, { type: 'text', text: { ...DEFAULT_TEXT, text: 'Erdbeere', size: 10 }, matrix: [1, 0, 0, 1, 62, 82] }, { type: 'text', text: { ...DEFAULT_TEXT, text: '2026', size: 5 }, matrix: [1, 0, 0, 1, 75, 92] }] }, ctx).doc;
    const copy = JSON.stringify(doc);
    expect(nameTexts(doc).map((x) => x.text)).toEqual(['Erdbeere', '2026']);
    const [d] = fillProject(doc, undefined, ['Kirsche', 'Johannisbeere mit Vanille', 'Quitte'], fonts.layout, 'Voll'), us = units(d.objects);
    expect(us).toHaveLength(3);
    for (const u of us) {
      const [r, t, y] = u.map((o) => boxOfContours(objectContours(o))!);
      expect(u).toHaveLength(3);
      expect(t.x).toBeGreaterThan(r.x); expect(t.x + t.w).toBeLessThan(r.x + r.w); expect(y.y).toBeGreaterThan(t.y);
    }
    expect(preflight(d).filter((i) => i.level === 'error')).toEqual([]);
    expect(JSON.stringify(doc)).toBe(copy);
    expect(() => fillProject(emptyDoc(), undefined, ['A'], fonts.layout, 'x')).toThrow('keinen Text');
  });
});
