import { afterEach, describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, type NewObject } from '../src/core/commands';
import { encode, homeCommands, INIT, packets, pathCommands, planToGpgl, regmarkCommands, setupCommands, toolCommands } from '../src/core/gpgl';
import { findMaterial, PEN_SETTINGS } from '../src/core/materials';
import { buildPlan, type Plan } from '../src/core/plan';
import { translate } from '../src/core/geometry';
import type { Doc, JobSetup } from '../src/core/types';
import { Machine, type JobPhase } from '../src/engine/machine';
import { Simulator, type Transport } from '../src/engine/transport';

const vinyl = findMaterial('vinyl-gloss').settings;
const ctx = { layoutText: () => [] };
function doc(objects: NewObject[], job: Partial<JobSetup> = {}, pen = false): Doc {
  let d = emptyDoc();
  if (pen) d = applyCommand(d, { type: 'layer.add', layer: { id: 'x', action: 'pen', name: 'Stift' } }, ctx).doc;
  const penId = d.layers[1]?.id;
  d = applyCommand(d, { type: 'add', objects: objects.map((o) => ({ ...o, layerId: o.layerId === 'pen' ? penId : undefined })) }, ctx).doc;
  return { ...d, job: { ...d.job, ...job } };
}
const ellipse = (x: number, y: number, layerId?: string): NewObject => ({ type: 'shape', shape: { kind: 'ellipse', w: 40, h: 40 }, matrix: translate(x, y), layerId }) as NewObject;
const many = () => buildPlan(doc(Array.from({ length: 8 }, (_, i) => ellipse(40 + (i % 4) * 50, 40 + Math.floor(i / 4) * 50))));

const machines: Machine[] = [];
afterEach(async () => { for (const m of machines.splice(0)) await m.stop(); });
async function setup(sim = new Simulator(0.001), source: () => Promise<Transport | null> = async () => sim) {
  const m = new Machine(source, 30);
  machines.push(m);
  await m.poll();
  sim.log = '';
  return { m, sim };
}
/** Everything that was sent, without status and tool queries. */
const sent = (log: string) => log.replace(/\x1b[\x05\x15]/g, '').replaceAll(INIT, '');
const until = async (ok: () => boolean, ms = 4000) => { for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 5)); } };
const phase = (m: Machine, p: JobPhase) => until(() => m.job.phase === p);
const hasCut = (log: string) => /(^|\x03)D\d/.test(log);

describe('gpgl', () => {
  it('encodes y before x in 1/20 mm and drops repeated points', () => {
    expect(pathCommands([[[1, 2], [3, 2], [3.001, 2], [3, 5]]])).toEqual(['M40,20', 'D40,60', 'D100,60']);
    expect(pathCommands([[[11, 12], [13, 12]]], [10, 10])).toEqual(['M40,20', 'D40,60']);
  });
  it('tool setup strings', () => {
    expect(toolCommands(vinyl, 'blade')).toEqual(['J1', 'FX10,1', 'TJ0', '!5,1', 'FC0,1,1', 'FE0,1', 'FF1,0,1', 'FF1,1,1', 'FX10,1', 'TJ3', 'FC18,1,1', 'TF1,1']);
    expect(toolCommands(PEN_SETTINGS, 'pen')).toEqual(['J1', 'FX10,1', 'TJ0', '!10,1', 'FC0,1,1', 'FE0,1', 'FF0,0,1', 'FF0,0,1', 'FX10,1', 'TJ3', 'FC0,1,1']);
    expect(toolCommands(vinyl, 'blade', false)).not.toContain('TF1,1');
    expect(setupCommands('12x12')).toEqual(['TG1', 'FN0', 'TB50,0', '\\0,0', 'Z6096,6096']);
  });
  it('registration marks and their origin', () => {
    // sheet 200 × 100, inset 15: area 170 × 70 mm = 3400 × 1400 units, search starts 5 mm from the edge
    expect(regmarkCommands({ inset: 15, w: 170, h: 70 })).toEqual(['TB50,0', 'TB99', 'TB52,2', 'TB51,400', 'TB53,10', 'TB55,1', 'TB123,1400,3400,100,100']);
    const plan = buildPlan(doc([{ type: 'shape', shape: { kind: 'rect', w: 10, h: 10, radius: 0 }, matrix: translate(45, 55) }], { regmarks: true, regInset: 15 }));
    // the corner (40, 50) becomes (25, 35) relative to the marks → y,x = 700,500
    expect(planToGpgl(plan)).toContain('\x03M700,500\x03');
  });
  it('packets never split a command and stay within 3 kB', () => {
    const cmds = ['M0,0', ...Array.from({ length: 1700 }, (_, i) => `D${i * 13},${i}`)], p = packets(cmds);
    expect(p.length).toBeGreaterThan(4);
    for (const x of p) { expect(x.length).toBeLessThanOrEqual(3072); expect(x.endsWith('\x03')).toBe(true); }
    expect(p.join('')).toBe(encode(cmds));
  });
  it('the machine only stops between lines unless a single line is too long', () => {
    const line = (n: number) => ['M0,0', ...Array.from({ length: n }, (_, i) => `D1000,${1000 + i}`)], cmds = [...toolCommands(vinyl, 'blade'), ...Array.from({ length: 9 }, () => line(150)).flat()], p = packets(cmds);
    expect(p.slice(1).every((x) => x[0] === 'M')).toBe(true);
    expect(p.join('')).toBe(encode(cmds));
  });
});

