/**
 * Builds assets/motifs.json.gz from Microsoft's Fluent Emoji (MIT), with German and English names from emojibase (MIT).
 * npx tsx scripts/motifs.mts <folder>, the folder holds the unpacked npm packages
 * @iconify-json/fluent-emoji-flat, @iconify-json/fluent-emoji-high-contrast and emojibase-data as flat, mono and names.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { importSvg } from '../src/core/svg-import';
import { contoursToPath, scaleAbout, transformContours } from '../src/core/geometry';

const dir = process.argv[2], json = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const flat = json('flat/icons.json').icons, mono = json('mono/icons.json').icons;
interface Name { hexcode: string; label: string; tags?: string[]; group?: number; subgroup?: number; order?: number }
const en: Name[] = json('names/en/data.json'), de = new Map((json('names/de/data.json') as Name[]).map((x) => [x.hexcode, x]));
const slug = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Groups of emojibase: 0 faces, 1 people, 3 animals and plants, 4 food, 5 travel, 6 activities, 7 objects, 8 symbols, 9 flags */
const GROUP = ['faces', 'people', '', 'nature', 'food', 'travel', 'fun', 'things', 'signs', 'signs'];
const unit = 1000 / 32, m = scaleAbout(unit, unit, 0, 0);
const shapes = (body: string) => {
  const r = importSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="32mm" height="32mm" viewBox="0 0 32 32">${body.replace(/currentColor/g, '#000')}</svg>`);
  if (r.warnings.length) return null;
  return r.items.map((i) => ({ c: i.color, d: contoursToPath(transformContours(i.contours, m)).replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n)))) }));
};
const out: unknown[] = [], lost: string[] = [];
for (const e of en.sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9))) {
  const id = slug(e.label), g = GROUP[e.group ?? -1], n = de.get(e.hexcode);
  if (!g || !mono[id] || !n || /<mask|<clipPath/i.test(mono[id].body) || /o-clock|oclock|-thirty|^keycap/.test(id)) continue;
  const one = shapes(mono[id].body), body: string = flat[id]?.body ?? '', plain = body && !/gradient|filter|clip-path|stroke|opacity|<use/i.test(body), many = plain ? shapes(body) : null;
  if (!one?.length) { lost.push(id); continue; }
  out.push({ id, g, de: n.label, en: e.label[0].toUpperCase() + e.label.slice(1), k: [...new Set([...(n.tags ?? []), ...(e.tags ?? [])])].join(' ').toLowerCase(), d: one.map((x) => x.d).join(''), ...(many?.length ? { s: many.map((x) => [x.c, x.d]) } : {}) });
}
const text = JSON.stringify(out);
writeFileSync(new URL('../assets/motifs.json.gz', import.meta.url), gzipSync(text, { level: 9 }));
console.log(out.length, 'motifs', out.filter((x) => (x as { s?: unknown }).s).length, 'in colour', text.length, 'bytes', 'lost', lost.length, lost.slice(0, 10).join(' '));
