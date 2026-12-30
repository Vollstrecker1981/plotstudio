import { afterEach, describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc, type NewObject } from '../src/core/commands';
import { cutLength, encode, homeCommands, INIT, packets, pathCommands, planToGpgl, regmarkCommands, setupCommands, toolCommands } from '../src/core/gpgl';
import { findPlotter } from '../src/core/machines';
import { findMaterial, PEN_SETTINGS } from '../src/core/materials';
import { buildPlan, measuredOn, printScale, type Plan } from '../src/core/plan';
import { translate } from '../src/core/geometry';
import type { Doc, JobSetup } from '../src/core/types';
import { Machine, type JobPhase } from '../src/engine/machine';
import { patient, Simulator, type Transport } from '../src/engine/transport';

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
    // sheet 200 × 100, inset 15: area 170 × 70 mm = 3400 × 1400 units, search starts 4.1 mm before the marks
    expect(regmarkCommands({ inset: 15, w: 170, h: 70 })).toEqual(['TB50,0', 'TB99', 'TB52,2', 'TB51,400', 'TB53,10', 'TB55,1', 'TB123,1400,3400,218,218']);
    expect(regmarkCommands({ inset: 10, w: 190, h: 277 }, { x: 3, y: -20 }).at(-1)).toBe('TB123,5540,3800,0,178');
    const plan = buildPlan(doc([{ type: 'shape', shape: { kind: 'rect', w: 10, h: 10, radius: 0 }, matrix: translate(45, 55) }], { regmarks: true, regInset: 15 }));
    // the corner (40, 50) becomes (25, 35) relative to the marks → y,x = 700,500
    expect(planToGpgl(plan)).toContain('\x03M700,500\x03');
  });
  it('follows a print that the printer has shrunk', () => {
    const at = { type: 'shape', shape: { kind: 'rect', w: 10, h: 10, radius: 0 }, matrix: translate(105, 105) } as NewObject, job = { regmarks: true, regInset: 10, media: { w: 210, h: 297 } };
    const p = { x: 0.95, y: 0.95, sheet: { w: 210, h: 297 } }, g = planToGpgl(buildPlan(doc([at], job), [], p));
    // marks 95 % apart; the corner 90 mm from the first mark is 85.5 mm away on paper
    expect(g).toContain('TB123,5263,3610,118,118');
    expect(g).toContain('\x03M1710,1710\x03');
    // without marks nothing was printed, so nothing is scaled
    expect(buildPlan(doc([at], { ...job, regmarks: false }), [], p).bounds).toEqual(buildPlan(doc([at], { ...job, regmarks: false })).bounds);
    // the scale turns with the paper
    const q = { ...p, x: 0.9 };
    expect(printScale(doc([at], job).job, q)).toEqual({ x: 0.9, y: 0.95 });
    expect(printScale(doc([at], { ...job, media: { w: 297, h: 210 } }).job, q)).toEqual({ x: 0.95, y: 0.9 });
    expect([measuredOn({ w: 297, h: 210 }, p), measuredOn({ w: 297, h: 420 }, p)]).toEqual([true, false]);
  });
  it('packets never split a command and stay within 3 kB', () => {
    const cmds = ['M0,0', ...Array.from({ length: 1700 }, (_, i) => `D${i * 13},${i}`)], p = packets(cmds);
    expect(p.length).toBeGreaterThan(4);
    for (const x of p) { expect(x.length).toBeLessThanOrEqual(3072); expect(x.endsWith('\x03')).toBe(true); }
    expect(p.join('')).toBe(encode(cmds));
  });
  it('packets end after a set distance, at a lift or a sharp corner', () => {
    const box = ['M0,0', 'D2000,0', 'D2000,2000', 'D0,2000', 'D0,0'], curve = ['M0,0', ...Array.from({ length: 200 }, (_, i) => `D${Math.round(1000 * Math.sin(i / 60))},${Math.round(1000 * (1 - Math.cos(i / 60)))}`)];
    expect(packets([...box, ...box], 3072, 50).length).toBe(8);
    expect(packets(curve, 3072, 50).length).toBe(1);
    expect(packets([...curve, ...curve], 3072, 50).length).toBe(2);
    expect(packets([...box, ...curve], 3072, 50).join('')).toBe(encode([...box, ...curve]));
    expect(cutLength(encode(box))).toBe(400);
  });
  it('the machine only stops between lines unless a single line is too long', () => {
    const line = (n: number) => ['M0,0', ...Array.from({ length: n }, (_, i) => `D1000,${1000 + i}`)], cmds = [...toolCommands(vinyl, 'blade'), ...Array.from({ length: 9 }, () => line(150)).flat()], p = packets(cmds);
    expect(p.slice(1).every((x) => x[0] === 'M')).toBe(true);
    expect(p.join('')).toBe(encode(cmds));
  });
});

