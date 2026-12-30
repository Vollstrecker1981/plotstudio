import { describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, movable, objectBox, selectionBox, type Command, type CommandContext, type NewObject } from '../src/core/commands';
import { booleanRings, ringsArea } from '../src/core/boolean';
import { boxOfContours, parsePath, translate } from '../src/core/geometry';
import { objectContours } from '../src/core/shapes';
import { preflight } from '../src/core/preflight';
import type { Doc, JobSetup, Matrix } from '../src/core/types';

/** A text is a box: one em wide per letter, one em high, baseline at 0. */
const ctx: CommandContext = { layoutText: (t) => parsePath(`M0 ${-t.size}H${t.text.length * t.size}V0H0Z`) };
const freeze = <T,>(o: T): T => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
/** Applies commands to a frozen document, so any mutation of the input throws. */
function apply(doc: Doc, ...cmds: Command[]) {
  let d = doc;
  const created: string[] = [];
  for (const c of cmds) {
    const before = JSON.stringify(d);
    const r = applyCommand(freeze(d), c, ctx);
    expect(JSON.stringify(d)).toBe(before);
    d = r.doc; created.push(...r.created);
  }
  return { doc: d, created };
}
/** rect with its top left corner at x/y */
const rect = (x: number, y: number, w = 10, h = w, extra: Partial<NewObject> = {}): NewObject =>
  ({ type: 'shape', shape: { kind: 'rect', w, h, radius: 0 }, matrix: translate(x + w / 2, y + h / 2), ...extra }) as NewObject;
const path = (d: string, extra: Partial<NewObject> = {}): NewObject => ({ type: 'path', contours: parsePath(d), ...extra }) as NewObject;
const make = (...objects: NewObject[]) => { const r = apply(emptyDoc(), { type: 'add', objects }); return { doc: r.doc, ids: r.created }; };
const box = (doc: Doc, id: string) => objectBox(doc.objects.find((o) => o.id === id)!)!;
const xy = (doc: Doc, id: string) => { const b = box(doc, id); return [+b.x.toFixed(3), +b.y.toFixed(3)]; };
const area = (doc: Doc, id: string) => ringsArea(booleanRings('union', objectContours(doc.objects.find((o) => o.id === id)!), []));

