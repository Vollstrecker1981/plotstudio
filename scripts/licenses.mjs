// Collects the license texts of everything that is shipped, so that each download carries them.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const read = (f) => readFileSync(f, 'utf8').replace(/\r/g, '').trim(), own = 'packaging/licenses';
const BUNDLED = ['react', 'react-dom', 'scheduler', 'lucide-react', 'pdfjs-dist', '@fontsource-variable/hanken-grotesk'];
/** Packages that name their license but do not carry the text */
const TEXT = { 'clipper-lib': `${own}/clipper-lib.txt`, 'qrcode-generator': `${own}/qrcode-generator.txt`, '@yarnpkg/lockfile': `${own}/yarn-lockfile.txt`, jsonify: `${own}/jsonify.txt` };
const PARENT = [[/^@koromix\//, 'node_modules/koffi'], [/^@node-usb\//, 'node_modules/usb'], [/^@resvg\//, 'node_modules/@resvg/resvg-js']];
const inside = (dir) => { const f = readdirSync(dir).find((x) => /^(licen[cs]e|copying)/i.test(x)); return f && `${dir}/${f}`; };

const texts = new Map(), missing = [];
const add = (name, text) => texts.set(text, [...(texts.get(text) ?? []), name]);
for (const [dir, p] of Object.entries(JSON.parse(read('package-lock.json')).packages)) {
  const name = dir.split('node_modules/').pop();
  if (!dir || (p.dev && !BUNDLED.includes(dir.slice(13))) || !existsSync(dir)) continue;
  const parent = PARENT.find(([r]) => r.test(name))?.[1], file = TEXT[name] ?? inside(dir) ?? (parent && inside(parent));
  if (file) add(`${name} ${p.version} (${p.license})`, read(file)); else missing.push(name);
}
// Fonts, colour tables and decoders that come along with pdf.js
for (const dir of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) {
  const files = readdirSync(`dist/pdf/${dir}`).filter((f) => /^licen[cs]e/i.test(f));
  if (!files.length) missing.push(`pdfjs-dist/${dir}`);
  for (const f of files) add(`pdfjs-dist/${dir}${f.slice(7).toLowerCase().replaceAll('_', ' ')}`, read(`dist/pdf/${dir}/${f}`));
}
if (missing.length) throw new Error(`No license text for ${missing.join(', ')}. Add it to packaging/licenses.`);
for (const f of readdirSync('assets/fonts').filter((x) => x.endsWith('-LICENSE.txt'))) add(`${basename(f, '-LICENSE.txt')} (font)`, read(`assets/fonts/${f}`));

add('Fluent Emoji (motifs)', read(`${own}/fluent-emoji.txt`));
add('emojibase (names of the motifs)', read(`${own}/emojibase.txt`));

const bar = '='.repeat(48), part = (title, text) => `${bar}\n${title}\n${bar}\n\n${text}\n`;
writeFileSync('dist/app/licenses.txt', [
  part('PlotStudio (GPL-3.0-or-later)', read('LICENSE')),
  ...[...texts].map(([text, names]) => part(names.join('\n'), text)),
  part('Native modules', read(`${own}/native-modules.txt`)),
].join('\n'));
