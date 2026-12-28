import type { Box, Contour, DesignObject, Doc, JobSetup, Layer, Matrix, ShirtPlace, TextParams } from './types';
import { boxOfContours, contoursToPath, IDENTITY, mul, polyToContour, scaleAbout, transformContours, translate, unionBox } from './geometry';
import { booleanRings, offsetContours, offsetRings, refit } from './boolean';
import { DEFAULT_TEXT, emptyDoc, newId } from './commands';
import { shapeContours } from './shapes';
import { matSize } from './machines';
import { findMaterial, type Material } from './materials';
import { motifFilms, motifOutline, type MotifData } from './motifs';
import { nearestFilm } from './films';
import { tr, type Lang } from './i18n';
import { MARK, placeOnMaterial, shrinkOntoMaterial } from './region';
import { DEFAULT_SHIRT, findShirt, SHIRTS, usualWidth } from './shirt';

export type TeeLayout = 'arch' | 'badge' | 'college' | 'sun' | 'stack' | 'heart' | 'sign' | 'birthday' | 'solo';
/** Parts that get a film each: the motif in one colour (or its own colours, m0 to m2), writing, second writing, area */
export type Role = 'motif' | 'm0' | 'm1' | 'm2' | 'text' | 'second' | 'shape';
type Say = { de: string; en: string };
export interface Tee { id: string; name: Say; layout: TeeLayout; texts: { de: string[]; en: string[] }; motif?: string; colourful?: boolean; font: string; colors: Partial<Record<Role, string>>; shirt: string; place?: ShirtPlace; kids?: boolean }
export interface TeeSpec { template: string; texts: string[]; motif?: string | null; colourful?: boolean; font?: string; colors?: Partial<Record<Role, string>>; size?: string; place?: ShirtPlace; shirt?: string; /** Width on the shirt in mm */ width?: number }

