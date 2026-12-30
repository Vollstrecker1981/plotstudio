import { CATALOG, DRAFTS, PLURAL, type MsgArgs } from './catalog.gen';
import type { Lang } from './index';

export { DRAFTS };
export type MsgId = keyof MsgArgs;
type Values = Record<string, string | number>;
/** Texts without values take no second argument, the others insist on it. */
export type Rest<K extends MsgId> = MsgArgs[K] extends null ? [] : [values: MsgArgs[K]];

/** Numbers with the decimal sign of the language */
const number = (lang: Lang, v: number) => new Intl.NumberFormat(lang, { useGrouping: false, maximumFractionDigits: 3 }).format(v);

function put(lang: Lang, id: MsgId, values: Values = {}): string {
  // Without a translation, or in a language only a newer version knows, the text is English.
  const at: Lang = Object.hasOwn(CATALOG, lang) && Object.hasOwn(CATALOG[lang], id) ? lang : 'en', text = Object.hasOwn(CATALOG[at], id) ? CATALOG[at][id] : undefined;
  if (text === undefined) return id;
  const one = typeof text === 'string' ? text : text[PLURAL[at](Number(values.n))] ?? text[text.length - 1];
  return one.replace(/\{(\w+)\}/g, (all, k: string) => { const v = Object.hasOwn(values, k) ? values[k] : undefined; return v === undefined ? all : typeof v === 'number' ? number(at, v) : v; });
}

/** The text with this ID, from the files in `locales/`. */
export const message = <K extends MsgId>(lang: Lang, id: K, ...[values]: Rest<K>): string => put(lang, id, values as Values | undefined);

/** A text in the data. `msg` says where it comes from, texts still in the code do without. */
export interface Text { de: string; en: string; msg?: { id: MsgId; values?: Values } }
/** A message for later, whoever shows it picks the language. German and English come along for places that only know those. */
export const later = <K extends MsgId>(id: K, ...[values]: Rest<K>): Text & Required<Pick<Text, 'msg'>> => ({ de: put('de', id, values as Values), en: put('en', id, values as Values), msg: { id, ...(values && { values: values as Values }) } });
export const shown = (lang: Lang, { msg }: Required<Pick<Text, 'msg'>>): string => put(lang, msg.id, msg.values);