describe('machine with simulator', () => {
  it('full run sends exactly the plan and ends done', async () => {
    const { m, sim } = await setup(), plan = many();
    await m.run(plan);
    expect(m.job).toMatchObject({ phase: 'done', progress: 1 });
    expect(INIT + sent(sim.log)).toBe(planToGpgl(plan));
  });

  it('cancel mid run flushes with ESC EOT and homes', async () => {
    const { m, sim } = await setup();
    m.on('change', () => { if (m.job.progress > 0 && m.job.phase === 'running') void m.cancel(); });
    await m.run(many());
    expect(m.job.phase).toBe('cancelled');
    expect(sim.log.endsWith(INIT + encode(homeCommands()))).toBe(true);
    expect(sent(sim.log).length).toBeLessThan(planToGpgl(many()).length);
  });

  it('pause waits for the next path and resume continues', async () => {
    const { m, sim } = await setup(), plan = many();
    let asked = false;
    m.on('change', () => { if (!asked && m.job.progress > 0) { asked = true; m.pause(); } });
    const run = m.run(plan);
    await phase(m, 'paused');
    const at = sim.log.length, before = sent(sim.log);
    await new Promise((r) => setTimeout(r, 80));
    expect(sim.log.length).toBe(at);
    m.resume();
    await run;
    expect(sent(sim.log.slice(at))).toMatch(/^[MJ]/);
    expect(before.length).toBeLessThan(planToGpgl(plan).length / 2);
    expect(INIT + sent(sim.log)).toBe(planToGpgl(plan));
    expect(m.job.phase).toBe('done');
  });

  const penJob = (): Plan => buildPlan(doc([ellipse(50, 50), ellipse(120, 50, 'pen')], {}, true));
  it('pen → blade stops in toolchange until resume()', async () => {
    const { m, sim } = await setup(), plan = penJob();
    expect(plan.steps.map((s) => s.kind)).toEqual(['pen', 'blade']);
    const run = m.run(plan);
    await phase(m, 'toolchange');
    await new Promise((r) => setTimeout(r, 80));
    expect(m.job).toMatchObject({ phase: 'toolchange', needs: 'blade' });
    expect(sim.log).not.toContain('FC18,1,1');
    m.resume();
    await run;
    expect(sim.log).toContain('FC18,1,1');
    expect(m.job.phase).toBe('done');
  });
  it('resume or cancel right when the tool change is announced is not lost', async () => {
    for (const act of ['resume', 'cancel'] as const) {
      const { m } = await setup();
      m.on('change', () => { if (m.job.phase === 'toolchange') void m[act](); });
      await m.run(penJob());
      expect(m.job.phase).toBe(act === 'resume' ? 'done' : 'cancelled');
    }
  });

  it('missing registration marks: error and not a single cut', async () => {
    const { m, sim } = await setup();
    sim.regmarksVisible = false;
    await expect(m.run(buildPlan(doc([ellipse(100, 100)], { regmarks: true })))).rejects.toThrow(/Registration marks/);
    expect(m.job.phase).toBe('error');
    expect(sim.log).toContain('TB123');
    expect(hasCut(sim.log)).toBe(false);
  });

  it('unloaded media waits', async () => {
    const { m, sim } = await setup();
    sim.loaded = false;
    const run = m.run(buildPlan(doc([ellipse(50, 50)])));
    await until(() => m.state.status === 'unloaded');
    await new Promise((r) => setTimeout(r, 100));
    expect(m.job.phase).toBe('running');
    expect(hasCut(sim.log)).toBe(false);
    sim.loaded = true;
    await run;
    expect(m.job.phase).toBe('done');
    expect(hasCut(sim.log)).toBe(true);
  });

  it('unplugging ends in error/offline and polling reconnects', async () => {
    const sim = new Simulator(0.001);
    let plugged = true;
    const real = sim.write.bind(sim);
    sim.write = async (d) => { if (!plugged) throw new Error('gone'); await real(d); };
    const { m } = await setup(sim, async () => (plugged ? sim : null));
    let pulled = false;
    m.on('change', () => { if (!pulled && m.job.progress > 0) { pulled = true; plugged = false; } });
    await expect(m.run(many())).rejects.toThrow('gone');
    expect(m.job.phase).toBe('error');
    m.start();
    await until(() => m.state.status === 'offline');
    plugged = true;
    await until(() => m.state.status === 'ready');
    expect(m.state.kind).toBe('simulator');
  });

  it('TF depth is only sent to an AutoBlade', async () => {
    for (const [tools, depth] of [['2,0', true], ['1,0', false], ['3,0', false]] as const) {
      const sim = new Simulator(0.001);
      sim.tools = tools;
      const { m } = await setup(sim);
      await m.run(buildPlan(doc([ellipse(50, 50)])));
      expect(sim.log.includes('TF1,1')).toBe(depth);
    }
  });
});