/** What can be written in a layout, and whether it has room for a motif */
export const TEE_FIELDS: Record<TeeLayout, { texts: Say[]; motif: boolean }> = {
  arch: { texts: [{ de: 'Oben im Bogen', en: 'Arched on top' }, { de: 'Unten', en: 'Below' }], motif: true },
  badge: { texts: [{ de: 'Oben im Kreis', en: 'Top of the circle' }, { de: 'Unten im Kreis', en: 'Bottom of the circle' }], motif: true },
  college: { texts: [{ de: 'Großes Wort', en: 'Big word' }, { de: 'Kleine Zeile', en: 'Small line' }], motif: true },
  sun: { texts: [{ de: 'Unter der Sonne', en: 'Below the sun' }], motif: true },
  stack: { texts: [{ de: 'Zeile 1', en: 'Line 1' }, { de: 'Zeile 2', en: 'Line 2' }, { de: 'Zeile 3', en: 'Line 3' }], motif: true },
  heart: { texts: [{ de: 'Zeile 1', en: 'Line 1' }, { de: 'Zeile 2', en: 'Line 2' }], motif: false },
  sign: { texts: [{ de: 'Name', en: 'Name' }, { de: 'Kleine Zeile', en: 'Small line' }], motif: true },
  birthday: { texts: [{ de: 'Zahl', en: 'Number' }, { de: 'Name', en: 'Name' }], motif: true },
  solo: { texts: [], motif: true },
};
const W = '#ffffff', K = '#111111', RED = '#d4202f', YELLOW = '#ffc629', ORANGE = '#f07a1c', BLUE = '#1f62c4', GREEN = '#1f7a45', PINK = '#e0287d', TEAL = '#1ba7a6';
const WHITE = '#f7f7f5', BLACK = '#1c1d1f', GREY = '#b9bdc0', DARK = '#1d2a44', BOTTLE = '#1f4a35', SAND = '#d9c6a5', ROSA = '#efb4c6', RSHIRT = '#b8202c';
export const TEES: Tee[] = [
  { id: 'camping', name: { de: 'Camping', en: 'Camping' }, layout: 'sun', texts: { de: ['Ab nach draußen'], en: ['Take me outside'] }, motif: 'camping', font: 'Bangers', colors: { shape: ORANGE, motif: W, text: W }, shirt: DARK },
  { id: 'mama', name: { de: 'Für Mama', en: 'For mum' }, layout: 'heart', texts: { de: ['Beste', 'Mama'], en: ['Best', 'Mum'] }, font: 'Pacifico', colors: { shape: RED, text: W }, shirt: GREY },
  { id: 'birthday', name: { de: 'Kindergeburtstag', en: 'Child’s birthday' }, layout: 'birthday', texts: { de: ['5', 'Emma'], en: ['5', 'Emma'] }, motif: 'sauropod', colourful: true, font: 'Fredoka', colors: { text: BLUE, second: PINK }, shirt: WHITE, kids: true },
  { id: 'team', name: { de: 'Verein', en: 'Club' }, layout: 'badge', texts: { de: ['SV Musterstadt', 'seit 1921'], en: ['Riverside FC', 'since 1921'] }, motif: 'soccer-ball', font: 'Bebas Neue', colors: { text: W, shape: W, motif: W }, shirt: BOTTLE },
  { id: 'college', name: { de: 'College', en: 'College' }, layout: 'college', texts: { de: ['HAMBURG', 'seit 1985'], en: ['BOSTON', 'since 1985'] }, font: 'Graduate', colors: { text: W, shape: RED, second: W }, shirt: DARK },
  { id: 'dad', name: { de: 'Für Papa', en: 'For dad' }, layout: 'arch', texts: { de: ['Grillmeister', 'Papa'], en: ['Grill master', 'Dad'] }, motif: 'cut-of-meat', font: 'Alfa Slab One', colors: { text: W, motif: ORANGE, second: ORANGE }, shirt: BLACK },
  { id: 'coffee', name: { de: 'Kaffee', en: 'Coffee' }, layout: 'stack', texts: { de: ['Erst', 'Kaffee', 'dann reden'], en: ['Coffee', 'first', 'talk later'] }, motif: 'hot-beverage', font: 'Alfa Slab One', colors: { text: K, second: '#7a4a2b', motif: '#7a4a2b' }, shirt: SAND },
  { id: 'bride', name: { de: 'Junggesellinnenabschied', en: 'Hen party' }, layout: 'arch', texts: { de: ['Team Braut', '2027'], en: ['Team bride', '2027'] }, motif: 'ring', font: 'Lobster', colors: { text: W, motif: W, second: W }, shirt: ROSA },
  { id: 'school', name: { de: 'Einschulung', en: 'First day of school' }, layout: 'arch', texts: { de: ['Schulkind', 'Ben'], en: ['First grade', 'Ben'] }, motif: 'rocket', colourful: true, font: 'Fredoka', colors: { text: YELLOW, second: W }, shirt: DARK, kids: true },
  { id: 'grad', name: { de: 'Abschluss', en: 'Graduation' }, layout: 'college', texts: { de: ['ABI', '2027'], en: ['CLASS', 'of 2027'] }, motif: 'graduation-cap', font: 'Alfa Slab One', colors: { text: YELLOW, shape: K, second: K, motif: K }, shirt: WHITE },
  { id: 'music', name: { de: 'Musik', en: 'Music' }, layout: 'sun', texts: { de: ['Lauter als erlaubt'], en: ['Louder than allowed'] }, motif: 'guitar', font: 'Bangers', colors: { shape: RED, motif: W, text: RED }, shirt: BLACK },
  { id: 'bike', name: { de: 'Radfahren', en: 'Cycling' }, layout: 'badge', texts: { de: ['Lieber mit dem Rad', 'Tour 2027'], en: ['Rather by bike', 'Tour 2027'] }, motif: 'bicycle', font: 'Bebas Neue', colors: { text: W, shape: YELLOW, motif: YELLOW }, shirt: BLACK },
  { id: 'cat', name: { de: 'Katzenfreunde', en: 'Cat lovers' }, layout: 'arch', texts: { de: ['Katzenmensch', 'miau'], en: ['Cat person', 'meow'] }, motif: 'cat-face', font: 'Fredoka', colors: { text: K, motif: K, second: K }, shirt: WHITE },
  { id: 'fishing', name: { de: 'Angeln', en: 'Fishing' }, layout: 'stack', texts: { de: ['Bin', 'angeln', 'bis später'], en: ['Gone', 'fishing', 'back later'] }, motif: 'fishing-pole', font: 'Bebas Neue', colors: { text: W, second: TEAL, motif: W }, shirt: DARK },
  { id: 'xmas', name: { de: 'Weihnachten', en: 'Christmas' }, layout: 'arch', texts: { de: ['Weihnachtself', 'im Dienst'], en: ['Christmas elf', 'on duty'] }, motif: 'christmas-tree', font: 'Lobster', colors: { text: W, motif: W, second: YELLOW }, shirt: RSHIRT },
  { id: 'company', name: { de: 'Firma', en: 'Company' }, layout: 'sign', texts: { de: ['Muster', 'Garten und Bau'], en: ['Sample', 'Garden and build'] }, motif: 'deciduous-tree', font: 'Bebas Neue', colors: { text: K, second: GREEN, motif: GREEN }, shirt: GREY, place: 'left' },
  { id: 'crew', name: { de: 'Crew', en: 'Crew' }, layout: 'stack', texts: { de: ['CREW', 'Sommerfest', ''], en: ['CREW', 'Summer party', ''] }, font: 'Bebas Neue', colors: { text: YELLOW, second: YELLOW, motif: YELLOW }, shirt: BLACK, place: 'back' },
  { id: 'motif', name: { de: 'Nur ein Motiv', en: 'Just a motif' }, layout: 'solo', texts: { de: [], en: [] }, motif: 'unicorn', colourful: true, font: 'Fredoka', colors: { motif: W }, shirt: ROSA },
];
export const findTee = (id: string) => TEES.find((x) => x.id === id);
/** Fonts that work on fabric: strong enough to weed, all of them bundled */
export const TEE_FONTS = ['Alfa Slab One', 'Bebas Neue', 'Graduate', 'Bangers', 'Fredoka', 'Permanent Marker', 'Lobster', 'Pacifico'];
export const teeSpec = (x: Tee, lang: Lang): Required<Omit<TeeSpec, 'width'>> & { width?: number } => ({ template: x.id, texts: x.texts.de.map((d, i) => tr(lang, d, x.texts.en[i])), motif: x.motif ?? null, colourful: !!x.colourful, font: x.font, colors: x.colors, size: x.kids ? '110/116' : DEFAULT_SHIRT, place: x.place ?? 'chest', shirt: x.shirt });

