import { describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, selectionBox, type Command } from '../src/core/commands';
import { boxOfContours, insideRings, parsePath, rotateAbout, scaleAbout, transformContours } from '../src/core/geometry';
import { closedRings } from '../src/core/boolean';
import { buildPlan } from '../src/core/plan';
import { allMaterials } from '../src/core/materials';
import { preflight } from '../src/core/preflight';
import { objectContours, ownContours, shapeContours } from '../src/core/shapes';
import { addStones, cleanStones, countStones, freeSpot, layStones, middle, moveStones, findStone, isStone, otherSize, ownStones, postsAround, resizeStones, stoneColors, stonePoints, STONES, stonesOf, withSpare, type Stone } from '../src/core/stones';
import { listPdf } from '../src/core/list-pdf';
import { onShirt } from '../src/core/shirt';
import { exportSvg } from '../src/core/svg-export';
import { buildTiles, planTiles } from '../src/core/tiles';
import type { Contour, Doc, Pt, ShapeParams } from '../src/core/types';

const ctx = { layoutText: () => [] };
const run = (doc: Doc, ...cmds: Command[]) => cmds.reduce((d, c) => applyCommand(d, c, ctx).doc, doc);
const near = (l: Pt[]) => { let d = Infinity; for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) d = Math.min(d, Math.hypot(l[i][0] - l[j][0], l[i][1] - l[j][1])); return d; };
const heart = shapeContours({ kind: 'heart', w: 60, h: 55 }), star = shapeContours({ kind: 'star', points: 5, r: 32, inner: 0.45 });
const place = (shape: ShapeParams, x = 100, y = 100): Command => ({ type: 'add', objects: [{ type: 'shape', shape, matrix: [1, 0, 0, 1, x, y], stones: cleanStones({}) }] });

