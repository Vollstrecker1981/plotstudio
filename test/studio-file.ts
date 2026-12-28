/** Builds small Silhouette Studio files, so that no foreign design has to be in this repository. */
export const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
export const f32 = (...v: number[]) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeFloatLE(x, 4 * i)); return b; };
export const block = (...p: Uint8Array[]) => { const c = Buffer.concat(p); return Buffer.concat([Buffer.from([1]), u32(c.length + 4), c]); };
export const word = (s: string) => Buffer.concat([u32(s.length), Buffer.from(s)]);
export const style = (line: number[], fill?: number[]) => Buffer.concat([Buffer.from([1]), f32(...line, 1), Buffer.alloc(8), Buffer.from([1]), u32(0x29), word('cut'), word('rounded'), Buffer.from([1]), word('rounded'), fill ? Buffer.concat([Buffer.from([1]), f32(...fill, 1)]) : Buffer.from([0])]);
/** A style as Silhouette Studio 5 writes it: cut setting, line ends, filling, dashes, effect */
export const full = (o: { cut?: string; fill?: number[] | 'picture'; dashes?: number[]; effect?: string; joint?: 0 | 1 } = {}) => {
  const set = o.cut && Buffer.concat([word(o.cut), word('Cut'), Buffer.from([1]), f32(0, 0, 0, 1), Buffer.alloc(2)]), sum = (o.dashes ?? []).reduce((s, x) => s + x, 0);
  const fill = o.fill === 'picture' ? Buffer.concat([Buffer.from([5]), word('photo.jpg')]) : o.fill ? Buffer.concat([Buffer.from([1]), f32(...o.fill, 1)]) : Buffer.from([0]);
  return Buffer.concat([Buffer.from([1]), f32(1, 0, 0, 1), Buffer.alloc(8), ...(set ? [block(set)] : [Buffer.from([0])]), Buffer.from([0]), word('rounded'), Buffer.from([o.joint ?? 1]), word('rounded'), fill, Buffer.alloc(20),
    ...(o.dashes ? [block(Buffer.alloc(8), f32(sum), u32(o.dashes.length / 2), f32(...o.dashes))] : []), ...(o.effect ? [word(o.effect)] : []), Buffer.alloc(12)]);
};
export const puncher = (radius: number, gap: number, kind = 'edge') => `requires_emboss=false;puncher_radius=${radius};puncher_gap=${gap};puncher_style=${kind};puncher_typeid=6ss;effect=puncher`;
export const line = (length: number) => path([[0, 0], [length, 0]], false);
export const path = (pts: [number, number][], closed = true) => { const body = Buffer.concat([Buffer.from([closed ? 1 : 0]), u32(pts.length - 1), ...pts.map((p) => Buffer.concat([f32(...p), Buffer.from([0, 0])]))]); return block(u32(0), u32(body.length + 4), body); };
/** A line of n points with bends that swing far out, the most work to follow. With `pairs` only every second point has handles, but both. */
export const bent = (n: number, pairs = false) => {
  const h = Buffer.concat([Buffer.from([1]), f32(5e3, 5e3)]), none = Buffer.from([0]);
  const body = Buffer.concat([Buffer.from([0]), u32(n - 1), ...Array.from({ length: n }, (_, k) => Buffer.concat([f32(k % 2, 0), pairs && k % 2 ? h : none, pairs && k % 2 === 0 ? none : h]))]);
  return block(u32(0), u32(body.length + 4), body);
};
export const square = (x: number) => path([[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]]);
export const file = (...p: Uint8Array[]) => Buffer.concat([Buffer.from('silhouette04;'), block(...p)]);