describe('applyCommand', () => {
  it('add: every type, default layer, invalid matrix rejected', () => {
    const { doc, ids } = make(rect(1, 2), { type: 'text', text: { text: 'ab', size: 10 } } as NewObject, path('M0 0H5V5Z', { layerId: 'nope' }), { type: 'image', image: { href: 'data:image/png;base64,AA', w: 4, h: 3 } });
    expect(doc.objects.map((o) => o.type)).toEqual(['shape', 'text', 'path', 'image']);
    expect(doc.objects.every((o) => o.layerId === 'cut')).toBe(true);
    expect(box(doc, ids[0])).toEqual({ x: 1, y: 2, w: 10, h: 10 });
    expect(box(doc, ids[1])).toEqual({ x: 0, y: -10, w: 20, h: 10 });
    expect(box(doc, ids[3])).toEqual({ x: 0, y: 0, w: 4, h: 3 });
    for (const m of [[1, 0, 0, 1, NaN, 0], [0, 0, 0, 0, 0, 0], [1, 0, 0, 1, 0]] as Matrix[]) {
      expect(() => apply(emptyDoc(), { type: 'add', objects: [rect(0, 0, 1, 1, { matrix: m })] })).toThrow(/invalid transform/);
      expect(() => apply(doc, { type: 'transform', ids, matrix: m })).toThrow(/invalid transform/);
    }
  });

  it('update, text, shape, contours, delete, order, rename, job', () => {
    const { doc, ids } = make(rect(0, 0), { type: 'text', text: { text: 'a', size: 10 } } as NewObject);
    expect(apply(doc, { type: 'update', ids: [ids[0]], patch: { name: 'x' } }).doc.objects[0].name).toBe('x');
    expect(() => apply(doc, { type: 'update', ids, patch: { layerId: 'nope' } })).toThrow(/layer not found/);
    expect(box(apply(doc, { type: 'text', id: ids[1], patch: { text: 'abc' } }).doc, ids[1]).w).toBe(30);
    expect(() => apply(doc, { type: 'text', id: ids[0], patch: {} })).toThrow(/not a text/);
    expect(box(apply(doc, { type: 'shape', id: ids[0], shape: { kind: 'rect', w: 20, h: 4, radius: 0 } }).doc, ids[0])).toEqual({ x: -5, y: 3, w: 20, h: 4 });
    expect(() => apply(doc, { type: 'shape', id: ids[1], shape: { kind: 'line', length: 1 } })).toThrow(/not a shape/);
    expect(apply(doc, { type: 'contours', id: ids[0], contours: parsePath('M0 0H1') }).doc.objects[0]).toMatchObject({ type: 'path', id: ids[0] });
    expect(apply(doc, { type: 'delete', ids: [ids[0]] }).doc.objects.map((o) => o.id)).toEqual([ids[1]]);
    expect(() => apply(doc, { type: 'delete', ids: ['zz'] })).toThrow(/not found/);
    expect(apply(doc, { type: 'order', ids: [ids[0]], to: 'front' }).doc.objects.map((o) => o.id)).toEqual([ids[1], ids[0]]);
    expect(apply(doc, { type: 'order', ids: [ids[1]], to: 'back' }).doc.objects.map((o) => o.id)).toEqual([ids[1], ids[0]]);
    expect(apply(doc, { type: 'rename', name: 'N' }).doc.name).toBe('N');
    expect(apply(doc, { type: 'job', patch: { mirror: true } }).doc.job.mirror).toBe(true);
    expect(() => apply(doc, { type: 'job', patch: { media: { w: 5, h: 100 } } })).toThrow(/material size/);
  });

  it('transform, duplicate, group, ungroup', () => {
    const a = make(rect(0, 0), rect(20, 0));
    expect(xy(apply(a.doc, { type: 'transform', ids: [a.ids[0]], matrix: [2, 0, 0, 2, 1, 1] }).doc, a.ids[0])).toEqual([1, 1]);
    const g = apply(a.doc, { type: 'group', ids: a.ids });
    const gid = g.doc.objects[0].groupId!;
    expect(gid).toBeTruthy();
    expect(g.doc.objects[1].groupId).toBe(gid);
    const d = apply(g.doc, { type: 'duplicate', ids: a.ids, dx: 3, dy: 4 });
    expect(xy(d.doc, d.created[0])).toEqual([3, 4]);
    expect(xy(d.doc, d.created[1])).toEqual([23, 4]);
    const [c1, c2] = d.doc.objects.slice(2);
    expect(c1.groupId).toBe(c2.groupId);
    expect(c1.groupId).not.toBe(gid);
    expect(apply(g.doc, { type: 'ungroup', ids: a.ids }).doc.objects.every((o) => !o.groupId)).toBe(true);
    expect(() => apply(a.doc, { type: 'group', ids: [a.ids[0]] })).toThrow();
  });

  it('align to selection, media and inside; groups move as one', () => {
    const a = make(rect(10, 10), rect(30, 40, 20));
    const left = apply(a.doc, { type: 'align', ids: a.ids, edge: 'left', to: 'selection' }).doc;
    expect(a.ids.map((i) => xy(left, i))).toEqual([[10, 10], [10, 40]]);
    const bottom = apply(a.doc, { type: 'align', ids: a.ids, edge: 'bottom', to: 'selection' }).doc;
    expect(a.ids.map((i) => xy(bottom, i))).toEqual([[10, 50], [30, 40]]);
    // the selection is 40 × 50; centred on 304.8 its corner is (132.4, 127.4) and the arrangement stays
    const media = apply(a.doc, { type: 'align', ids: a.ids, edge: 'center', to: 'media' }).doc;
    expect(a.ids.map((i) => xy(media, i))).toEqual([[132.4, 127.4], [152.4, 157.4]]);
    const out = make(rect(-20, 400));
    const inside = apply(out.doc, { type: 'align', ids: out.ids, edge: 'inside', to: 'media' }).doc;
    expect(xy(inside, out.ids[0])).toEqual([5, 289.8]); // 304.8 - 10 - 5
    const g = make(rect(10, 0, 10, 10, { groupId: 'g1' }), rect(30, 0, 10, 10, { groupId: 'g1' }), rect(100, 50));
    const al = apply(g.doc, { type: 'align', ids: g.ids, edge: 'left', to: 'selection' }).doc;
    expect(g.ids.map((i) => xy(al, i)[0])).toEqual([10, 30, 10]);
  });

  it('distribute gives equal gaps, a group counts once', () => {
    const a = make(rect(0, 0), rect(20, 0), rect(90, 0));
    const d = apply(a.doc, { type: 'distribute', ids: a.ids, axis: 'x' }).doc;
    expect(a.ids.map((i) => xy(d, i)[0])).toEqual([0, 45, 90]); // gap (100 - 30) / 2
    expect(() => apply(a.doc, { type: 'distribute', ids: a.ids.slice(0, 2), axis: 'x' })).toThrow();
    const g = make(rect(0, 0), rect(0, 12, 10, 10, { groupId: 'g' }), rect(0, 24, 10, 10, { groupId: 'g' }), rect(0, 90));
    expect(() => apply(make(rect(0, 0, 1, 1, { groupId: 'g' }), rect(5, 0, 1, 1, { groupId: 'g' }), rect(9, 0)).doc, { type: 'distribute', ids: ['x'], axis: 'y' })).toThrow();
    const y = apply(g.doc, { type: 'distribute', ids: g.ids, axis: 'y' }).doc;
    // units: 10, 22, 10 high over 0..100 → gap 29 → group starts at 39
    expect(g.ids.map((i) => xy(y, i)[1])).toEqual([0, 39, 51, 90]);
  });

  it('grid: count, spacing and new group ids per copy', () => {
    const a = make(rect(0, 0, 10, 10, { groupId: 'g' }), rect(15, 0, 10, 10, { groupId: 'g' }));
    const r = apply(a.doc, { type: 'grid', ids: a.ids, cols: 3, rows: 2, gap: 5 });
    expect(r.created).toHaveLength(10);
    // the unit is 25 × 10
    expect(r.created.filter((_, i) => i % 2 === 0).map((i) => xy(r.doc, i))).toEqual([[30, 0], [60, 0], [0, 15], [30, 15], [60, 15]]);
    expect(new Set(r.doc.objects.map((o) => o.groupId)).size).toBe(6);
    expect(() => apply(a.doc, { type: 'grid', ids: a.ids, cols: 0, rows: 1, gap: 0 })).toThrow(/invalid count/);
  });

  it('outlines a group of open strokes as one shape', () => {
    const a = make(path('M0 0H10V10', { groupId: 'g' }), path('M0 0H-10V-10', { groupId: 'g', matrix: translate(10, 10) }));
    const r = apply(a.doc, { type: 'offset', ids: a.ids, distance: 2, outerOnly: true });
    expect(r.doc.objects[0].contours).toHaveLength(1);
    expect(area(r.doc, r.created[0])).toBeCloseTo(100 + 40 * 2 + Math.PI * 4, 0);
  });

  it('includes open strokes alongside closed shapes only for outward offsets', () => {
    const a = make(rect(0, 0), path('M0 0H10V10H0Z M10 5H20', { matrix: translate(5, 0) }));
    const outer = apply(a.doc, { type: 'offset', ids: a.ids, distance: 2 });
    expect(outer.doc.objects[0].contours).toHaveLength(1);
    expect(box(outer.doc, outer.created[0]).w).toBeCloseTo(29, 1);
    const inner = apply(a.doc, { type: 'offset', ids: a.ids, distance: -2 });
    expect(box(inner.doc, inner.created[0])).toEqual({ x: 2, y: 2, w: 11, h: 6 });
  });

  it('boolean and offset', () => {
    const a = make(rect(0, 0), rect(5, 0));
    for (const [op, expected] of [['union', 150], ['subtract', 50], ['intersect', 50], ['xor', 100]] as const) {
      const r = apply(a.doc, { type: 'boolean', op, ids: a.ids });
      expect(r.doc.objects).toHaveLength(1);
      expect(area(r.doc, r.created[0])).toBeCloseTo(expected, 1);
    }
    expect(() => apply(a.doc, { type: 'boolean', op: 'subtract', ids: [a.ids[0]] })).toThrow();
    const o = apply(a.doc, { type: 'offset', ids: [a.ids[0]], distance: 2, sharp: true });
    expect(o.doc.objects[0].id).toBe(o.created[0]); // behind its source
    expect(box(o.doc, o.created[0]).x).toBeCloseTo(-2, 2);
    expect(box(o.doc, o.created[0]).w).toBeCloseTo(14, 2);
    expect(() => apply(a.doc, { type: 'offset', ids: a.ids, distance: -20 })).toThrow(/empty/);
    expect(() => apply(a.doc, { type: 'offset', ids: a.ids, distance: NaN })).toThrow(/missing/);
  });

  it('an outline without distance lies exactly on the edge', () => {
    const a = make(rect(0, 0), rect(5, 0), path('M0 0H30V30H0Z M10 10H20V20H10Z'), path('M0 0L10 10'));
    const both = apply(a.doc, { type: 'offset', ids: a.ids.slice(0, 2), distance: 0, outerOnly: true });
    expect(area(both.doc, both.created[0])).toBeCloseTo(150, 1);
    expect(box(both.doc, both.created[0])).toMatchObject({ x: expect.closeTo(0, 2), w: expect.closeTo(15, 2) });
    for (const [outerOnly, contours] of [[true, 1], [false, 2]] as const) {
      const r = apply(a.doc, { type: 'offset', ids: [a.ids[2]], distance: 0, outerOnly });
      expect(r.doc.objects.find((o) => o.id === r.created[0])!.contours).toHaveLength(contours);
    }
    expect(() => apply(a.doc, { type: 'offset', ids: [a.ids[3]], distance: 0 })).toThrow(/no edge/);
  });

  it('split keeps holes with their island', () => {
    const a = make(path('M0 0H30V30H0Z M10 10H20V20H10Z M50 0H60V10H50Z'));
    const r = apply(a.doc, { type: 'split', ids: a.ids });
    expect(r.created).toHaveLength(2);
    expect(r.doc.objects.map((o) => o.contours.length)).toEqual([2, 1]);
    expect(area(r.doc, r.created[0])).toBeCloseTo(800, 1);
    expect(() => apply(r.doc, { type: 'split', ids: [r.created[1]] })).toThrow(/single part/);
  });

  it('rejects a partial nest before a small piece can land on an unplaced one', () => {
    const a = make(rect(0, 0, 400), rect(175, 120, 25));
    expect(() => apply(a.doc, { type: 'nest', ids: a.ids, gap: 2, rotate: true })).toThrow(/Could not place 1 part.*Nothing moved/);
  });

  it('nest places everything on the material without overlap', () => {
    const a = make(rect(0, 0, 40), rect(0, 0, 40), rect(0, 0, 40));
    const d = apply(a.doc, { type: 'nest', ids: a.ids, gap: 2, rotate: true }).doc;
    const b = a.ids.map((i) => box(d, i));
    for (const x of b) { expect(x.x).toBeGreaterThanOrEqual(4.99); expect(x.x + x.w).toBeLessThanOrEqual(304.8); }
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++)
      expect(b[i].x + b[i].w <= b[j].x + 0.01 || b[j].x + b[j].w <= b[i].x + 0.01 || b[i].y + b[i].h <= b[j].y + 0.01 || b[j].y + b[j].h <= b[i].y + 0.01).toBe(true);
    expect(selectionBox(d, a.ids)!.w).toBeLessThan(135);
  });

  it('layers: add, update, move, delete; the last one stays', () => {
    const a = apply(emptyDoc(), { type: 'layer.add', layer: { name: 'Stift', action: 'pen' } });
    const id = a.created[0];
    const d = apply(a.doc, { type: 'add', objects: [rect(0, 0, 1, 1, { layerId: id })] }).doc;
    expect(apply(d, { type: 'layer.update', id, patch: { name: 'P', id: 'evil' } }).doc.layers[1]).toMatchObject({ id, name: 'P' });
    expect(apply(d, { type: 'layer.move', id, index: 0 }).doc.layers.map((l) => l.id)).toEqual([id, 'cut']);
    const del = apply(d, { type: 'layer.delete', id }).doc;
    expect(del.layers.map((l) => l.id)).toEqual(['cut']);
    expect(del.objects).toHaveLength(0);
    expect(() => apply(del, { type: 'layer.delete', id: 'cut' })).toThrow(/last layer/);
    for (const c of [{ type: 'layer.delete', id: 'zz' }, { type: 'layer.update', id: 'zz', patch: {} }, { type: 'layer.move', id: 'zz', index: 0 }] as Command[])
      expect(() => apply(d, c)).toThrow(/layer not found/);
  });
});

