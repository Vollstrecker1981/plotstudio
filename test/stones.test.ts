import { describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, selectionBox, type Command } from '../src/core/commands';
import { boxOfContours, insideRings, parsePath, rotateAbout, scaleAbout, transformContours } from '../src/core/geometry';
import { closedRings } from '../src/core/boolean';
import { buildPlan } from '../src/core/plan';
import { allMaterials } from '../src/core/materials';
import { preflight } from '../src/core/preflight';
import { objectContours, ownContours, shapeContours } from '../src/core/shapes';
import { cleanStones, countStones, layStones, middle, stonePoints, STONES } from '../src/core/stones';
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
    expect(cleanStones({ size: 'nope', hole: NaN, gap: 0, layout: 'x' as never })).toEqual({ size: 'ss10', hole: 3.4, gap: 0.2, layout: 'rings' });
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
