import type { DesignObject, Letter, Matrix, Pt, TextParams } from './types';
import { applyPt, IDENTITY, invert, mul, rotateAbout, translate } from './geometry';

/**
 * Single letters of a text, by their place in it (line breaks count as well). A letter in another colour is cut from another film,
 * so it lies on another layer. The text is then several objects with the same `link`: each of them knows the whole text and shows
 * `only` its own letters. Whatever changes the text changes all of them.
 */
export type TextObject = DesignObject & { type: 'text' };
export const isText = (o: DesignObject): o is TextObject => o.type === 'text';
export const charsOf = (text: string) => [...text.normalize('NFC')];
/** Signs that join or run from right to left cannot be taken letter by letter. */
export const canPick = (text: string) => !/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u0900-\u0dff]/.test(text) && charsOf(text).some((c) => c.trim());
/** All objects that make up one text */
export const partsOf = (objects: DesignObject[], o: DesignObject): TextObject[] => (!isText(o) ? [] : o.text.link ? objects.filter((x): x is TextObject => isText(x) && x.text.link === o.text.link) : [o]);
/** The text if all of the objects belong to it */
export const wholeText = (objs: DesignObject[]): TextObject | null => { const [a] = objs; return a && isText(a) && (objs.length === 1 || (!!a.text.link && objs.every((o) => isText(o) && o.text.link === a.text.link))) ? a : null; };

const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
/** null if nothing about the letter is special */
export function cleanLetter(l: Letter | null | undefined): Letter | null {
  if (!l || typeof l !== 'object') return null;
  const r = (v: number) => Math.round(v * 1e5) / 1e5, dx = r(num(l.dx, -50, 50, 0)), dy = r(num(l.dy, -50, 50, 0)), scale = r(num(l.scale, 0.1, 10, 1)), angle = r(num(l.angle, -360, 360, 0) % 360);
  const out: Letter = { ...(dx ? { dx } : {}), ...(dy ? { dy } : {}), ...(scale !== 1 ? { scale } : {}), ...(angle ? { angle } : {}) };
  return Object.keys(out).length ? out : null;
}
/** Text parameters as they may be stored */
export function cleanText(t: TextParams): TextParams {
  const { letters, only, link, ...rest } = t;
  if (!letters && !only && !link) return t;
  const text = rest.text.normalize('NFC'), n = charsOf(text).length, kept: Record<number, Letter> = {};
  for (const [k, l] of Object.entries(letters && typeof letters === 'object' ? letters : {})) { const i = Number(k), c = cleanLetter(l); if (Number.isInteger(i) && i >= 0 && i < n && c) kept[i] = c; }
  const own = Array.isArray(only) ? [...new Set(only.filter((i) => Number.isInteger(i) && i >= 0 && i < n))].sort((a, b) => a - b) : null;
  return { ...rest, text, ...(Object.keys(kept).length ? { letters: kept } : {}), ...(own && typeof link === 'string' ? { only: own, link } : {}) };
}

