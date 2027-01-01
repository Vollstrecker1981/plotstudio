import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { applyCommand, emptyDoc } from '../src/core/commands';
import { buildPlan } from '../src/core/plan';
import { findPlotter } from '../src/core/machines';
import { chunkSize, connect, CONTROL, nearby, READ, WRITE, type Peripheral, type Radio } from '../src/engine/ble';
import { attach, isMacId } from '../src/engine/bluetooth';
import { Machine } from '../src/engine/machine';
import { Simulator } from '../src/engine/transport';

const ID = '0123456789abcdef0123456789abcdef', device = { address: ID, name: 'CAMEO 5 ALPHA-000000' }, fast = { search: 200, settle: 5 };

/** A virtual Cameo 5 Alpha behind Bluetooth LE: replies come in pieces, and every seventh write is turned down once */
function world({ state = 'poweredOn', mtu = 94 as number | null, frame = 7 } = {}) {
  const sim = new Simulator(0, findPlotter('cameo5alpha')), radio = new EventEmitter(), greeted: string[] = [], sizes: number[] = [];
  let n = 0, refuse = true;
  const ch = (uuid: string) => {
    const e = new EventEmitter();
    return Object.assign(e, {
      uuid, async subscribeAsync() {},
      async writeAsync(d: Buffer) {
        if (greeted.length < 3) { greeted.push(uuid); return; }
        if (++n % 7 === 0 && refuse) { refuse = false; n--; throw new Error('Unlikely error'); }
        refuse = true;
        sizes.push(d.length);
        control.emit('data', Buffer.from('1\x03'));
        pending += d.toString('latin1');
        // The simulator wants whole commands.
        const end = Math.max(pending.lastIndexOf('\x03') + 1, /\x1b[^\x03]$/.test(pending) ? pending.length : 0);
        if (!end) return;
        await sim.write(pending.slice(0, end)); pending = pending.slice(end);
        for (let r; (r = await sim.read(0));) for (let o = 0; o < r.length; o += frame) read.emit('data', Buffer.from(r.slice(o, o + frame), 'latin1'));
      },
    });
  };
  let pending = '';
  const control = ch(CONTROL), read = ch(READ), write = ch(WRITE);
  const cutter: EventEmitter & Peripheral = Object.assign(new EventEmitter(), { id: ID, state: 'disconnected', mtu, advertisement: { localName: device.name }, async connectAsync() { this.state = 'connected'; }, async disconnectAsync() { cutter.state = 'disconnected'; (cutter as EventEmitter).emit('disconnect'); }, async discoverSomeServicesAndCharacteristicsAsync() { return { characteristics: [write, read, control] }; } });
  const other = { id: 'ff'.repeat(16), advertisement: { localName: 'Kopfhörer' } }, nameless = { id: 'ee'.repeat(16), advertisement: {} };
  Object.assign(radio, { state, async startScanningAsync() { setTimeout(() => { for (const p of [other, nameless, cutter]) radio.emit('discover', p); }, 1); }, async stopScanningAsync() {} });
  return { sim, radio: radio as unknown as Radio, cutter, greeted, sizes };
}
/** What ble-helper does, without a process */
function helper(radio: Radio) {
  const p = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
  void (async () => {
    try {
      const l = await connect(radio, ID, (d) => p.stdout.write(d), () => p.emit('close', 3, null), fast);
      p.stderr.write('ok\n');
      for await (const d of p.stdin) { await l.write(d); p.stderr.write(`+${d.length}\n`); }
    } catch (e) { p.stderr.write(`!${(e as Error).message}\n`); setTimeout(() => p.emit('close', 1, null), 5); }
  })();
  return p as unknown as Parameters<typeof attach>[0];
}

describe('Bluetooth LE', () => {
  it('lists only cutters', async () => { expect(await nearby(world().radio, 30)).toEqual([device]); expect(isMacId(ID)).toBe(true); expect(isMacId(`${ID}; rm`)).toBe(false); });
  it('keeps to what the connection can carry', () => { expect([null, 0, 20, 60, 182, 512].map(chunkSize)).toEqual([20, 20, 20, 60, 94, 94]); });
  it('cuts, piece by piece', async () => {
    const w = world(), m = new Machine(async () => Object.assign(await attach(helper(w.radio), device), { pace: 0 }), 1e6);
    await m.poll();
    expect(m.state).toMatchObject({ kind: 'bluetooth', status: 'ready', plotter: 'cameo5alpha', model: 'Silhouette Cameo 5 Alpha', version: 'CAMEO 5 ALPHA V1.00 (Sim)', tool: 'autoblade' });
    expect(w.greeted).toEqual([CONTROL, READ, WRITE]);
    const { doc } = applyCommand(emptyDoc(), { type: 'add', objects: [{ type: 'shape', shape: { kind: 'star', points: 60, r: 50, inner: 0.6 }, matrix: [1, 0, 0, 1, 80, 80] }] }, {} as never), plan = buildPlan(doc);
    await m.run(plan);
    expect(m.job.phase).toBe('done');
    expect(Math.max(...w.sizes)).toBe(94);
    // The very same commands as over a cable, nothing lost and nothing doubled
    const usb = new Simulator(0, findPlotter('cameo5alpha')), c = new Machine(async () => usb, 1e6);
    await c.poll(); await c.run(plan);
    const cuts = (s: string) => s.replace(/\x1b\x05/g, '');
    expect(cuts(w.sim.log)).toBe(cuts(usb.log));
    await m.stop();
  }, 15000);
  it('reports a lost connection', async () => {
    const w = world(), l = await attach(helper(w.radio), device);
    w.cutter.emit('disconnect');
    await expect(l.read(1000)).rejects.toThrow(/getrennt/);
  });
  it('does not report an intentional disconnect as a lost connection', async () => {
    const w = world();
    let lost = false;
    const link = await connect(w.radio, ID, () => {}, () => { lost = true; }, fast);
    await link.close();
    expect(lost).toBe(false);
    expect(w.cutter.state).toBe('disconnected');
  });
  it('says why it cannot connect', async () => {
    await expect(attach(helper(world({ state: 'unauthorized' }).radio), device)).rejects.toThrow(/Privacy & Security/);
    await expect(attach(helper(world({ state: 'poweredOff' }).radio), device)).rejects.toThrow(/turned off/);
    const gone = world(); gone.cutter.id = 'aa'.repeat(16);
    await expect(attach(helper(gone.radio), device)).rejects.toThrow(/cannot be found/);
  });
  it('knows who holds the cutter when none can be seen', async () => {
    const empty = world(); empty.cutter.advertisement = {};
    expect(await nearby(empty.radio, 30)).toEqual([]);
    await expect(nearby(empty.radio, 30, async () => true)).rejects.toThrow(/Silhouette Studio is still open/);
    expect(await nearby(world().radio, 30, async () => true)).toEqual([device]);
  });
});
