import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Doc } from '../core/types';
import { thumbPng } from './render';

export interface ProjectInfo { id: string; name: string; /** ms since 1970 */ updated: number; objects: number }
interface Entry extends ProjectInfo { hash: string }

export const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, 'utf8')) as T; } catch { return null; } };
export function writeText(dir: string, name: string, data: string | Buffer) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Write then rename, so a crash can never leave half a file behind.
  writeFileSync(join(dir, `${name}.tmp`), data);
  renameSync(join(dir, `${name}.tmp`), join(dir, name));
}
const hashOf = (json: string) => createHash('sha1').update(json).digest('hex');
const ID = /^[0-9a-f-]{36}$/;

/** Every project the person ever drew something in, one file each, so nobody has to remember to save. */
export class Library {
  private entries = new Map<string, Entry>();
  constructor(private dir: string, private valid: (d: unknown) => d is Doc) {
    const known = readJson<Entry[]>(join(dir, 'index.json')), old = new Map(Array.isArray(known) ? known.map((e) => [e.id, e]) : []);
    // The files are what counts; the index only saves reading them all.
    for (const f of existsSync(dir) ? readdirSync(dir) : []) {
      const id = f.slice(0, -5);
      if (!f.endsWith('.json') || !ID.test(id)) continue;
      const e = old.get(id) ?? this.describe(id);
      if (e) this.entries.set(id, e);
    }
  }
  private file = (id: string) => join(this.dir, `${id}.json`);
  private describe(id: string): Entry | null {
    const doc = this.read(id);
    return doc && { id, name: doc.name, updated: statSync(this.file(id)).mtimeMs, objects: doc.objects.length, hash: hashOf(JSON.stringify(doc)) };
  }
  private writeIndex() { writeText(this.dir, 'index.json', JSON.stringify([...this.entries.values()])); }

  static id = (): string => randomUUID();
  has(id: string) { return this.entries.has(id); }
  list(): ProjectInfo[] { return [...this.entries.values()].sort((a, b) => b.updated - a.updated).map(({ hash: _, ...e }) => e); }
  read(id: string): Doc | null { const d = ID.test(id) ? readJson<unknown>(this.file(id)) : null; return this.valid(d) ? d : null; }
  /** The project with exactly this content, so opening a file twice does not pile up copies */
  find(doc: Doc) { const h = hashOf(JSON.stringify(doc)); return [...this.entries.values()].find((e) => e.hash === h)?.id; }
  save(id: string, doc: Doc) {
    const json = JSON.stringify(doc), hash = hashOf(json);
    if (this.entries.get(id)?.hash === hash) return;
    writeText(this.dir, `${id}.json`, json);
    this.entries.set(id, { id, name: doc.name, updated: Date.now(), objects: doc.objects.length, hash });
    this.writeIndex();
  }
  remove(id: string) {
    if (!this.entries.delete(id)) return;
    rmSync(this.file(id), { force: true });
    rmSync(join(this.dir, `${id}.png`), { force: true });
    this.writeIndex();
  }
  /** Drawn when somebody looks at it, not on every change */
  thumb(id: string): Buffer | null {
    const e = this.entries.get(id), png = join(this.dir, `${id}.png`);
    if (!e) return null;
    try { if (statSync(png).mtimeMs >= statSync(this.file(id)).mtimeMs) return readFileSync(png); } catch { /* not drawn yet */ }
    const doc = this.read(id);
    if (!doc) return null;
    const data = thumbPng(doc);
    writeText(this.dir, `${id}.png`, data);
    return data;
  }
}
