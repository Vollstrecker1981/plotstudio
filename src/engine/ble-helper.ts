import { execFile } from 'node:child_process';
import { textOf } from '../core/i18n/message';
import { connect, nearby, type Radio } from './ble';

/**
 * A process of its own, because macOS ends any program that touches Bluetooth without permission, and that must not be
 * the one with the design in it. Without an argument it lists the cutters nearby. With the id of one it copies stdin to
 * the cutter and the replies to stdout, and reports on stderr like the Python helper: "ok", "+bytes", and "!" with the text of an error as JSON.
 */
const say = (s: string) => new Promise<void>((r) => { process.stderr.write(`${s}\n`, () => r()); });
const fail = async (e: unknown) => { await say(`!${JSON.stringify(textOf(e))}`); process.exit(1); };
/** Silhouette Studio keeps a Bluetooth helper of its own running for as long as it is open. */
const taken = () => new Promise<boolean>((r) => { execFile('/usr/bin/pgrep', ['-f', 'Silhouette Studio\\.app/Contents/'], (e) => r(!e)); });

try {
  const radio = (await import('@stoprocent/noble')).default as unknown as Radio, id = process.argv[2];
  if (!id) {
    const list = await nearby(radio, undefined, taken);
    process.stdout.write(JSON.stringify(list), () => process.exit(0));
  } else {
    const link = await connect(radio, id, (d) => process.stdout.write(d), () => process.exit(3), { taken });
    await say('ok');
    for await (const d of process.stdin as AsyncIterable<Buffer>) { await link.write(d); await say(`+${d.length}`); }
    await link.close();
    process.exit(0);
  }
} catch (e) { await fail(e); }
