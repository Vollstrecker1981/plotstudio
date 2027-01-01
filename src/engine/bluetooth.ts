import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classicAddress, leAddress, type BluetoothDevice } from '../core/bluetooth';
import { plotterByName } from '../core/machines';
import { notAllowed } from './ble';
import type { Transport } from './transport';
import { Problem, problem } from '../core/i18n/message';

export const isAddress = (s: unknown): s is string => typeof s === 'string' && /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(s);
/** What a Mac gives out in place of an address */
export const isMacId = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{32}$/i.test(s);

/**
 * Node cannot open Bluetooth sockets, Python's standard library can. The helper copies stdin to the cutter and
 * its replies to stdout; on stderr it reports "ok" once connected and the number of bytes after each write.
 */
export const HELPER = `
import os, socket, sys, threading
s = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM)
s.settimeout(8)
s.connect((sys.argv[1], 1))
s.settimeout(None)
os.write(2, b"ok\\n")
def replies():
    try:
        while True:
            d = s.recv(1024)
            if not d: break
            os.write(1, d)
    finally:
        os._exit(3)
threading.Thread(target=replies, daemon=True).start()
while True:
    d = os.read(0, 1024)
    if not d: break
    s.sendall(d)
    os.write(2, b"+%d\\n" % len(d))
os._exit(0)
`;

export function parseDevices(text: string): BluetoothDevice[] {
  return [...text.matchAll(/^Device ((?:[0-9A-F]{2}:){5}[0-9A-F]{2}) (.+)$/gim)].map((m) => ({ address: m[1].toUpperCase(), name: m[2].trim() })).filter((d) => /cameo|portrait|curio|silhouette/i.test(d.name));
}
/**
 * The cutter shows up twice: with its classic address, which can cut, and with a random one for Bluetooth LE,
 * which cannot. Desktop settings often pair the second one.
 */
export const isLowEnergy = (info: string) => /^Device \S+ \(random\)/m.test(info);
const ctl = (...args: string[]) => new Promise<string>((res, rej) => {
  execFile('bluetoothctl', args, { timeout: 15000 }, (e, out) => ((e as NodeJS.ErrnoException | null)?.code === 'ENOENT' ? rej(problem('bluetooth.noTool')) : res(out ?? '')));
});
/**
 * Cutters to choose from. One that is paired already is taken right away, otherwise PlotStudio searches for about
 * ten seconds. Pairing first is not needed: the machine asks for no confirmation and Linux secures the connection
 * while it opens (found by the BladePilot project on a Portrait 4). Where only the LE side shows up, the classic
 * address follows from it.
 */
export async function listBluetooth(run?: typeof ctl): Promise<BluetoothDevice[]> {
  if (!run && process.platform === 'darwin') return listMac();
  run ??= ctl;
  const look = async () => Promise.all(parseDevices(await run!('devices')).map(async (d) => { const info = await run!('info', d.address); return { d, le: isLowEnergy(info), paired: /^\s*Paired: yes/m.test(info) }; }));
  const paired = (await look()).filter((x) => x.paired && !x.le);
  if (paired.length) return paired.map((x) => x.d);
  const said = await run('--timeout', '10', 'scan', 'bredr');
  if (/NotReady|No default controller/i.test(said)) throw problem('bluetooth.off');
  const out = new Map<string, BluetoothDevice>();
  for (const { d, le } of await look()) { const address = le ? classicAddress(d.address) : d.address; if (address) out.set(address, { ...d, address }); }
  return [...out.values()];
}

