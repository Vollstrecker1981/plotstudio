import { lineColor } from '../core/films';
import { pick, type Lang } from '../core/i18n';
import { existsSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { circle, stoneColors } from '../core/stones';
import { problem } from '../core/i18n/message';
import type { Template } from '../core/labels';
import type { DesignObject, Doc, Matrix, Pt } from '../core/types';
import { contoursToPath, IDENTITY, matrixScale, unionBox } from '../core/geometry';
import { fillPaths } from '../core/hatch';
import { objectContours, onlyLines } from '../core/shapes';
import { objectBox } from '../core/commands';
import { buildPlan, REG, type Printer } from '../core/plan';
import { DUPLEX } from '../core/cards';
import { matSize } from '../core/machines';
import { markPaths, regionInDesign, shapeInDesign } from '../core/region';
import { findMaterial, type Material } from '../core/materials';

/** Font for ids and rulers in the preview. A Mac has so many fonts that loading all of them takes seconds, so one has to do. */
const ARIAL = '/System/Library/Fonts/Supplemental/Arial.ttf', LABELS = existsSync(ARIAL) ? { loadSystemFonts: false, fontFiles: [ARIAL], defaultFontFamily: 'Arial', sansSerifFamily: 'Arial' } : { loadSystemFonts: true };

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function regmarkSvg(w: number, h: number, i: number): string {
  const a = REG.arm, l = (x: number, y: number, dx: number, dy: number) => `<path d="M${x + dx * a} ${y}H${x}V${y + dy * a}" fill="none" stroke="#000" stroke-width="${REG.line}"/>`;
  return `<rect x="${i}" y="${i}" width="${REG.square}" height="${REG.square}"/>${l(w - i, i, -1, 1)}${l(i, h - i, 1, -1)}`;
}

const painted = new Map<string, string>();
/** The coloured version of a motif with 600 dpi. PNG, because project files take no other pictures. */
export function paintMotif(t: Template, size: number): string {
  const width = Math.round(Math.min(3000, ((size / 25.4) * 600 * t.w) / Math.max(t.w, t.h))), key = `${t.id} ${width}`;
  let url = painted.get(key);
  if (!url) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t.w} ${t.h}">${t.art}</svg>`;
    url = `data:image/png;base64,${Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: false } }).render().asPng()).toString('base64')}`;
    if (painted.size > 150) painted.clear();
    painted.set(key, url);
  }
  return url;
}

/** Any drawing as a PNG with 300 dpi. `box` is the part of it to paint, in mm. */
export function paintSvg(inner: string, box: { x: number; y: number; w: number; h: number }): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x} ${box.y} ${box.w} ${box.h}">${inner}</svg>`;
  return `data:image/png;base64,${Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: Math.round(Math.min(5000, (box.w / 25.4) * 300)) }, font: { loadSystemFonts: false } }).render().asPng()).toString('base64')}`;
}

/** A drawing as a picture, 2400 dots along its longer side. Clear where nothing is drawn. */
export function svgPng(svg: string): { png: Buffer; w: number; h: number } {
  const font = { loadSystemFonts: true }, size = (() => { try { return new Resvg(svg, { font: { loadSystemFonts: false } }); } catch { throw problem('import.pictureBroken'); } })();
  const r = new Resvg(svg, { font, fitTo: { mode: size.width >= size.height ? 'width' : 'height', value: 2400 } }).render();
  return { png: Buffer.from(r.asPng()), w: r.width, h: r.height };
}

/** As on the screen, the first layer of the list lies on top. */
function objects(doc: Doc, only: (action: string, side?: 'back') => boolean, /** Width of cut lines in mm, for pictures that keep to the scale. Nothing tints the print then. */ line?: number): string {
  const width = (m: Matrix) => (line ? line / matrixScale(m) : 1.6), tint = !line || !doc.layers.some((l) => l.visible && l.action === 'print' && doc.objects.some((o) => o.layerId === l.id));
  return doc.layers.filter((l) => l.visible && only(l.action, l.side)).reverse().map((l) => doc.objects.filter((o) => o.layerId === l.id).flatMap((x): [DesignObject, string][] => (x.stones ? stoneColors(x).map(({ color, stones }) => [{ id: x.id, name: x.name, layerId: x.layerId, type: 'path', matrix: IDENTITY, contours: stones.map((q) => circle(q.p, q.hole / 2)) }, color ?? l.color]) : [[x, l.color]])).map(([o, color]) => {
    const t = `transform="matrix(${o.matrix.join(' ')})"`;
    if (o.type === 'image') return `<image href="${esc(o.image.href)}" width="${o.image.w}" height="${o.image.h}" preserveAspectRatio="none" ${t}/>`;
    const fill = l.action === 'pen' ? fillPaths(o) : [], d = contoursToPath(fill.length && o.fill!.outline === false ? o.contours.filter((c) => !c.closed) : o.contours);
    if (l.action === 'print' && onlyLines(o)) return `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${0.5 / matrixScale(o.matrix)}" stroke-linecap="round" stroke-linejoin="round" ${t}/>`;
    if (fill.length) return `<path d="${fill.map((p) => `M${p.map((q) => q.map((v) => v.toFixed(2)).join(' ')).join('L')}`).join('')}" fill="none" stroke="${esc(color)}" stroke-opacity=".7" stroke-width=".4"/><path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="1.6" vector-effect="non-scaling-stroke" ${t}/>`;
    return l.action === 'print' ? `<path d="${d}" fill="${esc(color)}" fill-rule="evenodd" ${t}/>`
      : `<path d="${d}" fill="${l.action === 'cut' && tint ? esc(lineColor(color)) : 'none'}" fill-opacity=".12" fill-rule="evenodd" stroke="${esc(lineColor(color))}" stroke-width="${width(o.matrix)}" vector-effect="non-scaling-stroke" ${l.action === 'perforate' ? 'stroke-dasharray="6 3"' : ''} ${t}/>`;
  }).join('')).join('');
}

