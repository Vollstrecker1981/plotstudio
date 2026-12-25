// Small hand-written PDFs for the tests. Lengths are PDF points unless a name says mm.
import { createHash } from 'node:crypto';

export const pt = (mm) => (mm * 72) / 25.4;
const A4 = [0, 0, pt(210), pt(297)];

/** pages: { content, box?, more? (entries of the page), resources? }; objects: further numbered objects from 100 on, text or { dict, data } */
export function makePdf(pages, objects = {}, { root = '', trailer = '', cipher } = {}) {
  const list = new Map(), n = pages.length;
  list.set(1, `<< /Type /Catalog /Pages 2 0 R ${root} >>`);
  list.set(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + 2 * i} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    list.set(3 + 2 * i, `<< /Type /Page /Parent 2 0 R /MediaBox [${(p.box ?? A4).join(' ')}] /Contents ${4 + 2 * i} 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> ${p.resources ?? ''} >> ${p.more ?? ''} >>`);
    list.set(4 + 2 * i, { dict: '', data: p.content });
  });
  for (const [k, v] of Object.entries(objects)) list.set(Number(k), v);
  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')], at = new Map();
  let size = parts[0].length;
  const put = (b) => { const x = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); parts.push(x); size += x.length; };
  for (const [id, o] of list) {
    at.set(id, size);
    put(`${id} 0 obj\n`);
    if (typeof o === 'string') put(o);
    else { let d = Buffer.isBuffer(o.data) ? o.data : Buffer.from(o.data, 'latin1'); if (cipher) d = cipher(id, d); put(`<< ${o.dict} /Length ${d.length} >>\nstream\n`); put(d); put('\nendstream'); }
    put('\nendobj\n');
  }
  const max = Math.max(...list.keys()), start = size;
  put(`xref\n0 ${max + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= max; i++) put(at.has(i) ? `${String(at.get(i)).padStart(10, '0')} 00000 n \n` : '0000000000 65535 f \n');
  put(`trailer\n<< /Size ${max + 1} /Root 1 0 R ${trailer} >>\nstartxref\n${start}\n%%EOF\n`);
  return Buffer.concat(parts);
}
/** Rectangle given in mm from the top left corner of an A4 page */
export const rect = (x, y, w, h) => `${pt(x)} ${pt(297 - y - h)} ${pt(w)} ${pt(h)} re`;

/** A page that is only a grey picture: a black square on white, 100 x 100 mm in the middle of the page */
export function scanPage(id = 100) {
  const s = 200, data = Buffer.alloc(s * s, 255);
  for (let y = 50; y < 150; y++) data.fill(0, y * s + 50, y * s + 150);
  return { page: { content: `q ${pt(100)} 0 0 ${pt(100)} ${pt(55)} ${pt(98.5)} cm /Im Do Q`, resources: `/XObject << /Im ${id} 0 R >>` }, objects: { [id]: { dict: `/Type /XObject /Subtype /Image /Width ${s} /Height ${s} /ColorSpace /DeviceGray /BitsPerComponent 8`, data } } };
}

function rc4(key, data) {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i), out = Buffer.alloc(data.length);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  for (let k = 0, i = 0, j = 0; k < data.length; k++) { i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]]; out[k] = data[k] ^ s[(s[i] + s[j]) & 255]; }
  return out;
}
const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex');
/** Protected the oldest way (40 bit), which every reader knows. An empty password only forbids printing and the like. */
export function lockedPdf(password, content) {
  const md5 = (...b) => createHash('md5').update(Buffer.concat(b)).digest(), pad = (p) => Buffer.concat([Buffer.from(p), PAD]).subarray(0, 32), id = Buffer.alloc(16, 7);
  const O = rc4(md5(pad('owner')).subarray(0, 5), pad(password)), P = Buffer.from([0xfc, 0xff, 0xff, 0xff]), key = md5(pad(password), O, P, id).subarray(0, 5), U = rc4(key, PAD);
  return makePdf([{ content }], {}, {
    trailer: `/ID [<${id.toString('hex')}> <${id.toString('hex')}>] /Encrypt << /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P -4 >>`,
    cipher: (n, d) => rc4(md5(key, Buffer.from([n & 255, n >> 8, 0, 0, 0])).subarray(0, 10), d),
  });
}
