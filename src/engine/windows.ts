import { setTimeout as sleep } from 'node:timers/promises';
import { oldModel, plotterByUsb, VENDORS } from '../core/machines';
import type { Transport } from './transport';

/**
 * Windows treats the cutter as a printer and gives it to its own driver, usbprint.sys. That driver can be opened
 * like a file, which is how Silhouette Studio talks to the machine too. So nobody has to exchange drivers, and both
 * programs keep working. Node cannot do this alone: a read has to end after a while, which needs the calls below.
 */
const load = async () => {
  const koffi = (await import('koffi')).default, k = koffi.load('kernel32.dll'), c = koffi.load('cfgmgr32.dll');
  return {
    open: k.func('intptr_t __stdcall CreateFileW(str16 name, uint32_t access, uint32_t share, void *security, uint32_t how, uint32_t flags, intptr_t template)'),
    close: k.func('int __stdcall CloseHandle(intptr_t h)'),
    event: k.func('intptr_t __stdcall CreateEventW(void *security, int manual, int set, void *name)'),
    read: k.func('int __stdcall ReadFile(intptr_t h, void *data, uint32_t len, void *done, void *overlapped)'),
    write: k.func('int __stdcall WriteFile(intptr_t h, void *data, uint32_t len, void *done, void *overlapped)'),
    wait: k.func('uint32_t __stdcall WaitForSingleObject(intptr_t h, uint32_t ms)'),
    result: k.func('int __stdcall GetOverlappedResult(intptr_t h, void *overlapped, void *done, int wait)'),
    cancel: k.func('int __stdcall CancelIoEx(intptr_t h, void *overlapped)'),
    lastError: k.func('uint32_t __stdcall GetLastError()'),
    listSize: c.func('uint32_t __stdcall CM_Get_Device_Interface_List_SizeW(void *len, void *guid, void *device, uint32_t flags)'),
    locate: c.func('uint32_t __stdcall CM_Locate_DevNodeW(void *node, str16 id, uint32_t flags)'),
    property: c.func('uint32_t __stdcall CM_Get_DevNode_Registry_PropertyW(uint32_t node, uint32_t what, void *type, void *out, void *len, uint32_t flags)'),
    list: c.func('uint32_t __stdcall CM_Get_Device_Interface_ListW(void *guid, void *device, void *out, uint32_t len, uint32_t flags)'),
  };
};
let api: ReturnType<typeof load> | undefined;
const win = () => (api ??= load());

/** Only for tests: is the error number of a failed call still there afterwards? */
export async function errorOf(name: string) { const w = await win(), h = Number(w.open(name, 0x80000000, 3, null, 3, 0, 0)); const e = w.lastError(); if (h !== -1) w.close(h); return h === -1 ? e : 0; }

