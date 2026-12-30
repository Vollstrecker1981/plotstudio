// Translations: locales/messages.pot holds the English texts, their IDs and the notes for translators, locales/<lang>.po one language each.
// This turns them into src/core/i18n/catalog.gen.ts, so that nothing has to read PO while PlotStudio runs.
// `npm run i18n` also brings the .po files up to date with the .pot and says what is left to translate.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { po } from 'gettext-parser';

const ROOT = join(import.meta.dirname, '..'), LOCALES = join(ROOT, 'locales'), OUT = join(ROOT, 'src/core/i18n/catalog.gen.ts');

function parse(file) {
  const text = readFileSync(file, 'utf8').replace(/\r/g, ''), out = po.parse(text), ids = Object.keys(out.translations).filter(Boolean).length;
  if ((text.match(/^msgctxt /gm) ?? []).length !== ids) throw new Error(`${file}: an ID is there twice`);
  return out;
}
/** ID → entry. The ID is the context (msgctxt), so that translators see the English text and not the ID. */
const entries = (texts = {}) => new Map(Object.entries(texts).filter(([id]) => id).map(([id, byText]) => [id, Object.values(byText)[0]]));
const isFuzzy = (e) => /\bfuzzy\b/.test(e.comments?.flag ?? '');
const holes = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const done = (e) => e.msgstr.length > 0 && e.msgstr.every(Boolean);
const before = (e) => [`msgid ${JSON.stringify(e.msgid)}`, ...(e.msgid_plural ? [`msgid_plural ${JSON.stringify(e.msgid_plural)}`] : [])].join('\n');

/** The rule of the header, such as `nplurals=2; plural=(n > 1);`. It ends up as code, so only arithmetic with n gets through. `alone`: forms for 0 and 1 only. */
function pluralRule(header, lang) {
  const m = /nplurals\s*=\s*(\d+)\s*;\s*plural\s*=\s*([^;]+);?/.exec(header ?? ''), wrong = new Error(`${lang}.po: the header needs a valid Plural-Forms line`);
  if (!m || !m[2].trim() || !/^(?:n|\d+|[=!<>]=|&&|\|\||[<>!%?:()]|\s)+$/.test(m[2])) throw wrong;
  const count = +m[1], rule = m[2].trim(), few = new Set(), many = new Set();
  try {
    const form = new Function('n', `return Number(${rule})`);
    for (const n of [...Array(1001).keys(), 1e6]) { const f = form(n); if (!(Number.isInteger(f) && f >= 0 && f < count)) throw wrong; (n > 1 ? many : few).add(f); }
  } catch { throw wrong; }
  return { count, rule, alone: Array.from({ length: count }, (_, i) => few.has(i) && !many.has(i)) };
}

/** A language brought in line with the .pot: same texts, notes and order. Where the English changed, the translation stays and is marked for review. Removed texts move to the end of the file (`#~`). */
function sync(source, file, count) {
  const old = entries(file.translations), gone = entries(file.obsolete), translations = { '': file.translations[''] }, obsolete = {};
  for (const [id, src] of source) {
    // Editors put an old translation at the end of the file when the English changed a lot, and leave an empty one in its place.
    const live = old.get(id), was = live?.msgstr.some(Boolean) ? live : gone.get(id) ?? live, previous = was && isFuzzy(was) ? was.comments.previous : undefined, comments = { ...(was?.comments?.translator && { translator: was.comments.translator }), ...(src.comments?.extracted && { extracted: src.comments.extracted }) };
    const forms = src.msgid_plural ? count : 1, same = !!was && before(was) === before(src);
    let msgstr = was?.msgstr ?? [];
    // One text became several, or the other way round: what is there is a start.
    const fits = msgstr.length === forms;
    if (!fits) msgstr = Array.from({ length: forms }, (_, i) => (forms === 1 ? msgstr.findLast(Boolean) : msgstr[i]) ?? '');
    // Changed back to the English it was translated from, there is nothing left to review.
    const back = !same && fits && previous === before(src);
    if (msgstr.some(Boolean) && !back && (!same || !fits || isFuzzy(was))) {
      comments.flag = 'fuzzy';
      const from = previous ?? (same ? '' : before(was));
      if (from) comments.previous = from;
    }
    translations[id] = { [src.msgid]: { msgctxt: id, msgid: src.msgid, ...(src.msgid_plural && { msgid_plural: src.msgid_plural }), msgstr, ...(Object.keys(comments).length && { comments }) } };
  }
  for (const [id, e] of [...gone, ...old]) if (!source.has(id) && e.msgstr.some(Boolean)) obsolete[id] = { [e.msgid]: e };
  return { ...file, translations, obsolete };
}

/** The first form of a text that lost a value or made one up. “One sheet” may leave out the number, but only where the form is for a single one. */
function misfit(e, src, alone) {
  const want = holes(src.msgid_plural ?? src.msgid);
  return e.msgstr.find((s, i) => { const has = holes(s); return has.some((h) => !want.includes(h)) || want.some((h) => !has.includes(h) && !(h === 'n' && src.msgid_plural && alone[i])); });
}