/** Where each letter of a text comes from after it was changed, null for new ones. What stands before and after the change keeps its place. */
export function follow(was: string, now: string): (number | null)[] {
  const a = charsOf(was), b = charsOf(now), short = Math.min(a.length, b.length);
  let p = 0, s = 0;
  while (p < short && a[p] === b[p]) p++;
  while (s < short - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  // One letter put in place of another takes its look.
  const swap = a.length === b.length && !(p === 0 && s === 0 && a.length > 1);
  return b.map((_, i) => (i < p || swap ? i : i >= b.length - s ? i - b.length + a.length : null));
}
/** Changes the parts of a text together. New letters go to the part of the letter before them. Parts without a letter are dropped. */
export function patchParts(parts: TextObject[], patch: Partial<TextParams>, from?: (number | null)[]): { id: string; text: TextParams }[] {
  const [first] = parts, was = first.text.text, now = (patch.text ?? was).normalize('NFC'), letters: Record<number, Letter> = {}, old = patch.letters ?? first.text.letters ?? {};
  from ??= follow(was, now);
  from.forEach((i, k) => { if (i !== null && old[i]) letters[k] = old[i]; });
  const plain = (p: TextObject): TextParams => { const { letters: _l, ...t } = { ...p.text, ...patch, text: now }; return Object.keys(letters).length ? { ...t, letters } : t; };
  if (!first.text.link) return [{ id: first.id, text: cleanText(plain(first)) }];
  const owner = charsOf(was).map((_, i) => parts.findIndex((p) => p.text.only?.includes(i)));
  let last = Math.max(0, owner.find((x) => x >= 0) ?? 0);
  const own = from.map((i) => (i === null ? last : ((last = owner[i] < 0 ? last : owner[i]), owner[i]))), signs = charsOf(now);
  const kept = parts.map((p, k) => ({ id: p.id, text: cleanText({ ...plain(p), only: own.flatMap((o, i) => (o === k ? [i] : [])) }) })).filter((p) => p.text.only!.some((i) => signs[i].trim()));
  if (kept.length !== 1 || own.some((o) => o < 0)) return kept;
  const { only: _o, link: _k, ...whole } = kept[0].text;
  return [{ id: kept[0].id, text: whole }];
}

/** Place of a letter within the text. `foot` is the middle of its width on the line, `mid` the middle of what is seen of it. */
export function letterMatrix(l: Letter | undefined, place: Matrix, foot: number, mid: [number, number] | null, size: number): Matrix {
  if (!l) return mul(place, translate(-foot, 0));
  const k = l.scale ?? 1, turn = l.angle && mid ? rotateAbout(l.angle, mid[0], mid[1]) : IDENTITY;
  return mul(translate((l.dx ?? 0) * size, (l.dy ?? 0) * size), mul(place, mul([k, 0, 0, k, -foot * k, 0], turn)));
}

/** Parts of a text that lie on the same layer again become one. The last one left is a plain text. */
export function unite(objects: DesignObject[], layout: (t: TextParams) => DesignObject['contours']): DesignObject[] {
  const links = new Map<string, TextObject[]>();
  for (const o of objects) if (isText(o) && o.text.link) { const l = links.get(o.text.link); if (l) l.push(o); else links.set(o.text.link, [o]); }
  if (!links.size) return objects;
  const now = new Map<string, DesignObject | null>();
  for (const l of links.values()) {
    const left: TextObject[] = [], bigger = new Set<TextObject>();
    for (const o of l) {
      const i = left.findIndex((x) => x.layerId === o.layerId && x.matrix.every((v, k) => Math.abs(v - o.matrix[k]) < 1e-6));
      if (i < 0) { left.push(o); continue; }
      left[i] = { ...left[i], text: cleanText({ ...left[i].text, only: [...left[i].text.only ?? [], ...o.text.only ?? []] }) };
      bigger.add(left[i]); now.set(o.id, null);
    }
    const [one] = left, signs = charsOf(one.text.text);
    if (left.length === 1 && signs.every((c, i) => !c.trim() || one.text.only?.includes(i))) {
      const { only: _o, link: _k, ...text } = one.text, { groupId, ...rest } = one, alone = groupId && !objects.some((o) => o.groupId === groupId && now.get(o.id) !== null && o.id !== one.id);
      now.set(one.id, { ...rest, ...(groupId && !alone ? { groupId } : {}), text, contours: layout(text) });
    } else for (const o of left) if (bigger.has(o)) now.set(o.id, { ...o, contours: layout(o.text) });
  }
  return now.size ? objects.flatMap((o) => { const n = now.get(o.id); return n === null ? [] : [n ?? o]; }) : objects;
}
/** A way on the sheet as `dx` and `dy` of a letter */
export const letterShift = (o: TextObject, [x, y]: Pt): Pt => { const [a, b, c, d] = o.matrix, [u, v] = applyPt(invert([a, b, c, d, 0, 0]), x, y); return [u / o.text.size, v / o.text.size]; };
