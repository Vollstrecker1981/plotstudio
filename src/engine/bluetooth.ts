import { execFile, spawn } from 'node:child_process';
import type { Transport } from './transport';

export interface BluetoothDevice { address: string; name: string }
export const isAddress = (s: unknown): s is string => typeof s === 'string' && /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(s);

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
/** Cutters that Linux already knows, which means paired or seen lately */
export const listBluetooth = () => new Promise<BluetoothDevice[]>((res, rej) => {
  execFile('bluetoothctl', ['devices'], { timeout: 6000 }, (e, out) => ((e as NodeJS.ErrnoException | null)?.code === 'ENOENT' ? rej(new Error('Auf diesem Rechner fehlt bluetoothctl (Paket bluez) / bluetoothctl is missing')) : res(parseDevices(out ?? ''))));
});

export async function openBluetooth({ address, name }: BluetoothDevice, helper = HELPER): Promise<Transport> {
  if (!isAddress(address)) throw new Error('Ungültige Bluetooth-Adresse / invalid Bluetooth address');
  const p = spawn('python3', ['-c', helper, address], { stdio: 'pipe' });
  let inbox = '', log = '', sent = 0, acked = 0, over: Error | null = null;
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
    for (const l of parts) { if (l === 'ok') connected = true; else if (l[0] === '+') acked += Number(l.slice(1)); else if (l.trim()) log = l.trim(); }
    wake();
  });
  p.stdout.on('data', (d: Buffer) => { inbox += d.toString('latin1'); wake(); });
  p.stdin.on('error', () => {});
  p.on('error', (e) => { over = new Error((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'Bluetooth braucht Python 3 / Bluetooth needs Python 3' : e.message); wake(); });
  p.on('close', () => { over ??= new Error(`Bluetooth-Verbindung getrennt${log ? ` (${log})` : ''} / Bluetooth connection lost`); wake(); });
  try { if (!(await until(() => connected, 12000))) throw new Error('Die Cameo antwortet nicht über Bluetooth / no answer over Bluetooth'); } catch (e) { p.kill(); throw e; }
  return {
    kind: 'bluetooth', model: `Silhouette ${name.replace(/^silhouette\s*/i, '')}`,
    async write(data) {
      if (over) throw over;
      const b = Buffer.from(data, 'latin1');
      sent += b.length;
      const goal = sent;
      p.stdin.write(b);
      if (!(await until(() => acked >= goal, 30000))) throw new Error('Bluetooth: keine Antwort der Maschine / device does not respond');
    },
    async read(ms) {
      if (!(await until(() => inbox.length > 0, ms))) return null;
      const r = inbox;
      inbox = '';
      return r;
    },
    async close() { p.stdin.end(); p.kill(); },
  };
}
