import './pdf-shim';
import { parentPort, workerData } from 'node:worker_threads';
import * as reader from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { AnnotationMode, getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PNG } from 'pngjs';
import { composePictures, previewShapes, readPage, type PageContent } from '../core/pdf-import';
import { unionBox } from '../core/geometry';
import type { Matrix } from '../core/types';
import type { PdfJob, PdfMessage, PdfPage } from './pdf';

/** Looking through a long document ends after this time; the other pages are offered without a preview. */
const LOOK_MS = 12000, MM = 25.4 / 72, PICTURE_PAGES = 12;
(globalThis as Record<string, unknown>).pdfjsWorker = reader;

const { data, page: wanted, pictures, files } = workerData as PdfJob;
const send = (m: PdfMessage) => parentPort!.postMessage(m);
const png = (r: { width: number; height: number; data: Uint8Array }) => { const p = new PNG({ width: r.width, height: r.height }); p.data = Buffer.from(r.data.buffer); return PNG.sync.write(p); };

async function main() {
  const doc = await getDocument({
    data, verbosity: 0, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, enableXfa: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, maxImageSize: 120e6,
    cMapUrl: `${files}/cmaps/`, standardFontDataUrl: `${files}/standard_fonts/`, wasmUrl: `${files}/wasm/`, iccUrl: `${files}/iccs/`,
  }).promise;
  const layers = await doc.getOptionalContentConfig();
  const read = async (n: number): Promise<PageContent> => {
    const p = await doc.getPage(n), view = p.getViewport({ scale: MM }), ops = await p.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
    // Pictures are decoded on the side and may arrive after the list that uses them.
    const shared = p.commonObjs as unknown as Store, own = p.objs as unknown as Store, store = (id: string) => (id.startsWith('g_') ? shared : own);
    for (const id of new Set(ops.fnArray.flatMap((f, i) => (f === OPS.dependency ? (ops.argsArray[i] as string[]) : [])))) await new Promise<void>((ok) => { store(id).get(id, () => ok(), () => ok()); });
    const get = (id: string) => { for (const s of [store(id), shared, own]) if (s.has(id)) try { return s.get(id); } catch { /* could not be decoded */ } return undefined; };
    const content = readPage({ ops, codes: OPS as unknown as Record<string, number>, matrix: view.transform as Matrix, width: view.width, height: view.height, get, visible: (l) => layers.isVisible(l as never) });
    p.cleanup();
    return content;
  };
  const kind = (c: PageContent): PdfPage['kind'] => (c.items.length ? 'lines' : c.pictures.length ? 'picture' : 'empty');
  const finish = (c: PageContent) => {
    if (c.items.length) { const { items, width, height, warnings } = c; send({ type: 'lines', result: { items: items.map(({ contours, color, name }) => ({ contours, color, name })), width, height, warnings } }); return; }
    if (!c.pictures.length) { send({ type: 'empty', missing: c.warnings.includes('text') ? 'text' : c.warnings.includes('image') ? 'image' : undefined }); return; }
    picture(c);
  };
  const picture = (c: PageContent) => {
    const box = unionBox(c.pictures.map((p) => p.box))!;
    // As sharp as the scan itself, up to what the tracing can handle quickly
    const fine = Math.max(...c.pictures.map((p) => Math.sqrt((p.bitmap.width * p.bitmap.height) / Math.abs(p.matrix[0] * p.matrix[3] - p.matrix[1] * p.matrix[2]))));
    send({ type: 'picture', png: png(composePictures(c.pictures, box, Math.max(16, Math.min(2400, Math.round(fine * Math.max(box.w, box.h)))))), width: box.w });
  };

  const total = doc.numPages;
  if (pictures) {
    for (let n = 1; n <= Math.min(total, PICTURE_PAGES); n++) { const c = await read(n); if (c.pictures.length) picture(c); }
    send({ type: 'pictures' }); return;
  }
  if (wanted !== undefined && !(wanted >= 1 && wanted <= total)) { send({ type: 'range', total }); return; }
  if (wanted || total === 1) { finish(await read(wanted ?? 1)); return; }
  send({ type: 'total', total });
  const start = Date.now(), good: number[] = [];
  let n = 1;
  for (; n <= total && Date.now() - start < LOOK_MS; n++) {
    let page: PdfPage;
    try {
      const c = await read(n), k = kind(c);
      if (k !== 'empty') good.push(n);
      page = { page: n, width: c.width, height: c.height, kind: k, shapes: previewShapes(c), text: k === 'lines' && c.items.every((i) => i.text) };
      if (c.pictures.length) page.image = `data:image/png;base64,${png(composePictures(c.pictures, { x: 0, y: 0, w: c.width, h: c.height }, 320)).toString('base64')}`;
    } catch { page = { page: n, kind: 'unknown' }; good.push(n); }
    send({ type: 'page', page });
  }
  // With only one page that shows anything there is nothing to choose.
  if (n > total && good.length < 2) finish(await read(good[0] ?? 1)); else send({ type: 'pages' });
}
interface Store { has(id: string): boolean; get(id: string, ok?: () => void, fail?: () => void): unknown }

main().catch((e: Error) => send({ type: 'error', name: e?.name ?? '', message: String(e?.message ?? e) }));