describe('rhinestones', () => {
  it('never lets two holes touch, in any layout and size', () => {
    for (const { id } of STONES) for (const layout of ['rings', 'rows', 'center', 'edge'] as const) for (const c of [heart, star]) {
      const s = cleanStones({ size: id, layout }), l = layStones(c, s);
      expect(l.length, `${id} ${layout}`).toBeGreaterThan(3);
      expect(near(l), `${id} ${layout}`).toBeGreaterThan(s.hole + 0.5 * s.gap);
    }
  });
  it('keeps filled shapes within their outline and leaves no large bare spots', () => {
    const s = cleanStones({}), rings = closedRings(heart), b = boxOfContours(heart)!;
    for (const layout of ['rings', 'rows'] as const) {
      const l = layStones(heart, { ...s, layout });
      for (const [x, y] of l) for (let a = 0; a < 8; a++) expect(insideRings(x + s.hole * 0.48 * Math.cos(a * 0.785), y + s.hole * 0.48 * Math.sin(a * 0.785), rings)).toBe(true);
      let bare = 0;
      for (let x = b.x; x < b.x + b.w; x += 1) for (let y = b.y; y < b.y + b.h; y += 1) if (insideRings(x, y, rings) && l.every((q) => Math.hypot(q[0] - x, q[1] - y) > 1.4 * (s.hole + s.gap))) bare++;
      expect(bare, layout).toBeLessThan(12);
    }
  });
  it('runs along lines from end to end with a stone on every corner', () => {
    const l = layStones(parsePath('M0 0H40V30'), cleanStones({}));
    for (const [x, y] of [[0, 0], [40, 0], [40, 30]]) expect(l.some((q) => Math.hypot(q[0] - x, q[1] - y) < 0.01)).toBe(true);
    expect(l).toHaveLength(18);
  });
  it('finds the middle of a stroke, with its crossbar and without the forks at its ends', () => {
    const [bar] = middle(closedRings(parsePath('M0 0H60V10H0Z')), 1.7);
    for (const [, y] of bar) expect(y).toBeCloseTo(5, 0);
    const xs = [bar[0][0], bar.at(-1)![0]].sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(5, 0); expect(xs[1]).toBeCloseTo(55, 0);
    const tee = layStones(parsePath('M0 0H40V8H24V50H16V8H0Z'), cleanStones({ layout: 'center' }));
    expect(Math.min(...tee.map((p) => p[0]))).toBeLessThan(6); expect(Math.max(...tee.map((p) => p[0]))).toBeGreaterThan(34);
    expect(tee.filter((p) => p[1] > 12).every((p) => Math.abs(p[0] - 20) < 0.5)).toBe(true);
    const ring = middle(closedRings([...shapeContours({ kind: 'ellipse', w: 40, h: 40 }), ...shapeContours({ kind: 'ellipse', w: 30, h: 30 })]), 1.7);
    expect(ring).toHaveLength(1);
    for (const [x, y] of ring[0]) expect(Math.hypot(x, y)).toBeCloseTo(17.5, 0);
  });
  it('keeps a short bar on both sides of a stroke, so that a t does not read as an l', () => {
    for (const out of [5, 6, 7]) for (const size of ['ss6', 'ss10']) {
      const l = layStones(parsePath(`M0 0H8V14H${8 + out}V21H8V60H0V21H${-out}V14H0Z`), cleanStones({ size, layout: 'center' })), xs = l.map((p) => p[0]);
      expect(Math.min(...xs), `${out} ${size}`).toBeLessThan(0.5); expect(Math.max(...xs), `${out} ${size}`).toBeGreaterThan(7.5);
    }
    // The corners of a thick stroke are not such a bar.
    for (const p of layStones(parsePath('M0 0H12V60H0Z'), cleanStones({ layout: 'center' }))) expect(p[0]).toBeCloseTo(6, 0);
  });
  it('gives one row to a stroke that is thinner than the stone', () => {
    const l = layStones(parsePath('M0 0H50V2H0Z'), cleanStones({}));
    expect(l.length).toBeGreaterThan(10);
    for (const [, y] of l) expect(y).toBeCloseTo(1, 0);
  });

  it('cuts the holes instead of the outline and stays editable', () => {
    let d = run(emptyDoc(), place({ kind: 'heart', w: 60, h: 55 }));
    const n = stonePoints(d.objects[0]).length, id = d.objects[0].id;
    expect(buildPlan(d).steps[0].paths).toHaveLength(n);
    expect(countStones(d)).toEqual([{ size: 'ss10', layerId: 'cut', count: n }]);
    expect(exportSvg(d).match(/<path[^>]* d="([^"]*)"/)![1].match(/M/g)).toHaveLength(n);
    d = run(d, { type: 'shape', id, shape: { kind: 'ellipse', w: 30, h: 30 } });
    expect(stonePoints(d.objects[0]).length).toBeLessThan(n);
    d = run(d, { type: 'stones', ids: [id], stones: null });
    expect('stones' in d.objects[0]).toBe(false);
    expect(buildPlan(d).steps[0].paths).toHaveLength(1);
  });
  it('keeps the size of the holes when the object grows, and the pattern when it turns', () => {
    const d = run(emptyDoc(), place({ kind: 'heart', w: 60, h: 55 })), { id } = d.objects[0], n = stonePoints(d.objects[0]).length, wide = (c: Contour) => boxOfContours([c])!.w;
    const big = run(d, { type: 'transform', ids: [id], matrix: scaleAbout(2, 1.5, 100, 100) }).objects[0];
    expect(stonePoints(big).length).toBeGreaterThan(2 * n);
    for (const c of objectContours(big)) expect(wide(c)).toBeCloseTo(3.4, 2);
    const m = rotateAbout(33, 100, 100), turned = run(d, { type: 'transform', ids: [id], matrix: m }).objects[0];
    const want = transformContours([{ closed: true, nodes: stonePoints(d.objects[0]).map(([x, y]) => ({ x, y })) }], m)[0].nodes;
    stonePoints(turned).forEach(([x, y], i) => { expect(x).toBeCloseTo(want[i].x, 3); expect(y).toBeCloseTo(want[i].y, 3); });
    expect(selectionBox(d, [id])!.w).toBeCloseTo(boxOfContours(ownContours(d.objects[0]))!.w, 6);
  });
  it('takes the hole that belongs to another size, and keeps what else was chosen', () => {
    const d = run(emptyDoc(), place({ kind: 'heart', w: 60, h: 55 })), { id } = d.objects[0];
    expect(run(d, { type: 'stones', ids: [id], stones: { layout: 'rows', hole: 3.2 } }, { type: 'stones', ids: [id], stones: { size: 'ss16' } }).objects[0].stones).toEqual({ size: 'ss16', hole: 4.4, gap: 0.6, layout: 'rows' });
    expect(cleanStones({ size: 'ss10' }, { ss10: 3.2 }).hole).toBe(3.2);
    expect(cleanStones({ size: 'nope', hole: NaN, gap: 0, layout: 'x' as never })).toEqual({ size: 'ss10', hole: 3.4, gap: 0.1, layout: 'rings' });
    expect(cleanStones({ gap: 0.15 }).gap).toBe(0.15);
  });
  it('does not take ages for a full sheet', () => {
    const t = performance.now(), l = layStones(parsePath('M0 0H280V280H0Z'), cleanStones({ size: 'ss6' }));
    expect(l.length).toBeGreaterThan(6000);
    expect(performance.now() - t).toBeLessThan(8000);
  });

  it('leaves out stones where a neighbour has one already, and brings them back', () => {
    const one = place({ kind: 'ellipse', w: 40, h: 40 }), all = (d: Doc) => d.objects.flatMap(stonePoints);
    const alone = stonePoints(run(emptyDoc(), one).objects[0]).length, d = run(emptyDoc(), one, place({ kind: 'ellipse', w: 40, h: 40 }, 125)), [a, b] = d.objects;
    expect(stonePoints(a)).toHaveLength(alone); expect(stonePoints(b).length).toBeLessThan(alone); expect(near(all(d))).toBeGreaterThan(3.4 + 0.3);
    expect(stonePoints(run(d, { type: 'transform', ids: [b.id], matrix: [1, 0, 0, 1, 50, 0] }).objects[1])).toHaveLength(alone);
    expect(stonePoints(run(d, { type: 'delete', ids: [a.id] }).objects[0])).toHaveLength(alone);
    // One exactly on top of the other: nothing is left of it, and nothing breaks.
    const same = run(emptyDoc(), one, one); expect(all(same)).toHaveLength(alone); expect(buildPlan(same).steps[0].paths).toHaveLength(alone);
    expect(preflight(run(same, { type: 'job', patch: { regmarks: true } })).map((i) => i.id)).not.toContain('empty');
  });
  it('makes a template out of a drawing for the pen', () => {
    const line = (y: number): Command => ({ type: 'add', objects: [{ type: 'path', contours: parsePath(`M20 ${y}H120`) }] });
    let d = run(emptyDoc(), line(30), line(60), { type: 'job', patch: { materialId: allMaterials().find((m) => m.settings.bladeOffset === 0)!.id } });
    d = run(d, { type: 'stones', ids: [d.objects[0].id], stones: {} });
    const hint = preflight(d).find((i) => i.id === 'stones-pen')!, out = run(d, ...hint.fix!.commands), n = stonePoints(d.objects[0]).length;
    expect(out.job.materialId).toBe('rhinestone-film'); expect(out.layers.map((l) => l.visible)).toEqual([false, true]);
    expect(buildPlan(out).steps.map((s) => [s.kind, s.paths.length])).toEqual([['blade', n]]);
    expect(preflight(out).filter((i) => i.id.startsWith('stones'))).toEqual([]);
    expect(run(d, { type: 'job', patch: { materialId: 'rhinestone-film' } })).toSatisfy((x: Doc) => preflight(x).some((i) => i.id === 'stones-only'));
  });
  it('warns about the wrong film, but not about mirroring', () => {
    const has = (d: Doc) => preflight(d).map((i) => i.id), two = run(emptyDoc(), place({ kind: 'ellipse', w: 40, h: 40 }), place({ kind: 'ellipse', w: 40, h: 40 }, 138));
    expect(has(two)).not.toContain('overlap');
    const htv = run(two, { type: 'job', patch: { materialId: 'htv-smooth' } }), hint = preflight(htv).find((i) => i.id === 'stones-film')!;
    expect(has(htv)).not.toContain('mirror');
    expect(has(run(htv, ...hint.fix!.commands))).not.toContain('stones-film');
  });
  it('puts every stone on exactly one sheet when the design is split', () => {
    const d = run(emptyDoc(), { type: 'job', patch: { media: { w: 210, h: 297 } } }, place({ kind: 'rect', w: 380, h: 120, radius: 0 }, 190, 60)), n = stonePoints(d.objects[0]).length, plan = planTiles(d, undefined, 0)!;
    const docs = buildTiles(d, plan);
    expect(docs.length).toBeGreaterThan(1);
    expect(docs.reduce((s, x) => s + x.objects.flatMap(objectContours).length, 0)).toBe(n);
  });
});

