import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { LANGS, type Lang } from '../src/core/i18n';
import { both, Problem, problem, shown, textOf, type Text } from '../src/core/i18n/message';
import { inUnit } from '../src/core/units';

const home = mkdtempSync(join(tmpdir(), 'plotstudio-errors-'));
process.env.PLOTSTUDIO_HOME = home;
const { Engine } = await import('../src/engine/engine');
const { Machine } = await import('../src/engine/machine');
const { attach } = await import('../src/engine/bluetooth');
const { startServer } = await import('../src/engine/server');
const inAll = (x: Text) => Object.fromEntries(LANGS.map((l) => [l, shown(l, x)])) as Record<Lang, string>;

describe('an error', () => {
  it('has both languages for assistants and its own for the window', () => {
    const e = problem('labels.tooMany', { max: 500 });
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe(both(e.text));
    expect(e.message).toMatch(/500.* \/ .*500/);
    expect(new Set(Object.values(inAll(e.text))).size).toBe(4);
  });
  it('from the system keeps its own words, once', () => {
    expect(both(textOf(new Error('EACCES: x / y')))).toBe('EACCES: x / y');
    expect(inAll(textOf('gone')).es).toBe('gone');
  });
  it('is never a text without an ID', () => {
    // In whatever way it is thrown: no text in the code has the form “German / English” any more, except one for the terminal.
    const files = ['src/core', 'src/engine', 'src/app'].flatMap((d) => readdirSync(d).filter((f) => /\.tsx?$/.test(f)).map((f) => join(d, f)));
    const both = (code: string) => {
      for (let was = ''; was !== code;) { was = code; code = code.replace(/\$\{[^{}]+\}/g, '§'); }
      return [...code.matchAll(/(['`"])(?=[\p{Lu}§„“])((?:(?!\1)[^\n])*[\p{L}\d§.!?”“)] \/ [“(]?(?:§|\p{L}{2}|a )(?:(?!\1)[^\n])*)\1/gu)].map((m) => m[2]);
    };
    for (const old of ["class A extends Error {} throw new A('Ebene nicht gefunden / layer not found')", "const TAKEN = `Geht nicht: ${x} / does not work: ${x}`;", 'new Error(`${wrong.de} / ${wrong.en}`)', 'new Error(`„${name}“ geht nicht (${n}) / “${name}” does not work`)']) expect(both(old)).toHaveLength(1);
    expect(files.length).toBeGreaterThan(50);
    // The other one is a pair of coordinates.
    expect(files.flatMap((f) => both(readFileSync(f, 'utf8')).map((x) => `${f}: ${x}`))).toEqual([expect.stringContaining('cli.ts: PlotStudio läuft bereits'), expect.stringContaining('report.ts: § / § mm')]);
  });
});

describe('an error on its way to the window', () => {
  const engine = new Engine({ restore: false, machine: new Machine(async () => null) });
  let server: Awaited<ReturnType<typeof startServer>>, ws: WebSocket, seq = 0;
  beforeAll(async () => {
    server = await startServer(engine, 0);
    ws = new WebSocket(`${server.url.replace('http', 'ws')}/ws`);
    await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
  });
  afterAll(async () => { ws.close(); await server.close(); rmSync(home, { recursive: true, force: true }); });
  /** What the window gets, after its way as JSON */
  const fails = (method: string, params: unknown) => new Promise<Problem>((ok, no) => {
    const id = ++seq;
    ws.on('message', function look(d) { const m = JSON.parse(String(d)); if (m.id !== id) return; ws.off('message', look); if (m.error) ok(new Problem(m.error)); else no(new Error('no error')); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const box = (b: object, sheet = { w: 210, h: 297 }) => fails('box', { box: { kind: 'lid', w: 60, d: 60, h: 40, paper: 0.3, ...b }, sheet, title: 'Box' });

  it('keeps its ID and values through the engine', async () => {
    const e = await fails('dispatch', [{ type: 'boolean', op: 'union', ids: ['nothing'] }]);
    expect(e.text.msg?.id).toMatch(/^edit\./);
    expect(new Set(Object.values(inAll(e.text))).size).toBe(4);
  });
  it('names parts from the data in the language of the window', async () => {
    const { text } = await box({ w: 300, d: 300, h: 80 }), all = inAll(text);
    expect(text.msg?.id).toBe('box.tooLarge');
    expect(all.en).toMatch(/^the piece “.+” needs \d/);
    const names = LANGS.map((l) => /[“„«]\s?(.+?)\s?[”“»]/.exec(all[l])![1]);
    expect(new Set(names).size).toBe(4);
  });
  it('says in every language why the size of a box cannot work', async () => {
    const wrong: [string, object][] = [
      ['unknown', { kind: 'nope' }], ['size', { w: 5 }], ['paper', { paper: 3 }], ['lid', { lid: 50 }],
      ['gableDeep', { kind: 'gable', d: 70 }], ['purseNarrow', { kind: 'purse', w: 40 }], ['purseDeep', { kind: 'purse' }],
      ['cardThick', { kind: 'card', d: 40 }], ['cardSmall', { kind: 'card', w: 30, d: 6 }], ['heartNarrow', { kind: 'heart', w: 40 }],
      ['bagNarrow', { kind: 'bag', w: 30 }], ['bagLow', { kind: 'bag' }], ['bowSmall', { kind: 'bow', w: 40 }],
      ['houseNarrow', { kind: 'house', w: 20 }], ['pyramidLow', { kind: 'pyramid', h: 20 }], ['roundSmall', { kind: 'round', w: 20 }],
      ['pillowThick', { kind: 'pillow' }], ['pillowShort', { kind: 'pillow', d: 30 }], ['corners', { kind: 'polygon', sides: 9 }],
      ['sidesNarrow', { kind: 'polygon', w: 30, sides: 8 }], ['layers', { kind: 'explosion', w: 40, layers: 3 }],
    ];
    for (const [id, b] of wrong) {
      const { text } = await box(b);
      expect(text.msg?.id).toBe(`box.${id}`);
      expect(new Set(Object.values(inAll(text))).size, id).toBe(4);
      for (const l of LANGS) expect(inUnit(shown(l, text), 'in', l), id).not.toMatch(/\bmm\b/);
      // Both ends of a range
      if (id === 'size') for (const l of LANGS) expect(inUnit(shown(l, text), 'in', l)).toMatch(/0[.,]59 .*19[.,]69/);
    }
  });
  it('has its lengths in the unit of the person', async () => {
    const { text } = await box({ w: 300, d: 300, h: 80 });
    for (const l of LANGS) { const s = inUnit(shown(l, text), 'in', l); expect(s).toMatch(/18[.,]43 × 18[.,]43/); expect(s).not.toMatch(/\bmm\b/); }
  });
});

describe('an error of the Bluetooth helper', () => {
  const helper = async (line: string) => {
    const { EventEmitter } = await import('node:events'), p = Object.assign(new EventEmitter(), { stdin: Object.assign(new EventEmitter(), { write: () => true }), stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true });
    const done = attach(p as never, { address: 'x', name: 'CAMEO 4' }, 1000).then(() => { throw new Error('connected'); }, (e: Error) => e);
    p.stderr.emit('data', Buffer.from(line)); p.emit('close', 1, null);
    return done;
  };
  it('arrives with its ID', async () => {
    const e = await helper(`!${JSON.stringify(problem('bluetooth.taken').text)}\n`);
    expect(textOf(e).msg?.id).toBe('bluetooth.taken');
  });
  it('may also be plain words, or none', async () => {
    expect((await helper('!Adapter is off\n')).message).toBe('Adapter is off');
    expect((await helper('!{"de":"","en":""}\n')).message).toBe('Bluetooth');
    expect(textOf(await helper('Errno 112 Host is down\n')).msg).toMatchObject({ id: 'bluetooth.lostWhy', values: { why: 'Errno 112 Host is down' } });
    expect(textOf(await helper('')).msg?.id).toBe('bluetooth.lost');
    expect(textOf(await helper('[Errno 13] Permission denied\n')).msg?.id).toBe('bluetooth.pair');
  });
});
