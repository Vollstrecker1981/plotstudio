import { beforeAll, describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, objectBox, type Command } from '../src/core/commands';
import { boxOfContours, translate, unionBox } from '../src/core/geometry';
import { canPick, cleanText, follow } from '../src/core/letters';
import { buildPlan } from '../src/core/plan';
import type { Doc, TextParams } from '../src/core/types';
import { FontLibrary } from '../src/engine/fonts';

const fonts = new FontLibrary();
beforeAll(() => fonts.ready);
const run = (d: Doc, ...l: Command[]) => l.reduce((x, c) => applyCommand(x, c, { layoutText: fonts.layout }).doc, d);
const start = (text: Partial<TextParams> = {}) => run(emptyDoc(), { type: 'add', objects: [{ type: 'text', matrix: translate(20, 80), text: { font: 'Fredoka', text: 'Mia', size: 40, ...text } as TextParams }] });
const texts = (d: Doc) => d.objects.map((o) => (o as { text: TextParams }).text);
const box = (d: Doc, i: number) => boxOfContours(fonts.letters(texts(d)[0]).find((l) => l.i === i)!.contours)!;
const id = (d: Doc) => d.objects[0].id;
const RED = { color: '#d4202f', name: 'Rot' };

describe('single letters', () => {
  it('lays out a text with plain letters exactly like before', () => {
    for (const t of [{}, { bend: 90 }, { path: { kind: 'circle', d: 80 } as const }, { text: 'Zwei\nZeilen', align: 'center' as const }]) {
      const a = texts(start(t))[0], b = fonts.letters(a).flatMap((l) => l.contours), whole = boxOfContours(fonts.layout({ ...a, weld: false }))!, parts = boxOfContours(b)!;
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(parts[k]).toBeCloseTo(whole[k], 6);
    }
  });
  it('moves, resizes and turns one letter, and the text can still be changed', () => {
    const d = start(), up = run(d, { type: 'letters', id: id(d), set: { 1: { dx: 0.1, dy: -0.25 } } });
    expect(box(up, 1).x - box(d, 1).x).toBeCloseTo(4); expect(box(up, 1).y - box(d, 1).y).toBeCloseTo(-10); expect(box(up, 2).x).toBeCloseTo(box(d, 2).x);
    const big = run(d, { type: 'letters', id: id(d), set: { 0: { scale: 2 } } });
    expect(box(big, 0).h).toBeCloseTo(2 * box(d, 0).h); expect(box(big, 0).y + box(big, 0).h).toBeCloseTo(2 * (box(d, 0).y + box(d, 0).h)); expect(box(big, 1).x).toBeGreaterThan(box(d, 1).x + 10);
    const turned = run(d, { type: 'letters', id: id(d), set: { 0: { angle: 90 } } });
    expect(box(turned, 0).w).toBeCloseTo(box(d, 0).h); expect(box(turned, 0).x + box(turned, 0).w / 2).toBeCloseTo(box(d, 0).x + box(d, 0).w / 2);
    const longer = run(up, { type: 'text', id: id(d), patch: { text: 'Für Mia' } });
    expect(texts(longer)[0].letters).toEqual({ 5: { dx: 0.1, dy: -0.25 } });
    expect(texts(run(up, { type: 'text', id: id(d), patch: { size: 80 } }))[0].letters).toEqual({ 1: { dx: 0.1, dy: -0.25 } });
    expect(texts(run(up, { type: 'letters', id: id(d), set: { 1: null } }))[0]).toEqual(texts(d)[0]);
  });
  it('keeps the look of a letter while the text around it changes', () => {
    expect(follow('Mia', 'Mira')).toEqual([0, 1, null, 2]); expect(follow('Mia', 'Mio')).toEqual([0, 1, 2]); expect(follow('Mia', 'ia')).toEqual([1, 2]); expect(follow('Mia', 'Mia')).toEqual([0, 1, 2]); expect(follow('Mia', 'Ben')).toEqual([null, null, null]);
    expect(cleanText({ ...texts(start())[0], letters: { 0: { scale: NaN }, 1: { dx: 1e9 }, 7: { dx: 1 }, x: { dx: 1 } } as never }).letters).toEqual({ 1: { dx: 50 } });
    expect([canPick('Mia'), canPick('  '), canPick('سلام')]).toEqual([true, false, false]);
  });
  it('cuts a coloured letter from its own film and keeps it part of the text', () => {
    const d = start(), before = unionBox(d.objects.map(objectBox))!, two = run(d, { type: 'letters', id: id(d), at: [1], to: RED });
    expect(two.layers.map((l) => [l.name, l.color])).toEqual([['Motiv', d.layers[0].color], ['Rot', '#d4202f']]);
    expect(texts(two).map((t) => t.only)).toEqual([[0, 2], [1]]); expect(two.objects[0].groupId).toBeTruthy(); expect(two.objects[1].groupId).toBe(two.objects[0].groupId);
    const after = unionBox(two.objects.map(objectBox))!; for (const k of ['x', 'y', 'w', 'h'] as const) expect(after[k]).toBeCloseTo(before[k], 6);
    expect(buildPlan(two).steps.map((s) => s.paths.length).sort()).toEqual([2, 3]);
    // Another colour that has a layer already does not make a second one.
    const three = run(two, { type: 'letters', id: two.objects[1].id, at: [2], to: RED });
    expect(three.layers).toHaveLength(2); expect(texts(three).map((t) => t.only)).toEqual([[0], [1, 2]]);
    // Both parts follow the text, a new letter takes the colour of the one before it.
    const more = run(two, { type: 'text', id: two.objects[1].id, patch: { text: 'Miia', size: 60 } });
    expect(texts(more).map((t) => [t.text, t.size, t.only])).toEqual([['Miia', 60, [0, 3]], ['Miia', 60, [1, 2]]]);
    expect(texts(run(two, { type: 'text', id: id(d), patch: { text: 'Ma' } }))).toEqual([{ ...texts(d)[0], text: 'Ma' }]);
    // Back on the first film it is one plain text again.
    const back = run(two, { type: 'letters', id: id(two), at: [1], to: { layerId: two.layers[0].id } });
    expect(texts(back)).toEqual(texts(d)); expect(back.objects[0].groupId).toBeUndefined();
    const all = run(two, { type: 'update', ids: two.objects.map((o) => o.id), patch: { layerId: two.layers[1].id } });
    expect(texts(all)).toEqual(texts(d)); expect(all.objects[0].layerId).toBe(two.layers[1].id);
  });
  it('moves both parts together to another line, and copies are texts of their own', () => {
    const d = start(), two = run(d, { type: 'letters', id: id(d), at: [1], to: RED }), wave = { kind: 'wave', height: 10, length: 60 } as const;
    const a = unionBox(run(d, { type: 'text', id: id(d), patch: { path: wave } }).objects.map(objectBox))!, b = unionBox(run(two, { type: 'text', id: id(two), patch: { path: wave } }).objects.map(objectBox))!;
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(b[k]).toBeCloseTo(a[k], 1);
    const copy = run(two, { type: 'duplicate', ids: two.objects.map((o) => o.id), dx: 0, dy: 60 }), l = texts(copy);
    expect(l[2].link).toBe(l[3].link); expect(l[2].link).not.toBe(l[0].link);
    expect(texts(run(copy, { type: 'text', id: copy.objects[2].id, patch: { text: 'Mio' } })).map((t) => t.text)).toEqual(['Mia', 'Mia', 'Mio', 'Mio']);
    const pasted = run(two, { type: 'add', objects: two.objects.map((o) => ({ ...o, id: undefined }) as never), layers: two.layers });
    expect(texts(pasted)[2].link).toBe(texts(pasted)[3].link); expect(new Set(texts(pasted).map((t) => t.link)).size).toBe(2); expect(pasted.objects).toHaveLength(4);
  });
  it('takes joined signs apart, spaces and line breaks count', () => {
    const d = start({ text: 'fi A\nB', font: 'Fredoka' }), two = run(d, { type: 'letters', id: id(d), at: [3, 5], to: RED });
    expect(texts(two).map((t) => t.only)).toEqual([[0, 1, 2, 4], [3, 5]]); expect(fonts.letters(texts(two)[0]).map((l) => l.i)).toEqual([0, 1, 3, 5]);
    expect(run(two, { type: 'letters', id: id(d), at: [0, 1], to: RED }).objects).toHaveLength(1);
  });
});

