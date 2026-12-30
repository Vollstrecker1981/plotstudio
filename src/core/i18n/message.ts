import { CATALOG, DRAFTS, PLURAL, type MsgArgs } from './catalog.gen';
import { pick, type Lang } from './index';

export { DRAFTS };
export type MsgId = keyof MsgArgs;
/** A name from the data comes in both languages and is translated when it is shown. */
export type Value = string | number | Text;
type Values = Record<string, Value>;
/** Texts without values take no second argument, the others insist on it. */
export type Rest<K extends MsgId> = MsgArgs[K] extends null ? [] : [values: MsgArgs[K]];

/** Numbers with the decimal sign of the language */
const number = (lang: Lang, v: number) => new Intl.NumberFormat(lang, { useGrouping: false, maximumFractionDigits: 3 }).format(v);

function put(lang: Lang, id: MsgId, values: Values = {}): string {
  // Without a translation, or in a language only a newer version knows, the text is English.
  const at: Lang = Object.hasOwn(CATALOG, lang) && Object.hasOwn(CATALOG[lang], id) ? lang : 'en', text = Object.hasOwn(CATALOG[at], id) ? CATALOG[at][id] : undefined;
  if (text === undefined) return id;
  const one = typeof text === 'string' ? text : text[PLURAL[at](Number(values.n))] ?? text[text.length - 1];
  return one.replace(/\{(\w+)\}/g, (all, k: string) => { const v = Object.hasOwn(values, k) ? values[k] : undefined; return v === undefined ? all : typeof v === 'number' ? number(at, v) : typeof v === 'string' ? v : shown(at, v); });
}

/** The text with this ID, from the files in `locales/`. */
export const message = <K extends MsgId>(lang: Lang, id: K, ...[values]: Rest<K>): string => put(lang, id, values as Values | undefined);

/** A text in the data. `msg` says where it comes from, texts still in the code do without. */
export interface Text { de: string; en: string; msg?: { id: MsgId; values?: Values } }
/** A message for later, whoever shows it picks the language. German and English come along for places that only know those. */
export const later = <K extends MsgId>(id: K, ...[values]: Rest<K>): Text & Required<Pick<Text, 'msg'>> => ({ de: put('de', id, values as Values), en: put('en', id, values as Values), msg: { id, ...(values && { values: values as Values }) } });
/** A text from the data in one language */
export const shown = (lang: Lang, x: Text): string => (x.msg ? put(lang, x.msg.id, x.msg.values) : pick(lang, x));

/** An error a person gets to see. `message` has German and English, for assistants, logs and reports. The window shows `text` in its own language. */
export class Problem extends Error {
  constructor(readonly text: Text) { super(both(text)); }
}
export const both = (x: Text): string => (x.de === x.en ? x.en : `${x.de} / ${x.en}`);
export const problem = <K extends MsgId>(id: K, ...values: Rest<K>): Problem => new Problem(later(id, ...values));
/** What an error says. Those from the system have only their own words. */
export const textOf = (e: unknown): Text => { if (e instanceof Problem) return e.text; const s = String((e as Error | null)?.message ?? e); return { de: s, en: s }; };
