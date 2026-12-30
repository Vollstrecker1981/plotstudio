import type { Raster } from '../core/trace';

/** Pictures as dots, for everything in the window that looks into them */
export const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const scaled = (from: CanvasImageSource & { width: number; height: number }, most: number) => { const k = Math.min(1, most / Math.max(from.width, from.height)), c = canvas(from.width * k, from.height * k), g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, c.width, c.height); return c; };
export const dots = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
export const onCanvas = (r: Raster) => { const c = canvas(r.width, r.height); c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0); return c; };
