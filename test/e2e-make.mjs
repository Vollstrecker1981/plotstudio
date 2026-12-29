// Banners and puzzles. Drives the built app in a real browser against the virtual Cameo. Usage: npm run build && npm run test:e2e [screenshot dir]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2], home = mkdtempSync(join(tmpdir(), 'plotstudio-e2e-make-')), port = 5300 + (process.pid % 90);
const server = spawn('node', ['dist/engine/cli.js', '--no-open', '--simulator', '--port', String(port)], { env: { ...process.env, PLOTSTUDIO_HOME: home }, stdio: 'inherit' });
const url = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { try { await fetch(`${url}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: {} }));
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async (n) => { if (shots) { await page.waitForTimeout(400); await page.screenshot({ path: join(shots, `${n}.png`) }); } };
  const btn = (name) => page.getByRole('button', { name, exact: true }), tabs = () => page.locator('.tabs-bar button', { hasText: /\S/ });
  const start = (name) => btn('Startseite').click().then(() => page.getByRole('button', { name }).click());
  const ready = async () => { await page.getByRole('tab', { name: 'Schneiden' }).click(); await page.locator('.cutbar').waitFor(); assert.equal(await page.locator('.cutbar li.error').count(), 0); };
  await page.goto(url);
  await page.getByText('Was möchtest du schneiden?').waitFor();

  // A banner from a template, with a text of one's own. The source of the idea is named right there.
  await start(/^Etiketten, Schilder und Girlanden/);
  await btn('Girlanden').click();
  assert.equal(await page.getByRole('link', { name: 'Snip & String' }).getAttribute('href'), 'https://snip-and-string.com/');
  await page.locator('.box-stage .banner-view').waitFor();
  await page.getByLabel('Text', { exact: true }).fill('Mia wird 5');
  await btn('Alfa Slab One').click();
  await btn('In Großbuchstaben').click();
  assert.equal(await page.getByLabel('Text', { exact: true }).inputValue(), 'MIA WIRD 5');
  await btn('Herz anhängen').click();
  await page.locator('.box-stage .banner-view g g').nth(8).waitFor();
  await btn('Lasche').click();
  await page.getByText(/^\d+ Bögen, aufgehängt [\d,]+ m lang$/).waitFor();
  await shot('30-girlande');
  await page.getByLabel('Höhe').fill('280'); await page.getByLabel('Höhe').press('Enter');
  await page.locator('.box-stage [role=alert]', { hasText: 'passt nicht auf dieses Blatt' }).waitFor();
  assert.equal(await btn('Girlande anlegen').isDisabled(), true);
  await page.getByLabel('Höhe').fill('80'); await page.getByLabel('Höhe').press('Enter');
  await page.locator('.box-stage .banner-view').waitFor();
  // Pennants with letters to glue on
  await btn('Wimpel').click();
  await btn('Dreieck').click();
  await page.locator('.box-stage').getByText(/^Karton in Rot, Gelb, Blau, Weiß$/).waitFor();
  await shot('31-wimpel');
  await btn('Girlande anlegen').click();
  await page.locator('.layers').getByText('Falzen').waitFor();
  assert.ok(await tabs().filter({ hasText: 'MIA WIRD 5' }).count() >= 4);
  await ready();

  // A puzzle in the shape of a motif
  await start(/^Puzzles/);
  await btn('Motiv').click();
  await page.getByLabel('Motiv suchen').fill('Katze');
  await page.locator('.motifs button').first().click();
  await page.getByText(/^\d+ Teile, je etwa/).waitFor();
  const before = await page.locator('.puzzle-view .line').getAttribute('d');
  await btn('Neues Muster').click();
  await page.waitForFunction((d) => document.querySelector('.puzzle-view .line').getAttribute('d') !== d, before);
  await shot('32-puzzle-motiv');
  // Too many pieces are explained, a frame brings its plate.
  await btn('Rechteck').click();
  await page.getByLabel('Teile, ungefähr').fill('300'); await page.getByLabel('Teile, ungefähr').press('Enter');
  await page.getByRole('alert').getByText('würden reißen').waitFor();
  assert.equal(await btn('Puzzle anlegen').isDisabled(), true);
  await page.getByLabel('Teile, ungefähr').fill('20'); await page.getByLabel('Teile, ungefähr').press('Enter');
  await page.getByLabel('Breite').fill('160'); await page.getByLabel('Breite').press('Enter');
  await page.getByText('Rahmen', { exact: true }).click();
  await page.getByText('Bodenplatte', { exact: true }).waitFor();
  await shot('33-puzzle-rahmen');
  await page.getByText('Rahmen', { exact: true }).click();
  // With a photo it becomes print and cut, and the rectangle follows the photo.
  const photo = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const g = c.getContext('2d'), f = g.createLinearGradient(0, 0, 900, 600); f.addColorStop(0, '#f6b04c'); f.addColorStop(1, '#2d6fb5'); g.fillStyle = f; g.fillRect(0, 0, 900, 600); return c.toDataURL('image/jpeg').split(',')[1]; });
  const choice = page.waitForEvent('filechooser'); await btn('Foto wählen').click(); await (await choice).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') });
  await page.locator('.puzzle-view image').waitFor();
  assert.equal(await page.getByLabel('Höhe').inputValue(), '107');
  await btn('Puzzle anlegen').click();
  await page.locator('.layers').getByText('Innenlinien').waitFor();
  assert.equal(await page.locator('.canvas image[data-id]').count(), 1);
  await ready();
  await page.getByRole('button', { name: /Druckbogen drucken/ }).waitFor();
  await shot('34-puzzle-foto');

  // Cards: every picture becomes one, the back is the same for all.
  await page.locator('.tabs-bar button').first().click();
  await page.getByRole('button', { name: /Puzzles und Karten/ }).click();
  await btn('Karten').click();
  assert.equal(await btn('Karten anlegen').isDisabled(), true);
  const many = page.waitForEvent('filechooser'); await page.locator('.add-card').click(); await (await many).setFiles(['b 10', 'b 2', 'b 1'].map((n) => ({ name: `${n}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') })));
  await page.getByText('3 Karten, 6 passen auf einen Bogen').waitFor();
  assert.deepEqual(await page.locator('.card-item[role=group]').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label'))), ['b 1', 'b 2', 'b 10']);
  await btn('Memo').click();
  await page.getByText('6 Karten, 8 passen auf einen Bogen').waitFor();
  await btn('Je Karte').click();
  await page.getByText('Bei 3 Karten fehlt noch die Rückseite.').waitFor();
  await btn('Für alle gleich').click();
  await shot('35-karten');
  await btn('Karten anlegen').click();
  await page.locator('.layers').getByText('Rückseite').waitFor();
  assert.equal(await page.locator('.canvas image[data-id]').count(), 12);
  await ready();
  // The back can be moved until it lies behind the front.
  await page.getByRole('button', { name: 'Rückseite ausrichten' }).click();
  const right = page.locator('.duplex-side input').first(); await right.fill('1,5'); await right.press('Enter');
  await page.locator('.duplex-side button.primary').click();
  await page.getByText(/^Korrektur aktiv/).waitFor();
  assert.match(await page.evaluate(async () => (await fetch('/print')).text()), /translate\(1\.5 0\) matrix\(-1 0 0 1 210 0\)/);
  await shot('36-karten-rueckseite');
  assert.deepEqual(errors, []);
  console.log('e2e make ok');
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages())) await p.screenshot({ path: join(shots ?? tmpdir(), 'plotstudio-e2e-make-fail.png') });
  throw e;
} finally {
  await browser.close();
  server.kill();
  await new Promise((r) => server.once('exit', r));
  rmSync(home, { recursive: true, force: true });
}
