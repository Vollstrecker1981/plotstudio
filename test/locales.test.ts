import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile, load, written } from '../scripts/i18n.mjs';
import { LANGS, type Lang } from '../src/core/i18n';
import { later, message, shown } from '../src/core/i18n/message';

const DIR = join(import.meta.dirname, '../locales'), now = load();
/** A copy of the folder to change */
const copy = () => { const d = mkdtempSync(join(tmpdir(), 'locales-')); cpSync(DIR, d, { recursive: true }); return d; };
const edit = (dir: string, file: string, from: string, to: string) => { const p = join(dir, file), s = readFileSync(p, 'utf8'); expect(s).toContain(from); writeFileSync(p, s.replace(from, to)); };

describe('every language', () => {
  it('has a file, and only known languages have one', () => {
    expect(['en', ...Object.keys(now.langs)].sort()).toEqual([...LANGS].sort());
  });
  it.each(Object.entries(now.langs))('%s is up to date with the .pot and complete, unless it is a draft', (lang, x) => {
    expect(x.current, `${lang}.po is out of date, run \`npm run i18n\``).toBe(true);
    if (!x.draft) expect(x.missing).toEqual([]);
  });
  it('explains each text to translators', () => {
    expect([...now.source].filter(([, e]) => !e.comments?.extracted).map(([id]) => id)).toEqual([]);
  });
  it('has no text that nothing uses', () => {
    const code = ['src/app', 'src/core', 'src/engine', 'electron'].flatMap((d) => readdirSync(d).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(join(d, f), 'utf8'))).join('\n');
    expect([...now.source.keys()].filter((id) => !code.includes(`'${id}'`))).toEqual([]);
  });
});

describe('messages', () => {
  it('tell a direction from an alignment', () => {
    expect((['de', 'en', 'fr', 'es'] as const).map((l) => message(l, 'locate.right'))).toEqual(['Nach rechts', 'Right', 'Vers la droite', 'Hacia la derecha']);
  });
  it('take the plural form of the language', () => {
    expect([0, 1, 2].map((n) => message('en', 'check.outside', { n }))).toEqual(['0 objects extend past the material.', 'One object extends past the material.', '2 objects extend past the material.']);
    expect(message('fr', 'check.outside', { n: 0 })).toBe('Un objet dépasse du matériau.'); // French counts zero as one
    expect(message('de', 'check.outside', { n: 3 })).toBe('3 Objekte ragen über das Material hinaus.');
  });
  it('write numbers with the decimal sign of the language and leave texts alone', () => {
    expect(message('es', 'locate.at', { x: 1234.5, y: '$& {x}' })).toBe('Está a 1234,5 desde la izquierda y a $& {x} desde arriba.');
  });
  it('are English in a language this version does not know', () => {
    expect(message('xx' as Lang, 'check.outside', { n: 2 })).toBe('2 objects extend past the material.');
  });
  it('can wait in the data, also as JSON', () => {
    const text = JSON.parse(JSON.stringify(later('check.outside', { n: 2 }))) as ReturnType<typeof later>;
    expect(text).toMatchObject({ de: '2 Objekte ragen über das Material hinaus.', en: '2 objects extend past the material.' });
    expect(shown('es', text)).toBe('2 objetos sobresalen del material.');
  });
});

