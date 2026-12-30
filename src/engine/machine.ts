import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { BLADES, type Plan } from '../core/plan';
import type { Pt } from '../core/types';
import { holderOf, type Plotter } from '../core/machines';
import { Flow, Pace, Tracker } from '../core/progress';
import { cutLength, encode, homeCommands, inCurve, INIT, packing, pathCommands, REG_FOUND, regmarkCommands, setupCommands, STATUS, toolCommands, TOOLS, VERSION } from '../core/gpgl';
import { findDevice, DriverError, PermissionError, Simulator, type Transport } from './transport';

export type MachineStatus = 'offline' | 'no-permission' | 'ready' | 'moving' | 'unloaded' | 'paused' | 'cancelled';
export type JobPhase = 'idle' | 'registering' | 'running' | 'paused' | 'toolchange' | 'done' | 'cancelled' | 'error';
/** What the person says is in a holder the machine cannot read, such as a printed pen holder. Holds as long as the machine keeps reporting the same. */
export interface Choice { as: 'pen' | 'blade'; reported: string }
export type Choices = [Choice | null, Choice | null];
export interface MachineState { status: MachineStatus; /** Where the raised tool is, in mm from the zero of the machine, which cannot be asked. Known only while PlotStudio moves it corner by corner. */ head?: Pt; model: string; kind: Transport['kind'] | null; version: string; /** In holder 1 */ tool: string | null; /** In each holder, the left one first. Empty while the machine does not tell */ tools: string[]; /** What the machine itself reports, `tools` also knows what the person has chosen */ reported: string[]; /** Id of the model, see core/machines */ plotter: string | null; problem?: string; /** Windows: the exchanged driver that keeps PlotStudio from the cutter */ driver?: string }
export interface JobState { phase: JobPhase; /** 0..1 of the estimated time */ progress: number; /** Lines that are done, with the part of the current one behind the point */ strokes?: number; label: string; step: number; steps: number; error?: string; startedAt?: number; needs?: 'pen' | 'blade'; /** During a tool change: the holder it goes into, and whether the tool used before has to come out of it */ holder?: 1 | 2; swap?: boolean }

/** How long before the end of a packet the next one is sent, in ms. A pause takes that much longer to begin. */
const LEAD = 900;
/** ms of work in one packet */
const PACKET = 1300;
const TOOL_NAMES: Record<string, string> = { 0: 'empty', 1: 'ratchet', 2: 'autoblade', 3: 'deepcut', 4: 'kraft', 5: 'rotary', 7: 'pen', 255: 'error' };
const STATES: Record<string, MachineStatus> = { 0: 'ready', 1: 'moving', 2: 'unloaded', 3: 'paused', 4: 'cancelled' };
class Cancelled extends Error {}

export class Machine extends EventEmitter {
  state: MachineState = { status: 'offline', model: '', kind: null, version: '', tool: null, tools: [], reported: [], plotter: null };
  job: JobState = { phase: 'idle', progress: 0, label: '', step: 0, steps: 0 };
  private link: Transport | null = null;
  private timer?: NodeJS.Timeout;
  private polling = false;
  private wantCancel = false;
  /** What is known about the speed of this machine */
  private pace = new Pace();
  private paceOf = '';
  get timing() { return this.pace.facts; }
  /** Moves the progress on while the machine works */
  private live: (() => void) | null = null;
  private wantPause = false;
  private resumeStep: (() => void) | null = null;

  constructor(private connect: () => Promise<Transport | null> = findDevice, private pollMs = 1500) { super(); }

  start() { this.timer ??= setInterval(() => void this.poll(), this.pollMs); void this.poll(); }
  async stop() { clearInterval(this.timer); this.timer = undefined; if (this.busy) await this.cancel(); await this.drop(); }
  get busy() { return ['registering', 'running', 'paused', 'toolchange'].includes(this.job.phase); }

