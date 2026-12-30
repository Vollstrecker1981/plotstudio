import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { CommandError } from '../core/commands';
import type { PageShape } from '../core/pdf-import';
import type { ImportResult } from '../core/svg-import';
import { ROOT } from './paths';

/** `kind` says what the page has to offer; "unknown" pages were not looked at. */
export interface PdfPage { page: number; kind: 'lines' | 'picture' | 'empty' | 'unknown'; width?: number; height?: number; shapes?: PageShape[]; image?: string; /** Only writing, such as the instructions of a bought template */ text?: boolean }
export interface PdfJob { data: Uint8Array; page?: number; /** Only the pictures of the pages, whatever else is on them */ pictures?: boolean; files: string }
export type PdfMessage =
  | { type: 'total'; total: number } | { type: 'page'; page: PdfPage } | { type: 'pages' } | { type: 'range'; total: number }
  | { type: 'lines'; result: ImportResult } | { type: 'picture'; png: Uint8Array; width: number } | { type: 'empty'; missing?: 'text' | 'image' }
  | { type: 'pictures' }
  | { type: 'error'; name: string; message: string };
/** One of: outlines of a page, a page that is only a picture, or the pages to choose from */
export type PdfResult = { lines: ImportResult } | { picture: { png: Buffer; width: number } } | { pages: PdfPage[] };

const MAX_BYTES = 100e6, MAX_PAGES = 500, MAX_MS = 45000;
const say = (de: string, en: string) => new CommandError(`${de} / ${en}`);
const BROKEN = () => say('Diese PDF ist beschädigt oder unvollständig. Lade sie noch einmal herunter und versuch es erneut.', 'this PDF is damaged or incomplete, download it again and retry');
const HEAVY = () => say('Diese PDF ist zu aufwendig. Speichere nur die Seite mit dem Motiv als eigene PDF und versuch es damit.', 'this PDF is too complex, save only the page with the design as its own PDF and try that');

/**
 * Files from the internet are read in a thread of their own: whatever is in them, it can be stopped
 * after a while and the cutter and the window keep running meanwhile.
 */
export const readPdf = (data: Uint8Array, page?: number, ms = MAX_MS) => run<PdfResult>(data, { page }, ms);
/** The pictures of every page, put together the way they lie on it. Writing and drawn lines stay out. */
export const readPdfPictures = (data: Uint8Array) => run<{ pictures: Buffer[] }>(data, { pictures: true }, MAX_MS).then((r) => r.pictures);
function run<T extends PdfResult | { pictures: Buffer[] }>(data: Uint8Array, want: { page?: number; pictures?: boolean }, ms: number): Promise<T> {
  if (!data.length) return Promise.reject(say('Diese PDF ist leer.', 'this PDF is empty'));
  if (data.length > MAX_BYTES) return Promise.reject(HEAVY());
  if (Buffer.from(data.buffer, data.byteOffset, Math.min(data.length, 2048)).indexOf('%PDF-') < 0) return Promise.reject(BROKEN());
  // Run from the sources (tests, npm run dev) the thread needs the same TypeScript loader.
  const built = !import.meta.url.endsWith('.ts'), copy = new Uint8Array(data), file = new URL(built ? './pdf-worker.js' : './pdf-worker.ts', import.meta.url);
  const job: PdfJob = { data: copy, ...want, files: join(ROOT, built ? 'dist/pdf' : 'node_modules/pdfjs-dist') };
  // Its output is swallowed: stdout may belong to the MCP protocol.
  const worker = new Worker(file, { workerData: job, transferList: [copy.buffer], stdout: true, stderr: true, env: {}, execArgv: built ? [] : ['--import', 'tsx'], resourceLimits: { maxOldGenerationSizeMb: 1536 } });
  return new Promise<PdfResult | { pictures: Buffer[] }>((ok, fail) => {
    const pages: PdfPage[] = [], pictures: Buffer[] = [];
    let total = 0;
    const choice = (): PdfResult => ({ pages: [...pages, ...Array.from({ length: Math.max(0, Math.min(total, MAX_PAGES) - pages.length) }, (_, i): PdfPage => ({ page: pages.length + i + 1, kind: 'unknown' }))] });
    // Pages that were already looked at are still worth showing.
    const giveUp = (e: Error) => { if (pages.length) ok(choice()); else fail(e); };
    const timer = setTimeout(() => giveUp(HEAVY()), ms);
    worker.on('message', (m: PdfMessage) => {
      if (m.type === 'total') total = m.total;
      else if (m.type === 'page') pages.push(m.page);
      else if (m.type === 'pages') ok(choice());
      else if (m.type === 'lines') ok({ lines: m.result });
      else if (m.type === 'picture' && want.pictures) pictures.push(Buffer.from(m.png));
      else if (m.type === 'pictures') { if (pictures.length) ok({ pictures }); else fail(say('In dieser PDF ist kein Bild. Nimm für Zeichnungen „Datei öffnen“.', 'there is no picture in this PDF, use “Open file” for drawings')); }
      else if (m.type === 'picture') ok({ picture: { png: Buffer.from(m.png), width: m.width } });
      else if (m.type === 'range') fail(say(`Diese PDF hat nur ${m.total} Seiten.`, `this PDF has only ${m.total} pages`));
      else if (m.type === 'empty') fail(m.missing === 'text' ? say('Auf dieser Seite steht nur Text, dessen Schrift nicht in der PDF steckt. Wandle ihn im Zeichenprogramm in Pfade um und speichere die PDF neu.', 'this page only has text whose font is not part of the PDF, convert it to paths in the drawing program and save the PDF again') : m.missing === 'image' ? say('Das Bild auf dieser Seite lässt sich nicht lesen. Mach ein Bildschirmfoto davon und zieh es als PNG hierher.', 'the picture on this page cannot be read, take a screenshot of it and drop that here as a PNG') : say('Auf dieser Seite gibt es nichts zu schneiden.', 'there is nothing to cut on this page'));
      else if (m.name === 'PasswordException') fail(say('Diese PDF ist mit einem Passwort geschützt. Öffne sie in einem PDF-Programm, drucke sie dort als neue PDF und nimm diese.', 'this PDF is protected with a password, open it in a PDF program, print it to a new PDF there and use that one'));
      else giveUp(BROKEN());
    });
    worker.on('error', (e: NodeJS.ErrnoException) => { console.error('pdf:', e.message); giveUp(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? HEAVY() : BROKEN()); });
    worker.on('exit', () => giveUp(BROKEN()));
    const done = () => { clearTimeout(timer); void worker.terminate(); };
    // Runs after whichever answer came first
    const [a, b] = [ok, fail];
    ok = (v) => { done(); a(v); }; fail = (e) => { done(); b(e); };
  }) as Promise<T>;
}
