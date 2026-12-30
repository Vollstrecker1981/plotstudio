import { constants, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { DEFAULT_PLOTTER, oldModel, plotterByUsb, type Plotter } from '../core/machines';

export interface Transport {
  kind: 'usb' | 'lp' | 'bluetooth' | 'simulator';
  model: string;
  /** What the machine can do */
  plotter?: Plotter;
  /** The simulator may run faster than a real machine */
  pace?: number;
  /** The next packet may be sent while the machine still works on the one before */
  ahead?: boolean;
  write(data: string): Promise<void>;
  /** Resolves with null after the timeout */
  read(timeoutMs: number): Promise<string | null>;
  close(): Promise<void>;
}
export class PermissionError extends Error {}
/** Windows: the cutter has a driver that does not let PlotStudio in */
export class DriverError extends Error { constructor(message: string, readonly driver: string) { super(message); } }

/**
 * Reading with a time limit. A request the usb library has given up on stays with the cutter, takes the next answer and
 * throws it away. So there is only ever one request without a limit, and the next read goes on waiting for the same one.
 */
export function patient(take: () => Promise<string | null>): Transport['read'] {
  let open: Promise<string | null> | null = null;
  return async (ms) => {
    for (const end = Date.now() + ms; ;) {
      const mine = (open ??= take());
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<'late'>((r) => { timer = setTimeout(() => r('late'), Math.max(0, end - Date.now())); });
      try {
        const r = await Promise.race([mine.then((got) => ({ got })), late]);
        if (r === 'late') return null;
        open = null;
        if (r.got) return r.got;
        await sleep(5);
      } catch (e) { open = null; throw e; } finally { clearTimeout(timer); }
    }
  };
}


export async function findDevice(): Promise<Transport | null> {
  if (process.platform !== 'win32') return findUsb();
  const p = await (await import('./windows')).findPrinter();
  if (!p || !('exchanged' in p)) return p;
  // Somebody has given the cutter another driver, for Inkscape for example. If it is one that lets programs in, this works.
  try { const d = await findUsb(); if (d) return d; } catch (e) { console.error('usb:', (e as Error).message ?? e); }
  if (p.exchanged) throw new DriverError('Der Plotter hat unter Windows einen anderen Treiber / the cutter has another driver on Windows', p.exchanged);
  throw new Error('Windows hat den Plotter gefunden, aber nicht als Drucker eingerichtet. Zieh das USB-Kabel ab und steck es wieder ein. Hilft das nicht, schick uns bitte den Bericht. / Windows has found the cutter but did not set it up as a printer. Unplug the USB cable and plug it in again. If that does not help, please send us the report.');
}
async function findUsb(): Promise<Transport | null> {
  const { usb } = await import('usb');
  const all = await usb.getDevices(), dev = all.find((d) => plotterByUsb(d.vendorId, d.productId));
  if (!dev) {
    const old = all.map((d) => oldModel(d.vendorId, d.productId)).find(Boolean);
    if (old) throw new Error(`Die Silhouette ${old} wird noch nicht unterstützt / the Silhouette ${old} is not supported yet`);
    return null;
  }
  const plotter = plotterByUsb(dev.vendorId, dev.productId)!, model = `Silhouette ${plotter.name}`;
  try {
    await dev.open();
    // The kernel treats the plotter as a printer and holds the interface until asked to let go.
    let detached = false;
    try { await dev.detachKernelDriver(0); detached = true; } catch { /* no driver bound */ }
    if (!dev.configuration) await dev.selectConfiguration(1);
    await dev.claimInterface(0);
    const ends = dev.configuration?.interfaces[0]?.alternate.endpoints ?? [];
    const epOut = ends.find((e: USBEndpoint) => e.direction === 'out')?.endpointNumber ?? 1, epIn = ends.find((e: USBEndpoint) => e.direction === 'in')?.endpointNumber ?? 2;
    return {
      kind: 'usb', model, plotter, ahead: true,
      async write(data) {
        const b = Buffer.from(data, 'latin1');
        for (let o = 0; o < b.length;) {
          const n = await dev.nativeTransferOut(epOut, 30000, b.subarray(o));
          if (!n) throw new Error('USB: keine Antwort der Maschine / device does not respond');
          o += n;
        }
      },
      // 0: no limit, see patient()
      read: patient(async () => { const r = await dev.nativeTransferIn(epIn, 0, 64); return r?.length ? Buffer.from(r).toString('latin1') : null; }),
      async close() {
        await dev.releaseInterface(0).catch(() => {});
        if (detached) await dev.attachKernelDriver(0).catch(() => {});
        await dev.close().catch(() => {});
      },
    };
  } catch (e) {
    const lp = await openLp(model, plotter).catch(() => null);
    if (lp) return lp;
    if (/permission|access|EACCES|denied/i.test(String(e))) throw new PermissionError(model);
    throw e;
  }
}

/** Fallback through the usblp driver for systems where only the "lp" group may talk to the plotter. */
async function openLp(model: string, plotter: Plotter): Promise<Transport | null> {
  const sys = '/sys/class/usbmisc';
  if (!existsSync(sys)) return null;
  for (const n of readdirSync(sys).filter((x) => x.startsWith('lp'))) {
    const usbDir = dirname(realpathSync(join(sys, n, 'device')));
    if (parseInt(readFileSync(join(usbDir, 'idVendor'), 'utf8'), 16) !== plotter.usb[0]) continue;
    const f: FileHandle = await open(`/dev/usb/${n}`, constants.O_RDWR | constants.O_NONBLOCK);
    const again = (e: unknown) => (e as NodeJS.ErrnoException).code === 'EAGAIN';
    return {
      kind: 'lp', model, plotter, ahead: true,
      async write(data) {
        const b = Buffer.from(data, 'latin1');
        for (let o = 0; o < b.length;) try { o += (await f.write(b, o)).bytesWritten; } catch (e) { if (!again(e)) throw e; await sleep(20); }
      },
      async read(ms) {
        const end = Date.now() + ms, b = Buffer.alloc(64);
        while (Date.now() < end) {
          try { const { bytesRead } = await f.read(b, 0, 64); if (bytesRead) return b.toString('latin1', 0, bytesRead); } catch (e) { if (!again(e)) throw e; }
          await sleep(15);
        }
        return null;
      },
      close: () => f.close(),
    };
  }
  return null;
}

/** A pretend cutter: lets people explore the app without hardware and drives the test suite. */
export class Simulator implements Transport {
  kind = 'simulator' as const;
  model: string;
  pace: number;
  log = '';
  loaded = true;
  ahead = true;
  regmarksVisible = true;
  /** AutoBlade in holder 1, holder 2 empty */
  tools = '2,0';
  private replies: string[] = [];
  private busyUntil = 0;
  private pos = [0, 0];
  private speed = 5;
  constructor(private timeScale = 1, readonly plotter: Plotter = DEFAULT_PLOTTER) { this.pace = timeScale; this.model = `Silhouette ${plotter.name}`; }

  async write(data: string) {
    this.log += data;
    for (const m of data.match(/\x1b[\s\S]|[^\x03\x1b]+\x03/g) ?? []) {
      if (m === '\x1b\x04') this.busyUntil = 0;
      else if (m === '\x1b\x05') this.replies.push(`${!this.loaded ? 2 : Date.now() < this.busyUntil ? 1 : 0}\x03`);
      else if (m === '\x1b\x15') this.replies.push(`${this.tools}\x03`);
      else if (m === 'FG\x03') this.replies.push(`${this.plotter.name.toUpperCase()} V1.00 (Sim)\x03`);
      else if (m.startsWith('TB123')) this.replies.push(this.regmarksVisible ? '    0\x03' : '    1\x03');
      else if (m[0] === '!') this.speed = parseInt(m.slice(1), 10);
      else if (/^[MD]\d/.test(m)) {
        const [a, b] = m.slice(1, -1).split(',').map(Number), mm = Math.hypot(a - this.pos[0], b - this.pos[1]) / 20;
        this.pos = [a, b];
        this.busyUntil = Math.max(this.busyUntil, Date.now()) + (mm / (m[0] === 'M' ? 300 : this.speed * 6)) * 1000 * this.timeScale;
      }
    }
  }
  async read(ms: number) {
    if (!this.replies.length) await sleep(Math.min(ms, 20));
    return this.replies.shift() ?? null;
  }
  async close() {}
}
