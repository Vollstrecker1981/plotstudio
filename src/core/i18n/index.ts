/**
 * Traductions de PlotStudio — allemand (langue d'origine), anglais, français, espagnol.
 *
 * L'allemand et l'anglais restent dans le code, comme avant (`t(de, en)` dans l'interface,
 * messages « de / en » du moteur). Les autres langues vivent dans des tables à part (`fr/`, `es/`),
 * indexées par le texte anglais : aucune ligne de l'amont n'est touchée, un rebase sur l'upstream
 * ne produit pas de conflit. Un texte anglais absent de la table reste en anglais (repli), jamais vide.
 *
 * Trois niveaux de résolution :
 *  1. DISAMBIG[de + "\0" + en] — homonymes anglais (« Cut » = Découpe / Couper / Découper…)
 *  2. words[en]                — chaînes statiques (interface, noms de matériaux, messages)
 *  3. motifs                   — chaînes interpolées (`Version ${v} is out`, `12 sheets`…),
 *                                compilés depuis `tpl.ts` où `${…}` marque un trou.
 */
/** Every language with its own name, in the order of the settings. A new one starts here, the compiler then asks for the rest. */
export const LANG_NAMES = { de: 'Deutsch', en: 'English', fr: 'Français', es: 'Español' };
export type Lang = keyof typeof LANG_NAMES;
export const LANGS = Object.keys(LANG_NAMES) as readonly Lang[];
export const isLang = (x: unknown): x is Lang => LANGS.includes(x as Lang);
/** Les langues qui ont leurs propres tables */
type Translated = Exclude<Lang, 'de' | 'en'>;

import { UI_FR } from './fr/ui';
import { TPL_FR } from './fr/tpl';
import { NAMES_FR } from './fr/names';
import { MSG_FR } from './fr/messages';
import { DISAMBIG as DISAMBIG_FR } from './fr/disambig';
import { composed as composedFr } from './fr/composed';
import { UI_ES } from './es/ui';
import { TPL_ES } from './es/tpl';
import { NAMES_ES } from './es/names';
import { MSG_ES } from './es/messages';
import { DISAMBIG as DISAMBIG_ES } from './es/disambig';
import { composed as composedEs } from './es/composed';

/** Marqueur de trou dans les gabarits de `tpl.ts` (`Version ${…} is out`) */
const HOLE = '${…}';
const plain = (s: string) => s.replace(/\u00a0/g, ' ');

interface Rule {
  re: RegExp;
  put: (m: RegExpMatchArray) => string;
  /** Plus le texte fixe est long, plus la règle est précise : elle passe avant les autres. */
  fixed: number;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const compile = (tpl: { en: string; to: string }[]): Rule[] => tpl.map(({ en, to }) => {
  const parts = plain(en).split(HOLE), out = to.split(HOLE);
  return {
    re: new RegExp('^' + parts.map(esc).join('(.+?)') + '$', 's'),
    put: (m: RegExpMatchArray) => out.map((p, i) => (i ? (m[i] ?? '') + p : p)).join(''),
    fixed: parts.join('').length,
  };
}).sort((a, b) => b.fixed - a.fixed);

interface Table {
  /** Texte traduit pour une clé anglaise (statique) */
  words: Record<string, string>;
  disambig: Record<string, string>;
  composed: (en: string, lookup: (en: string) => string | undefined) => string | null;
  rules: Rule[];
}
const TABLES: Record<Translated, Table> = {
  fr: { words: { ...NAMES_FR, ...MSG_FR, ...UI_FR }, disambig: DISAMBIG_FR, composed: composedFr, rules: compile(TPL_FR.map((x) => ({ en: x.en, to: x.fr }))) },
  es: { words: { ...NAMES_ES, ...MSG_ES, ...UI_ES }, disambig: DISAMBIG_ES, composed: composedEs, rules: compile(TPL_ES.map((x) => ({ en: x.en, to: x.es }))) },
};

/** Traduit un texte interpolé (`12 sheets`, `Version 1.2 is out`, …) ; null si aucun gabarit ne colle. */
function matchTemplate(table: Table, text: string): string | null {
  // The code may write `150 °C` with a non-breaking space, the patterns use a plain one.
  const en = plain(text);
  // Les règles composées nomment la phrase entière : plus précises qu'un gabarit à trous, elles passent d'abord.
  const c = table.composed(en, (k) => table.words[k]);
  if (c !== null) return c;
  for (const r of table.rules) {
    const m = r.re.exec(en);
    if (m) return r.put(m);
  }
  return null;
}

/** La traduction dans les tables, ou null si le texte y manque. */
function find(lang: Translated, de: string, en: string): string | null {
  const table = Object.hasOwn(TABLES, lang) && TABLES[lang];
  if (!table) return null; // a language this version does not know, from the settings of a newer one
  return table.disambig[de + '\u0000' + en] ?? table.words[en] ?? table.words[plain(en)] ?? matchTemplate(table, en);
}

/** Le point d'entrée : même signature que l'ancien `t(de, en)`, dans toutes les langues. */
export function tr(lang: Lang, de: string, en: string): string {
  if (lang === 'de') return de;
  if (lang === 'en') return en;
  return find(lang, de, en) ?? en;
}

/** Un message du moteur, écrit « deutsch / english » (voir `pickLang` de l'interface). */
export function trMsg(lang: Lang, msg: string): string {
  const p = msg.split(' / ');
  if (p.length === 2) return tr(lang, p[0], p[1]);
  return !isLang(lang) || lang === 'de' || lang === 'en' ? msg : (matchTemplate(TABLES[lang], msg) ?? msg);
}

/** Un nom en deux langues tel que les données les portent : `{ de: 'Rot', en: 'Red' }`. */
export function pick(lang: Lang, v: { de: string; en: string }): string {
  return tr(lang, v.de, v.en);
}

/** Vrai si une traduction existe pour cette paire (test de couverture, scripts). */
export function hasText(lang: Translated, de: string, en: string): boolean {
  return !en || find(lang, de, en) !== null; // sans texte anglais, il n'y a rien à traduire
}
export const hasFrench = (de: string, en: string): boolean => hasText('fr', de, en);

/** La langue de l'interface pour une langue du système (`es-419`, `fr-CA`, …) ; l'anglais pour toutes les autres. */
export const systemLang = (tag: string): Lang => LANGS.find((l) => l === tag.toLowerCase().split('-')[0]) ?? 'en';

/** Pour les tests : nombre d'entrées de la table française. */
export const count = { ui: Object.keys(UI_FR).length, names: Object.keys(NAMES_FR).length, messages: Object.keys(MSG_FR).length, tpl: TPL_FR.length, disambig: Object.keys(DISAMBIG_FR).length, rules: TABLES.fr.rules.length };
