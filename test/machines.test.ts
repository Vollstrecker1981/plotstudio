import { describe, expect, it } from 'vitest';
import { pick } from '../src/core/i18n';
import { applyCommand as run, emptyDoc, type Command, type NewObject } from '../src/core/commands';
import { setupCommands, toolCommands } from '../src/core/gpgl';
import { canUse, findPlotter, fullMats, MATS, mediaFor, oldModel, plotterByName, plotterByUsb, PLOTTERS } from '../src/core/machines';
import { MATERIALS, PEN_SETTINGS } from '../src/core/materials';
import { buildPlan } from '../src/core/plan';
import { preflight } from '../src/core/preflight';
import { region } from '../src/core/region';
import type { Doc, JobSetup } from '../src/core/types';
import { Machine } from '../src/engine/machine';
import { Simulator } from '../src/engine/transport';

const applyCommand = (d: Doc, c: Command) => run(d, c, { layoutText: () => [] });
const vinyl = MATERIALS[0].settings, p = findPlotter;
const doc = (x: number, w: number, job: Partial<JobSetup> = {}) => {
  const d = applyCommand(emptyDoc(), { type: 'job', patch: job }).doc;
  return applyCommand(d, { type: 'add', objects: [{ type: 'shape', shape: { kind: 'rect', w, h: 20, radius: 0 }, matrix: [1, 0, 0, 1, x + w / 2, 50] } as NewObject] }).doc;
};
const errors = (d: ReturnType<typeof doc>, id: string) => preflight(d, [], null, undefined, null, p(id)).filter((i) => i.level === 'error');

describe('cutters', () => {
  it('knows them by USB and Bluetooth name', () => {
    expect(plotterByUsb(0x0b4d, 0x1137)!.id).toBe('cameo4');
    expect(plotterByUsb(0x3844, 1)!.id).toBe('cameo5alpha');
    // The Alpha uses very common product numbers, so the vendor has to match.
    expect(plotterByUsb(0x0b4d, 1)).toBeUndefined();
    expect(plotterByUsb(0x1234, 0x1137)).toBeUndefined();
    expect(oldModel(0x0b4d, 0x112b)).toBe('Cameo 2');
    for (const [n, id] of [['CAMEO4-1B41', 'cameo4'], ['CAMEO4PLUS-1', 'cameo4plus'], ['Silhouette CAMEO 5 Alpha Plus', 'cameo5alphaplus'], ['CAMEOPROMARK2', 'cameopromk2'], ['PORTRAIT3', 'portrait3']]) expect(plotterByName(n)?.id, n).toBe(id);
    expect(plotterByName('Headphones')).toBeUndefined();
  });
  it('offers only mats that go into the machine', () => {
    for (const m of PLOTTERS) for (const k of m.mats) expect(MATS[k].w, `${m.name} ${k}`).toBeLessThanOrEqual(m.width + 10);
  });
  it('tells each machine the size of its mat and its own width', () => {
    expect(setupCommands('8x12', p('portrait3'))).toEqual(['TG3', 'FN0', 'TB50,0', '\\0,0', 'Z6096,4064']);
    expect(setupCommands('24x24', p('cameo4pro'))[0]).toBe('TG9');
    expect(setupCommands('none', p('cameo4')).at(-1)).toBe('Z60000,6096');
    expect(setupCommands('none', p('cameo4pro')).at(-1)).toBe('Z60000,12000');
  });
  it('takes the small mat in a Cameo under the number it has always known', () => {
    expect(setupCommands('8.5x12', p('cameo3'))).toEqual(['TG3', 'FN0', 'TB50,0', '\\0,0', 'Z6096,4318']);
    expect(setupCommands('8.5x12', p('portrait4'))[0]).toBe('TG11');
    const a4 = { mat: '8.5x12' as const, media: { w: 210, h: 297 } };
    expect(errors(doc(10, 180, a4), 'cameo3')).toEqual([]);
    expect(preflight(doc(10, 180, a4), [], null, undefined, null, p('cameo3')).map((i) => i.id)).toContain('small-mat');
    expect(fullMats(p('cameo4'))).toEqual(['12x12', '12x24']);
    expect(fullMats(p('portrait4'))).toContain('8.5x12');
  });
  it('fits the sheet to a new mat', () => {
    const full = { mat: '12x12' as const, media: { w: 304.8, h: 304.8 } }, m = p('cameo4');
    expect(mediaFor('8.5x12', full, m).w).toBeCloseTo(215.9);
    expect(mediaFor('12x24', full, m).h).toBeCloseTo(609.6);
    expect(mediaFor('8.5x12', { ...full, media: { w: 210, h: 297 } }, m)).toEqual({ w: 210, h: 297 });
    expect(mediaFor('none', full, m)).toEqual(full.media);
  });
  it('speaks the dialect of the machine', () => {
    expect(toolCommands(vinyl, 'blade', true, p('cameo3'))).toEqual(['J1', '!5,1', 'FX10,1', 'FE0,1', 'FF1,0,1', 'FF1,1,1', 'FC0,1,1', 'FC18,1,1', 'TF1,1']);
    expect(toolCommands({ ...PEN_SETTINGS, speed: 25 }, 'pen', true, p('cameo3'))).toEqual(['J1', '!10,1', 'FX10,1', 'FE0,1', 'FF0,0,1', 'FF0,0,1', 'FC0,1,1']);
    // One holder: nothing to choose, and never the second one
    const one = toolCommands({ ...vinyl, tool: 2 }, 'blade', true, p('portrait4'));
    expect(one.some((c) => c[0] === 'J')).toBe(false);
    expect(one.filter((c) => /^(FX|!|FC|TF)/.test(c)).every((c) => c.endsWith(',1'))).toBe(true);
  });
});