describe('stones set by hand', () => {
  const start = () => run(emptyDoc(), place({ kind: 'heart', w: 60, h: 55 }));
  const hand = (doc: Doc, l: Stone[]) => run(doc, { type: 'stones', ids: [doc.objects[0].id], stones: { own: ownStones(doc.objects[0], l) } });
  const film = (l: Stone[]) => { let d = Infinity; for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) d = Math.min(d, Math.hypot(l[i].p[0] - l[j].p[0], l[i].p[1] - l[j].p[1]) - (l[i].hole + l[j].hole) / 2); return d; };
  const big = { size: 'ss30', hole: 6.9 };

  it('keeps every stone where it was when the first one is changed, also on a turned and stretched object', () => {
    let doc = start();
    doc = run(doc, { type: 'transform', ids: [doc.objects[0].id], matrix: rotateAbout(30, 90, 90) }, { type: 'transform', ids: [doc.objects[0].id], matrix: scaleAbout(1.4, 1.1, 0, 0) });
    const l = stonesOf(doc.objects[0]), after = stonesOf(hand(doc, l.slice(1)).objects[0]);
    expect(after.length).toBe(l.length - 1);
    after.forEach((q, i) => { expect(q.p[0]).toBeCloseTo(l[i + 1].p[0], 3); expect(q.p[1]).toBeCloseTo(l[i + 1].p[1], 3); });
  });
  it('cuts holes of several sizes in one template and counts them apart', () => {
    const doc = start(), l = stonesOf(doc.objects[0]), r = resizeStones(l, [0], big.size, big.hole, 0.6), next = hand(doc, r.stones);
    expect(r.stones[r.picked[0]]).toMatchObject(big);
    expect(r.stones.length).toBeLessThan(l.length);
    expect(film(stonesOf(next.objects[0]))).toBeGreaterThan(0.29);
    const widths = objectContours(next.objects[0]).map((c) => Math.round(boxOfContours([c])!.w * 10) / 10);
    expect(widths.filter((w) => w === 6.9).length).toBe(1);
    expect(widths.filter((w) => w === 3.4).length).toBe(r.stones.length - 1);
    expect(countStones(next).map((c) => [c.size, c.count])).toEqual([['ss10', r.stones.length - 1], ['ss30', 1]]);
  });
  it('slides a stone to the nearest free place instead of laying it onto another', () => {
    const posts = [{ p: [0, 0] as Pt, hole: 4, gap: 1 }, { p: [5, 0] as Pt, hole: 4, gap: 1 }];
    expect(freeSpot([0, 20], 4, 1, posts, 4)).toEqual([0, 20]);
    const s = freeSpot([2.5, 1], 4, 1, posts, 8)!;
    for (const q of posts) expect(Math.hypot(s[0] - q.p[0], s[1] - q.p[1])).toBeGreaterThanOrEqual(4.65);
    expect(s[0]).toBeCloseTo(2.5, 2);
    expect(s[1]).toBeCloseTo(3.92, 1);
    expect(freeSpot([2.5, 1], 4, 1, posts, 1)).toBeNull();
    const l: Stone[] = [{ p: [0, 0], size: 'ss10', hole: 3.4 }, { p: [10, 0], size: 'ss10', hole: 3.4 }], m = moveStones(l, [1], -9, 0, 0.6, [])!;
    expect(film(m)).toBeGreaterThan(0.38);
    expect(film(m)).toBeLessThan(0.42);
  });
  it('minds the stones of other objects', () => {
    const doc = run(start(), place({ kind: 'heart', w: 60, h: 55 }, 200, 100)), [a, b] = doc.objects;
    expect(postsAround(doc, a.id).length).toBe(stonePoints(b).length);
    expect(postsAround({ ...doc, layers: doc.layers.map((l) => ({ ...l, visible: false })) }, a.id)).toEqual([]);
  });
  it('makes room for a stone that is set at an exact place', () => {
    const doc = start(), l = stonesOf(doc.objects[0]), at = l[10].p, r = addStones(l, [{ p: at, ...big }], 0.6);
    expect(r.at(-1)).toMatchObject({ p: at, ...big });
    expect(film(r)).toBeGreaterThan(0.29);
  });
  it('keeps them through moving, copying, colours and another hole, and leaves out what gets too close', () => {
    const doc = start(), id = doc.objects[0].id, next = hand(doc, resizeStones(stonesOf(doc.objects[0]), [0], big.size, big.hole, 0.6).stones), n = stonePoints(next.objects[0]).length;
    const same = run(next, { type: 'transform', ids: [id], matrix: [1, 0, 0, 1, 5, 5] }, { type: 'update', ids: [id], patch: { name: 'x' } }, { type: 'stones.hole', size: 'ss30', hole: 7 }, { type: 'add', objects: [{ ...next.objects[0], matrix: [1, 0, 0, 1, 220, 200] }] });
    expect(same.objects.map((o) => stonePoints(o).length)).toEqual([n, n]);
    expect(stonesOf(same.objects[0]).filter((q) => q.hole === 7).length).toBe(1);
    expect(same.objects[0].stones!.hole).toBe(3.4);
    const small = run(next, { type: 'transform', ids: [id], matrix: scaleAbout(0.6, 0.6, 100, 100) }), l = stonesOf(small.objects[0]);
    expect(l.length).toBeLessThan(n);
    expect(film(l)).toBeGreaterThan(0.29);
    expect(stonePoints(run(small, { type: 'transform', ids: [id], matrix: scaleAbout(1 / 0.6, 1 / 0.6, 100, 100) }).objects[0]).length).toBe(n);
  });
  it('lays them out again for another outline and says so', () => {
    const doc = start(), id = doc.objects[0].id, next = hand(doc, stonesOf(doc.objects[0]).slice(5));
    const r = applyCommand(next, { type: 'shape', id, shape: { kind: 'heart', w: 80, h: 70 } }, ctx);
    expect(r.doc.objects[0].stones!.own).toBeUndefined();
    expect(r.note?.en).toContain('Undo');
    const as = applyCommand(next, { type: 'shape', id, shape: { kind: 'heart', w: 60, h: 55 } }, ctx);
    expect(as.doc.objects[0].stones!.own?.length).toBe(stonePoints(next.objects[0]).length);
    expect(as.note).toBeUndefined();
    expect(run(next, { type: 'stones', ids: [id], stones: { layout: 'edge' } }).objects[0].stones!.own).toBeUndefined();
    expect(stonePoints(run(next, { type: 'stones', ids: [id], stones: { own: null } }).objects[0]).length).toBe(stonePoints(doc.objects[0]).length);
  });
  it('ignores what a damaged file says about them', () => {
    expect(cleanStones({ own: [[1, 2, 'ss99', 900], [NaN, 1, 'ss6', 2], null] as never }).own).toEqual([[1, 2, 'ss10', 15]]);
  });
});

