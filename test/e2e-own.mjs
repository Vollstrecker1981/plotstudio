// Own motifs and stones, SVG in the assistants, own materials and the print sheet as PDF. Drives the built app in a real browser against the virtual Cameo. Usage: npm run build && npm run test:e2e [screenshot dir]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2], home = mkdtempSync(join(tmpdir(), 'plotstudio-e2e-own-')), port = 5400 + (process.pid % 90); // 5060 and 5061 are blocked by Chromium
const server = spawn('node', ['dist/engine/cli.js', '--no-open', '--simulator', '--port', String(port)], { env: { ...process.env, PLOTSTUDIO_HOME: home }, stdio: 'inherit' });
const url = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { try { await fetch(`${url}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'de-DE', deviceScaleFactor: shots ? 2 : 1 });
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: {} }));
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  const chrome = await page.context().newCDPSession(page);
  const shot = (n) => (shots ? page.screenshot({ path: join(shots, `${n}.png`) }) : null);
  const btn = (name) => page.getByRole('button', { name, exact: true }), rail = (name) => page.getByRole('navigation').getByRole('button', { name, exact: true });
  const objects = () => page.locator('.canvas [data-id]').count();
  const until = async (n) => { for (let i = 0; i < 50 && (await objects()) !== n; i++) await page.waitForTimeout(100); assert.equal(await objects(), n); };
  const choose = async (click, file) => { const c = page.waitForEvent('filechooser'); await click(); await (await c).setFiles(file); };
  const item = (name) => page.getByRole('menuitem', { name });
  const fresh = async () => { await page.getByRole('button', { name: /Startseite/ }).first().click(); await btn('Neues Projekt').click(); await page.locator('.canvas').waitFor(); await until(0); };
  await page.goto(url);
  await page.locator('.canvas').waitFor();

  // Without anything kept, the topic says how it works.
  await rail('Motive').click();
  await btn('Eigene').click();
  await page.getByText('Hier liegen die Motive, die du dir merkst').waitFor();
  await shot('1-eigene-leer');
  await page.keyboard.press('Escape');
  // A heart with stones
  const box = await page.locator('.canvas').boundingBox(), middle = [box.x + 560, box.y + 460];
  await btn('Weitere Formen').click(); await item('Herz').click();
  await page.mouse.move(box.x + 500, box.y + 400); await page.mouse.down(); await page.mouse.move(box.x + 640, box.y + 530, { steps: 4 }); await page.mouse.up();
  await until(1);
  await page.getByText('Strasssteine', { exact: true }).click();
  await page.locator('.stone-count').waitFor();
  // A stone under a name of its own
  await page.getByRole('radio', { name: 'Gold' }).click(); await page.waitForFunction(() => document.querySelector('.stone-set [title=Gold]')?.getAttribute('aria-checked') === 'true');
  await btn('Diesen Stein merken').click();
  const stone = page.getByLabel('Name des Steins'); assert.equal(await stone.inputValue(), 'Gold SS10');
  await shot('2-stein-merken');
  await stone.fill('Kristall AB'); await stone.press('Enter');
  await btn('„Kristall AB“ entfernen').waitFor();
  await page.getByRole('radio', { name: 'Blau', exact: true }).click(); await btn('SS16').click();
  await btn('Diesen Stein merken').waitFor();
  await btn('Kristall AB').click();
  await page.waitForFunction(() => document.querySelector('.stone-count').textContent.includes('SS10'));
  const count = await page.locator('.stone-count').innerText();
  await shot('3-steine');
  // Kept with the right mouse button
  await page.mouse.click(...middle, { button: 'right' });
  await item('Als eigenes Motiv merken').click();
  await page.getByLabel('Name des Motivs').fill('Glitzerherz');
  await shot('4-motiv-merken');
  await page.keyboard.press('Enter');
  await page.getByText('„Glitzerherz“ gemerkt.').waitFor();
  // and there again in another project, with everything
  await fresh();
  await rail('Motive').click();
  await btn('Glitzerherz einfügen').waitFor();
  await page.waitForFunction(() => document.querySelector('.own-motifs img')?.naturalWidth > 0);
  await shot('5-eigene');
  await page.getByLabel('Motiv suchen').fill('glitzer'); await btn('Glitzerherz einfügen').waitFor(); await page.getByLabel('Motiv suchen').fill('Herz'); await shot('6-suche'); await page.getByLabel('Motiv suchen').fill('');
  await btn('Glitzerherz einfügen').click();
  await until(1);
  await page.locator('.stone-count').waitFor();
  assert.equal(await page.locator('.stone-count').innerText(), count);
  await page.getByText('Kristall AB').first().waitFor();
  // Renaming and deleting
  await rail('Motive').click();
  await btn('Mehr zu Glitzerherz').click(); await item('Umbenennen').click();
  const name = page.locator('.own-motifs .rename'); await name.fill('Herz Gold'); await name.press('Enter');
  await btn('Herz Gold einfügen').waitFor();
  assert.equal(await btn('Auswahl merken').isVisible(), true);
  await btn('Mehr zu Herz Gold').click(); await item('Löschen').click();
  await shot('7-loeschen');
  // With little memory the browser forgets the picture, and must not ask for it once the motif is gone.
  await chrome.send('Network.setCacheDisabled', { cacheDisabled: true }); await chrome.send('HeapProfiler.collectGarbage'); await chrome.send('Memory.simulatePressureNotification', { level: 'critical' });
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
  await page.getByText('Hier liegen die Motive, die du dir merkst').waitFor();
  await page.keyboard.press('Escape');
  await until(1);

  // A material of one's own starts right in the list.
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  const list = page.locator('.panel.cut select.big'), was = await list.inputValue();
  await list.selectOption('new');
  const mat = page.getByLabel('Name des Materials'); await mat.waitFor();
  assert.equal(await list.inputValue(), was);
  await shot('8-material');
  await mat.press('Escape'); await mat.waitFor({ state: 'detached' });
  await list.selectOption('new'); await mat.fill('Glitzerfolie lila'); await mat.press('Enter');
  await page.waitForFunction(() => document.querySelector('.panel.cut select.big').selectedOptions[0].textContent === 'Glitzerfolie lila');

  // Drawings in the three assistants
  const svg = join(home, 'pilz.svg'), photo = join(home, 'bild.svg');
  writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M15 55C15 10 85 10 85 55Z" fill="#d4202f"/><path d="M38 55H62L66 90H34Z" fill="#e9d8b8"/><circle cx="40" cy="36" r="6" fill="#fff"/></svg>');
  writeFileSync(photo, '<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="40mm"><rect width="100%" height="60%" fill="#6cbbea"/><rect y="60%" width="100%" height="40%" fill="#1f7a45"/><circle cx="80%" cy="20%" r="5mm" fill="#ffc629"/></svg>');
  const home_ = () => page.getByRole('button', { name: /Startseite/ }).first().click();
  await home_(); await page.getByRole('button', { name: /^Sticker/ }).click();
  await choose(() => page.getByRole('dialog').getByRole('button', { name: /Bilder wählen/ }).first().click(), svg);
  await page.getByText('Sticker: 1, Bögen: 1').waitFor();
  await shot('9-sticker-svg');
  await btn('Sticker anlegen').click(); await until(2);

  // The sheet as PDF, from the menu and next to the button
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  const save = async (click) => { const d = page.waitForEvent('download'); await click(); const f = await d; assert.match(f.suggestedFilename(), /Druckbogen\.pdf$/); return readFileSync(await f.path()); };
  await btn('Druckbogen als PDF speichern').waitFor(); await shot('10-pdf');
  const pdf = await save(() => btn('Druckbogen als PDF speichern').click());
  assert.equal(pdf.subarray(0, 8).toString(), '%PDF-1.4'); assert.match(pdf.toString('latin1'), /\/Count 1\//);
  if (shots) writeFileSync(join(shots, 'bogen.pdf'), pdf);
  await btn('Projekt').click(); await shot('11-menue');
  assert.deepEqual(await save(() => item('Druckbogen als PDF speichern').click()), pdf);

  await home_(); await page.getByRole('button', { name: /^Puzzles/ }).click();
  await choose(() => page.getByRole('dialog').getByRole('button', { name: /Foto wählen/ }).first().click(), photo);
  await page.waitForFunction(() => document.querySelector('dialog image, dialog img'));
  await shot('12-puzzle-svg');
  assert.equal(await page.getByLabel('Höhe').inputValue(), '120', 'the puzzle has the shape of the drawing');
  await btn('Abbrechen').click();
  await home_(); await page.getByRole('button', { name: /^Karten/ }).click();
  await choose(() => page.getByRole('dialog').getByRole('button', { name: /Bilder wählen/ }).first().click(), [svg, photo]);
  await page.getByText(/^2 Karten/).waitFor();
  await shot('13-karten-svg');
  await btn('Abbrechen').click();
  // Small window and dark
  if (shots) {
    await page.getByRole('tab', { name: 'Sticker' }).first().click().catch(() => {});
    await page.emulateMedia({ colorScheme: 'dark' }); await page.setViewportSize({ width: 1000, height: 700 }); await page.waitForTimeout(300); await shot('14-dunkel-klein');
  }
  assert.deepEqual(errors, []);
  console.log('e2e own ok');
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages())) await p.screenshot({ path: join(shots ?? tmpdir(), 'plotstudio-e2e-own-fail.png') });
  throw e;
} finally {
  await browser.close();
  server.kill();
  await new Promise((r) => server.once('exit', r));
  rmSync(home, { recursive: true, force: true });
}