describe('preflight per cutter', () => {
  it('repairs a mat that does not fit', () => {
    const d = doc(10, 50), i = errors(d, 'portrait3').find((x) => x.id === 'mat-model')!;
    const e = applyCommand(d, i.fix!.commands[0]).doc;
    expect(canUse(e.job.mat, p('portrait3'))).toBe(true);
    expect(errors(e, 'portrait3')).toEqual([]);
  });
  it('names the mat in the unit picked for the mat', () => {
    const d = doc(10, 50), at = (unit: 'in' | 'cm') => preflight(d, [], null, undefined, null, p('portrait3'), [], unit).find((x) => x.id === 'mat-model')!;
    expect(at('in').text).toEqual({ de: 'Die Matte 12 × 12″ passt nicht in die Portrait 3.', en: 'The 12 × 12″ mat does not fit the Portrait 3.' });
    expect(at('cm').text).toEqual({ de: 'Die Matte 30,5 × 30,5 cm passt nicht in die Portrait 3.', en: 'The 30.5 × 30.5 cm mat does not fit the Portrait 3.' });
    expect(at('cm').fix!.label).toEqual({ de: 'Matte 20,3 × 30,5 cm verwenden', en: 'Use the 20.3 × 30.5 cm mat' });
  });
  it('takes A4 on a Portrait, but not up to its edge', () => {
    const a4 = { mat: '8x12' as const, media: { w: 210, h: 297 } };
    expect(errors(doc(10, 180, a4), 'portrait3')).toEqual([]);
    const d = doc(20, 188, a4), i = errors(d, 'portrait3');
    expect(i.map((x) => x.id)).toEqual(['reach']);
    expect(errors(applyCommand(d, i[0].fix!.commands[0]).doc, 'portrait3')).toEqual([]);
  });
  it('takes a sheet that sticks out of the mat a little, but cuts only on the mat', () => {
    const tall = { mat: '12x12' as const, media: { w: 240, h: 320 } }, ids = (d: Doc) => preflight(d, [], null, undefined, null, p('cameo5alpha')).map((i) => i.id);
    expect(ids(doc(10, 50, tall))).toEqual([]);
    const low = doc(10, 50, tall), at = applyCommand(low, { type: 'transform', ids: low.objects.map((o) => o.id), matrix: [1, 0, 0, 1, 0, 255] }).doc, i = errors(at, 'cameo5alpha');
    expect(i.map((x) => x.id)).toEqual(['reach']);
    expect(i[0].text.en).toContain('past the mat');
    expect(errors(applyCommand(at, i[0].fix!.commands[0]).doc, 'cameo5alpha')).toEqual([]);
    const inside = applyCommand(low, { type: 'align', ids: low.objects.map((o) => o.id), edge: 'bottom', to: 'media' }).doc;
    expect(errors(inside, 'cameo5alpha')).toEqual([]);
    // A pen is not called a blade there.
    const pen = { ...at, layers: at.layers.map((l) => ({ ...l, action: 'pen' as const })) }, said = errors(pen, 'cameo5alpha')[0];
    expect([said.id, said.text.de]).toEqual(['reach', 'Die Zeichnung reicht über die Matte hinaus. Dort hat der Stift keine Unterlage.']);
    // Crosswise it comes close to the rollers, and mirrored the part beside the mat is on the left of the design.
    const wide = { mat: '12x12' as const, media: { w: 320, h: 240 } };
    expect(ids(doc(10, 50, wide))).toEqual(['overhang']);
    const note = preflight(doc(10, 50, wide), [], null, undefined, null, p('cameo5alpha'))[0].text;
    expect(pick('fr', note)).toContain('15,2 mm');
    for (const i of [note, said.text]) expect(pick('fr', i)).not.toBe(i.en);
    const right = doc(10, 50, { ...wide, mirror: true, materialId: 'htv-smooth' }), left = applyCommand(right, { type: 'align', ids: right.objects.map((o) => o.id), edge: 'left', to: 'media' }).doc;
    expect(errors(left, 'cameo5alpha')).toEqual([]);
    expect(region(low.job)).toEqual({ x: 0, y: 0, w: 240, h: MATS['12x12'].h });
    expect(errors(doc(10, 50, { mat: '12x12', media: { w: 240, h: 360 } }), 'cameo5alpha').map((x) => x.id)).toEqual(['media']);
    expect(mediaFor('12x12', { mat: '12x24', media: { w: 240, h: 320 } }, p('cameo5alpha'))).toEqual({ w: 240, h: 320 });
    expect(mediaFor('12x12', { mat: '12x24', media: { w: 240, h: 500 } }, p('cameo5alpha')).h).toBeCloseTo(304.8);
  });
  it('keeps the registration marks on the mat', () => {
    const d = doc(40, 50, { mat: '12x12', media: { w: 240, h: 320 }, regmarks: true, regInset: 10 }), i = errors(d, 'cameo5alpha');
    expect(i.map((x) => x.id)).toEqual(['reg-mat']);
    const e = applyCommand(d, i[0].fix!.commands[0]).doc;
    expect(e.job.regInset).toBe(17);
    expect(errors(e, 'cameo5alpha')).toEqual([]);
  });
  it('allows wide sheets only on wide machines', () => {
    const wide = { mat: 'none' as const, media: { w: 500, h: 400 } };
    expect(errors(doc(10, 450, wide), 'cameo4').map((i) => i.id)).toContain('media');
    expect(errors(doc(10, 450, wide), 'cameo4pro')).toEqual([]);
  });
});

it.each(PLOTTERS.map((m) => m.id))('%s cuts a job from start to end', async (id) => {
  const sim = new Simulator(0.001, p(id)), m = new Machine(async () => sim, 1e6);
  await m.poll();
  expect(m.state).toMatchObject({ status: 'ready', plotter: id, tool: p(id).dialect === 3 ? null : 'autoblade' });
  await m.run(buildPlan(doc(10, 50, { mat: p(id).mats[0], media: { w: 100, h: 100 } })));
  expect(m.job.phase).toBe('done');
  expect(sim.log.includes('\x1b\x15')).toBe(p(id).dialect === 4);
  await m.stop();
});