  choices: Choices = [null, null];
  /** null: believe the machine again */
  choose(holder: 1 | 2, as: Choice['as'] | null) {
    if (this.busy) throw new Error('Während des Schneidens nicht möglich / not possible while cutting');
    const reported = this.state.reported[holder - 1];
    if (reported === undefined) throw new Error('Der Plotter meldet diesen Halter nicht / the cutter does not report this holder');
    this.choices = this.choices.map((c, i) => (i === holder - 1 ? as && { as, reported } : c)) as Choices;
    this.showTools(this.state.reported);
  }
  private showTools(reported: string[]) {
    // Another reading means that the holder was changed, then the choice is out of date. An error may pass.
    this.choices = this.choices.map((c, i) => (c && reported[i] !== undefined && reported[i] !== 'error' && reported[i] !== c.reported ? null : c)) as Choices;
    const tools = reported.map((r, i) => (r !== 'error' && this.choices[i]?.as) || r);
    this.setState({ tool: tools[0] ?? null, tools, reported });
  }

  /** Switches between real hardware and the simulator. */
  async setSource(connect: () => Promise<Transport | null>) {
    if (this.busy) throw new Error('Während des Schneidens nicht möglich / not possible while cutting');
    this.connect = connect;
    await this.drop();
    this.setState({ status: 'offline', model: '', kind: null, version: '', tool: null, tools: [], reported: [], plotter: null });
    await this.poll();
  }

  private setState(p: Partial<MachineState>) {
    const next = { ...this.state, ...p };
    if (!p.driver && (p.kind || 'problem' in p)) delete next.driver;
    // Without a mat or a connection nobody knows where the tool is.
    if (next.status !== 'ready' && next.status !== 'moving') delete next.head;
    if (JSON.stringify(next) !== JSON.stringify(this.state)) { this.state = next; this.emit('change'); }
  }
  private setJob(p: Partial<JobState>) { this.job = { ...this.job, ...p }; this.emit('change'); }
  private async drop() { const l = this.link; this.link = null; await l?.close().catch(() => {}); }

  async poll() {
    if (this.polling || this.busy) return;
    this.polling = true;
    try {
      if (!this.link) {
        this.link = await this.connect();
        if (!this.link) return this.setState({ status: 'offline', model: '', kind: null, plotter: null, problem: undefined });
        const { model, kind, plotter } = this.link;
        if (this.paceOf !== `${kind} ${model}`) { this.pace = new Pace(); this.paceOf = `${kind} ${model}`; }
        await this.link.write(INIT);
        this.setState({ model, kind, plotter: plotter?.id ?? null, problem: undefined, version: (await this.ask(VERSION, 3000)) ?? '' });
      }
      await this.readTool();
      this.setState({ status: await this.status() });
    } catch (e) {
      await this.drop();
      this.setState(e instanceof PermissionError ? { status: 'no-permission', model: e.message, kind: null, tool: null, tools: [], reported: [] } : { status: 'offline', kind: null, tool: null, tools: [], reported: [], problem: String((e as Error).message ?? e), driver: e instanceof DriverError ? e.driver : undefined });
    } finally { this.polling = false; }
  }
  /** Replies may arrive glued together, then only the last complete one counts, or in pieces, then the rest follows at once. */
  private async ask(q: string, ms = 2000): Promise<string | null> {
    if (!this.link) throw new Error('Keine Verbindung zur Maschine / not connected');
    await this.link.write(q);
    let r = await this.link.read(ms);
    for (let i = 0; r && !r.endsWith('\x03') && i < 5; i++) r += (await this.link.read(100)) ?? '';
    return r ? r.split('\x03').filter((x) => x !== '').pop() ?? null : null;
  }
  private async status(): Promise<MachineStatus> {
    for (let i = 0; i < 3; i++) { const r = await this.ask(STATUS); if (r !== null && STATES[r.trim()]) return STATES[r.trim()]; }
    throw new Error('Maschine antwortet nicht / machine does not respond');
  }
  private async readTool() {
    // The Cameo 3 does not know this question and would leave it unanswered.
    if (this.link?.plotter?.dialect === 3) return this.setState({ tool: null, tools: [], reported: [] });
    const r = await this.ask(TOOLS, 1000), codes = r?.split(',').slice(0, this.link?.plotter?.holders ?? 2).map((x) => x.trim()) ?? [];
    this.showTools(codes.map((c) => TOOL_NAMES[c] ?? 'unknown'));
  }

