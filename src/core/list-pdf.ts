/** A plain list on A4 as a PDF: a title, a table with a dot of colour in front of each row, and a total. Small enough not to need a library. */
export interface ListPage {
  title: string; sub: string; head: string[]; rows: { color: string; cells: string[] }[]; total: string[]; note: string; foot: string;
}
// The fonts that every PDF reader brings along know the letters of Western Europe and these signs.
const SIGNS: Record<string, number> = { '€': 0x80, '…': 0x85, 'Š': 0x8a, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '„': 0x84, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99, 'š': 0x9a, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f, '\u202f': 0xa0, '\u2009': 0xa0 };
const bytes = (s: string) => [...s.normalize('NFC')].map((c) => { const n = SIGNS[c] ?? c.codePointAt(0)!; return n < 32 ? ' ' : n < 256 ? String.fromCharCode(n) : '?'; }).join('');
const literal = (s: string) => `(${bytes(s).replace(/[\\()]/g, '\\$&')})`;
/** Rough width in thousandths. Digits, points and spaces are exact, so that numbers line up on the right. */
const wide = (s: string) => [...bytes(s)].reduce((w, c) => w + (/[0-9]/.test(c) ? 556 : /[.,\u00a0 ]/.test(c) ? 278 : /[ijl'|]/.test(c) ? 222 : /[mwMW]/.test(c) ? 860 : /[A-Z]/.test(c) ? 700 : 556), 0);
const cut = (s: string, size: number, room: number) => { let l = [...s]; if ((wide(s) * size) / 1000 <= room) return s; while (l.length && (wide(`${l.join('')}…`) * size) / 1000 > room) l = l.slice(0, -1); return `${l.join('')}…`; };

const W = 595.28, H = 841.89, EDGE = 56, ROW = 22;
/** Where the columns begin; from the fourth on they end there. */
const COLS = [EDGE + 20, EDGE + 95, EDGE + 180, 415, W - EDGE];
export function listPdf(q: ListPage): Uint8Array {
  const pages: string[] = [], n = (v: number) => v.toFixed(2);
  let out = '', y = 0;
  const say = (s: string, x: number, at: number, size: number, bold = false, right = false, grey = 0) => { out += `BT ${grey} g /${bold ? 'B' : 'F'} ${size} Tf ${n(right ? x - (wide(s) * size) / 1000 : x)} ${n(at)} Td ${literal(s)} Tj ET\n`; };
  const line = (at: number, w: number) => { out += `0.75 G ${w} w ${EDGE} ${n(at)} m ${n(W - EDGE)} ${n(at)} l S\n`; };
  const cells = (l: string[], at: number, bold: boolean, grey = 0) => l.forEach((s, i) => say(i === 2 ? cut(s, 11, 135) : s, COLS[i], at, 11, bold, i > 2, grey));
  const dot = (hex: string, x: number, at: number, r: number) => {
    const [a, b, c] = [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)), k = r * 0.5523;
    out += `${a} ${b} ${c} rg 0.55 G 0.6 w ${n(x - r)} ${n(at)} m ${n(x - r)} ${n(at + k)} ${n(x - k)} ${n(at + r)} ${n(x)} ${n(at + r)} c ${n(x + k)} ${n(at + r)} ${n(x + r)} ${n(at + k)} ${n(x + r)} ${n(at)} c ${n(x + r)} ${n(at - k)} ${n(x + k)} ${n(at - r)} ${n(x)} ${n(at - r)} c ${n(x - k)} ${n(at - r)} ${n(x - r)} ${n(at - k)} ${n(x - r)} ${n(at)} c b\n`;
  };
  const open = () => { out = ''; y = H - EDGE - 14; if (!pages.length) { say(cut(q.title, 20, W - 2 * EDGE), EDGE, y, 20, true); y -= 20; say(cut(q.sub, 11, W - 2 * EDGE), EDGE, y, 11, false, false, 0.4); y -= 34; } cells(q.head, y, true, 0.3); line(y - 7, 0.8); y -= ROW + 3; };
  const close = () => { say(q.foot, EDGE, EDGE - 20, 9, false, false, 0.45); pages.push(out); };
  open();
  for (const r of q.rows) { if (y < EDGE + 3 * ROW) { close(); open(); } dot(r.color, EDGE + 6, y + 4, 5); cells(r.cells, y, false); y -= ROW; }
  line(y + ROW - 7, 0.8); cells(q.total, y - 2, true); y -= ROW + 8; say(q.note, EDGE, y, 9.5, false, false, 0.4);
  close();

  // 1 catalogue, 2 pages, 3 and 4 fonts, then page and content in turn.
  const font = (name: string) => `<</Type/Font/Subtype/Type1/BaseFont/${name}/Encoding/WinAnsiEncoding>>`;
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${5 + 2 * i} 0 R`).join(' ')}]>>`, font('Helvetica'), font('Helvetica-Bold'),
    ...pages.flatMap((c, i) => [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F 3 0 R/B 4 0 R>>>>/Contents ${6 + 2 * i} 0 R>>`, `<</Length ${c.length}>>stream\n${c}endstream`])];
  let file = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const at = objs.map((o, i) => { const p = file.length; file += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; }), xref = file.length;
  file += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(file, (c) => c.charCodeAt(0));
}
