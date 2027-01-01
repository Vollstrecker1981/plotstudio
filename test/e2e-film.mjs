// Single letters, the film view and what comes from Inkscape. Usage: node test/e2e-film.mjs [folder for screenshots]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';


const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2], home = mkdtempSync(join(tmpdir(), 'plotstudio-film-')), port = 4900 + (process.pid % 90);
const server = spawn('node', ['dist/engine/cli.js', '--no-open', '--simulator', '--port', String(port)], { env: { ...process.env, PLOTSTUDIO_HOME: home, HOME: home, INKSCAPE_PROFILE_DIR: join(home, 'inkscape') }, stdio: 'inherit' });
const gone = new Promise((r) => server.once('exit', r));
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
  const shot = (n) => (shots ? page.screenshot({ path: join(shots, `${n}.png`) }) : null);
  const btn = (name) => page.getByRole('button', { name, exact: true }), canvas = page.locator('.canvas'), letter = (i) => canvas.locator(`[data-letter="${i}"]`);
  const eventually = async (what, f) => { for (let i = 0; i < 60; i++) { if (await f()) return; await page.waitForTimeout(100); } assert.fail(what); };
  const middle = async (l) => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await page.goto(url);
  await canvas.waitFor();
  assert.equal(await btn('Als Folie zeigen').count(), 0, 'nothing to show as film yet');

  // A letter is dragged to another place, the others stay.
  await btn('Text').click(); await canvas.click();
  await page.locator('textarea').fill('Mila'); await page.waitForTimeout(500);
  await page.getByLabel('Schriftgröße').fill('70'); await page.keyboard.press('Enter');
  await btn('Mittig aufs Material').click();
  await btn('Buchstaben einzeln bearbeiten').click();
  await letter(3).waitFor();
  const was = await middle(letter(1)), other = await middle(letter(3));
  await page.mouse.move(...was); await page.mouse.down(); await page.mouse.move(was[0] + 10, was[1] - 30, { steps: 4 }); await page.mouse.move(was[0] + 20, was[1] - 60, { steps: 4 });
  await shot('film-1-ziehen');
  await page.mouse.up();
  await page.waitForTimeout(400);
  const now = await middle(letter(1));
  assert.ok(Math.abs(now[0] - was[0] - 20) < 2 && Math.abs(now[1] - was[1] + 60) < 2, `the letter follows the mouse: ${now} from ${was}`);
  assert.ok(Math.abs((await middle(letter(3)))[0] - other[0]) < 0.5, 'the others stay');
  assert.equal(await btn('i').getAttribute('aria-pressed'), 'true');
  await canvas.focus(); await page.keyboard.press('Shift+ArrowDown');
  await eventually('the arrow keys move the letter', async () => (await middle(letter(1)))[1] > now[1] + 10);

  // Larger, and in a colour of its own. It is cut from its own film, but stays part of the text.
  const size = page.getByRole('spinbutton', { name: /^Größe/ }).or(page.getByLabel(/^Größe/)).first();
  await size.fill('150'); await page.keyboard.press('Enter');
  await page.getByRole('radio', { name: 'Rot', exact: true }).click();
  await eventually('a layer for the red film', async () => (await page.locator('.layers li').count()) === 2);
  await page.getByRole('radio', { name: 'Türkis', exact: true }).click();
  await eventually('trying colours leaves no empty layers', async () => (await page.locator('.layer-name').allInnerTexts()).join().includes('Türkis') && (await page.locator('.layers li').count()) === 2);
  await btn('M').click(); await btn('a').click({ modifiers: ['Shift'] });
  assert.equal(await page.locator('.letter-row .on').count(), 2);
  await shot('film-2-buchstaben');
  await btn('Fertig').click();
  assert.match(await page.locator('.layers').innerText(), /Motiv\s+1[\s\S]*Türkis\s+1/);
  assert.equal(await canvas.locator('path[data-id]').count(), 2);
  await page.locator('textarea').fill('Milla'); await page.waitForTimeout(600);
  assert.equal(await canvas.locator('path[data-id]').count(), 2, 'still one text in two films');

  // The film with its red cut line, plain and with glitter
  await btn('Als Folie zeigen').click();
  await canvas.locator('[data-film]').first().waitFor();
  assert.equal(await canvas.locator('[data-film]').count(), 2);
  assert.deepEqual([...new Set(await canvas.locator('path[data-id]').evaluateAll((l) => l.map((p) => p.getAttribute('stroke'))))].sort(), ['#16201d', '#e5202b'], 'red cut line, dark on film that is red itself');
  const box = (l) => l.boundingBox(), line = await box(canvas.locator('path[data-id]').first()), film = await box(canvas.locator('[data-film]').first());
  assert.ok(Math.abs(line.x - film.x) < 3 && Math.abs(line.y - film.y) < 3 && Math.abs(line.width - film.width) < 5, 'the film lies under its cut line');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.locator('.layer-name').filter({ hasText: 'Türkis' }).click();
  await page.getByLabel(/ist Glitzerfolie/).click();
  await eventually('glitter', async () => (await canvas.locator('.films pattern').count()) === 1);
  await page.keyboard.press('Escape');
  await shot('film-3-glitzer');
  await canvas.focus(); await page.keyboard.press('f');
  await eventually('F turns it off', async () => (await canvas.locator('[data-film]').count()) === 0);

  // One click sets up the extension for Inkscape. What it sends comes to the front as a project of its own.
  const settings = async () => { await btn('Einstellungen').click(); await page.getByRole('tab', { name: 'Allgemein' }).click(); };
  mkdirSync(join(home, 'inkscape'));
  await settings();
  await btn('Inkscape-Erweiterung einrichten').click();
  await page.getByText('Eingerichtet. Starte Inkscape neu.').waitFor();
  assert.ok(existsSync(join(home, 'inkscape/extensions/plotstudio_send.py')));
  await page.getByText('Eingerichtet. Starte Inkscape neu.').scrollIntoViewIfNeeded(); await shot('film-4-inkscape');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="80mm" viewBox="0 0 100 80"><rect x="10" y="10" width="50" height="40"/></svg>';
  assert.equal((await fetch(`${url}/open-svg?name=Aus%20Inkscape`, { method: 'POST', headers: { 'content-type': 'image/svg+xml' }, body: svg })).status, 200);
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await eventually('the drawing is there', async () => (await canvas.locator('path[data-id]').count()) === 1);
  await btn('Startseite').click();
  assert.equal((await fetch(`${url}/open-svg?name=Noch%20eine`, { method: 'POST', headers: { 'content-type': 'image/svg+xml' }, body: svg })).status, 200);
  await canvas.waitFor();
  assert.match(await page.locator('.tab.on').innerText(), /Noch eine/);
  await settings();
  await btn('Erweiterung entfernen').click(); await btn('Inkscape-Erweiterung einrichten').waitFor();
  assert.ok(!existsSync(join(home, 'inkscape/extensions/plotstudio_send.py')));
  // Embroidery: the first seam is cut, the rest is a guide. Picking a layer moves nothing, its objects unfold below it.
  const layer = (name) => page.locator('.layers > li').filter({ has: page.locator('.layer-name', { hasText: name }) }), rows = page.locator('.layer-objects button');
  await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
  const paths = await canvas.locator('path[data-id]').count();
  const chooser = page.waitForEvent('filechooser'); await canvas.focus(); await page.keyboard.press('Control+i'); await (await chooser).setFiles('test/files/applique.dst');
  await page.getByText(/Die erste Naht liegt als Schnittlinie/).waitFor();
  await eventually('cut line and embroidery', async () => (await canvas.locator('path[data-id]').count()) === paths + 2);
  const cutLine = () => canvas.locator('path[data-id]').evaluateAll((l) => l.map((p) => p.getAttribute('d')).join()), onSeam = await cutLine(), by = page.getByLabel('Kleiner oder größer');
  await by.fill('-1'); await page.keyboard.press('Enter');
  await eventually('the cut is smaller than the seam', async () => (await cutLine()) !== onSeam);
  await shot('film-5-stickdatei');
  await by.fill('0'); await page.keyboard.press('Enter');
  await eventually('and back on it', async () => (await cutLine()) === onSeam);
  await page.keyboard.press('Escape');
  await layer('Stickerei').locator('.layer-count').click();
  assert.equal(await rows.count(), 1);
  await rows.first().click();
  assert.equal(await rows.first().getAttribute('aria-pressed'), 'true');
  await page.getByText('Größe und Lage').waitFor();
  const counts = () => page.locator('.layer-count').allInnerTexts(), before = await counts(), first = page.locator('.layers > li:not(.layer-objects)').first(), name = await first.locator('.layer-name').innerText();
  await shot('film-6-ebenen');
  await first.locator('.layer-name').click();
  assert.deepEqual(await counts(), before, 'a click on a layer moves nothing');
  await layer('Stickerei').locator('.layer-count').click();
  await page.keyboard.press('Escape');
  await layer(name).locator('.layer-count').click(); await rows.first().click();
  await btn('Neue Ebene').click();
  await page.getByRole('button', { name: /^Auswahl auf „Ebene \d+“ legen$/ }).click();
  await eventually('the selection moved when told to', async () => (await layer(/^Ebene \d+$/).last().locator('.layer-count').innerText()) === '1');
  await page.getByRole('button', { name: /^Auswahl auf/ }).waitFor({ state: 'detached' });
  await shot('film-7-verschoben');
  assert.deepEqual(errors, []);
  console.log('film ok');
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages())) await p.screenshot({ path: join(shots ?? tmpdir(), 'plotstudio-film-fail.png') });
  throw e;
} finally {
  await browser.close();
  server.kill(); await gone;
  rmSync(home, { recursive: true, force: true });
}
