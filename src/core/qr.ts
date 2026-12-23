import qrcode from 'qrcode-generator';
import type { Contour } from './types';

export type Wifi = { ssid: string; password: string; hidden?: boolean };
const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
/** The text phones understand as an offer to join a network */
export const wifiText = (w: Wifi) => `WIFI:T:${w.password ? 'WPA' : 'nopass'};S:${esc(w.ssid)};${w.password ? `P:${esc(w.password)};` : ''}${w.hidden ? 'H:true;' : ''};`;

/** Outlines of the dark area, `size` mm wide, with the number of modules per side. Throws if the text is too long. */
export function qrContours(text: string, size: number): { contours: Contour[]; modules: number } {
  const qr = qrcode(0, 'M');
  qr.addData(unescape(encodeURIComponent(text)), 'Byte');
  qr.make();
  const n = qr.getModuleCount(), k = size / n;
  const dark = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && qr.isDark(y, x);
  // Edges run clockwise around the dark area: 0 right, 1 down, 2 left, 3 up
  const edges = new Map<string, number[]>(), step = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const put = (x: number, y: number, d: number) => { const key = `${x},${y}`; edges.set(key, [...(edges.get(key) ?? []), d]); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (dark(x, y)) {
    if (!dark(x, y - 1)) put(x, y, 0);
    if (!dark(x + 1, y)) put(x + 1, y, 1);
    if (!dark(x, y + 1)) put(x + 1, y + 1, 2);
    if (!dark(x - 1, y)) put(x, y + 1, 3);
  }
  const contours: Contour[] = [];
  for (const [key, first] of edges) while (first.length) {
    const [sx, sy] = key.split(',').map(Number), nodes: Contour['nodes'] = [];
    const d0 = first[0];
    let x = sx, y = sy, d = d0, last = -1;
    do {
      if (d !== last) nodes.push({ x: x * k, y: y * k });
      last = d; x += step[d][0]; y += step[d][1];
      // Turning right stays on the same square, so squares that only touch at a corner remain separate parts.
      const out = edges.get(`${x},${y}`)!;
      d = [(d + 1) % 4, d, (d + 3) % 4].find((q) => out.includes(q))!;
      out.splice(out.indexOf(d), 1);
    } while (x !== sx || y !== sy || d !== d0);
    if (d0 === last) nodes.shift();
    contours.push({ closed: true, nodes });
  }
  return { contours, modules: n };
}