const guid = (s: string) => {
  const [a, b, c, d, e] = s.split('-'), out = Buffer.alloc(16);
  out.writeUInt32LE(parseInt(a, 16), 0); out.writeUInt16LE(parseInt(b, 16), 4); out.writeUInt16LE(parseInt(c, 16), 6); Buffer.from(d + e, 'hex').copy(out, 8);
  return out;
};
const PRINTERS = '28D78FAD-5A12-11D1-AE5B-0000F803A8C2', USB = 'A5DCBF10-6530-11D2-901F-00C04FB951ED';
/** Names of everything connected that offers this interface */
export async function interfaces(id: string): Promise<string[]> {
  const w = await win(), len = Buffer.alloc(4), g = guid(id);
  if (w.listSize(len, g, null, 0) !== 0 || len.readUInt32LE(0) < 2) return [];
  // Something may be plugged in between the two calls.
  const n = len.readUInt32LE(0) + 1024, out = Buffer.alloc(n * 2);
  return w.list(g, null, out, n, 0) === 0 ? out.toString('utf16le').split('\0').filter(Boolean) : [];
}
export function idsOf(path: string): [number, number] | null {
  const m = /vid_([0-9a-f]{4})&pid_([0-9a-f]{4})/i.exec(path);
  return m && [parseInt(m[1], 16), parseInt(m[2], 16)];
}
/** The driver Windows uses for a device from interfaces(), such as "usbprint". null if it has none. */
export async function driverOf(path: string): Promise<string | null> {
  const w = await win(), node = Buffer.alloc(4), out = Buffer.alloc(512), len = Buffer.alloc(4), SERVICE = 5;
  // \\?\usb#vid_0b4d&pid_1137#serial#{interface} belongs to the device usb\vid_0b4d&pid_1137\serial
  if (w.locate(node, path.replace(/^\\\\[?.]\\/, '').replace(/#\{[^}]*\}.*$/, '').replaceAll('#', '\\'), 0) !== 0) return null;
  len.writeUInt32LE(out.length);
  return w.property(node.readUInt32LE(0), SERVICE, null, out, len, 0) === 0 ? out.toString('utf16le', 0, len.readUInt32LE(0)).split('\0')[0] || null : null;
}
/** Drivers people install with Zadig for other cutting programs */
const EXCHANGED = /^(winusb|libusb)/i;
const cutters = (l: string[]) => l.filter((p) => VENDORS.includes(idsOf(p)?.[0] ?? -1));
let seen: string[] = [];
/** For the report: cutters on the USB bus and whether the printer driver has them. Only model numbers. */
export const seenOnUsb = () => seen;

const PENDING = 997, ABORTED = 995, TIMEOUT = 258;
/** Buffers of calls that Windows would not give back. They have to stay where they are. */
const stuck: unknown[] = [];
export class WindowsFile {
  private event: number;
  // Large enough to have a fixed place in memory, which Windows writes to while Node goes on.
  private ov = Buffer.from(new ArrayBuffer(4096));
  private data = Buffer.from(new ArrayBuffer(8192));
  private broken = false;
  private constructor(private w: Awaited<ReturnType<typeof load>>, private h: number) { this.event = Number(w.event(null, 1, 0, null)); }
  static async open(path: string): Promise<WindowsFile> {
    const w = await win(), h = Number(w.open(path, 0xc0000000, 3, null, 3, 0x40000000, 0));
    if (h !== -1) return new WindowsFile(w, h);
    const e = w.lastError();
    if (e === 5 || e === 32) throw new Error('Ein anderes Programm benutzt den Plotter gerade. Schließ Silhouette Studio und warte kurz. / Another program is using the cutter. Close Silhouette Studio and wait a moment.');
    throw new Error(`Windows öffnet den Plotter nicht (Fehler ${e}) / Windows does not open the cutter (error ${e})`);
  }
  /** One read or write that ends after `ms` at the latest; gives the number of bytes. */
  private async move(way: 'read' | 'write', len: number, ms: number): Promise<number> {
    if (this.broken) throw new Error('Die Verbindung zum Plotter hängt. Zieh das USB-Kabel ab und steck es wieder ein. / The connection to the cutter is stuck. Unplug the USB cable and plug it in again.');
    const { w, h, ov } = this, done = this.ov.subarray(64, 68);
    ov.fill(0, 0, 128); ov.writeBigInt64LE(BigInt(this.event), 24);
    const ok = w[way](h, this.data, len, null, ov), e = ok ? 0 : w.lastError();
    if (!ok && e !== PENDING) throw this.lost(e);
    const wait = (t: number) => new Promise<number>((res, rej) => w.wait.async(this.event, t, (err: Error | null, r: number) => (err ? rej(err) : res(r))));
    if ((await wait(ms)) === TIMEOUT) {
      w.cancel(h, ov);
      if ((await wait(3000)) === TIMEOUT) { this.broken = true; stuck.push(this.ov, this.data); throw this.lost(TIMEOUT); }
    }
    if (w.result(h, ov, done, 0)) return done.readUInt32LE(0);
    const why = w.lastError();
    if (why === ABORTED) return done.readUInt32LE(0);
    throw this.lost(why);
  }
  private lost(e: number) { return new Error(`Verbindung zum Plotter verloren (Windows-Fehler ${e}) / lost the connection to the cutter (Windows error ${e})`); }
  async write(data: string, ms = 30000) {
    const b = Buffer.from(data, 'latin1');
    for (let o = 0; o < b.length;) {
      const n = b.copy(this.data, 0, o, o + 4096), sent = await this.move('write', n, ms);
      if (!sent) throw new Error('USB: keine Antwort der Maschine / device does not respond');
      o += sent;
    }
  }
  async read(ms: number): Promise<string | null> {
    for (const end = Date.now() + ms; ;) {
      const left = end - Date.now();
      if (left <= 0) return null;
      const n = await this.move('read', 64, left);
      if (n) return this.data.toString('latin1', 0, n);
      // Some drivers answer at once that there is nothing yet.
      await sleep(15);
    }
  }
  async close() { if (this.h === -1) return; this.w.close(this.h); if (!this.broken) this.w.close(this.event); this.h = -1; }
}

/** null: no cutter there. `exchanged`: one is there, but the printer driver does not have it. It is the name of the other driver, or null if Windows has not set the cutter up. */
export async function findPrinter(list: (id: string) => Promise<string[]> = interfaces, driver = driverOf): Promise<Transport | null | { exchanged: string | null }> {
  const printers = cutters(await list(PRINTERS)), all = cutters(await list(USB));
  const say = (p: string) => idsOf(p)!.map((n) => n.toString(16).padStart(4, '0')).join(':');
  const known = new Set(printers.map(say));
  const others = new Map<string, string | null>();
  for (const p of all) if (!known.has(say(p))) others.set(say(p), await driver(p).catch(() => null));
  seen = [...known].map((x) => `${x} (printer driver)`).concat([...others].map(([x, d]) => `${x} (${d ? `driver ${d}` : 'no driver'})`));
  const path = printers.find((p) => plotterByUsb(...idsOf(p)!));
  if (!path) {
    const old = [...printers, ...all].map((p) => oldModel(...idsOf(p)!)).find(Boolean);
    if (old) throw new Error(`Die Silhouette ${old} wird noch nicht unterstützt / the Silhouette ${old} is not supported yet`);
    const other = all.find((p) => plotterByUsb(...idsOf(p)!));
    if (!other) return null;
    const name = others.get(say(other)) ?? null;
    return { exchanged: name && EXCHANGED.test(name) ? name : null };
  }
  const plotter = plotterByUsb(...idsOf(path)!)!, f = await WindowsFile.open(path);
  return { kind: 'lp', model: `Silhouette ${plotter.name}`, plotter, write: (d) => f.write(d), read: (ms) => f.read(ms), close: () => f.close() };
}
