import type { BluetoothDevice } from '../core/bluetooth';
import { problem } from '../core/i18n/message';

/**
 * Bluetooth LE to a Cameo, for the Mac, where classic Bluetooth is out of reach. The service, its characteristics and
 * the greeting are known from inkscape-silhouette and logaan/silhouette-from-scratch (MIT), both for the Cameo 5 Alpha.
 * The bytes inside are the same GPGL as over USB.
 */
export const SERVICE = 'e20882824fde42f9bb226ec3c7ed8f91', WRITE = '6d92661df4294d67929b28e7a9780912', READ = '8dcf199a30e74bd4beb6beb57dca866c', CONTROL = '61490654b5b4458ca8679e15bc1471e0';
const HELLO = Buffer.from('\x1b\x04', 'latin1');
/** Every connection takes 20 bytes at a time, a Cameo 5 Alpha up to 94. */
const SMALL = 20, LARGE = 94;
export const chunkSize = (room: number | null | undefined) => Math.max(SMALL, Math.min(LARGE, room || SMALL));

/** The parts of noble in use here, so that tests can stand in for it */
export interface Characteristic { uuid: string; subscribeAsync(): Promise<unknown>; writeAsync(data: Buffer, withoutResponse: boolean): Promise<unknown>; on(event: 'data', f: (d: Buffer) => void): unknown }
export interface Peripheral {
  id: string; state: string; mtu: number | null; advertisement: { localName?: string };
  connectAsync(): Promise<unknown>; disconnectAsync(): Promise<unknown>; once(event: 'disconnect', f: () => void): unknown;
  discoverSomeServicesAndCharacteristicsAsync(services: string[], characteristics: string[]): Promise<{ characteristics: Characteristic[] }>;
}
export interface Radio {
  state: string; startScanningAsync(services: string[], duplicates: boolean): Promise<unknown>; stopScanningAsync(): Promise<unknown>;
  on(event: string, f: (x: never) => void): unknown; removeListener(event: string, f: (x: never) => void): unknown;
}

export const notAllowed = () => problem('bluetooth.notAllowed');
/** A connected cutter stops announcing itself, so a search cannot see it. */
const inUse = () => problem('bluetooth.taken');
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The very first time macOS asks the person, and the state stays unknown until they answer. */
async function powered(radio: Radio, ms: number) {
  for (const end = Date.now() + ms; ; await wait(50)) {
    const s = radio.state;
    if (s === 'poweredOn') return;
    if (s === 'unauthorized') throw notAllowed();
    if (s === 'poweredOff') throw problem('bluetooth.off');
    if (s === 'unsupported' || Date.now() > end) throw problem('bluetooth.notReady');
  }
}
/** Cutters nearby, by name. Stops early once `enough` is satisfied. */
async function scan(radio: Radio, ms: number, enough: (p: Peripheral) => boolean): Promise<Map<string, Peripheral>> {
  const found = new Map<string, Peripheral>();
  let stop = () => {};
  const done = new Promise<void>((r) => { stop = r; });
  // The name may come with a later message than the first, hence the duplicates.
  const see = (p: Peripheral) => { if (/cameo|portrait|curio|silhouette/i.test(p.advertisement.localName ?? '')) { found.set(p.id, p); if (enough(p)) stop(); } };
  radio.on('discover', see);
  const timer = setTimeout(stop, ms);
  try { await radio.startScanningAsync([], true); await done; } finally { clearTimeout(timer); radio.removeListener('discover', see); await radio.stopScanningAsync(); }
  return found;
}
/** macOS hides the real address and gives each device an id that is valid on this computer only. */
export async function nearby(radio: Radio, ms = 8000, taken = async () => false): Promise<BluetoothDevice[]> {
  await powered(radio, 60000);
  const found = [...(await scan(radio, ms, () => false)).values()];
  if (!found.length && await taken()) throw inUse();
  return found.map((p) => ({ address: p.id, name: p.advertisement.localName!.trim() }));
}

export interface Link { write(data: Buffer): Promise<void>; close(): Promise<void> }
export async function connect(radio: Radio, id: string, reply: (d: Buffer) => void, lost: () => void, { search = 10000, settle = 1000, taken = async () => false } = {}): Promise<Link> {
  await powered(radio, 60000);
  const p = (await scan(radio, search, (x) => x.id === id)).get(id);
  if (!p) throw await taken() ? inUse() : problem('bluetooth.notFound');
  await p.connectAsync();
  let closing = false;
  p.once('disconnect', () => { if (!closing) lost(); });
  const { characteristics } = await p.discoverSomeServicesAndCharacteristicsAsync([SERVICE], [CONTROL, READ, WRITE]);
  const [control, read, write] = [CONTROL, READ, WRITE].map((u) => characteristics.find((c) => c.uuid.replaceAll('-', '').toLowerCase() === u));
  if (!control || !read || !write) throw problem('bluetooth.notCutter');
  // A long reply comes in pieces, and half of one would be taken for the whole. Each ends with \x03.
  let part = Buffer.alloc(0), open = false;
  read.on('data', (d) => {
    if (!open) return;
    part = Buffer.concat([part, d]);
    const end = part.lastIndexOf(3) + 1;
    if (end) { reply(part.subarray(0, end)); part = part.subarray(end); }
  });
  // The control characteristic reports movement. It has to be subscribed to, but its messages are no replies.
  await control.subscribeAsync();
  await read.subscribeAsync();
  for (const c of [control, read, write]) await c.writeAsync(HELLO, false);
  await wait(settle);
  open = true;
  const send = async (d: Buffer) => {
    // While its buffer is full the machine turns a piece down, and wants it again a little later.
    for (let i = 0; ; i++) try { await write.writeAsync(d, false); return; } catch (e) { if (i === 4 || p.state !== 'connected') throw e; await wait(100 * 2 ** i); }
  };
  return {
    async write(data) { const size = chunkSize(p.mtu); for (let o = 0; o < data.length; o += size) await send(data.subarray(o, o + size)); },
    async close() { closing = true; await p.disconnectAsync(); },
  };
}