  private target: Pt | null = null;
  private driving = false;
  /** Has the connection to itself, between two status polls and never during a job. */
  private async alone(work: (link: Transport) => Promise<void>) {
    while (this.polling) await sleep(10);
    if (this.busy) throw new Error('Es läuft bereits ein Auftrag / a job is already running');
    const { link } = this;
    if (!link) throw new Error('Keine Maschine verbunden / no machine connected');
    this.polling = true;
    try { await work(link); } catch (e) { this.setState({ head: undefined }); throw e; } finally { this.polling = false; }
  }
  /** Like ready(), but the mat may be taken out at any time and no job is there to be cancelled. */
  private async arrive(fresh = false) {
    for (const end = Date.now() + 20000; Date.now() < end; await sleep(30)) {
      const s = await this.status();
      this.setState({ status: s });
      if (s === 'ready' || (fresh && s === 'cancelled')) return;
      if (s !== 'moving') throw new Error('Die Maschine hat angehalten. Fang noch einmal beim Nullpunkt an. / the cutter stopped, start again from zero');
    }
    throw new Error('Maschine antwortet nicht / machine does not respond');
  }
  /** Takes the raised tool to the zero of the mat. Every position is counted from there. */
  home(mat: Plan['mat']) {
    return this.alone(async (link) => {
      this.setState({ head: undefined });
      await link.write(INIT);
      await this.arrive(true);
      await link.write(encode([...setupCommands(mat, link.plotter), 'M0,0']));
      await this.arrive();
      this.setState({ head: [0, 0] });
    });
  }
  /** Moves the raised tool. A newer target replaces one that still waits, so that nothing piles up. */
  async moveTo(p: Pt) {
    if (!this.state.head) throw new Error('Fahr zuerst zum Nullpunkt / go to zero first');
    this.target = p;
    if (this.driving) return;
    this.driving = true;
    try {
      await this.alone(async (link) => {
        while (this.target && this.state.head) {
          const to = this.target;
          this.target = null;
          await link.write(encode(pathCommands([[to]])));
          await this.arrive();
          this.setState({ head: to });
        }
      });
    } finally { this.driving = false; this.target = null; }
  }
  /** Back to zero, and the position is no longer kept. */
  async park() {
    if (!this.state.head || this.busy) return;
    this.target = null;
    await this.alone(async (link) => { await link.write(encode(homeCommands())); await this.arrive(); this.setState({ head: undefined }); });
  }