describe('showing a spot with the cutter', () => {
  it('starts at zero, moves with the tool raised and goes back', async () => {
    const { m, sim } = await setup();
    await expect(m.moveTo([10, 10])).rejects.toThrow(/zero first/);
    await m.home('12x12');
    expect(m.state.head).toEqual([0, 0]);
    sim.log = '';
    await m.moveTo([72, 124.5]);
    expect(sent(sim.log)).toBe('M2490,1440\x03');
    expect(m.state.head).toEqual([72, 124.5]);
    await m.park();
    expect(m.state.head).toBeUndefined();
    expect(sent(sim.log)).toContain(encode(homeCommands()));
    expect(hasCut(sim.log)).toBe(false);
  });
  it('drops targets that were overtaken by newer ones', async () => {
    const { m, sim } = await setup(new Simulator(0.2));
    await m.home('12x12');
    sim.log = '';
    const first = m.moveTo([50, 0]);
    await until(() => sim.log.includes('M0,1000'));
    void m.moveTo([60, 0]); void m.moveTo([70, 0]); void m.moveTo([80, 0]);
    await first;
    expect(sent(sim.log)).toBe('M0,1000\x03M0,1600\x03');
    expect(m.state.head).toEqual([80, 0]);
  });
  it('forgets the position without a mat and for every job', async () => {
    const { m, sim } = await setup();
    await m.home('12x12');
    sim.loaded = false;
    await expect(m.moveTo([5, 5])).rejects.toThrow(/start again from zero/);
    expect(m.state.head).toBeUndefined();
    sim.loaded = true;
    await m.home('12x12');
    sim.loaded = false; await m.poll();
    expect([m.state.status, m.state.head]).toEqual(['unloaded', undefined]);
    sim.loaded = true; await m.poll();
    await m.home('12x12');
    await m.run(many());
    expect([m.job.phase, m.state.head]).toEqual(['done', undefined]);
  });
  it('stays out of a running job', async () => {
    const { m, sim } = await setup(new Simulator(0.05));
    await m.home('12x12');
    const job = m.run(many());
    await expect(m.home('12x12')).rejects.toThrow(/already running/);
    await m.park();
    await job;
    expect(m.job.phase).toBe('done');
    expect(sim.log).toContain('D');
  });
});

