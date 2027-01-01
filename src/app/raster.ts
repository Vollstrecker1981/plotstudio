import type { Raster } from '../core/trace';

/** Pictures as dots, for everything in the window that looks into them */
export const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const scaled = (from: CanvasImageSource & { width: number; height: number }, most: number) => { const k = Math.min(1, most / Math.max(from.width, from.height)), c = canvas(from.width * k, from.height * k), g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, c.width, c.height); return c; };
export const dots = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
export const onCanvas = (r: Raster) => { const c = canvas(r.width, r.height); c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0); return c; };

export const PICTURES = 'image/jpeg,image/png,image/webp,image/svg+xml,.svg';
const isSvg = (f: File) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);
export const isPicture = (f: File) => /^image\/(png|jpeg|webp)$/.test(f.type) || isSvg(f);
export const loadImage = (url: string) => new Promise<HTMLImageElement | null>((done) => { const im = new Image(); im.onload = () => done(im.width && im.height ? im : null); im.onerror = () => done(null); im.src = url; });
/** Opens a picture upright. A drawing has no dots of its own, so it gets plenty: `most` along its longer side. */
export async function openPicture(file: File, most: number): Promise<HTMLImageElement | null> {
  let blob: Blob = file;
  if (isSvg(file)) {
    const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml'), svg = doc.documentElement;
    if (svg.localName !== 'svg' || doc.querySelector('parsererror')) return null;
    const mm: Record<string, number> = { mm: 96 / 25.4, cm: 96 / 2.54, in: 96, pt: 4 / 3, pc: 16, px: 1, '': 1 }, size = (k: string) => { const m = /^\s*([\d.]+(?:e[-+]?\d+)?)\s*(mm|cm|in|pt|pc|px|)\s*$/i.exec(svg.getAttribute(k) ?? ''); return m ? Number(m[1]) * mm[m[2].toLowerCase()] : 0; };
    const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number), seen = box.length === 4 && box[2] > 0 && box[3] > 0;
    let w = size('width'), h = size('height');
    if (!w || !h) { const r = seen ? box[2] / box[3] : 1; if (w) h = w / r; else if (h) w = h * r; else [w, h] = seen ? [box[2], box[3]] : [300, 150]; }
    if (!seen) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const k = most / Math.max(w, h);
    svg.setAttribute('width', String(Math.max(1, Math.round(w * k)))); svg.setAttribute('height', String(Math.max(1, Math.round(h * k))));
    blob = new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' });
  }
  const url = URL.createObjectURL(blob);
  try { return await loadImage(url); } finally { URL.revokeObjectURL(url); }
}