  async run(plan: Plan, search = { x: 0, y: 0 }): Promise<void> {
    if (this.busy) throw new Error('Es läuft bereits ein Auftrag / a job is already running');
    if (!this.link) throw new Error('Keine Maschine verbunden / no machine connected');
    if (!plan.steps.length) throw new Error('Nichts zu schneiden / nothing to cut');
    this.wantCancel = this.wantPause = false;
    this.setJob({ phase: plan.regmarks ? 'registering' : 'running', progress: 0, strokes: 0, label: '', step: 0, steps: plan.steps.length, error: undefined, needs: undefined, holder: undefined, swap: undefined, startedAt: Date.now() });
    this.target = null;
    while (this.polling) await sleep(10);
    this.setState({ head: undefined });
    const link = this.link;
    try {
      if (!link) throw new Error('Keine Verbindung zur Maschine / not connected');
      await link.write(INIT);
      await this.ready(true);
      await this.readTool();
      await link.write(encode(setupCommands(plan.mat, link.plotter)));
      let origin: Pt = [0, 0];
      if (plan.regmarks) {
        // A late answer to an earlier question must not pass for the result of the search.
        for (let i = 0; i < 5 && (await link.read(50)) !== null; i++);
        await link.write(encode(regmarkCommands(plan.regmarks, search)));
        const found = await this.searched(link);
        if (found === null) throw new Error('Der Plotter hat nach den Passermarken gesucht, aber keine Antwort geschickt. Schalte ihn aus und wieder ein, verbinde ihn neu und versuch es noch einmal. / The cutter searched for the registration marks but sent no answer. Turn it off and on again, reconnect it and try once more.');
        if (found !== REG_FOUND) {
          const code = found.replace(/\x03/g, '').trim();
          throw new Error(`Passermarken nicht gefunden (Antwort der Maschine: ${code}). Miss den Abstand der gedruckten Marken nach, prüfe Lage auf der Matte und Licht, oder verschiebe die Suche. / Registration marks not found (machine replied: ${code}). Measure the distance between the printed marks, check position on the mat and lighting, or shift the search.`);
        }
        origin = [plan.regmarks.inset, plan.regmarks.inset];
        this.setJob({ phase: 'running' });
      }
      const track = new Tracker(), most = link.plotter?.maxSpeed ?? 30;
      for (const s of plan.steps) track.add({ settings: { ...s.settings, speed: Math.min(most, s.settings.speed) } }, s.paths, (p) => pathCommands(p, origin));
      const speedup = link.pace ?? 1, flow = new Flow(track, this.pace, speedup), show = () => { const { strokes, share } = track.where(flow.done); this.setJob({ progress: share, strokes }); };
      /** The machine has done everything it was sent. */
      const settled = () => { flow.settle(); this.live = null; show(); };
      for (const [i, step] of plan.steps.entries()) {
        if (i && plan.steps[i - 1].kind !== step.kind) {
          await this.ready();
          await link.write(encode(['M0,0']));
          await this.readTool();
          const holder = holderOf(step.settings, link.plotter), swap = holder === holderOf(plan.steps[i - 1].settings, link.plotter), there = this.state.tools[holder - 1];
          // Pen and blade in holders of their own: the machine changes over by itself, if it sees the right tool there.
          if (swap || !(step.kind === 'pen' ? there === 'pen' : BLADES.includes(there))) {
            await this.hold({ phase: 'toolchange', needs: step.kind, holder, swap });
            await this.readTool();
          }
          this.setJob({ phase: 'running', needs: undefined, holder: undefined, swap: undefined });
        }
        this.setJob({ step: i + 1, label: step.name });
        const auto = this.state.tool === null || this.state.tool === 'autoblade' || this.state.tool === 'empty';
        const cmds = [...toolCommands(step.settings, step.kind, auto, link.plotter), ...pathCommands(step.paths, origin)];
        let last = '', before = '', held = 0;
        // A bit more than a second of work at a time, by what is known about this machine
        const first = flow.sent, index = cmds.map(((n) => (c: string) => (/^[MD]-?\d/.test(c) ? n++ : -1))(first));
        const parts = packing(cmds, 3072, PACKET * speedup, link.ahead ? 2 * PACKET * speedup : Infinity, (i) => (index[i] < 0 ? 0 : flow.time(index[i], index[i] + 1)));
        const back: string[] = [], take = (): string | undefined => back.pop() ?? (parts.next().value || undefined);
        for (let p = take(), next = take(); p; p = next, next = take()) {
          this.check();
          if (!flow.idle) {
            // The next packet goes out while the one before is still at work. Otherwise the machine runs dry: it stops, and its panel blinks.
            await this.rest(flow.left() - LEAD * speedup);
            const s = await this.status();
            this.setState({ status: s });
            if (s !== 'moving') { await this.ready(); settled(); }
          }
          this.check();
          // Better to finish a curve than to stop in it, as long as that takes only a few seconds.
          const lift = this.wantPause && inCurve(before, p) ? p.search(/(?<=\x03)M/) : -1;
          if (lift > 0) { if (next) back.push(next); next = p.slice(lift); p = p.slice(0, lift); }
          if (this.wantPause && !(inCurve(before, p) && (held += cutLength(p)) < step.settings.speed * 40)) {
            held = 0;
            if (!flow.idle) { await this.ready(); settled(); }
            // In the middle of a line a move to the same spot lifts the tool; the next stroke puts it down again.
            if (p[0] === 'D' && last) { await link.write(encode([`M${last}`])); await this.ready(); }
            await this.hold({ phase: 'paused' });
            this.wantPause = false;
            this.setJob({ phase: 'running' });
          }
          flow.add((p.match(/(^|\x03)[MD]-?\d/g) ?? []).length);
          // A packet can take several seconds. Until the machine says it is done, the picture goes on with the usual pace.
          let shown = Date.now();
          this.live = () => { const now = Date.now(); if (now - shown < 200) return; shown = now; show(); };
          await link.write(p);
          if (!link.ahead || !next || !flow.sure(next[0] !== 'D')) {
            // Asking all the time is of no use, so ask only once the packet can be done.
            await this.rest(flow.left() * 0.7);
            await this.ready();
            settled();
          }
          last = /[MD]([-\d]+,[-\d]+)\x03$/.exec(p)?.[1] ?? '';
          // Two points are needed to see the curve, and a packet may hold just one.
          before = (before + p).slice(-100);
        }
      }
      await link.write(encode(homeCommands()));
      await this.ready();
      this.setJob({ phase: 'done', progress: 1 });
    } catch (e) {
      this.live = null;
      const cancelled = e instanceof Cancelled;
      // Flush the plotter's buffer and lift the tool before anything else.
      await link?.write(INIT + encode(homeCommands())).catch(() => {});
      this.setJob({ phase: cancelled ? 'cancelled' : 'error', error: cancelled ? undefined : (e as Error).message, needs: undefined, holder: undefined, swap: undefined });
      if (!cancelled) { await this.drop(); throw e; }
    }
  }
  /** How long the search for the marks may take, in ms */
  searchTime = 90000;
  /** The result of the search, null without one. Status queries would mix with it, so this only listens. The result is padded; anything else is a stray. */
  private async searched(link: Transport): Promise<string | null> {
    let heard = '';
    for (const end = Date.now() + this.searchTime; Date.now() < end;) {
      this.check();
      heard += (await link.read(1000)) ?? '';
      const result = heard.match(/[^\x03]*\x03/g)?.find((x) => /^ +\S/.test(x));
      if (result) return result;
    }
    return heard.match(/[^\x03]*\S[^\x03]*\x03/g)?.pop() ?? null;
  }
  /** Waits for resume() or cancel(). Listening starts before the phase is announced, so neither can get lost. */
  private async hold(job: Partial<JobState>) {
    this.check();
    const resumed = new Promise<void>((r) => { this.resumeStep = r; });
    this.setJob(job);
    await resumed;
    this.check();
  }
  /** Sleeps in small steps so that a cancel gets through at once. */
  private async rest(ms: number) { for (const end = Date.now() + ms; Date.now() < end;) { this.check(); this.live?.(); await sleep(Math.min(50, end - Date.now())); } }
  private check() { if (this.wantCancel) throw new Cancelled(); }
  /** `fresh`: a cancel state left over from the previous job must not abort the new one. */
  private async ready(fresh = false) {
    for (;;) {
      this.check();
      const s = await this.status();
      this.setState({ status: s });
      if (s === 'ready' || (fresh && s === 'cancelled')) return;
      if (s === 'cancelled') throw new Cancelled();
      if (s === 'moving') this.live?.();
      await sleep(60);
    }
  }
  pause() { if (this.job.phase === 'running') { this.wantPause = true; this.emit('change'); } }
  get pausing() { return this.wantPause; }
  resume() { this.wantPause = false; const r = this.resumeStep; this.resumeStep = null; r?.(); }
  async cancel() {
    if (!this.busy) return;
    this.wantCancel = true;
    this.resume();
    for (let i = 0; i < 100 && this.busy; i++) await sleep(50);
  }
  dismiss() { if (!this.busy) this.setJob({ phase: 'idle', progress: 0, error: undefined }); }
}
export const simulatorSource = (scale = 1, plotter?: Plotter) => { const s = new Simulator(scale, plotter); return async () => s; };