describe('machine with simulator', () => {
  it('full run sends exactly the plan and ends done', async () => {
    const { m, sim } = await setup(), plan = many();
    await m.run(plan);
    expect(m.job).toMatchObject({ phase: 'done', progress: 1 });
    expect(INIT + sent(sim.log)).toBe(planToGpgl(plan));
  });

  it('knows where the tool is, also for a few long lines before many short ones', async () => {
    const sim = new Simulator(0.02), { m } = await setup(sim), base = many(), line = (x: number, y: number, w: number) => [[x, y], [x + w, y]] as [number, number][];
    const plan: Plan = { ...base, steps: [{ ...base.steps[0], paths: [line(10, 10, 280), line(10, 20, 280), ...Array.from({ length: 200 }, (_, i) => line(10 + (i % 40) * 6, 40 + Math.floor(i / 40) * 5, 3))] }] };
    const seen: { strokes: number; progress: number; true: number }[] = [];
    m.on('change', () => { if (m.job.phase === 'running') seen.push({ strokes: m.job.strokes!, progress: m.job.progress, true: (sent(sim.log).match(/(^|\x03)M/g) ?? []).length }); });
    await m.run(plan);
    // It never runs ahead of what the machine has got, and never backwards.
    for (const [i, s] of seen.entries()) { expect(s.strokes).toBeLessThanOrEqual(s.true); if (i) expect(s.strokes).toBeGreaterThanOrEqual(seen[i - 1].strokes); }
    expect(seen[seen.length - 1]).toMatchObject({ strokes: 202, progress: 1 });
    // Two of 202 lines, but a good part of the time
    const two = seen.find((s) => s.strokes >= 2)!;
    expect(two.progress).toBeGreaterThan(0.05);
  });

  it('counts lines above and left of the registration marks too', async () => {
    const { m } = await setup(), base = many(), seen: number[] = [];
    m.on('change', () => { if (m.job.phase === 'running') seen.push(m.job.strokes!); });
    await m.run({ ...base, regmarks: { inset: 60, w: 100, h: 100 } as Plan['regmarks'] });
    expect([m.job.phase, seen[seen.length - 1]]).toEqual(['done', 8]);
  });

  it('cancel mid run flushes with ESC EOT and homes', async () => {
    const { m, sim } = await setup();
    m.on('change', () => { if (m.job.progress > 0 && m.job.phase === 'running') void m.cancel(); });
    await m.run(many());
    expect(m.job.phase).toBe('cancelled');
    expect(sim.log.endsWith(INIT + encode(homeCommands()))).toBe(true);
    expect(sent(sim.log).length).toBeLessThan(planToGpgl(many()).length);
  });

  it('keeps the machine supplied, and a pause and a cancel still get through', async () => {
    class Watched extends Simulator {
      packets = 0; dry = 0; most = 0;
      get rest() { return (this as unknown as { busyUntil: number }).busyUntil - Date.now(); }
      async write(d: string) {
        if (/(^|\x03)D\d/.test(d)) { this.packets++; if (this.rest <= 0) this.dry++; this.most = Math.max(this.most, this.rest); }
        await super.write(d);
      }
    }
    // Slower than PlotStudio expects, as a real machine may be
    const plan = buildPlan(doc(Array.from({ length: 18 }, (_, i) => ellipse(40 + (i % 10) * 20, 40 + Math.floor(i / 10) * 20)))), scale = 0.02;
    const run = async (ahead: boolean, act?: (m: Machine, sim: Watched) => Promise<void>) => {
      const sim = new Watched(scale * 1.3); sim.pace = scale; sim.ahead = ahead;
      const { m } = await setup(sim), seen: number[] = [];
      m.on('change', () => { if (m.job.phase === 'running') seen.push(m.job.progress); });
      const job = m.run(plan);
      await act?.(m, sim);
      await job;
      for (const [i, p] of seen.entries()) if (i) expect(p).toBeGreaterThanOrEqual(seen[i - 1]);
      return { m, sim };
    };
    const { m, sim } = await run(true), before = (await run(false)).sim;
    expect(m.job).toMatchObject({ phase: 'done', progress: 1, strokes: 18 });
    expect(before.dry).toBe(before.packets);
    expect(sim.packets).toBe(before.packets);
    // A short job: finding out the pace takes the first few packets.
    expect(sim.dry).toBeLessThan(sim.packets * 0.75);
    expect(sim.most).toBeLessThan(5000 * scale);
    expect(sent(sim.log)).toBe(sent(before.log));
    const some = (s: Watched) => until(() => s.packets > 8);
    const paused = await run(true, async (m, s) => { await some(s); m.pause(); await phase(m, 'paused'); expect(s.rest).toBeLessThanOrEqual(0); m.resume(); });
    expect(paused.m.job).toMatchObject({ phase: 'done', strokes: 18 });
    const stopped = await run(true, async (m, s) => { await some(s); await m.cancel(); });
    expect(stopped.m.job.phase).toBe('cancelled');
    expect(stopped.sim.packets).toBeLessThan(sim.packets);
  }, 30000);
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

  it('pauses soon inside one long line and goes on from the same spot', async () => {
    const { m, sim } = await setup(), plan = buildPlan(doc([{ type: 'shape', shape: { kind: 'rect', w: 200, h: 200, radius: 0 }, matrix: translate(130, 130) }]));
    let asked = false;
    m.on('change', () => { if (!asked && m.job.progress > 0) { asked = true; m.pause(); } });
    const run = m.run(plan);
    await phase(m, 'paused');
    const cmds = sent(sim.log).split('\x03').filter(Boolean), stop = cmds.at(-1)!, before = cmds.at(-2)!;
    expect(stop).toBe(`M${before.slice(1)}`);
    m.resume();
    await run;
    expect(INIT + sent(sim.log).replace(`${stop}\x03`, '')).toBe(planToGpgl(plan));
  });
  it('leaves the machine alone while a packet is being cut', async () => {
    const { m, sim } = await setup(new Simulator(0.2));
    await m.run(many());
    expect(sim.log.split('\x1b\x05').length).toBeLessThan(100);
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
  it('pen and blade in holders of their own: no stop, unless the blade is missing', async () => {
    const two = penJob();
    two.steps[0].settings = { ...two.steps[0].settings, tool: 2 };
    const seen = async (tools: string) => {
      const sim = new Simulator(0.001), holds: unknown[] = [];
      sim.tools = tools;
      const { m } = await setup(sim);
      m.on('change', () => { if (m.job.phase === 'toolchange') { holds.push([m.job.needs, m.job.holder, m.job.swap]); void m.resume(); } });
      await m.run(two);
      expect(m.job.phase).toBe('done');
      expect(sim.log.indexOf('J2\x03')).toBeGreaterThan(-1);
      expect(sim.log.indexOf('J1\x03')).toBeGreaterThan(sim.log.indexOf('J2\x03'));
      return holds;
    };
    expect(await seen('2,7')).toEqual([]);
    expect(await seen('0,7')).toEqual([['blade', 1, false]]);
  });
  it('resume or cancel right when the tool change is announced is not lost', async () => {
    for (const act of ['resume', 'cancel'] as const) {
      const { m } = await setup();
      m.on('change', () => { if (m.job.phase === 'toolchange') void m[act](); });
      await m.run(penJob());
      expect(m.job.phase).toBe(act === 'resume' ? 'done' : 'cancelled');
    }
  });

  it('gets an answer over USB that takes longer than one wait', async () => {
    // Like the usb library: a request that timed out stays in the queue and swallows the next answer.
    const queue: { over: boolean; give: (s: string) => void }[] = [], request = (ms: number) => new Promise<string>((res, rej) => {
      const q = { over: false, give: res };
      queue.push(q);
      if (ms) setTimeout(() => { q.over = true; rej(new Error('Cancelled')); }, ms);
    }), answer = (s: string) => { const q = queue.shift(); if (q && !q.over) q.give(s); };
    const read = patient(() => request(0));
    expect([await read(10), await read(10)]).toEqual([null, null]);
    expect(queue).toHaveLength(1);
    answer('    0\x03');
    expect(await read(10)).toBe('    0\x03');
    // The way it was before
    queue.length = 0;
    await request(5).catch(() => {});
    const second = request(20).catch(() => null);
    answer('    0\x03');
    expect(await second).toBe(null);
    // Nobody waits when the cable is pulled, and the next read says so.
    let pull = (_: Error) => {};
    const gone = patient(() => new Promise((_, rej) => { pull = rej; }));
    expect(await gone(5)).toBe(null);
    pull(new Error('disconnected'));
    await new Promise((r) => setTimeout(r, 5));
    await expect(gone(5)).rejects.toThrow('disconnected');
  });
  it('takes only the answer to the search for the marks as its result', async () => {
    // Over Bluetooth an answer may come in pieces, and the end of an earlier one must not count as "not found".
    const sim = new Simulator(0.001), pieces: string[] = [], read = sim.read.bind(sim);
    sim.read = async (ms) => { if (pieces.length) return pieces.shift()!; const r = await read(ms); if (r && r.length > 1) { pieces.push(r.slice(-1)); return r.slice(0, -1); } return r; };
    const { m } = await setup(sim);
    await m.run(buildPlan(doc([ellipse(100, 100)], { regmarks: true })));
    expect([m.job.phase, hasCut(sim.log)]).toEqual(['done', true]);
  });
  it('waits for a slow search, passes over strays, and says when no answer came at all', async () => {
    const plan = buildPlan(doc([ellipse(100, 100)], { regmarks: true })), answer = async (replies: string[]) => {
      const sim = new Simulator(0.001), read = sim.read.bind(sim), write = sim.write.bind(sim);
      let queue: string[] | null = null;
      sim.write = async (d) => { await write(d); if (d.includes('TB123')) { await read(5); queue = [...replies]; } else if (d.includes('\x1b')) queue = null; };
      sim.read = async (ms) => (queue ? (await new Promise((r) => setTimeout(r, 5)), queue.shift() ?? null) : read(ms));
      const { m } = await setup(sim);
      m.searchTime = 300;
      const error = await m.run(plan).then(() => '', (e: Error) => e.message);
      return { error, cut: hasCut(sim.log) };
    };
    expect(await answer(['\x03', '0\x03', '  ', '  0', '\x03'])).toEqual({ error: '', cut: true });
    const failed = await answer(['    1\x03']), silent = await answer([]);
    expect(failed.error).toContain('Antwort der Maschine: 1'); expect(failed.cut).toBe(false);
    expect(silent.error).toContain('keine Antwort'); expect(silent.cut).toBe(false);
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

  it('tells what sits in each holder', async () => {
    // A Cameo 5 Alpha pads its numbers.
    for (const [reply, id, tools] of [[' 2, 0', 'cameo5alpha', ['autoblade', 'empty']], ['0,7', 'cameo5alpha', ['empty', 'pen']], ['2,9', 'cameo4', ['autoblade', 'unknown']], ['2,0', 'portrait4', ['autoblade']], ['2,0', 'cameo3', []]] as const) {
      const sim = new Simulator(0.001, findPlotter(id));
      sim.tools = reply;
      const { m } = await setup(sim);
      expect(m.state.tools).toEqual(tools);
      expect(m.state.tool).toBe(tools[0] ?? null);
    }
  });

  it('believes the person about a holder it cannot read, until something else is reported', async () => {
    const sim = new Simulator(0.001); sim.tools = '0,0';
    const { m } = await setup(sim);
    m.choose(1, 'pen');
    expect(m.state).toMatchObject({ tool: 'pen', tools: ['pen', 'empty'], reported: ['empty', 'empty'] });
    await m.poll(); expect(m.state.tools).toEqual(['pen', 'empty']);
    sim.tools = '2,0'; await m.poll(); expect(m.state.tools).toEqual(['autoblade', 'empty']);
    sim.tools = '0,0'; await m.poll(); expect(m.state.tools).toEqual(['empty', 'empty']);
    m.choose(2, 'pen'); m.choose(2, null); expect(m.state.tools).toEqual(['empty', 'empty']);
    // Pen on the right, blade on the left, neither recognised: no stop in between.
    m.choose(1, 'blade'); m.choose(2, 'pen');
    const two = penJob(), holds: string[] = []; two.steps[0].settings = { ...two.steps[0].settings, tool: 2 };
    m.on('change', () => { if (m.job.phase === 'toolchange') { holds.push('stop'); void m.resume(); } });
    await m.run(two); expect(m.job.phase).toBe('done'); expect(holds).toEqual([]);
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