describe('the build', () => {
  it('keeps a translation whose English changed, and asks for a review', () => {
    const d = copy();
    edit(d, 'messages.pot', 'msgid "Go to zero"', 'msgid "Move to zero"');
    const { es } = load(d).langs;
    expect(es.review).toEqual(['locate.start']);
    expect(es.missing).toEqual([]);
    expect(written(es.file)).toContain('#, fuzzy\n#| msgid "Go to zero"\nmsgctxt "locate.start"\nmsgid "Move to zero"\nmsgstr "Ir al punto cero"');
    // The mark stays on the next run, until a person removes it.
    writeFileSync(join(d, 'es.po'), written(es.file));
    expect(written(load(d).langs.es.file)).toBe(written(es.file));
    expect(load(d).langs.es.current).toBe(true);
    // With the old English back, the translation fits again.
    edit(d, 'messages.pot', 'msgid "Move to zero"', 'msgid "Go to zero"');
    expect(load(d).langs.es.review).toEqual([]);
  });
  it('shows English where the values changed, until the translation follows', () => {
    const d = copy();
    edit(d, 'messages.pot', 'Corner {number} is here', 'Corner {index} is here');
    const { es } = load(d).langs;
    expect(es.review).toEqual(['locate.cornerHere']);
    expect(es.texts.has('locate.cornerHere')).toBe(false);
  });
  it('loses no translation when a text goes away, comes back or gets a plural', () => {
    const d = copy();
    edit(d, 'messages.pot', 'msgctxt "locate.start"', 'msgctxt "locate.begin"');
    const po = written(load(d).langs.es.file);
    expect(po).toContain('#~ msgstr "Ir al punto cero"');
    writeFileSync(join(d, 'es.po'), po);
    expect(load(d).langs.es.current).toBe(true);
    edit(d, 'messages.pot', 'msgctxt "locate.begin"', 'msgctxt "locate.start"');
    expect(load(d).langs.es.texts.get('locate.start')).toEqual(['Ir al punto cero']);
    edit(d, 'messages.pot', 'msgid "draft"\nmsgstr ""', 'msgid "draft"\nmsgid_plural "{n} drafts"\nmsgstr[0] ""\nmsgstr[1] ""');
    expect(written(load(d).langs.es.file)).toContain('msgstr[0] "borrador"\nmsgstr[1] ""');
    // And back again, before anybody wrote the second form
    writeFileSync(join(d, 'es.po'), written(load(d).langs.es.file));
    edit(d, 'messages.pot', 'msgid_plural "{n} drafts"\nmsgstr[0] ""\nmsgstr[1] ""', 'msgstr ""');
    expect(written(load(d).langs.es.file)).toContain('msgid "draft"\nmsgstr "borrador"');
  });
  it('finds a translation an editor has put aside, and asks for a review', () => {
    const d = copy(), old = 'msgctxt "locate.step"\nmsgid "Step"\nmsgstr "Paso"';
    edit(d, 'messages.pot', 'msgid "Step"', 'msgid "Distance of a move"');
    edit(d, 'es.po', old, 'msgctxt "locate.step"\nmsgid "Distance of a move"\nmsgstr ""');
    writeFileSync(join(d, 'es.po'), `${readFileSync(join(d, 'es.po'), 'utf8')}\n${old.replace(/^/gm, '#~ ')}\n`);
    const { es } = load(d).langs;
    expect(es.texts.get('locate.step')).toEqual(['Paso']);
    expect(es.review).toEqual(['locate.step']);
  });
  it('keeps asking for a review when a plural was gone in between', () => {
    const d = copy(), pot = 'msgid_plural "{n} objects extend past the material."\nmsgstr[0] ""\nmsgstr[1] ""';
    edit(d, 'messages.pot', pot, 'msgstr ""');
    writeFileSync(join(d, 'es.po'), written(load(d).langs.es.file));
    edit(d, 'messages.pot', 'msgid "One object extends past the material."\nmsgstr ""', `msgid "One object extends past the material."\n${pot}`);
    expect(load(d).langs.es.review).toEqual(['check.outside']);
  });
  it('does not mind how an editor breaks the lines', () => {
    const d = copy();
    edit(d, 'es.po', 'msgstr "Ir al punto cero"', 'msgstr ""\n"Ir al "\n"punto cero"');
    expect(load(d).langs.es.current).toBe(true);
  });
  it('takes a new language as a draft with gaps and plural forms of its own', () => {
    const d = copy();
    writeFileSync(join(d, 'pl.po'), `msgid ""
msgstr ""
"Language: pl\\n"
"X-Draft: yes\\n"
"Content-Type: text/plain; charset=utf-8\\n"
"Plural-Forms: nplurals=3; plural=(n==1 ? 0 : n%10>=2 && n%10<=4 && (n%100<12 || n%100>14) ? 1 : 2);\\n"

msgctxt "check.outside"
msgid "One object extends past the material."
msgid_plural "{n} objects extend past the material."
msgstr[0] "Jeden"
msgstr[1] "{n} kilka"
msgstr[2] "{n} wiele"
`);
    const all = load(d), { pl } = all.langs, code = compile(all);
    expect(pl.missing).toHaveLength(all.source.size - 1);
    expect(code).toMatch(/DRAFTS: readonly Lang\[\] = \[.*"pl"/);
    expect(code).toContain('"check.outside": ["Jeden", "{n} kilka", "{n} wiele"]');
    const form = new Function('n', `return Number(${pl.plural.rule})`) as (n: number) => number;
    expect([1, 2, 5, 12, 22].map(form)).toEqual([0, 1, 2, 2, 1]);
  });
  it('stops at a lost or invented value, a wrong plural rule and one that is code', () => {
    const lost = copy(), rule = copy(), code = copy();
    edit(lost, 'es.po', 'Está a {x}', 'Está a {z}');
    expect(() => load(lost)).toThrow('es.po, locate.at');
    edit(rule, 'es.po', '"Plural-Forms: nplurals=2; plural=(n != 1);\\n"\n', '');
    expect(() => load(rule)).toThrow('Plural-Forms');
    edit(code, 'es.po', 'plural=(n != 1)', 'plural=process.exit(n)');
    expect(() => load(code)).toThrow('Plural-Forms');
    for (const bad of ['(n != )', '(n % 5)', ' ', '(n = 1 ? 0 : 1)']) { const d = copy(); edit(d, 'es.po', 'plural=(n != 1)', `plural=${bad}`); expect(() => load(d)).toThrow('Plural-Forms'); }
    // This form is also for 21, so it cannot do without the number.
    const ru = copy(); edit(ru, 'es.po', 'plural=(n != 1)', 'plural=(n%10 != 1)');
    expect(() => load(ru)).toThrow('es.po, check.outside');
    const uneven = copy(); edit(uneven, 'messages.pot', 'msgid "One object extends', 'msgid "One {thing} extends');
    expect(() => load(uneven)).toThrow('same values');
    const twice = copy(); edit(twice, 'messages.pot', 'msgctxt "locate.home"', 'msgctxt "locate.done"');
    expect(() => load(twice)).toThrow('twice');
  });
});