describe('labels from a text with a coloured initial', () => {
  it('gives every name its own initial in that colour', async () => {
    const { fillProject } = await import('../src/core/labels'), d = start(), two = run(d, { type: 'letters', id: id(d), at: [0], to: RED });
    const [sheet] = fillProject(two, undefined, ['Ben', 'Valentina'], fonts.layout, 'Namen'), l = texts(sheet);
    expect(l.map((t) => [t.text, t.only]).sort()).toEqual([['Ben', [0]], ['Ben', [1, 2]], ['Valentina', [0]], ['Valentina', [1, 2, 3, 4, 5, 6, 7, 8]]]);
    expect(new Set(l.map((t) => t.link)).size).toBe(2);
    expect(l.filter((t) => t.text === 'Valentina')[0].size).toBeLessThan(40);
  });
});

describe('film view', () => {
  it('shows film only where film is cut, glitter by layer or material, and a line that can be seen', async () => {
    const { cutLine, filmDoc, glitters, showsFilm } = await import('../src/core/films'), d = start(), [l] = d.layers;
    expect(filmDoc(emptyDoc())).toBe(false); expect([filmDoc(d), showsFilm(d, l), glitters(d, l)]).toEqual([true, true, false]);
    expect(glitters({ ...d, job: { ...d.job, materialId: 'vinyl-glitter' } }, l)).toBe(true); expect(glitters({ ...d, job: { ...d.job, materialId: 'vinyl-glitter' } }, { ...l, finish: 'plain' })).toBe(false); expect(glitters(d, { ...l, finish: 'glitter' })).toBe(true);
    // A line around something printed cuts paper, not film.
    expect(filmDoc({ ...d, layers: [l, { ...l, id: 'p', action: 'print' }], objects: [...d.objects, { ...d.objects[0], id: 'q', layerId: 'p' }] })).toBe(false);
    expect([cutLine('#1ba7a6'), cutLine('#ffffff'), cutLine('#111111')]).toEqual(['#e5202b', '#e5202b', '#e5202b']); expect(cutLine('#d4202f')).not.toBe('#e5202b');
  });
});
