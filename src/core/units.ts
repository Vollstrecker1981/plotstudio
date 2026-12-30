import { LANGS, type Lang } from './i18n';

/** Everything is kept in millimetres. These are the units a person can read and type instead. */
export type Unit = 'mm' | 'cm' | 'in';
export const UNITS: Record<Unit, { mm: number; /** More decimals than millimetres need, so that a tenth of one is not lost */ digits: number } & Record<Lang, string>> = {
  mm: { mm: 1, digits: 0, de: 'mm', en: 'mm', fr: 'mm', es: 'mm' },
  cm: { mm: 10, digits: 1, de: 'cm', en: 'cm', fr: 'cm', es: 'cm' },
  in: { mm: 25.4, digits: 2, de: 'Zoll', en: 'in', fr: 'po', es: 'in' },
};
/** How a language writes numbers and joins two of them that share a unit, as in "5 to 10 mm" */
const WRITTEN: Record<Lang, { point: string; between: string[] }> = {
  de: { point: ',', between: ['bis', 'und'] },
  en: { point: '.', between: ['to', 'and'] },
  fr: { point: ',', between: ['à', 'et'] },
  es: { point: ',', between: ['a', 'y'] },
};
const text = (v: number, digits: number, lang: Lang) => String(Math.round(v * 10 ** digits) / 10 ** digits).replace('.', WRITTEN[lang].point);

/** Lengths in millimetres, joined by `by`, with the unit behind them: "12 × 5.5 mm" */
export const lengths = (mm: number[], unit: Unit, lang: Lang, by = ' × ') => `${mm.map((v) => text(v / UNITS[unit].mm, unit === 'mm' ? 1 : 2, lang)).join(by)} ${UNITS[unit][lang]}`;

const NUMBER = String.raw`\d+(?:[.,]\d+)?`;
// A text without a translation is in English, so its words always count.
const LENGTHS = Object.fromEntries(LANGS.map((l) => [l, new RegExp(String.raw`(?<![\p{L}\d.,])(${NUMBER}(?: (?:${['×', ...WRITTEN[l].between, ...WRITTEN.en.between].join('|')}) ${NUMBER})*)([ \u00a0])(mm|cm)(?![\p{L}\d])`, 'gu')])) as Record<Lang, RegExp>;
/** Turns the metric lengths in a sentence into the unit wanted. Texts already in that unit stay as they are written. */
export const inUnit = (s: string, unit: Unit, lang: Lang) => (!/\d[ \u00a0](mm|cm)/.test(s) ? s : s.replace(LENGTHS[lang], (all, list: string, space: string, from: 'mm' | 'cm') => (from === unit ? all
  : `${list.replace(new RegExp(NUMBER, 'g'), (n) => { const v = (Number(n.replace(',', '.')) * UNITS[from].mm) / UNITS[unit].mm; return text(v, v < 0.1 ? 3 : 2, lang); })}${space}${UNITS[unit][lang]}`)));

/** A unit typed behind the number wins over the one that is set: [number as text, millimetres of its unit] */
export function typedUnit(s: string, unit: Unit): [string, number] {
  const m = /^(.*?\d)\s*(mm|cm|in|inch|inches|zoll|″|")\s*$/i.exec(s), k = m?.[2].toLowerCase();
  return m ? [m[1], UNITS[k === 'mm' || k === 'cm' ? k : 'in'].mm] : [s, UNITS[unit].mm];
}