/** Reads the folder. `langs` holds, for each language, the updated file, the texts to use, what is missing or to be reviewed, and whether it is a draft. */
export function load(dir = LOCALES) {
  const source = entries(parse(join(dir, 'messages.pot')).translations), langs = {};
  for (const [id, e] of source) {
    if (!e.msgid_plural) continue;
    const all = holes(e.msgid_plural);
    if (!all.includes('n')) throw new Error(`${id}: the number of a plural is called {n}`);
    // One and many get the same values. Only the number may be left out for one.
    if (holes(e.msgid).some((h) => !all.includes(h)) || all.some((h) => h !== 'n' && !holes(e.msgid).includes(h))) throw new Error(`${id}: both English forms need the same values`);
  }
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.po')).sort()) {
    const lang = f.slice(0, -3), raw = parse(join(dir, f)), head = Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v]));
    const plural = pluralRule(head['plural-forms'], lang), file = sync(source, raw, plural.count), texts = new Map(), missing = [], review = [];
    for (const [id, e] of entries(file.translations)) {
      if (isFuzzy(e)) review.push(id);
      const src = source.get(id), wrong = done(e) ? misfit(e, src, plural.alone) : undefined;
      if (wrong !== undefined && !isFuzzy(e)) throw new Error(`${lang}.po, ${id}: “${wrong}” needs the values of the English text: ${holes(src.msgid_plural ?? src.msgid).join(', ') || 'none'}`);
      // A translation still to be reviewed is used, unless its values no longer fit. Then the text is English.
      if (done(e) && wrong === undefined) texts.set(id, e.msgstr); else if (!isFuzzy(e)) missing.push(id);
    }
    // Line breaks and the like do not matter, editors have their own ways.
    langs[lang] = { file, texts, plural, draft: /^(yes|true)$/i.test(head['x-draft'] ?? ''), missing, review, current: written(raw) === written(file) };
  }
  return { source, langs };
}

/** The .po file as text, the way it belongs into the repository */
export const written = (file) => po.compile(file, { foldLength: 0 }).toString().trimEnd() + '\n';

/** The module the program loads */
export function compile({ source, langs }) {
  const str = JSON.stringify, text = (l) => (l.length > 1 ? `[${l.map((x) => str(x)).join(', ')}]` : str(l[0]));
  const table = (l) => `{\n${l.map(([id, t]) => `    ${str(id)}: ${text(t)},\n`).join('')}  }`;
  const args = [...source].map(([id, e]) => { const h = holes(e.msgid_plural ?? e.msgid); return `  ${str(id)}: ${h.length ? `{ ${h.map((x) => `${x}: ${e.msgid_plural && x === 'n' ? 'number' : 'Value'}`).join('; ')} }` : 'null'};\n`; });
  const tables = [['en', table([...source].map(([id, e]) => [id, e.msgid_plural ? [e.msgid, e.msgid_plural] : [e.msgid]]))], ...Object.entries(langs).map(([l, x]) => [l, table([...x.texts])])];
  return `// Made by scripts/i18n.mjs from locales/. Do not edit, the next build overwrites it.
import type { Lang } from './index';
import type { Value } from './message';

/** Every ID with the values its text needs */
export interface MsgArgs {
${args.join('')}}
/** One text, or one for each plural form */
type Texts = Partial<Record<keyof MsgArgs, string | readonly string[]>>;
export const CATALOG: Record<Lang, Texts> = {
${tables.map(([l, t]) => `  ${l}: ${t},\n`).join('')}};
/** Which plural form a number takes */
export const PLURAL: Record<Lang, (n: number) => number> = {
  en: (n) => Number(n !== 1),
${Object.entries(langs).map(([l, x]) => `  ${l}: (n) => Number(${x.plural.rule}),\n`).join('')}};
/** Languages nobody with that mother tongue has checked yet */
export const DRAFTS: readonly Lang[] = ${str(Object.keys(langs).filter((l) => langs[l].draft))};
`;
}

/** Writes the module, only if something changed, so that nothing reloads for no reason. */
export function writeCatalog() {
  const code = compile(load());
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== code) writeFileSync(OUT, code);
}

if (process.argv[1] === import.meta.filename) {
  // `--catalog` leaves the .po files alone, so that the tests still see what is out of date.
  const all = load();
  if (!process.argv.includes('--catalog'))
  for (const [lang, x] of Object.entries(all.langs)) {
    writeFileSync(join(LOCALES, `${lang}.po`), written(x.file));
    console.log(`${lang}${x.draft ? ' (draft)' : ''}: ${x.texts.size} of ${all.source.size} translated${x.review.length ? `, to review: ${x.review.join(', ')}` : ''}${x.missing.length ? `, missing: ${x.missing.join(', ')}` : ''}`);
  }
  writeCatalog();
}