describe('preflight', () => {
  const doc = (job: Partial<JobSetup>, ...objects: NewObject[]) => {
    const d = make(...(objects.length ? objects : [rect(100, 100, 20)])).doc;
    return { ...d, job: { ...d.job, ...job } };
  };
  const two = () => apply(emptyDoc(), { type: 'layer.add', layer: { name: 'P', action: 'pen' } });
  const penAndCut = () => { const t = two(); return apply(t.doc, { type: 'add', objects: [rect(50, 50), rect(100, 50, 10, 10, { layerId: t.created[0] })] }).doc; };
  const cases: [string, () => Doc, boolean?][] = [
    ['empty', () => emptyDoc()],
    ['outside', () => doc({}, rect(-5, 10)), true],
    ['media', () => doc({ media: { w: 304.8, h: 400 } }), true],
    ['mirror', () => doc({ materialId: 'htv-smooth' }), true],
    ['mirror-off', () => doc({ mirror: true }), true],
    ['mat', () => doc({ materialId: 'cardstock', mat: 'none' }), true],
    ['reg-size', () => doc({ regmarks: true, media: { w: 70, h: 70 } }, rect(31, 31, 4))],
    ['reg-zone', () => doc({ regmarks: true }, rect(12, 12)), true],
    ['reg-zone', () => doc({ regmarks: true, media: { w: 297, h: 210 } }, rect(45, 2, 199, 198)), true],
    ['reg-zone', () => doc({ regmarks: true, mirror: true, materialId: 'sublimation' }, rect(150, 3, 40, 40)), true],
    ['duplicate', () => doc({}, rect(10, 10), rect(10, 10), rect(10, 10)), true],
    ['overlap', () => doc({}, rect(10, 10), rect(15, 10)), true],
    ['tiny', () => doc({}, rect(10, 10, 1))],
    ['open', () => doc({}, path('M10 10H40'))],
    ['range-cut', () => doc({ overrides: { force: 50 } })],
    ['toolchange', penAndCut],
    ['narrow', () => doc({ mat: 'none', media: { w: 150, h: 300 } })],
  ];
  it.each(cases)('%s is reported and its fix removes it', (id, build, fixable) => {
    const d = build(), issue = preflight(d).find((i) => i.id === id);
    expect(issue).toBeDefined();
    expect(!!issue!.fix).toBe(!!fixable);
    if (issue!.fix) expect(preflight(apply(d, ...issue!.fix.commands).doc).map((i) => i.id)).not.toContain(id);
  });
  it('makes a design fit between the marks, no smaller than needed and with its picture', () => {
    const l = apply(emptyDoc(), { type: 'job', patch: { regmarks: true, media: { w: 297, h: 210 } } }, { type: 'layer.add', layer: { action: 'print' } });
    const d = apply(l.doc, { type: 'add', objects: [rect(45, 2, 199, 198), { type: 'image', layerId: l.created[0], matrix: [1, 0, 0, 1, 47, 4], image: { href: 'data:,', w: 195, h: 194 } }] }).doc;
    const fixed = apply(d, ...preflight(d).find((i) => i.id === 'reg-zone')!.fix!.commands).doc, [cut, pic] = fixed.objects.map((o) => objectBox(o)!);
    expect(cut.h).toBeCloseTo(189, 1); expect(cut.y).toBeCloseTo(10.5, 1); expect(cut.x).toBeGreaterThan(31); expect(cut.x + cut.w).toBeLessThan(266);
    expect((pic.x - cut.x) / cut.w).toBeCloseTo(2 / 199, 3); expect(pic.w / cut.w).toBeCloseTo(195 / 199, 3);
  });
  it('a clean document has no errors', () => {
    expect(preflight(doc({}))).toEqual([]);
  });
  it('welding overlaps never moves objects to another layer', () => {
    const t = apply(emptyDoc(), { type: 'layer.add', layer: { name: 'rot' } }), red = t.created[0];
    const d = apply(t.doc, { type: 'add', objects: [rect(10, 10), rect(15, 10), rect(50, 10, 10, 10, { layerId: red }), rect(55, 10, 10, 10, { layerId: red })] }).doc;
    const fixed = apply(d, ...preflight(d).find((i) => i.id === 'overlap')!.fix!.commands).doc;
    expect(fixed.objects.map((o) => o.layerId).sort()).toEqual(['cut', red].sort());
    expect(fixed.objects.map((o) => boxOfContours(objectContours(o))!.w)).toEqual([expect.closeTo(15, 1), expect.closeTo(15, 1)]);
  });
});

describe('moving a selection to a layer', () => {
  it('leaves printed shapes where they are, unless they are all that is selected', () => {
    const layers = apply(emptyDoc(), { type: 'layer.add', layer: { action: 'print' } }, { type: 'layer.add', layer: { action: 'pen' } }), [print, pen] = layers.created;
    const { doc, created: [a, b] } = apply(layers.doc, { type: 'add', objects: [rect(0, 0, 10, 10, { layerId: 'cut' }), rect(20, 0, 10, 10, { layerId: print })] });
    expect(movable(doc, [a, b], 'cut')).toEqual([a]);
    expect(movable(doc, [a, b], pen)).toEqual([a]);
    expect(movable(doc, [a, b], print)).toEqual([a, b]);
    expect(movable(doc, [b], 'cut')).toEqual([b]);
    expect(movable(doc, [], 'cut')).toEqual([]);
  });
});