/** Small picture of the artwork itself, without the empty sheet around it */
export function thumbPng(doc: Doc): Buffer {
  const b = unionBox(doc.objects.map((o) => objectBox(o)).filter((x) => x !== null)) ?? { x: 0, y: 0, w: doc.job.media.w, h: doc.job.media.h };
  // 4 : 3 with some air; very flat artwork still gets a sensible frame
  const w = Math.max(b.w * 1.16, b.h * 1.16 * 4 / 3, 4), h = w * 3 / 4;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x + b.w / 2 - w / 2} ${b.y + b.h / 2 - h / 2} ${w} ${h}">${objects(doc, () => true, w / 200).replaceAll('fill-opacity=".12"', 'fill-opacity=".22"')}</svg>`;
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: 480 }, font: { loadSystemFonts: false } }).render().asPng());
}

/** Sheet for measuring the printer: the marks plus arrows A (down) and B (across) that end exactly level with them. */
export function testSheetSvg(w: number, h: number, i: number): string {
  const x = w * 0.35, y = h * 0.55, line = 'fill="none" stroke="#000" stroke-width=".4"', text = 'font-family="sans-serif" font-weight="700" font-size="9"';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">${regmarkSvg(w, h, i)}`
    + `<path ${line} d="M${x} ${i}V${h - i}M${x - 8} ${i}h16M${x - 8} ${h - i}h16M${x - 2} ${i + 5}l2-5l2 5M${x - 2} ${h - i - 5}l2 5l2-5"/><text x="${x + 5}" y="${h * 0.35}" ${text}>A</text>`
    + `<path ${line} d="M${i} ${y}H${w - i}M${i} ${y - 8}v16M${w - i} ${y - 8}v16M${i + 5} ${y - 2}l-5 2l5 2M${w - i - 5} ${y - 2}l5 2l-5 2"/><text x="${w * 0.6}" y="${y - 5}" ${text}>B</text></svg>`;
}

/** Two pages for measuring how far the back is off: a grid in front, a cross behind it. Held against the light both can be seen. */
export function duplexSheets(w: number, h: number, shift: Pt): [string, string] {
  const x = w / 2, y = h / 2, R = DUPLEX, text = 'font-family="sans-serif" font-weight="700" text-anchor="middle"', page = (s: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">${s}</svg>`;
  const up = (n: string) => `<path d="M${x} 24l-6 9h12Z"/><text x="${x}" y="42" font-size="7" ${text}>${n}</text>`;
  let g = '';
  // One square is one millimetre, so the place of the cross can simply be counted.
  for (let i = -R; i <= R; i++) {
    g += `<path d="M${x + i} ${y - R}V${y + R}M${x - R} ${y + i}H${x + R}" stroke="#000" stroke-width="${i ? (i % 5 ? 0.08 : 0.25) : 0.35}"/>`;
    if (i && i % 5 === 0) g += `<text x="${x + i}" y="${y - R - 1.5}" font-size="3.4" ${text}>${Math.abs(i)}</text><text x="${x - R - 3}" y="${y + i + 1.2}" font-size="3.4" ${text}>${Math.abs(i)}</text>`;
  }
  return [page(up('1') + g), page(`<g transform="translate(${shift[0]} ${shift[1]})">${up('2')}<path d="M${x - 22} ${y}H${x + 22}M${x} ${y - 22}V${y + 22}" stroke="#000" stroke-width=".3"/></g>`)];
}
/** Moves the back so that it lies behind the front, on the page as it is printed. `off`: how far right and down it was, seen from the front. */
export const backShift = (off?: { x: number; y: number } | null): Pt => [off?.x || 0, -(off?.y || 0)];
/** The other side of the print sheet, for turning the paper at its long edge */
export function backSvg(doc: Doc, shift: Pt = [0, 0]): string {
  const { w, h } = doc.job.media;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}"><g transform="translate(${shift[0]} ${shift[1]})${doc.job.mirror ? '' : ` matrix(-1 0 0 1 ${w} 0)`}">${objects(doc, (a, side) => a === 'print' && side === 'back')}</g></svg>`;
}

