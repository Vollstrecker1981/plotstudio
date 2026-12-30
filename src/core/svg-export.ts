import type { DesignObject, Doc, LayerAction, Matrix } from './types';
import { contoursToPath, mul, polyToContour, transformContours } from './geometry';
import { fillPaths } from './hatch';
import { objectContours, onlyLines } from './shapes';

const escapeXml = (s: string) => s
  // Control characters are not representable in XML 1.0 at all
  .replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const matrixAttr = (m: Matrix) => `matrix(${m.map((v) => Math.round(v * 1e6) / 1e6).join(' ')})`;

export function exportSvg(doc: Doc, opts: { mirror?: boolean; onlyIds?: string[] } = {}): string {
  const { w, h } = doc.job.media;
  const only = opts.onlyIds && new Set(opts.onlyIds);
  const object = (o: DesignObject, mirror: Matrix, action: LayerAction, color: string) => {
    const attrs = `id="${escapeXml(o.id)}" inkscape:label="${escapeXml(o.name)}"`;
    if (o.type === 'image') {
      return `<image ${attrs} width="${o.image.w}" height="${o.image.h}" preserveAspectRatio="none" transform="${matrixAttr(mul(mirror, o.matrix))}" href="${escapeXml(o.image.href)}"/>`;
    }
    if (o.stones) return `<path ${attrs} d="${contoursToPath(transformContours(objectContours(o), mirror))}"/>`;
    const cs = o.fill?.outline === false && action === 'pen' ? o.contours.filter((c) => !c.closed) : o.contours, fill = action === 'pen' ? fillPaths(o) : [];
    // Writing on a print layer would vanish or turn into blots if it were painted as an area.
    const line = action === 'print' && onlyLines(o) ? ` fill="none" stroke="${color}" stroke-width="0.5"` : '';
    return `${fill.length ? `<path id="${escapeXml(o.id)}-fill" d="${contoursToPath(transformContours(fill.map((p) => polyToContour(p, false)), mirror))}"/>` : ''}<path ${attrs}${line} d="${contoursToPath(transformContours(cs, mul(mirror, o.matrix)))}"/>`;
  };
  // Mirroring is baked into the coordinates so that simple consumers need no group transform
  const mirror: Matrix = opts.mirror ? [-1, 0, 0, 1, w, 0] : [1, 0, 0, 1, 0, 0];
  const layers = doc.layers.filter((l) => l.visible).reverse().map((l) => {
    const color = escapeXml(l.color);
    const style = l.action === 'print'
      ? `fill="${color}" fill-rule="evenodd" stroke="none"`
      : `fill="none" stroke="${color}" stroke-width="0.1"`;
    const body = doc.objects.filter((o) => o.layerId === l.id && (!only || only.has(o.id))).map((o) => object(o, mirror, l.action, color));
    return `<g id="${escapeXml(l.id)}" inkscape:groupmode="layer" inkscape:label="${escapeXml(l.name)}" ${style}>\n${body.join('\n')}\n</g>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">
${layers.join('\n')}
</svg>
`;
}
