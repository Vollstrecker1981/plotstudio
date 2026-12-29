/**
 * Traductions de PlotStudio — allemand (langue d'origine), anglais, français.
 *
 * L'allemand et l'anglais restent dans le code, comme avant (`t(de, en)` dans l'interface,
 * messages « de / en » du moteur). Le français vit dans une table à part, indexée par le texte
 * anglais : aucune ligne de l'amont n'est touchée, un rebase sur l'upstream ne produit pas de
 * conflit. Un texte anglais absent de la table reste en anglais (repli), jamais vide.
 *
 * Trois niveaux de résolution :
 *  1. DISAMBIG[de + "\0" + en] — homonymes anglais (« Cut » = Découpe / Couper / Découper…)
 *  2. FR[en]                   — chaînes statiques (interface, noms de matériaux, messages)
 *  3. motifs                   — chaînes interpolées (`Version ${v} is out`, `12 sheets`…),
 *                                compilés depuis TPL_FR où `${…}` marque un trou.
 */
export type Lang = 'de' | 'en' | 'fr';
export const LANGS: readonly Lang[] = ['de', 'en', 'fr'];

import { UI_FR } from './fr/ui';
import { TPL_FR } from './fr/tpl';
import { NAMES_FR } from './fr/names';
import { MSG_FR } from './fr/messages';
import { DISAMBIG } from './fr/disambig';
import { composed } from './fr/composed';

/** Texte français pour une clé anglaise (statique) */
const FR: Record<string, string> = { ...NAMES_FR, ...MSG_FR, ...UI_FR };

/** Marqueur de trou dans les gabarits de TPL_FR (`Version ${…} is out`) */
const HOLE = '${…}';
const plain = (s: string) => s.replace(/\u00a0/g, ' ');

interface Rule {
  re: RegExp;
  put: (m: RegExpMatchArray) => string;
  /** Plus le texte fixe est long, plus la règle est précise : elle passe avant les autres. */
  fixed: number;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const RULES: Rule[] = TPL_FR.map(({ en, fr }) => {
  const parts = en.split(HOLE), out = fr.split(HOLE);
  return {
    re: new RegExp('^' + parts.map(esc).join('(.+?)') + '$', 's'),
    put: (m: RegExpMatchArray) => out.map((p, i) => (i ? (m[i] ?? '') + p : p)).join(''),
    fixed: parts.join('').length,
  };
}).sort((a, b) => b.fixed - a.fixed);

/** Traduit un texte interpolé (`12 sheets`, `Version 1.2 is out`, …) ; null si aucun gabarit ne colle. */
export function matchTemplate(text: string): string | null {
  // The code may write `150 °C` with a non-breaking space, the patterns use a plain one.
  const en = plain(text);
  // Les règles composées nomment la phrase entière : plus précises qu'un gabarit à trous, elles passent d'abord.
  const c = composed(en, (k) => FR[k]);
  if (c !== null) return c;
  for (const r of RULES) {
    const m = r.re.exec(en);
    if (m) return r.put(m);
  }
  return null;
}

/** Le point d'entrée : même signature que l'ancien `t(de, en)`, en trois langues. */
export function tr(lang: Lang, de: string, en: string): string {
  if (lang === 'de') return de;
  if (lang === 'en') return en;
  return DISAMBIG[de + '\u0000' + en] ?? FR[en] ?? FR[plain(en)] ?? matchTemplate(en) ?? en;
}

/** Un message du moteur, écrit « deutsch / english » (voir `pickLang` de l'interface). */
export function trMsg(lang: Lang, msg: string): string {
  const p = msg.split(' / ');
  if (p.length === 2) {
    if (lang === 'de') return p[0];
    if (lang === 'en') return p[1];
    return tr('fr', p[0], p[1]);
  }
  return lang === 'fr' ? (matchTemplate(msg) ?? msg) : msg;
}

/** Un nom en deux langues tel que les données les portent : `{ de: 'Rot', en: 'Red' }`. */
export function pick(lang: Lang, v: { de: string; en: string }): string {
  return tr(lang, v.de, v.en);
}

/** Vrai si une traduction française existe pour cette paire (test de couverture, scripts). */
export function hasFrench(de: string, en: string): boolean {
  if (!en) return true; // il n'y a rien à traduire
  return (de + '\u0000' + en) in DISAMBIG || en in FR || plain(en) in FR || matchTemplate(en) !== null;
}

/** Pour les tests : nombre d'entrées par table. */
export const count = { ui: Object.keys(UI_FR).length, names: Object.keys(NAMES_FR).length, messages: Object.keys(MSG_FR).length, tpl: TPL_FR.length, disambig: Object.keys(DISAMBIG).length, rules: RULES.length };
