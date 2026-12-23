import { createServer, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { classicAddress } from '../src/core/bluetooth';
import { HELPER, isAddress, listBluetooth, openBluetooth, parseDevices } from '../src/engine/bluetooth';
import { Machine } from '../src/engine/machine';
import { Simulator } from '../src/engine/transport';
import { buildPlan } from '../src/core/plan';
import { applyCommand, emptyDoc } from '../src/core/commands';

const cam = { address: '00:1B:41:33:44:55', name: 'CAMEO 4-1234' };
let stop = () => {};
afterEach(() => stop());
/** The real helper, talking to a virtual Cameo over TCP because test machines have no Bluetooth */
async function cutter() {
  const sim = new Simulator(0), socks = new Set<Socket>();
  const srv = createServer((s) => { socks.add(s); let live = true; s.on('close', () => { live = false; }); s.on('error', () => {}); s.on('data', (d) => void sim.write(d.toString('latin1'))); void (async () => { while (live) { const r = await sim.read(20); if (r) s.write(Buffer.from(r, 'latin1')); else await new Promise((f) => setTimeout(f, 2)); } })(); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address() as { port: number };
  stop = () => { for (const s of socks) s.destroy(); srv.close(); };
  return { sim, hangUp: () => { for (const s of socks) s.destroy(); }, helper: HELPER.replace('socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM', 'socket.AF_INET, socket.SOCK_STREAM').replace('(sys.argv[1], 1)', `("127.0.0.1", ${port})`) };
}

describe('Bluetooth', () => {
  it('lists only cutters', () => {
    expect(parseDevices('Device 00:1B:41:33:44:55 CAMEO 4-1234\nDevice AA:BB:CC:DD:EE:FF Kopfhörer\n')).toEqual([cam]);
    expect(isAddress('00:1B:41:33:44:55; rm')).toBe(false);
  });
  it('tells a Bluetooth LE pairing from a classic one', async () => {
    const info: Record<string, string> = {
      'C0:1B:41:33:44:55': 'Device C0:1B:41:33:44:55 (random)\n\tName: CAMEO 4-1234\n\tPaired: yes\n\tLE.Paired: yes\n',
      '00:1B:41:33:44:55': 'Device 00:1B:41:33:44:55 (public)\n\tPaired: yes\n', '00:1B:41:00:00:01': 'Device 00:1B:41:00:00:01 (public)\n\tPaired: no\n' };
    const run = async (cmd: string, a?: string) => (cmd === 'info' ? info[a!] : Object.keys(info).map((k) => `Device ${k} CAMEO 4-1234`).join('\n'));
    expect((await listBluetooth(run)).map((d) => [d.address, d.le])).toEqual([['C0:1B:41:33:44:55', true], ['00:1B:41:33:44:55', false]]);
    expect(classicAddress('C0:1B:41:33:44:55')).toBe('00:1B:41:33:44:55');
    expect(classicAddress('D1:22:33:44:55:66')).toBeNull();
  });
  it('explains a refused connection', async () => { await expect(openBluetooth(cam, "raise PermissionError(13, 'Permission denied')")).rejects.toThrow(/klassisches Bluetooth/); });
  it('cuts through the helper', async () => {
    const { sim, helper } = await cutter(), m = new Machine(async () => Object.assign(await openBluetooth(cam, helper), { pace: 0 }), 1e6);
    await m.poll();
    expect(m.state).toMatchObject({ kind: 'bluetooth', status: 'ready', model: 'Silhouette CAMEO 4-1234' });
    const { doc } = applyCommand(emptyDoc(), { type: 'add', objects: [{ type: 'shape', shape: { kind: 'star', points: 60, r: 50, inner: 0.6 }, matrix: [1, 0, 0, 1, 80, 80] }] }, {} as never);
    await m.run(buildPlan(doc));
    expect(m.job.phase).toBe('done');
    expect(sim.log.match(/D\d+,\d+\x03/g)!.length).toBeGreaterThan(100);
    await m.stop();
  }, 15000);
  it('reports a lost connection', async () => {
    const { hangUp, helper } = await cutter(), l = await openBluetooth(cam, helper);
    hangUp();
    await expect(l.read(3000)).rejects.toThrow(/getrennt/);
    await expect(l.write('x')).rejects.toThrow(/getrennt/);
  });
  it('says why it cannot connect', async () => { await expect(openBluetooth(cam, HELPER.replace('socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM', 'socket.AF_INET, socket.SOCK_STREAM').replace('(sys.argv[1], 1)', '("127.0.0.1", 1)'))).rejects.toThrow(/refused/i); });
});