type Layout = (t: TextParams) => Contour[];
interface Part { role: Role; name: string; contours: Contour[]; /** Kept as text; the position is all there is besides */ text?: TextParams; x: number; y: number }
const boxAt = (p: Part): Box => { const b = boxOfContours(p.contours)!; return { ...b, x: b.x + p.x, y: b.y + p.y }; };
const abs = (p: Part) => transformContours(p.contours, translate(p.x, p.y));
const near = (a: Contour[], b: Contour[], gap: number) => { const p = boxOfContours(a), q = boxOfContours(b); return !!p && !!q && p.x - gap < q.x + q.w && q.x < p.x + p.w + gap && p.y - gap < q.y + q.h && q.y < p.y + p.h + gap; };
const hits = (a: Contour[], b: Contour[], gap: number) => near(a, b, gap) && booleanRings('intersect', offsetRings(a, gap).map((p) => polyToContour(p, true)), [b]).length > 0;
const base = (text: string, font: string, more: Partial<TextParams> = {}): TextParams => ({ ...DEFAULT_TEXT, text, font, size: 40, align: 'center', lineHeight: 1, ...more });

/** Draws the design in a space about 200 wide, 0 in the middle. */
function draw(spec: TeeSpec, tee: Tee, layout: Layout, motifs: (id: string) => MotifData | undefined): Part[] {
  const out: Part[] = [], font = spec.font ?? tee.font, tx = (i: number) => (spec.texts[i] ?? '').trim().slice(0, 60);
  const make = (role: Role, t: TextParams, x = 0, y = 0): Part | null => { const contours = layout(t); return boxOfContours(contours) ? { role, name: t.text, text: t, contours, x, y } : null; };
  /** Text as large as width and height allow, its box centred at x with the upper edge at y */
  const fit = (role: Role, text: string, x: number, y: number, w: number, h: number, more: Partial<TextParams> = {}): Part | null => {
    if (!text) return null;
    const t = base(text, font, more), b = boxOfContours(layout(t)); if (!b || !(b.w > 0) || !(b.h > 0)) return null;
    const flat = more.bend ? boxOfContours(layout({ ...t, bend: 0 }))! : b, k = Math.min(w / b.w, h / flat.h), p = make(role, { ...t, size: t.size * k });
    if (!p) return null;
    const c = boxOfContours(p.contours)!;
    return { ...p, x: x - c.x - c.w / 2, y: y - c.y };
  };
  const push = (...p: (Part | null)[]) => { for (const x of p) if (x) out.push(x); };
  const shape = (role: Role, name: string, contours: Contour[]): Part => ({ role, name, contours, x: 0, y: 0 });
  /** The motif as large as the room allows, its box centred at x with the upper edge at y */
  const m = spec.motif === null ? undefined : motifs(spec.motif ?? tee.motif ?? '');
  const motif = (x: number, y: number, w: number, h: number): Part[] => {
    if (!m) return [];
    const films = spec.colourful && m.s?.length ? motifFilms(m).map((f, i) => ({ role: `m${i}` as Role, contours: f.contours })) : [{ role: 'motif' as Role, contours: motifOutline(m) }];
    const b = unionBox(films.map((f) => boxOfContours(f.contours)))!, k = Math.min(w / b.w, h / b.h), mat: Matrix = [k, 0, 0, k, x - (b.x + b.w / 2) * k, y - b.y * k];
    return films.map((f) => ({ role: f.role, name: m.de, contours: transformContours(f.contours, mat), x: 0, y: 0 }));
  };
  const bottom = () => Math.max(...out.map((p) => { const b = boxAt(p); return b.y + b.h; }), 0);
  /** Moves new parts down until they are clear of everything above */
  const below = (parts: Part[], gap: number) => { const all = out.flatMap(abs); for (let i = 0; i < 80 && parts.some((p) => hits(abs(p), all, gap)); i++) for (const p of parts) p.y += 3; push(...parts); };

  switch (tee.layout) {
    case 'arch': {
      const top = fit('text', tx(0), 0, 0, 200, 46, { bend: tx(0).length > 5 ? 105 : 60 });
      push(top);
      const b = top && boxAt(top), cap = top ? boxOfContours(layout({ ...top.text!, bend: 0 }))!.h : 0;
      const pic = motif(0, top ? cap + 5 : 0, Math.min(104, b ? Math.max(70, b.w * 0.56) : 104), 100);
      if (pic.length) below(pic, 4);
      const low = fit('second', tx(1), 0, pic.length || !top ? bottom() + 8 : cap + 10, 150, 36);
      if (low) below([low], 5);
      break;
    }
    case 'badge': {
      const ring = (r: number, w: number) => [r, r - w].flatMap((v) => shapeContours({ kind: 'ellipse', w: 2 * v, h: 2 * v }));
      push(shape('shape', 'Ringe', [...ring(100, 4), ...ring(64, 2)]));
      const capOf = (t: TextParams) => { const b = boxOfContours(layout({ ...t, text: 'H', path: undefined }))!; return b.h; };
      const around = (text: string, low: boolean): Part | null => {
        if (!text) return null;
        let t = base(text, font, { letterSpacing: 1.2 }); const cap = capOf(t), k = 17 / cap; t = { ...t, size: t.size * k };
        const len = () => boxOfContours(layout(t))?.w ?? 0, room = (tx(0) && tx(1) ? 2.5 : 5.2) * 72;
        if (len() > room) { const f = room / len(); t = { ...t, size: t.size * f, letterSpacing: t.letterSpacing * f }; }
        const c = capOf(t), mid = 80;
        return make('text', { ...t, path: { kind: 'circle', d: 2 * (low ? mid + c / 2 : mid - c / 2), ...(low ? { bottom: true } : {}) } });
      };
      push(around(tx(0), false), around(tx(1), true));
      if (tx(0) && tx(1)) push(shape('shape', 'Sterne', [-1, 1].flatMap((s) => transformContours(shapeContours({ kind: 'star', points: 5, r: 7, inner: 0.45 }), translate(s * 80, 0)))));
      push(...motif(0, -39, 84, 78));
      break;
    }
    case 'college': {
      const pic = motif(0, 0, 70, 56); push(...pic);
      const word = fit('text', tx(0), 0, pic.length ? bottom() + 9 : 0, 188, 86, { letterSpacing: 2.5, weld: true });
      if (word) push(word, shape('shape', 'Rand', offsetContours(abs(word), 5, 'round', true)));
      const line = fit('second', tx(1), 0, bottom() + 9, 110, 21, { letterSpacing: 1 });
      if (line) {
        push(line);
        const b = boxAt(line), from = b.w / 2 + 8, y = b.y + b.h / 2;
        if (100 - from > 14) push(shape('second', 'Linien', [-1, 1].flatMap((s) => transformContours(shapeContours({ kind: 'rect', w: 100 - from, h: 3.5, radius: 0 }), translate((s * (100 + from)) / 2, y)))));
      }
      break;
    }
    case 'sun': {
      const r = 88, disc = transformContours(shapeContours({ kind: 'ellipse', w: 2 * r, h: 2 * r }), translate(0, r)), bars: Contour[] = [];
      for (let i = 0, y = r * 0.98; i < 6; i++) { const h = 3 + i * 1.6; bars.push(...transformContours(shapeContours({ kind: 'rect', w: 2 * r + 4, h, radius: 0 }), translate(0, y + h / 2))); y += h + 12.5 - i * 1.4; }
      push(...motif(0, 58, 118, 100));
      push(shape('shape', 'Sonne', refit(booleanRings('subtract', disc, [bars]))));
      push(fit('text', tx(0), 0, 2 * r + 9, 200, 44));
      break;
    }
    case 'stack': {
      const pic = motif(0, 0, 84, 74); push(...pic);
      [0, 1, 2].forEach((i) => { if (tx(i)) push(fit(i === 1 ? 'second' : 'text', tx(i), 0, out.length ? bottom() + 8 : 0, 200, i === 1 ? 84 : 60)); });
      break;
    }
    case 'heart': {
      const h = shapeContours({ kind: 'heart', w: 200, h: 180 }), hb = boxOfContours(h)!, two = !!tx(0) && !!tx(1), first = fit('text', tx(0), 0, two ? 32 : 40, two ? 128 : 160, two ? 48 : 70);
      push(first);
      if (two) { const p = fit('text', tx(1), 0, 84, 122, 50); if (p) below([p], 4); } else push(fit('text', tx(1), 0, 44, 150, 66));
      push(shape('shape', 'Herz', transformContours(h, translate(-hb.x - hb.w / 2, -hb.y))));
      break;
    }
    case 'sign': {
      const name = fit('text', tx(0), 0, 0, 200, 52), low = fit('second', tx(1), 0, 0, name ? Math.max(140, boxAt(name).w) : 160, 24);
      if (name) push(name);
      if (low) { low.y += name ? boxAt(name).h + 7 : 0; push(low); }
      const b = out.length ? unionBox(out.map(boxAt))! : { x: 0, y: 0, w: 0, h: 70 }, pic = motif(0, 0, 110, Math.max(60, b.h * 1.05)), p = pic.length ? unionBox(pic.map(boxAt))! : null;
      if (p) { for (const x of out) { const own = boxAt(x); x.x += -own.x; } for (const x of pic) { x.x -= p.x + p.w + (out.length ? 10 : 0); x.y += b.y + b.h / 2 - (p.y + p.h / 2); } push(...pic); }
      break;
    }
    case 'birthday': {
      const num = fit('text', tx(0), 0, 0, 130, 110), pic = motif(0, 0, 105, 105);
      if (num && pic.length) { const b = boxAt(num), p = unionBox(pic.map(boxAt))!, all = b.w + p.w + 8; num.x += -all / 2 + p.w + 8 - b.x; for (const x of pic) { x.x += -all / 2 - p.x; x.y += (b.h - p.h) / 2 + b.y - p.y; } const up = Math.min(0, ...pic.map((x) => boxAt(x).y)); for (const x of [num, ...pic]) x.y -= up; }
      push(num, ...pic, );
      push(fit('second', tx(1), 0, out.length ? bottom() + 9 : 0, 200, 56));
      break;
    }
    case 'solo': push(...motif(0, 0, 200, 200));
  }
  return out;
}

