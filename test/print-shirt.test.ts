import { describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, type Command } from '../src/core/commands';
import { findMaterial } from '../src/core/materials';
import { preflight } from '../src/core/preflight';
import { pressOf, pressFilms, pressSteps } from '../src/core/press';
import { CAP, capSpot, capWidth, facets, onShirt } from '../src/core/shirt';
import { stonePoints } from '../src/core/stones';
import type { Doc } from '../src/core/types';

const ctx = { layoutText: () => [] }, run = (doc: Doc, ...cmds: Command[]) => cmds.reduce((d, c) => applyCommand(d, c, ctx).doc, doc);
const img = { type: 'image' as const, layerId: 'p', matrix: [1, 0, 0, 1, 20, 30] as never, image: { href: 'data:,', w: 100, h: 80 } };
const line = { type: 'shape' as const, layerId: 'cut', shape: { kind: 'ellipse' as const, w: 60, h: 50 }, matrix: [1, 0, 0, 1, 70, 70] as never };
const base = (): Doc => { const d = emptyDoc(); return { ...d, layers: [...d.layers, { id: 'p', name: 'Druck', color: '#112233', action: 'print', visible: true, locked: false }] }; };
const see = (d: Doc, ink: boolean) => onShirt(d, d.objects, ink);

describe('printed pictures on the shirt', () => {
  it('cuts the picture out along its line, straight onto the fabric', () => {
    const v = see(run(base(), { type: 'add', objects: [img, line] }), true)!;
    expect(v).toMatchObject({ w: 60, h: 50 }); expect([v.x, v.y]).toEqual([40, 45]);
    expect(v.films).toHaveLength(1); expect(v.films[0]).toMatchObject({ ink: true, image: { w: 100, h: 80, matrix: [1, 0, 0, 1, -20, -15] } }); expect(v.films[0].image!.clip).toMatch(/^M/);
  });
  it('puts white film under it when there is some', () => {
    const v = see(run(base(), { type: 'add', objects: [img, line] }), false)!;
    expect(v.films.map((f) => [!!f.image, f.color])).toEqual([[true, '#ffffff'], [false, '#ffffff']]);
  });
  it('shows the whole picture without a line, and other film in its own colour', () => {
    expect(see(run(base(), { type: 'add', objects: [img] }), true)).toMatchObject({ x: 20, y: 30, w: 100, h: 80 });
    const v = see(run(base(), { type: 'add', objects: [img, { ...line, matrix: [1, 0, 0, 1, 200, 200] }] }), false)!;
    expect(v.films[0].image!.clip).toBeUndefined(); expect(v.films[1].color).toBe(emptyDoc().layers[0].color); expect(v.w).toBeCloseTo(210, 0);
  });
  it('leaves designs from film alone as they were, and an empty project empty', () => {
    expect(see(run(emptyDoc(), { type: 'add', objects: [line] }), true)!.films).toMatchObject([{ color: emptyDoc().layers[0].color }]);
    expect(see(base(), true)).toBeNull();
  });
  it('shows rhinestones in their own size on top of everything, not the holes for them', () => {
    const d = run(emptyDoc(), { type: 'add', objects: [line, line] }), id = d.objects[0].id, v = see(run(d, { type: 'stones', ids: [id], stones: { size: 'ss10' } }), true)!;
    expect(v.films.map((f) => !!f.stones)).toEqual([true, false]); expect(v.films[0].stones!.r).toBeCloseTo(1.4);
    const e = run(d, { type: 'stones', ids: [id], stones: { size: 'ss10' } }); expect(v.films[0].stones!.at).toHaveLength(stonePoints(e.objects[0]).length);
    const g = facets(v.films[0].stones!); for (const p of [g.light, g.dark, g.top, g.spark]) { expect(p).toMatch(/^M/); expect(p).not.toMatch(/NaN/); }
  });
  it('fits a design between the button and the brim of a cap', () => {
    for (const d of [{ w: 300, h: 60 }, { w: 80, h: 80 }, { w: 50, h: 200 }]) { const w = capWidth(d), h = w * d.h / d.w, at = capSpot({ w, h }); expect(w).toBeLessThanOrEqual(110); expect(at.y - h / 2).toBeGreaterThan(CAP.button.ry); expect(at.y + h / 2).toBeLessThan(110); }
  });
  it('explains the two steps, and does not search for marks on blank film', () => {
    const d = run(base(), { type: 'add', objects: [img, line] }, { type: 'job', patch: { materialId: 'htv-sublimation', mirror: true, regmarks: true } }), m = findMaterial('htv-sublimation');
    const steps = pressSteps(m, pressOf(m)!, pressFilms(d), false).map((s) => s.text.en).join('\n');
    expect(steps).toMatch(/155\s°C[\s\S]*mirrored[\s\S]*195\s°C/);
    const hint = preflight(d).find((i) => i.id === 'marks-film')!;
    expect(preflight(run(d, ...hint.fix!.commands)).some((i) => i.id === 'marks-film' || i.level === 'error')).toBe(false);
  });
});
