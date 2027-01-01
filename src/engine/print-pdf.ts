import { deflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { matrixScale, segments } from '../core/geometry';
import { hasBack, REG } from '../core/plan';
import { onlyLines } from '../core/shapes';
import { circle, stoneColors } from '../core/stones';
import type { Contour, Doc, Matrix } from '../core/types';
import { upright } from './photo';

const PT = 72 / 25.4, n = (v: number) => (Object.is(v, -0) ? '0' : String(Math.round(v * 1e4) / 1e4));
const rgb = (hex: string) => [1, 3, 5].map((i) => n((parseInt(hex.slice(i, i + 2), 16) || 0) / 255)).join(' ');
const cm = (m: Matrix) => `${m.map((v) => v.toFixed(8).replace(/\.?0+$/, '')).join(' ')} cm\n`;
const outline = (cs: Contour[]) => cs.filter((c) => c.nodes.length > 1).map((c) => `${n(c.nodes[0].x)} ${n(c.nodes[0].y)} m\n${segments(c).map(([a, b]) => (a.ho || b.hi ? `${[...(a.ho ?? [a.x, a.y]), ...(b.hi ?? [b.x, b.y]), b.x, b.y].map(n).join(' ')} c\n` : `${n(b.x)} ${n(b.y)} l\n`)).join('')}${c.closed ? 'h\n' : ''}`).join('');

/**
 * The print sheet in its true size, for printing somewhere else. Shapes stay shapes, pictures keep all their dots.
 * The back follows on a second page, to be turned at the long edge. It is not shifted: that is measured for the printer at home.
 */
export function printPdf(doc: Doc): Buffer {
  const { w, h } = doc.job.media, objs: (string | Buffer)[] = ['', ''], pictures = new Map<string, number>();
  const add = (o: string | Buffer) => objs.push(o);
  const stream = (head: string, data: Buffer, packed = false) => { const z = packed ? data : deflateSync(data); return add(Buffer.concat([Buffer.from(`<<${head}${packed ? '' : '/Filter/FlateDecode'}/Length ${z.length}>>stream\n`), z, Buffer.from('\nendstream')])); };
  const picture = (href: string): number => {
    const known = pictures.get(href);
    if (known) return known;
    const data = Buffer.from(href.slice(href.indexOf(',') + 1), 'base64'), image = (x: { width: number; height: number }, rest: string) => `/Type/XObject/Subtype/Image/Width ${x.width}/Height ${x.height}/BitsPerComponent 8${rest}`;
    let id: number;
    const turned = href.startsWith('data:image/jpeg') ? upright(data) : null, kind = href.startsWith('data:image/jpeg') && !turned ? jpegKind(data) : null;
    if (kind && kind.parts !== 4) id = stream(image(kind, `/ColorSpace/${kind.parts === 1 ? 'DeviceGray' : 'DeviceRGB'}/Filter/DCTDecode`), data, true);
    else {
      const x = turned ?? (href.startsWith('data:image/jpeg') ? jpeg.decode(data, { useTArray: true, maxMemoryUsageInMB: 1024 }) : PNG.sync.read(data)), dots = x.width * x.height, colour = Buffer.alloc(dots * 3), alpha = Buffer.alloc(dots);
      let clear = false;
      for (let i = 0; i < dots; i++) { colour[3 * i] = x.data[4 * i]; colour[3 * i + 1] = x.data[4 * i + 1]; colour[3 * i + 2] = x.data[4 * i + 2]; alpha[i] = x.data[4 * i + 3]; if (alpha[i] !== 255) clear = true; }
      const mask = clear ? `/SMask ${stream(image(x, '/ColorSpace/DeviceGray'), alpha)} 0 R` : '';
      id = stream(image(x, `/ColorSpace/DeviceRGB${mask}`), colour);
    }
    pictures.set(href, id);
    return id;
  };
  const page = (back: boolean) => {
    const used = new Set<number>(), mirrored = back !== doc.job.mirror;
    let out = `${cm([PT, 0, 0, -PT, 0, h * PT])}q\n${mirrored ? cm([-1, 0, 0, 1, w, 0]) : ''}`;
    // As on the screen, the first layer of the list lies on top.
    for (const l of doc.layers.filter((x) => x.visible && x.action === 'print' && (x.side === 'back') === back).reverse()) for (const o of doc.objects.filter((x) => x.layerId === l.id)) {
      if (o.stones) { for (const s of stoneColors(o)) out += `${rgb(s.color ?? l.color)} rg\n${outline(s.stones.map((q) => circle(q.p, q.hole / 2)))}f*\n`; continue; }
      if (o.type !== 'image' && !o.contours.length) continue;
      out += `q\n${cm(o.matrix)}`;
      if (o.type === 'image') { const id = picture(o.image.href); used.add(id); out += `${cm([o.image.w, 0, 0, -o.image.h, 0, o.image.h])}/P${id} Do\n`; }
      else if (onlyLines(o)) out += `${rgb(l.color)} RG ${n(0.5 / matrixScale(o.matrix))} w 1 J 1 j\n${outline(o.contours)}S\n`;
      else out += `${rgb(l.color)} rg\n${outline(o.contours)}f*\n`;
      out += 'Q\n';
    }
    out += 'Q\n';
    // The marks for the cutter are never mirrored.
    if (!back && doc.job.regmarks) {
      const i = doc.job.regInset, a = REG.arm, corner = (x: number, y: number, dx: number, dy: number) => `${n(x + dx * a)} ${n(y)} m ${n(x)} ${n(y)} l ${n(x)} ${n(y + dy * a)} l S\n`;
      out += `0 g 0 G ${REG.line} w\n${i} ${i} ${REG.square} ${REG.square} re f\n${corner(w - i, i, -1, 1)}${corner(i, h - i, 1, -1)}`;
    }
    const content = stream('', Buffer.from(out, 'latin1')), box = `[0 0 ${n(w * PT)} ${n(h * PT)}]`;
    return add(`<</Type/Page/Parent 2 0 R/MediaBox${box}/Resources<</XObject<<${[...used].map((id) => `/P${id} ${id} 0 R`).join('')}>>>>/Contents ${content} 0 R>>`);
  };
  const pages = [page(false), ...(hasBack(doc) ? [page(true)] : [])];
  // "No scaling" is what the print window then starts with.
  objs[0] = `<</Type/Catalog/Pages 2 0 R/ViewerPreferences<</PrintScaling/None${pages.length > 1 ? '/Duplex/DuplexFlipLongEdge' : ''}>>>>`;
  objs[1] = `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((p) => `${p} 0 R`).join(' ')}]>>`;
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n', 'latin1')], at: number[] = [];
  let size = parts[0].length;
  objs.forEach((o, i) => { at.push(size); const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), typeof o === 'string' ? Buffer.from(o, 'latin1') : o, Buffer.from('\nendobj\n')]); parts.push(b); size += b.length; });
  parts.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${size}\n%%EOF\n`));
  return Buffer.concat(parts);
}

/** Size and number of colours of a JPEG. Anything unusual is null and gets decoded instead. */
function jpegKind(d: Buffer): { width: number; height: number; parts: number } | null {
  for (let i = 2; i + 9 < d.length && d[i] === 0xff;) {
    const m = d[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xc2) return d[i + 4] === 8 && [1, 3, 4].includes(d[i + 9]) ? { height: d.readUInt16BE(i + 5), width: d.readUInt16BE(i + 7), parts: d[i + 9] } : null;
    if (m === 0xda) return null;
    i += 2 + d.readUInt16BE(i + 2);
  }
  return null;
}