describe('colours, other sizes and the list to order from', () => {
  const start = () => run(emptyDoc(), place({ kind: 'heart', w: 60, h: 55 }));
  const paint = (d: Doc, color: string | null) => run(d, { type: 'stones', ids: [d.objects[0].id], stones: { color } });
  const one = (d: Doc, i: number, color: string) => run(d, { type: 'stones', ids: [d.objects[0].id], stones: { own: ownStones(d.objects[0], stonesOf(d.objects[0]).map((q, k) => (k === i ? { ...q, color } : q))) } });

  it('colours a whole shape or a single stone without moving any or changing the cut', () => {
    const d = start(), n = stonePoints(d.objects[0]).length, red = paint(d, '#D4202F'), two = one(red, 4, '#c39a3b');
    expect(countStones(red)).toEqual([{ size: 'ss10', color: '#d4202f', count: n }]);
    expect(stoneColors(two.objects[0]).map((c) => [c.color, c.stones.length])).toEqual([['#d4202f', n - 1], ['#c39a3b', 1]]);
    expect(stonePoints(two.objects[0]).every(([x, y], i) => Math.hypot(x - stonePoints(d.objects[0])[i][0], y - stonePoints(d.objects[0])[i][1]) < 1e-3)).toBe(true);
    expect(buildPlan(two).steps).toHaveLength(1); expect(buildPlan(two).steps[0].paths).toHaveLength(n);
    expect(onShirt(two, two.objects, false)!.films.map((f) => [f.color, f.stones!.at.length])).toEqual([['#d4202f', n - 1], ['#c39a3b', 1]]);
    // The rest follows another colour, the single one keeps its own.
    expect(countStones(paint(two, '#111111')).map((c) => [c.color, c.count])).toEqual([['#111111', n - 1], ['#c39a3b', 1]]);
    expect(countStones(paint(two, null)).map((c) => [c.color ?? c.layerId, c.count])).toEqual([['cut', n - 1], ['#c39a3b', 1]]);
  });
  it('keeps colours through moving, another hole and another size of single stones', () => {
    const d = one(start(), 4, '#c39a3b'), id = d.objects[0].id, gold = (x: Doc) => stonesOf(x.objects[0]).filter((q) => q.color === '#c39a3b');
    expect(gold(run(d, { type: 'transform', ids: [id], matrix: rotateAbout(20, 90, 90) }, { type: 'stones.hole', size: 'ss10', hole: 3.2 }))).toMatchObject([{ hole: 3.2 }]);
    expect(gold(run(d, { type: 'stones', ids: [id], stones: { hole: 3.3 } }))).toMatchObject([{ hole: 3.3 }]);
    expect(resizeStones(stonesOf(d.objects[0]), [4], 'ss30', 6.9, 0.6).stones.find((q) => q.size === 'ss30')!.color).toBe('#c39a3b');
    expect(cleanStones({ color: 'red;', own: [[1, 2, 'ss6', 2, 'url(x)']] })).toEqual({ size: 'ss10', hole: 3.4, gap: 0.6, layout: 'rings', own: [[1, 2, 'ss6', 2]] });
  });
  it('takes stones of any diameter', () => {
    expect(findStone('d3.2')).toMatchObject({ id: 'd3.2', d: 3.2, hole: 3.7 }); expect(findStone('d99').d).toBe(12); expect(otherSize(3.175)).toBe('d3.2');
    expect(['ss6', 'd7', 'd7.1', 'd', 'd1.23', 'ss7', 3, 'd3.2x'].map(isStone)).toEqual([true, true, true, false, false, false, false, false]);
    const d = start(), id = d.objects[0].id, own = run(d, { type: 'stones', ids: [id], stones: { size: 'd7.1' } });
    expect(own.objects[0].stones).toMatchObject({ size: 'd7.1', hole: 7.6 }); expect(near(stonePoints(own.objects[0]))).toBeGreaterThan(7.6);
    expect(countStones(own)).toMatchObject([{ size: 'd7.1' }]);
    expect(run(own, { type: 'stones.hole', size: 'd7.1', hole: 7.4 }).objects[0].stones!.hole).toBe(7.4);
  });
  it('turns the holes into circles and keeps the original on a hidden layer', () => {
    const d = start(), n = stonePoints(d.objects[0]).length, r = applyCommand(d, { type: 'stones.circles', ids: [d.objects[0].id] }, ctx), made = r.doc.objects.find((o) => o.id === r.created[0])!;
    expect(made).toMatchObject({ type: 'path', layerId: 'cut' }); expect(made.stones).toBeUndefined(); expect(made.contours).toHaveLength(n);
    expect(buildPlan(r.doc).steps.flatMap((s) => s.paths)).toHaveLength(n); expect(r.note?.en).toContain('hidden');
    const kept = r.doc.objects.find((o) => o.stones)!; expect(kept.type).toBe('shape'); expect(r.doc.layers.find((l) => l.id === kept.layerId)!.visible).toBe(false); expect(countStones(r.doc)).toEqual([]);
    // A second time they join the same layer. Shown again, the stones are all there.
    const again = run(r.doc, place({ kind: 'star', points: 5, r: 30, inner: 0.4 }, 230, 200)), star = again.objects.at(-1)!.id, both = run(again, { type: 'stones.circles', ids: [star] });
    expect(both.layers).toHaveLength(r.doc.layers.length); expect(both.objects.filter((o) => o.stones)).toHaveLength(2);
    expect(stonePoints(run(r.doc, { type: 'delete', ids: [made.id] }, { type: 'layer.update', id: kept.layerId, patch: { visible: true } }).objects[0])).toHaveLength(n);
    expect(() => run(r.doc, { type: 'stones.circles', ids: [made.id] })).toThrow();
  });
  it('writes a list that a PDF reader can open, over as many pages as it takes', async () => {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const rows = Array.from({ length: 60 }, (_, i) => ({ color: '#d4202f', cells: [`SS${i}`, '2,8 mm', i ? 'Rot (groß) \\ „Süß“ €' : 'ein sehr langer Name für eine Ebene, der nie im Leben in die Spalte passt', '1.234', '1\u202f358'] }));
    const data = listPdf({ title: 'Bestellliste für Strasssteine', sub: 'Größe ü 漢', head: ['Größe', 'Durchmesser', 'Farbe', 'Anzahl', 'Mit 10 % Reserve'], rows, total: ['Zusammen', '', '', '1', '2'], note: 'Hinweis', foot: 'PlotStudio' });
    const doc = await getDocument({ data }).promise, text: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) text.push(...(await (await doc.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')));
    expect(doc.numPages).toBe(3); expect(text).toContain('Bestellliste für Strasssteine'); expect(text).toContain('Rot (groß) \\ „Süß“ €'); expect(text).toContain('SS59'); expect(text.some((x) => x.endsWith('…'))).toBe(true);
    expect([withSpare(1), withSpare(10), withSpare(100), withSpare(0)]).toEqual([2, 11, 110, 0]);
  });
});
