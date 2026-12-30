import { useSyncExternalStore } from 'react';
import { VERSION } from '../version';
import { LANGS, type Lang } from '../core/i18n';
import { app } from './api';

const API = 'https://api.github.com/repos/Vollstrecker1981/plotstudio/releases?per_page=15', KEY = 'plotstudio-update', EVERY = 20 * 36e5;
/** What is new in a version. The page on GitHub has it in English first, then in the other languages in the order of `LANGS`, divided by lines of dashes. Later ones may be missing. */
export interface News { version: string; text: { en: string } & Partial<Record<Lang, string>> }
interface Known { at: number; version: string | null; hidden?: string; notes?: News[] }
export const releasePage = (v: string) => `https://github.com/Vollstrecker1981/plotstudio/releases/tag/v${v}`;

const parts = (v: string) => v.split('.').map(Number);
export const isNewer = (a: string, b: string) => { const x = parts(a), y = parts(b), i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i]; };
/** Version of a release that can already be downloaded. The files follow a few minutes after the page. */
export function readyVersion(r: { tag_name?: unknown; assets?: { name?: unknown }[] } | null): string | null {
  const v = /^v(\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(String(r?.tag_name))?.[1];
  return v && Array.isArray(r?.assets) && r.assets.some((a) => String(a?.name).endsWith('.AppImage')) ? v : null;
}
interface Release { tag_name?: unknown; assets?: { name?: unknown }[]; body?: unknown; draft?: unknown; prerelease?: unknown }
/** All versions that are newer than `than` and ready, the latest first */
export function newsSince(list: unknown, than: string): News[] {
  return (Array.isArray(list) ? list as (Release | null)[] : []).flatMap((r) => {
    const version = r?.draft || r?.prerelease ? null : readyVersion(r);
    if (!version || !isNewer(version, than)) return [];
    const [en, ...more] = (typeof r?.body === 'string' ? r.body.slice(0, 3000 * LANGS.length) : '').replace(/\r/g, '').split(/\n\s*-{3,}\s*(?:\n|$)/).map((s) => s.trim());
    return [{ version, text: { en, ...Object.fromEntries(LANGS.filter((l) => l !== 'en').flatMap((l, i) => (more[i] ? [[l, more[i]]] : []))) } }];
  }).sort((a, b) => (isNewer(a.version, b.version) ? -1 : 1));
}

let known: Known = { at: 0, version: null };
try { known = { ...known, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { /* first start or no storage */ }
const listeners = new Set<() => void>();
const keep = (k: Partial<Known>) => { known = { ...known, ...k }; try { localStorage.setItem(KEY, JSON.stringify(known)); } catch { /* only for this window */ } listeners.forEach((l) => l()); };

/** Asks GitHub at most once a day. Without a connection nothing happens and the next start tries again. */
export async function checkForUpdate() {
  if (!app.get().config?.updates || (Math.abs(Date.now() - known.at) < EVERY && (known.notes || !known.version))) return;
  try {
    const r = await fetch(API, { signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (r.ok) { const notes = newsSince(await r.json(), VERSION); keep({ at: Date.now(), version: notes[0]?.version ?? null, notes }); }
  } catch { /* offline */ }
}
export const hideUpdate = () => keep({ hidden: known.version ?? undefined });
/** The newer version, if there is one. `hidden`: the person has closed the hint for it */
export function useUpdate() {
  const k = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => known), on = app.use().config?.updates;
  return on && typeof k.version === 'string' && isNewer(k.version, VERSION) ? { version: k.version, hidden: k.hidden === k.version, notes: (Array.isArray(k.notes) ? k.notes : []).filter((n) => n.text.en && isNewer(n.version, VERSION)) } : null;
}
