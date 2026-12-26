import type { Contour, DesignObject, Doc, JobSetup, TextParams } from './types';
import { boxOfContours, contoursToPath, IDENTITY, mul, transformContours, translate } from './geometry';
import { offsetContours } from './boolean';
import { DEFAULT_TEXT, emptyDoc, newId } from './commands';
import { DEFAULT_SHIRT, findShirt, type ShirtSize, withSize } from './shirt';
import { nearestFilm } from './films';
import { filmJob, filmLayer } from './tees';
import { MARK } from './region';
import type { Material } from './materials';

export interface Player { name: string; number: string; size: string }
export const MAX_PLAYERS = 60;
/** One person per line: name, number, shirt size, in any order after the name. Spreadsheets paste tabs; commas, semicolons or plain spaces work too. */
export function parsePlayers(s: string): Player[] {
  return s.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, MAX_PLAYERS).map((line): Player => {
    const p: Player = { name: '', number: '', size: '' }, rest: string[] = [], apart = /[\t;,]/.test(line), parts = line.split(apart ? /[\t;,]+/ : /\s+/).map((x) => x.trim()).filter(Boolean);
    parts.forEach((x, i) => {
      const digits = /^#?\d{1,3}$/.test(x);
      if (digits && !p.number && (Number(x.replace('#', '')) < 100 || !findShirt(x))) p.number = x.replace('#', '');
      // A single letter in front is more likely an initial than a size.
      else if ((i > 0 || digits) && !p.size && findShirt(x)) p.size = findShirt(x)!.id;
      else rest.push(x);
    });
    p.name = rest.join(' ').slice(0, 30);
    return p;
  }).filter((p) => p.name || p.number);
}
export interface TeamSpec { players: Player[]; font: string; color: string; /** Second film as a border around everything */ border?: string | null; /** Height of the numbers on a shirt of size M, in mm; children get smaller ones */ height: number; /** For players without a size of their own */ size?: string; shirt?: string }
type Layout = (t: TextParams) => Contour[];
interface Block { player: Player; z: ShirtSize; parts: { film: 0 | 1; name: string; contours: Contour[]; text?: TextParams; x: number; y: number }[]; w: number; h: number }
const REF = 520, GAP = 6;

