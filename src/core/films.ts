import type { Doc, Layer } from './types';

/** Heat transfer film as it is sold: a short list of colours with a name each */
export const FILMS: { hex: string; de: string; en: string }[] = [
  { hex: '#ffffff', de: 'Weiß', en: 'White' }, { hex: '#111111', de: 'Schwarz', en: 'Black' }, { hex: '#8d9396', de: 'Grau', en: 'Grey' }, { hex: '#c5cacc', de: 'Silber', en: 'Silver' },
  { hex: '#d4202f', de: 'Rot', en: 'Red' }, { hex: '#7c1d2e', de: 'Bordeaux', en: 'Burgundy' }, { hex: '#f07a1c', de: 'Orange', en: 'Orange' }, { hex: '#ffc629', de: 'Gelb', en: 'Yellow' },
  { hex: '#c39a3b', de: 'Gold', en: 'Gold' }, { hex: '#7bc043', de: 'Hellgrün', en: 'Light green' }, { hex: '#1f7a45', de: 'Grün', en: 'Green' }, { hex: '#1ba7a6', de: 'Türkis', en: 'Turquoise' },
  { hex: '#6cbbea', de: 'Hellblau', en: 'Light blue' }, { hex: '#1f62c4', de: 'Blau', en: 'Blue' }, { hex: '#1b2c50', de: 'Dunkelblau', en: 'Navy' }, { hex: '#7a4bb5', de: 'Lila', en: 'Purple' },
  { hex: '#f48fb8', de: 'Rosa', en: 'Pink' }, { hex: '#e0287d', de: 'Pink', en: 'Magenta' }, { hex: '#7a4a2b', de: 'Braun', en: 'Brown' }, { hex: '#ecd2ab', de: 'Beige', en: 'Beige' },
];
/** Fabric colours for the preview */
export const SHIRT_COLORS: { hex: string; de: string; en: string }[] = [
  { hex: '#f7f7f5', de: 'Weiß', en: 'White' }, { hex: '#1c1d1f', de: 'Schwarz', en: 'Black' }, { hex: '#b9bdc0', de: 'Grau meliert', en: 'Heather grey' }, { hex: '#1d2a44', de: 'Marineblau', en: 'Navy' }, { hex: '#1f5fae', de: 'Königsblau', en: 'Royal blue' },
  { hex: '#b8202c', de: 'Rot', en: 'Red' }, { hex: '#1f4a35', de: 'Flaschengrün', en: 'Bottle green' }, { hex: '#f0c419', de: 'Gelb', en: 'Yellow' }, { hex: '#efb4c6', de: 'Rosa', en: 'Pink' }, { hex: '#d9c6a5', de: 'Sand', en: 'Sand' },
];
export const rgb = (hex: string) => { const h = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex)?.[1] ?? '000000', f = h.length === 3 ? [...h].map((c) => c + c).join('') : h; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) as [number, number, number]; };
/** Distance as people see it, roughly (weighted by the amount of red) */
export function colorGap(a: string, b: string) {
  const [r, g, bl] = rgb(a), [r2, g2, b2] = rgb(b), m = (r + r2) / 2;
  return Math.sqrt((2 + m / 256) * (r - r2) ** 2 + 4 * (g - g2) ** 2 + (2 + (255 - m) / 256) * (bl - b2) ** 2);
}
export const nearestFilm = (hex: string) => FILMS.reduce((best, f) => (colorGap(f.hex, hex) < colorGap(best.hex, hex) ? f : best));
/** White film would be invisible as a line on the white sheet. */
export const lineColor = (hex: string) => { const [r, g, b] = rgb(hex); return Math.min(r, g, b) > 225 ? '#8a969c' : hex; };
export const isDark = (hex: string) => { const [r, g, b] = rgb(hex); return 0.299 * r + 0.587 * g + 0.114 * b < 128; };

/** Whether the film of a layer glitters: as set for the layer, otherwise as the chosen material does */
export const glitters = (doc: Doc, l: Layer) => (l.finish ? l.finish === 'glitter' : /glitter/.test(doc.job.materialId));
/** Around something printed the sheet is paper or a sticker, not film in the colour of the line. */
export const filmDoc = (doc: Doc) => { const seen = new Map(doc.layers.map((l) => [l.id, l.visible ? l.action : null])), on = doc.objects.map((o) => (o.type === 'image' && seen.get(o.layerId) ? 'print' : seen.get(o.layerId))); return !doc.job.regmarks && !on.includes('print') && on.includes('cut'); };
export const showsFilm = (doc: Doc, l: Layer) => l.visible && l.action === 'cut' && filmDoc(doc);
/** Colour of the cut line on film, dark on film that is red itself */
export const cutLine = (film: string) => (colorGap(film, '#e5202b') < 190 ? '#16201d' : '#e5202b');
