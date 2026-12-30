import { createServer, type Server, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { driverOf, errorOf, findPrinter, idsOf, interfaces, seenOnUsb, WindowsFile } from '../src/engine/windows';
import { registryFonts } from '../src/engine/fonts';
import { DriverError, Simulator } from '../src/engine/transport';
import { Machine } from '../src/engine/machine';
import { applyCommand, emptyDoc } from '../src/core/commands';
import { buildPlan } from '../src/core/plan';

const CAMEO4 = '\\\\?\\usb#vid_0b4d&pid_1137#6&1a2b3c&0&2#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}', OTHER = '\\\\?\\usb#vid_04a9&pid_1137#123#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}', bus = (p: string) => p.replace('28d78fad-5a12-11d1-ae5b-0000f803a8c2', 'a5dcbf10-6530-11d2-901f-00c04fb951ed');
const lists = (printers: string[], usb: string[]) => async (id: string) => (id.startsWith('28D7') ? printers : usb);

describe('finding a cutter on Windows', () => {
  it('reads the numbers of the device out of its name', () => { expect(idsOf(CAMEO4)).toEqual([0x0b4d, 0x1137]); expect(idsOf('\\\\?\\usb#vid_0B4D&pid_1137&mi_00#x')).toEqual([0x0b4d, 0x1137]); expect(idsOf('\\\\?\\hid#x')).toBeNull(); });
  it('takes no other printer for a cutter', async () => { expect(await findPrinter(lists([OTHER], [bus(OTHER)]))).toBeNull(); expect(seenOnUsb()).toEqual([]); });
  it('notices a cutter that has another driver, and says so without a serial number', async () => {
    for (const [driver, exchanged] of [['WinUSB', 'WinUSB'], ['libusbK', 'libusbK'], ['libusb0', 'libusb0'], ['usbprint', null], [null, null]] as const) {
      expect(await findPrinter(lists([], [bus(CAMEO4)]), async () => driver)).toEqual({ exchanged });
      expect(seenOnUsb()).toEqual([`0b4d:1137 (${driver ? `driver ${driver}` : 'no driver'})`]);
    }
  });
  it('keeps going when Windows does not name the driver', async () => { expect(await findPrinter(lists([], [bus(CAMEO4)]), async () => { throw new Error('no'); })).toEqual({ exchanged: null }); });
  it('tells the window about the driver until the cutter is back', async () => {
    let wrong = true;
    const m = new Machine(async () => { if (wrong) throw new DriverError('a / b', 'libusbK'); return new Simulator(0.01); }, 1e6);
    await m.poll(); expect(m.state).toMatchObject({ status: 'offline', driver: 'libusbK' });
    wrong = false; await m.poll(); expect(m.state.status).toBe('ready'); expect(m.state.driver).toBeUndefined();
    await m.stop();
  });
  it('reads fonts from the registry', () => {
    expect(registryFonts('\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\...\\Fonts\r\n    Arial (TrueType)    REG_SZ    arial.ttf\r\n    Arial Black (TrueType)    REG_SZ    ariblk.ttf\r\n    Cambria & Cambria Math (TrueType)    REG_SZ    cambria.ttc\r\n    My Font (TrueType)    REG_SZ    C:\\Users\\x y\\My Font.otf\r\n')).toEqual([['Arial', 'arial.ttf'], ['Arial Black', 'ariblk.ttf'], ['My Font', 'C:\\Users\\x y\\My Font.otf']]);
  });
});

/** A pipe is opened, read and written through the same calls as the printer driver. */
describe.runIf(process.platform === 'win32')('talking through Windows', () => {
  const name = `\\\\.\\pipe\\plotstudio-${process.pid}`, sim = new Simulator(0.01), sockets = new Set<Socket>();
  let server: Server, mute = false;
  beforeAll(() => new Promise<void>((ok) => {
    server = createServer((s) => {
      sockets.add(s); s.on('close', () => sockets.delete(s)).on('error', () => {});
      let rest = '';
      s.on('data', (d) => void (async () => {
        rest += d.toString('latin1');
        const end = /[\s\S]*(?:\x03|\x1b[\s\S])/.exec(rest)?.[0] ?? ''; rest = rest.slice(end.length);
        await sim.write(end);
        for (let r; (r = await sim.read(0));) if (!mute) s.write(r, 'latin1');
      })());
    }).listen(name, ok);
  }));
  afterAll(() => { for (const s of sockets) s.destroy(); server.close(); });

  it('keeps the error number of Windows', async () => { expect(await errorOf('C:\\no\\such\\file')).toBe(3); expect(await errorOf(process.execPath)).toBe(0); });
  it('lists devices', async () => { expect((await interfaces('53F56307-B6BF-11D0-94F2-00A0C91EFB8B')).join()).toMatch(/^\\\\\?\\/); expect(await findPrinter()).toBeNull(); });
  it('names the driver of a device', async () => { const [disk] = await interfaces('53F56307-B6BF-11D0-94F2-00A0C91EFB8B'); expect((await driverOf(disk))?.toLowerCase()).toBe('disk'); expect(await driverOf('\\\\?\\usb#vid_0b4d&pid_ffff#none#{a5dcbf10-6530-11d2-901f-00c04fb951ed}')).toBeNull(); });
  it('asks and gets answers, and a question without an answer ends in time', async () => {
    const f = await WindowsFile.open(name);
    await f.write('FG\x03'); expect(await f.read(2000)).toMatch(/CAMEO 4/);
    mute = true; await f.write('FG\x03'); const t = Date.now(); expect(await f.read(400)).toBeNull(); expect(Date.now() - t).toBeGreaterThan(300); expect(Date.now() - t).toBeLessThan(2000); mute = false;
    await f.write('FG\x03'); expect(await f.read(2000)).toMatch(/CAMEO 4/);
    await f.close(); await f.close();
  });
  it('cuts a whole job', async () => {
    let doc = emptyDoc(); sim.log = '';
    for (let i = 0; i < 60; i++) doc = applyCommand(doc, { type: 'add', objects: [{ type: 'shape', shape: { kind: 'ellipse', w: 20, h: 20 }, matrix: [1, 0, 0, 1, 30 + (i % 10) * 25, 30 + Math.floor(i / 10) * 25] }] }, { layoutText: () => [] }).doc;
    const m = new Machine(async () => { const f = await WindowsFile.open(name); return { kind: 'lp', model: 'Test', plotter: sim.plotter, pace: 0.01, write: (d) => f.write(d), read: (ms) => f.read(ms), close: () => f.close() }; }, 100);
    await m.poll(); expect(m.state).toMatchObject({ status: 'ready', tool: 'autoblade' });
    await m.run(buildPlan(doc)); expect(m.job.phase).toBe('done'); expect(sim.log.length).toBeGreaterThan(8000); expect((sim.log.match(/M\d/g) ?? []).length).toBeGreaterThanOrEqual(60);
    await m.stop();
  }, 40000);
  it('notices when the cable is pulled', async () => {
    const f = await WindowsFile.open(name); await f.write('FG\x03'); await f.read(1000);
    for (const s of sockets) s.destroy();
    await expect((async () => { for (let i = 0; i < 5; i++) { await f.write('FG\x03'); await f.read(300); } })()).rejects.toThrow(/lost the connection/); await f.close();
  });
});