/** Name above number, as large as the shirt takes it and never larger than the sheet */
export function playerBlock(q: TeamSpec, player: Player, layout: Layout, max = { w: Infinity, h: Infinity }): Block | null {
  const z = findShirt(player.size) ?? findShirt(q.size ?? '') ?? findShirt(DEFAULT_SHIRT)!, f = z.w / REF, H = q.height * f, edge = q.border ? Math.max(1.5, H * 0.02) : 0;
  const word = (text: string, w: number, h: number) => {
    if (!text) return null;
    // Measured on a capital, so that letters with a tail do not make a name smaller than the others.
    const t: TextParams = { ...DEFAULT_TEXT, text, font: q.font, size: 100, align: 'center', lineHeight: 1 }, b = boxOfContours(layout(t)), cap = boxOfContours(layout({ ...t, text: /^\d+$/.test(text) ? '8' : 'H' }))?.h;
    if (!b || !cap || !(b.w > 0)) return null;
    const text2 = { ...t, size: 100 * Math.min(w / b.w, h / cap) }, contours = layout(text2), c = boxOfContours(contours)!;
    return { text: text2, contours, c };
  };
  const build = (k: number): Block | null => {
    const parts: Block['parts'] = [];
    let y = 0, wide = 0;
    for (const [text, w, h] of [[player.name, 0.6 * z.w * k, H * 0.26 * k], [player.number, 0.62 * z.w * k, H * k]] as const) {
      const x = word(text, w, h);
      if (!x) continue;
      if (parts.length) y += Math.max(8, H * 0.09) * k;
      parts.push({ film: 0, name: text, contours: x.contours, text: x.text, x: -(x.c.x + x.c.w / 2), y: y - x.c.y });
      y += x.c.h; wide = Math.max(wide, x.c.w);
    }
    if (!parts.length) return null;
    if (edge) for (const p of [...parts]) parts.push({ film: 1, name: `${p.name} Rand`, contours: offsetContours(p.contours, edge * k, 'round', true), x: p.x, y: p.y });
    const e = edge * k;
    return { player, z, parts: parts.map((p) => ({ ...p, x: p.x + wide / 2 + e, y: p.y + e })), w: wide + 2 * e, h: y + 2 * e };
  };
  const b = build(1);
  if (!b) return null;
  const k = Math.min(1, max.w / b.w, max.h / b.h);
  return k < 1 ? build(k * 0.999) : b;
}
/** Outline for the preview, the top film first */
export function playerPicture(q: TeamSpec, player: Player, layout: Layout) {
  const b = playerBlock(q, player, layout);
  return b && { w: b.w, h: b.h, size: b.z.id, films: ([[0, q.color], [1, q.border ?? '']] as const).map(([n, color]) => ({ color, d: b.parts.filter((p) => p.film === n).map((p) => contoursToPath(transformContours(p.contours, translate(p.x, p.y)))).join('') })).filter((f) => f.d) };
}
/** Film from the roll, cut without a mat: its width and the longest piece to cut at once */
export interface Roll { w: number; l: number }
/** One project per sheet of film. A block is never torn apart. A piece of the roll is only as long as it has to be. */
export function teamDocs(q: TeamSpec, layout: Layout, job: JobSetup, on: JobSetup['mat'] | Roll, title: string, custom: Material[] = []): Doc[] {
  const roll = typeof on === 'object' ? on : null, mat = typeof on === 'object' ? 'none' : on;
  const films = q.border ? 2 : 1, fresh = emptyDoc(title), setup = { ...filmJob(job, fresh.job, films, mat, custom), ...(roll ? { media: { w: roll.w, h: roll.l } } : {}) }, edge = 5, cross = films > 1 ? MARK.size + MARK.gap : 0;
  const room = { w: setup.media.w - 2 * edge - 2 * cross, h: setup.media.h - 2 * edge - 2 * cross };
  const blocks = q.players.map((p) => playerBlock(q, p, layout, room)).filter((b) => b !== null);
  if (!blocks.length) throw new Error('Trag zuerst Namen oder Nummern ein / enter names or numbers first');
  const sheets: { b: Block; x: number; y: number }[][] = [];
  // Rows; a later one that fits beside something is put there, which saves film.
  let rows: { x: number; y: number; h: number }[] = [];
  for (const b of blocks) {
    let r = rows.find((r, i) => r.x + b.w <= room.w + 0.01 && (i < rows.length - 1 ? b.h <= r.h + 0.01 : r.y + b.h <= room.h + 0.01));
    if (!r) {
      const last = rows[rows.length - 1], y = last ? last.y + last.h + GAP : 0;
      if (!last || y + b.h > room.h + 0.01) { sheets.push([]); rows = []; }
      r = { x: 0, y: rows.length ? y : 0, h: 0 }; rows.push(r);
    }
    sheets[sheets.length - 1].push({ b, x: r.x, y: r.y });
    r.x += b.w + GAP; r.h = Math.max(r.h, b.h);
  }
  const layers = [filmLayer('film0', q.color, nearestFilm(q.color).de), ...(q.border ? [filmLayer('film1', q.border, `Rand ${nearestFilm(q.border).de}`)] : [])];
  // The crosses line up one design; several shirts are cut apart and pressed one by one.
  return sheets.map((l, i): Doc => {
    const one = l.length === 1 ? l[0].b.player : null, objects = l.flatMap(({ b, x: bx, y: by }) => {
      const groupId = newId('g');
      return b.parts.map((p): DesignObject => {
        const at = translate(edge + cross + bx + p.x, edge + cross + by + p.y), name = withSize(p.name, b.z.id), head = { id: newId('o'), name, layerId: layers[p.film].id, groupId };
        return p.text ? { ...head, type: 'text', text: p.text, contours: p.contours, matrix: mul(at, IDENTITY) } : { ...head, type: 'path', contours: p.contours, matrix: at };
      });
    });
    return { ...fresh, name: one ? `${title} ${[one.name, one.number].filter(Boolean).join(' ')}` : sheets.length > 1 ? `${title} ${i + 1}/${sheets.length}` : title, layers, objects, job: { ...setup, colorMarks: setup.colorMarks && !!one, ...(roll ? { media: { w: roll.w, h: Math.ceil(Math.max(...l.map((s) => s.y + s.b.h)) + 2 * edge + 2 * cross) } } : {}), shirt: { size: l[0].b.z.id, place: 'back', color: q.shirt ?? '#1d2a44' } } };
  });
}