/** The other side as a picture */
export const backPng = (doc: Doc, width = 1200): Buffer => Buffer.from(new Resvg(backSvg(doc), { background: '#fff', fitTo: { mode: 'width', value: width } }).render().asPng());

/** Print sheet at true size: print layers plus registration marks. The picture is mirrored with the cut, the marks never are. */
export function printSvg(doc: Doc): string {
  const { w, h } = doc.job.media;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}"><g${doc.job.mirror ? ` transform="matrix(-1 0 0 1 ${w} 0)"` : ''}>${objects(doc, (a, side) => a === 'print' && side !== 'back')}</g>${doc.job.regmarks ? regmarkSvg(w, h, doc.job.regInset) : ''}</svg>`;
}

/** What an assistant sees: the mat with rulers, the design, and optionally object ids and the real tool path. */
export function previewPng(doc: Doc, custom: Material[], printer: Printer | null, o: { labels?: boolean; toolpath?: boolean; width?: number }): Buffer {
  const { media } = doc.job, mat = matSize(doc.job.mat), W = doc.job.mat === 'none' ? media.w : Math.max(media.w, mat.w), H = doc.job.mat === 'none' ? media.h : Math.max(media.h, mat.h), p = 12;
  let g = '';
  for (let x = 0; x <= W; x += 10) g += `<path d="M${x} 0V${H}" stroke="#fff" stroke-opacity="${x % 50 ? 0.12 : 0.35}" stroke-width=".25"/>${x % 50 ? '' : `<text x="${x}" y="-3" font-size="5" text-anchor="middle" fill="#334">${x}</text>`}`;
  for (let y = 0; y <= H; y += 10) g += `<path d="M0 ${y}H${W}" stroke="#fff" stroke-opacity="${y % 50 ? 0.12 : 0.35}" stroke-width=".25"/>${y % 50 ? '' : `<text x="-2" y="${y + 2}" font-size="5" text-anchor="end" fill="#334">${y}</text>`}`;
  const seen = o.toolpath ? { ...doc.job, mirror: false } : doc.job, r = regionInDesign(seen), shape = shapeInDesign(seen), crosses = markPaths(doc).map((q) => `<path d="M${q.map((v) => v.join(' ')).join('L')}Z" fill="none" stroke="#111" stroke-width=".4"/>`).join('');
  let body = objects(doc, () => true, 0.6) + crosses;
  if (o.toolpath) {
    const plan = buildPlan(doc, custom, printer);
    body = plan.steps.map((s) => s.paths.map((q, i) => `<path d="M${q.map((v) => v.map((n) => n.toFixed(2)).join(' ')).join('L')}" fill="none" stroke="${lineColor(s.color)}" stroke-width=".5"/>${i < 300 ? `<circle cx="${q[0][0]}" cy="${q[0][1]}" r=".9" fill="#111"/>` : ''}`).join('')).join('');
  }
  // One label for a group, otherwise those of a card and its picture lie on top of each other.
  const named = new Set<string>(), labelled = doc.objects.filter((x) => !x.groupId || (!named.has(x.groupId) && named.add(x.groupId) && true)).map((x) => (x.groupId ? doc.objects.find((y) => y.groupId === x.groupId && !doc.layers.find((l) => l.id === y.layerId)?.side) ?? x : x));
  const labels = o.labels === false ? '' : labelled.slice(0, 200).map((x) => { const b = objectBox(x); return b ? `<text x="${b.x}" y="${b.y - 1}" font-size="3.6" fill="#111">${esc(x.groupId ?? x.id)}${x.name ? ` ${esc(x.name.slice(0, 24))}` : ''}</text>` : ''; }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-p} ${-p} ${W + p + 4} ${H + p + 4}"><rect x="${-p}" y="${-p}" width="${W + p + 4}" height="${H + p + 4}" fill="#e8ebee"/><rect width="${W}" height="${H}" fill="#2f6b5e"/>${shape ? `<path d="${shape.map((q) => `M${q.map((v) => v.join(' ')).join('L')}Z`).join('')}" fill="#fff" fill-rule="evenodd"/>` : `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#fff"/>${doc.job.scrap ? '' : `<path d="M0 0H${media.w}V${media.h}H0ZM${r.x} ${r.y}H${r.x + r.w}V${r.y + r.h}H${r.x}Z" fill="#fff" fill-opacity=".4" fill-rule="evenodd"/>`}`}${g.replaceAll('#fff', '#8aa')}${doc.job.regmarks ? regmarkSvg(media.w, media.h, doc.job.regInset) : ''}${body}${labels}</svg>`;
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: Math.min(2400, o.width ?? 1200) }, font: LABELS }).render().asPng());
}
export const materialName = (id: string, custom: Material[], lang: Lang) => pick(lang, findMaterial(id, custom).name);