export interface TeeFilm { color: string; name: string; roles: Role[]; d: string }
interface Built { objects: Omit<DesignObject, 'id' | 'layerId'>[][]; films: { color: string; roles: Role[] }[]; w: number; h: number; /** Colours the roles really have */ colors: Partial<Record<Role, string>> }
/** Smallest strip of fabric that has to stay between two areas of the same colour, in mm on the shirt */
const GAP = 1.3;

/** The finished design, `width` mm wide with its upper left corner at 0 / 0. Parts of the same colour share a film. */
export function buildTee(spec: TeeSpec, layout: Layout, motifs: (id: string) => MotifData | undefined): Built {
  const tee = findTee(spec.template);
  if (!tee) throw new Error(`Vorlage „${spec.template}“ gibt es nicht / no such template`);
  const parts = draw(spec, tee, layout, motifs), box = unionBox(parts.map(boxAt));
  if (!box || !(box.w > 0)) throw new Error('Das Shirt ist noch leer. Schreib etwas oder wähle ein Motiv. / the shirt is still empty, enter a text or pick a motif');
  const z = findShirt(spec.size ?? '') ?? SHIRTS.find((x) => x.id === DEFAULT_SHIRT)!, m = motifs(spec.motif ?? tee.motif ?? ''), width = spec.width ?? Math.min(usualWidth(z, spec.place ?? tee.place ?? 'chest'), (usualWidth(z, spec.place ?? tee.place ?? 'chest') * 1.1 * box.w) / box.h), k = Math.max(5, width) / box.w;
  const own = spec.colourful && m?.s ? motifFilms(m).map((f) => f.color) : [], set = { ...tee.colors, ...spec.colors };
  const colorOf = (r: Role) => (set[r] ?? (r[0] === 'm' && r !== 'motif' ? own[Number(r[1])] : r === 'second' ? set.text : undefined) ?? tee.colors.text ?? K).toLowerCase();
  // From top to bottom: motif, writing, areas
  const order: Role[] = ['m0', 'm1', 'm2', 'motif', 'text', 'second', 'shape'], sorted = [...parts].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)), fit = mul(scaleAbout(k, k, 0, 0), translate(-box.x, -box.y));
  const films: Built['films'] = [], objects: Built['objects'] = [], laid: { color: string; cs: Contour[]; film: number }[] = [], under: Set<number>[] = [];
  const reaches = (from: number, to: number, seen = new Set<number>()): boolean => from === to || [...under[from]].some((n) => !seen.has(n) && (seen.add(n), reaches(n, to, seen)));
  for (const p of sorted) {
    const color = colorOf(p.role), at = transformContours(p.contours, mul(fit, translate(p.x, p.y)));
    // One film cannot lie on itself: the lower part leaves a gap around the upper one, so that both stay readable.
    const over = laid.filter((x) => x.color === color && hits(x.cs, at, 0.01)).map((x) => offsetRings(x.cs, GAP).map((r) => polyToContour(r, true)));
    // A film that would have to lie above and below another one is cut as two.
    const upon = [...new Set(laid.filter((x) => x.color !== color && hits(x.cs, at, 0.01)).map((x) => x.film))];
    let i = films.findIndex((f, n) => f.color === color && !upon.some((u) => reaches(n, u)));
    if (i < 0) { i = films.length; films.push({ color, roles: [] }); objects.push([]); under.push(new Set()); }
    for (const u of upon) under[u].add(i);
    if (!films[i].roles.includes(p.role)) films[i].roles.push(p.role);
    const name = p.name.slice(0, 60);
    let cs = at;
    if (over.length) { cs = refit(booleanRings('subtract', at, over), 0.4); if (cs.length) objects[i].push({ type: 'path', name, matrix: IDENTITY, contours: cs } as never); }
    else if (p.text) {
      const s = p.text, text: TextParams = { ...s, size: s.size * k, letterSpacing: s.letterSpacing * k, ...(s.path?.kind === 'circle' ? { path: { ...s.path, d: s.path.d * k } } : {}) };
      objects[i].push({ type: 'text', name, text, matrix: translate((p.x - box.x) * k, (p.y - box.y) * k), contours: layout(text) } as never);
    } else objects[i].push({ type: 'path', name, matrix: IDENTITY, contours: at } as never);
    laid.push({ color, cs, film: i });
  }
  // The film that nothing else lies on comes first.
  const turn: number[] = [];
  while (turn.length < films.length) turn.push(films.findIndex((_, n) => !turn.includes(n) && !films.some((_, u) => u !== n && !turn.includes(u) && under[u].has(n))));
  return { objects: turn.map((n) => objects[n]), films: turn.map((n) => films[n]), w: box.w * k, h: box.h * k, colors: Object.fromEntries(sorted.map((p) => [p.role, colorOf(p.role)])) };
}
export interface TeePicture { films: TeeFilm[]; w: number; h: number; colors: Partial<Record<Role, string>> }
/** The same as paths, for the preview */
export function teePicture(spec: TeeSpec, layout: Layout, motifs: (id: string) => MotifData | undefined): TeePicture {
  const b = buildTee(spec, layout, motifs);
  return { w: b.w, h: b.h, colors: b.colors, films: b.films.map((f, i) => ({ ...f, name: nearestFilm(f.color).de, d: contoursToPath(b.objects[i].flatMap((o) => transformContours(o.contours, o.matrix))) })) };
}
/** Largest width that this cutter can make in one piece. Film is often 30 cm wide, a little less than the mat. */
export function roomFor(job: JobSetup, ratio: number, films: number): number {
  const mat = job.mat === 'none' ? job.media : matSize(job.mat), edge = 12, cross = films > 1 ? 2 * (MARK.size + MARK.gap) : 0, [a, b] = [mat.w - edge, mat.h - edge];
  // The crosses stand above and below a wide design and beside a tall one.
  const best = (w: number, h: number) => (ratio <= 1 ? Math.min(w, (h - cross) / ratio) : Math.min(w - cross, h / ratio));
  return Math.floor(Math.max(best(a, b), best(b, a)));
}
/** Settings for a job on film; what is already set up for the press stays. */
export function filmJob(job: JobSetup, fresh: JobSetup, films: number, mat: JobSetup['mat'], custom: Material[] = []): JobSetup {
  const keep = findMaterial(job.materialId, custom), ok = keep.mirrored && keep.id !== 'sublimation';
  return { ...fresh, mat, media: matSize(mat), materialId: ok ? keep.id : 'htv-smooth', overrides: ok ? job.overrides : undefined, mirror: true, separate: films > 1, colorMarks: films > 1 };
}
export const filmLayer = (id: string, color: string, name: string): Layer => ({ id, name, color, action: 'cut', visible: true, locked: false });
/** Moves the design onto the material and makes it smaller if it has to be. */
export function settle(doc: Doc): Doc {
  const p = placeOnMaterial(doc), cmds = p?.commands ?? (p ? shrinkOntoMaterial(doc, p.need) : null);
  return cmds ? cmds.reduce((d, c) => (c.type === 'transform' ? { ...d, objects: d.objects.map((o) => ({ ...o, matrix: mul(c.matrix, o.matrix) })) } : d), doc) : doc;
}
export function teeDoc(spec: TeeSpec, layout: Layout, motifs: (id: string) => MotifData | undefined, job: JobSetup, mat: JobSetup['mat'], title: string, custom: Material[] = []): Doc {
  const tee = findTee(spec.template), b = buildTee(spec, layout, motifs), fresh = emptyDoc(title), g = newId('g');
  const layers = b.films.map((f) => filmLayer(newId('l'), f.color, nearestFilm(f.color).de));
  // Two films may be close to the same colour in the list.
  layers.forEach((l, i) => { const n = layers.slice(0, i).filter((x) => x.name.replace(/ \d+$/, '') === l.name).length; if (n) l.name += ` ${n + 1}`; });
  return settle({ ...fresh, layers, objects: b.objects.flatMap((l, i) => l.map((o) => ({ ...o, id: newId('o'), layerId: layers[i].id, groupId: g }) as DesignObject)), job: { ...filmJob(job, fresh.job, layers.length, mat, custom), shirt: { size: findShirt(spec.size ?? '')?.id ?? DEFAULT_SHIRT, place: spec.place ?? tee?.place ?? 'chest', color: spec.shirt ?? tee?.shirt ?? WHITE } } });
}