/** Starts ble-helper with the Node that is running already; inside the app that is Electron. */
function macHelper(...args: string[]) {
  const built = !import.meta.url.endsWith('.ts'), file = fileURLToPath(new URL(built ? './ble-helper.js' : './ble-helper.ts', import.meta.url));
  return spawn(process.execPath, [...(built ? [] : ['--import', 'tsx']), file, ...args], { stdio: 'pipe', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
}
/** An error of the helper for the Mac, which sends its text as JSON */
function reported(s: string): Error {
  try { const x = JSON.parse(s) as Problem['text']; if (x.de && x.en) return new Problem(x); s = 'Bluetooth'; } catch { /* words of the system */ }
  return new Error(s);
}
const listMac = () => new Promise<BluetoothDevice[]>((res, rej) => {
  const p = macHelper();
  let out = '', log = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { log += d; });
  p.on('error', rej);
  p.on('close', (code, signal) => { if (code === 0) res(JSON.parse(out)); else rej(signal === 'SIGABRT' ? notAllowed() : reported(/^!(.+)$/m.exec(log)?.[1] ?? (log.trim() || 'Bluetooth'))); });
});

export const linuxBleId = (address: string, platform: NodeJS.Platform, enabled: string | undefined) =>
  platform === 'linux' && enabled === '1' ? leAddress(address).replaceAll(':', '').toLowerCase() : null;

export async function openBluetooth(device: BluetoothDevice, helper = HELPER): Promise<Transport> {
  // Over LE the machine turns data down while its buffer is full, so nothing is sent ahead there until somebody has tried it.
  if (isMacId(device.address)) return attach(macHelper(device.address), device, 30000, false);
  if (!isAddress(device.address)) throw problem('bluetooth.address');
  const bleId = linuxBleId(device.address, process.platform, process.env.PLOTSTUDIO_LINUX_BLE);
  if (bleId) return attach(macHelper(bleId), device, 30000, false, true);
  return attach(spawn('python3', ['-c', helper, device.address], { stdio: 'pipe' }), device);
}
/** The cutter behind a helper process */
export async function attach(p: Pick<ChildProcessWithoutNullStreams, 'stdin' | 'stdout' | 'stderr' | 'on' | 'kill'>, { name }: BluetoothDevice, patience = 12000, ahead = true, gracefulClose = false): Promise<Transport> {
  let inbox = '', log = '', fatal = '', sent = 0, acked = 0, over: Error | null = null;
  const waiting = new Set<() => void>(), wake = () => { for (const f of [...waiting]) f(); };
  /** Resolves with false after the timeout and throws once the connection is gone. */
  const until = (ok: () => boolean, ms: number) => new Promise<boolean>((res, rej) => {
    const end = (v: boolean | Error) => { clearTimeout(timer); waiting.delete(look); if (v instanceof Error) rej(v); else res(v); };
    const look = () => { if (ok()) end(true); else if (over) end(over); }, timer = setTimeout(() => end(false), ms);
    waiting.add(look); look();
  });
  let line = '', connected = false;
  p.stderr.on('data', (d) => {
    const parts = (line + String(d)).split('\n');
    line = parts.pop()!;
    for (const l of parts) { if (l === 'ok') connected = true; else if (l[0] === '+') acked += Number(l.slice(1)); else if (l[0] === '!') fatal = l.slice(1); else if (l.trim()) log = l.trim(); }
    wake();
  });
  p.stdout.on('data', (d: Buffer) => { inbox += d.toString('latin1'); wake(); });
  p.stdin.on('error', () => {});
  p.on('error', (e) => { over = (e as NodeJS.ErrnoException).code === 'ENOENT' ? problem('bluetooth.python') : e; wake(); });
  p.on('close', (_code, signal) => { over ??= fatal ? reported(fatal) : signal === 'SIGABRT' ? notAllowed() : !connected && /Errno 13\b/.test(log) ? problem('bluetooth.pair') : log ? problem('bluetooth.lostWhy', { why: log }) : problem('bluetooth.lost'); wake(); });
  try { if (!(await until(() => connected, patience))) throw problem('bluetooth.noAnswer'); } catch (e) { p.kill(); throw e; }
  // An answer to the question of an earlier connection may still arrive and would shift all later ones.
  await new Promise((r) => setTimeout(r, 300));
  inbox = '';
  return {
    // The name of the device ends with a number of its own, which belongs in no report.
    kind: 'bluetooth', model: `Silhouette ${plotterByName(name)?.name ?? name.replace(/^silhouette\s*/i, '').replace(/-[0-9A-F]+$/i, '')}`, plotter: plotterByName(name), ahead,
    async write(data) {
      if (over) throw over;
      const b = Buffer.from(data, 'latin1');
      sent += b.length;
      const goal = sent;
      p.stdin.write(b);
      if (!(await until(() => acked >= goal, 30000))) throw problem('bluetooth.silent');
    },
    async read(ms) {
      if (!(await until(() => inbox.length > 0, ms))) return null;
      const r = inbox;
      inbox = '';
      return r;
    },
    async close() {
      if (!gracefulClose || over) { p.stdin.end(); p.kill(); return; }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => { p.kill(); reject(problem('bluetooth.silent')); }, 5000);
        p.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(); else reject(over ?? problem('bluetooth.lost')); });
        p.stdin.end();
      });
    },
  };
}
