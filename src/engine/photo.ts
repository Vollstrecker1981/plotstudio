import jpeg from 'jpeg-js';

/** How a camera was held, from 1 (upright) to 8 */
function orientation(d: Buffer): number {
  for (let i = 2; i + 4 < d.length && d[i] === 0xff && d[i + 1] !== 0xda; i += 2 + d.readUInt16BE(i + 2)) {
    if (d[i + 1] !== 0xe1 || d.toString('latin1', i + 4, i + 8) !== 'Exif') continue;
    const t = i + 10, end = Math.min(d.length, i + 2 + d.readUInt16BE(i + 2)), little = d[t] === 0x49, u16 = (p: number) => (little ? d.readUInt16LE(p) : d.readUInt16BE(p));
    if (t + 8 > end) return 1;
    const dir = t + (little ? d.readUInt32LE(t + 4) : d.readUInt32BE(t + 4));
    if (dir + 2 > end) return 1;
    for (let k = 0, p = dir + 2; k < u16(dir) && p + 12 <= end; k++, p += 12) if (u16(p) === 0x0112) { const v = u16(p + 8); return v >= 1 && v <= 8 ? v : 1; }
    return 1;
  }
  return 1;
}
/** The dots of a photo that was taken with the camera turned, put upright. Null if it is upright already. */
export function upright(data: Buffer): { width: number; height: number; data: Uint8Array } | null {
  const o = orientation(data);
  if (o === 1) return null;
  const s = jpeg.decode(data, { useTArray: true, maxMemoryUsageInMB: 1024 }), { width: w, height: h } = s, side = o > 4, W = side ? h : w, H = side ? w : h;
  const from = new Uint32Array(s.data.buffer, s.data.byteOffset, w * h), to = new Uint32Array(w * h);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [a, b] = o === 2 ? [w - 1 - x, y] : o === 3 ? [w - 1 - x, h - 1 - y] : o === 4 ? [x, h - 1 - y] : o === 5 ? [y, x] : o === 6 ? [y, h - 1 - x] : o === 7 ? [w - 1 - y, h - 1 - x] : [w - 1 - y, x];
    to[y * W + x] = from[b * w + a];
  }
  return { width: W, height: H, data: new Uint8Array(to.buffer) };
}
