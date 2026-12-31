// Banners and puzzles. Drives the built app in a real browser against the virtual Cameo. Usage: npm run build && npm run test:e2e [screenshot dir]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
  const ready = async () => { await page.getByRole('tab', { name: 'Fertigen' }).click(); await page.locator('.cutbar').waitFor(); assert.equal(await page.locator('.cutbar li.error').count(), 0); };
  await page.goto(url);
  await page.locator('.canvas').waitFor();

  // A banner from a template, with a text of one's own. The source of the idea is named right there.
  await start(/^Girlanden/);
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

  // Rhinestones: the word can be typed over at once, the stones follow. A hole test brings its answer back.
  await start(/^Strass/);
  const count = async () => Number((await page.locator('.stone-count b').textContent()).match(/\d+/)[0]), stones = await count();
  await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA');
  await page.keyboard.type('Mia');
  await page.waitForFunction((n) => parseInt(document.querySelector('.stone-count b').textContent) < n, stones);
  const row = await count();
  await btn('SS6').click(); await page.waitForFunction((n) => parseInt(document.querySelector('.stone-count b').textContent) > n, row);
  await btn('Gefüllt').click(); await shot('31-strass');
  // Single stones by hand: a click sets one, dragging moves it, a larger one takes the room it needs, and typing lays them all out again.
  await btn('Steine einzeln bearbeiten').click(); await btn('Fertig').waitFor(); await page.waitForTimeout(300);
  const doc = () => page.evaluate(() => fetch('/health').then(() => document.querySelector('.stone-count').textContent));
  const holes = () => page.locator('.canvas path.stones').evaluate((p) => { const m = p.getScreenCTM(), out = []; for (const d of p.getAttribute('d').split('M').slice(1)) { const n = d.match(/-?[\d.]+/g).map(Number), x = [], y = []; for (let i = 0; i + 1 < n.length; i += 2) { x.push(n[i]); y.push(n[i + 1]); } const cx = (Math.min(...x) + Math.max(...x)) / 2, cy = (Math.min(...y) + Math.max(...y)) / 2; out.push({ x: m.a * cx + m.e, y: m.d * cy + m.f, r: (m.a * (Math.max(...x) - Math.min(...x))) / 2 }); } return out; });
  const until = async (n) => { try { await page.waitForFunction((k) => parseInt(document.querySelector('.stone-count b').textContent) === k, n); } catch { throw new Error(`${n} stones expected: ${await doc()}`); } };
  const laid = await holes(), n0 = laid.length, top = Math.min(...laid.map((q) => q.y)), left = Math.min(...laid.map((q) => q.x)), r0 = laid[0].r;
  assert.ok(r0 > 5, `stones large enough to grab: ${r0}`); await until(n0);
  await page.mouse.move(left + 60, top - 8 * r0); await page.locator('.gem-next').waitFor(); await shot('34a-stein-setzen');
  await page.mouse.click(left + 60, top - 8 * r0); await until(n0 + 1); await page.locator('.gems-on').waitFor();
  await btn('SS30').click(); await page.getByText(/1 × SS30/).waitFor();
  let now = await holes(), big = now.reduce((a, b) => (b.r > a.r ? b : a)); assert.ok(big.r > 1.8 * r0);
  // Pulled right onto another stone it stops beside it.
  const onto = now.filter((q) => q !== big)[0];
  await page.mouse.move(big.x, big.y); await page.mouse.down(); await page.mouse.move(onto.x + 2, onto.y - 3 * r0, { steps: 6 }); await page.mouse.move(onto.x + 1, onto.y, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(300); now = await holes(); big = now.reduce((a, b) => (b.r > a.r ? b : a)); assert.equal(now.length, n0 + 1);
  for (const q of now) if (q !== big) assert.ok(Math.hypot(q.x - big.x, q.y - big.y) > q.r + big.r, 'stones overlap');
  assert.ok(Math.hypot(big.x - onto.x, big.y - onto.y) < 8 * r0, 'the stone did not follow'); await shot('34b-stein-gross');
  await page.keyboard.press('Delete'); await until(n0);
  await page.mouse.move(left - 3 * r0, top - 3 * r0); await page.mouse.down(); await page.mouse.move(left + 12 * r0, top + 60 * r0, { steps: 5 }); await page.mouse.up();
  await page.getByText(/^Größe der \d+ ausgewählten Steine$/).waitFor(); await shot('34c-steine-rahmen');
  await page.keyboard.press('Delete'); await page.waitForFunction((k) => parseInt(document.querySelector('.stone-count b').textContent) < k - 3, n0);
  await btn('Fertig').click(); await page.getByText('Diese Steine sind von Hand gesetzt.').waitFor(); await shot('34d-von-hand');
  await btn('Neu anordnen').click(); await until(n0); assert.equal(await page.getByText('Diese Steine sind von Hand gesetzt.').count(), 0);
  // Every spacing that is typed shows up as it was typed, and a limit is said out loud.
  const space = page.getByLabel(/^Abstand/).first(), was = await space.inputValue(), typed = async (v, shown) => { await space.fill(v); await space.press('Enter'); await page.waitForFunction((x) => [...document.querySelectorAll('.num')].find((n) => n.textContent.startsWith('Abstand')).querySelector('input').value === x, shown); };
  await typed('0.15', '0,15'); await page.getByText('nur ein sehr schmaler Steg').waitFor(); await typed('0.25', '0,25'); assert.equal(await page.getByText('nur ein sehr schmaler Steg').count(), 0); await typed('0.50', '0,5');
  await typed('0.05', '0,1'); await page.getByText('Kleinster Wert: 0,1 mm').waitFor(); await shot('34i-abstand'); await typed(was, was); await until(n0);
  // Colours for all stones and for a single one, a size of its own, the list to order from, and plain circles.
  const dyes = (n) => page.waitForFunction((k) => document.querySelectorAll('.canvas path.stones').length === k, n), dye = (name) => page.getByRole('radio', { name, exact: true }).click();
  await btn('Eigene').click(); assert.equal(await page.getByLabel('Durchmesser der Steine').inputValue(), '3,2'); await page.waitForFunction((k) => parseInt(document.querySelector('.stone-count b').textContent) < k, n0); await shot('34e-eigene-groesse');
  await btn('SS6').click(); await until(n0);
  await dye('Rot'); await page.locator('.canvas path.stones[fill="#d4202f"]').waitFor();
  await btn('Steine einzeln bearbeiten').click(); await btn('Fertig').waitFor(); await page.waitForTimeout(300);
  const first = (await holes())[0]; await page.mouse.click(first.x, first.y); await page.getByText('Farbe des ausgewählten Steins').waitFor(); await dye('Gold'); await dyes(2); await shot('34f-steinfarbe');
  assert.equal(await page.getByRole('radio', { name: 'Gold', exact: true }).getAttribute('aria-checked'), 'true');
  await btn('Fertig').click(); await page.locator('.canvas').press('0'); await page.keyboard.press('Escape'); await page.locator('.canvas').click({ position: { x: 140, y: 560 } });
  await page.locator('.stone-list li').nth(1).waitFor(); await page.getByLabel('Für wie viele Stücke?').fill('3'); await page.keyboard.press('Enter');
  await page.waitForFunction((k) => [...document.querySelectorAll('.stone-list b')].map((b) => Number(b.textContent.replace(/\D/g, ''))).sort((x, y) => y - x).join() === [3 * (k - 1), 3].join(), n0); await shot('34g-bestellliste');
  const [order] = await Promise.all([page.waitForEvent('download'), btn('Bestellliste').click()]); assert.match(order.suggestedFilename(), /\.pdf$/); assert.equal(readFileSync(await order.path()).subarray(0, 5).toString(), '%PDF-');
  await page.locator('.canvas .stone-guide').first().click({ position: { x: 5, y: 40 }, button: 'right' }); await page.getByRole('menuitem', { name: 'In Kreise umwandeln' }).click(); await dyes(0);
  await page.getByText(/^Die Steine sind jetzt normale Kreise/).waitFor(); await shot('34h-kreise'); await page.keyboard.press('Control+z'); await dyes(2);
  await page.keyboard.press('Escape'); await page.locator('.canvas .stone-guide').first().click({ position: { x: 5, y: 40 } }); await btn('Neu anordnen').click(); await dyes(1);
  await page.locator('.canvas').press('0');
  // On the shirt and on a cap they are seen as stones, not as holes.
  await page.keyboard.press('Escape'); await page.locator('.canvas').click({ position: { x: 140, y: 560 } });
  await page.locator('.shirt-btn').click(); await page.locator('.tee-view .gems').waitFor(); await btn('Cap').click();
  await page.getByRole('img', { name: 'So sieht das Cap aus' }).locator('.gems').waitFor(); assert.equal(await page.getByLabel('Shirtgröße').count(), 0); await shot('31-cap');
  await btn('Fertig').click(); await page.getByText('Vorschau auf dem Cap').waitFor(); await page.locator('.canvas .stone-guide').first().click({ position: { x: 5, y: 40 } });
  await btn('Lochgröße testen').click(); await page.getByText('Welches Loch passt?').waitFor();
  await page.getByRole('tab', { name: 'Fertigen' }).click(); await shot('31-lochtest'); await btn('2,6 mm').click();
  await page.locator('.canvas .stones').waitFor(); await page.getByRole('tab', { name: 'Gestalten' }).click();
  await page.locator('.canvas .stone-guide').click({ position: { x: 5, y: 40 } }); assert.equal(await page.getByLabel('Lochgröße').inputValue(), '2,6');
  // They are there for a drawing with the pen, too, and one click makes a template of it.
  await page.getByRole('tab', { name: 'Fertigen' }).click(); await page.locator('.panel.cut select').first().selectOption({ label: 'Nur zeichnen (Stift)' });
  await page.getByRole('tab', { name: 'Gestalten' }).click(); await page.getByText('Ausmalen', { exact: true }).waitFor(); await page.getByText('Strasssteine', { exact: true }).waitFor();
  await page.getByRole('tab', { name: 'Fertigen' }).click(); await btn('Schablone vorbereiten').click(); await page.waitForFunction(() => document.querySelector('.panel.cut select').selectedOptions[0].textContent.startsWith('Schablonenfolie'));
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
  await page.getByRole('button', { name: /Karten/ }).click();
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
  await page.getByRole('button', { name: 'Fertig' }).click();

  // Stickers: a drawing gets a line around it, a photo is cut square, and the preview follows every change.
  await page.locator('.tabs-bar button').first().click();
  await page.locator('.makers').getByRole('button', { name: /^Sticker/ }).click();
  assert.equal(await btn('Sticker anlegen').isDisabled(), true);
  await btn('Mit Namen und Text').click(); await page.locator('.motifs').waitFor(); await btn('Eigene Bilder').click();
  const drawn = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#c8202f'; g.arc(150, 150, 100, 0, 7); g.fill(); return c.toDataURL().split(',')[1]; });
  const art = page.waitForEvent('filechooser'); await page.locator('.add-card').click(); await (await art).setFiles([{ name: 'kreis.png', mimeType: 'image/png', buffer: Buffer.from(drawn, 'base64') }, { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') }]);
  await page.getByText('Sticker: 2, Bögen: 1').waitFor();
  // Dragged in over the edge of the window: the field takes the file, and nothing stays behind of the invitation to drop.
  await page.evaluate((b64) => {
    const files = new DataTransfer(); files.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'gezogen.png', { type: 'image/png' }));
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: files })), bar = document.querySelector('.tabs-bar'), field = document.querySelector('.box-stage');
    fire(bar, 'dragover'); fire(field, 'dragover'); fire(field, 'drop'); fire(bar, 'dragover'); fire(bar, 'drop');
  }, drawn);
  await page.getByText('Sticker: 3, Bögen: 1').waitFor();
  assert.equal(await page.getByText('Loslassen zum Einfügen').count(), 0);
  await page.getByRole('button', { name: 'gezogen: entfernen' }).click();
  await page.getByText('Sticker: 2, Bögen: 1').waitFor();
  // A picture in a round sticker is moved and enlarged right there. The line around it stays.
  await btn('Rund').click();
  const grip = page.getByRole('group', { name: 'foto: Ausschnitt' }), size = () => page.evaluate(() => { const i = document.querySelector('.sheet-row defs g:first-child image'); return ['x', 'y', 'width'].map((k) => Number(i.getAttribute(k))); });
  await grip.waitFor(); const [x0, , w0] = await size(), box = await grip.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.wheel(0, -300);
  await page.waitForFunction((w) => Number(document.querySelector('.sheet-row defs g:first-child image').getAttribute('width')) > w * 1.1, w0);
  const [x1] = await size(); assert.ok(x1 < x0);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2, { steps: 3 }); await page.mouse.up();
  await page.waitForFunction((x) => Number(document.querySelector('.sheet-row defs g:first-child image').getAttribute('x')) !== x, x1);
  await shot('39-sticker-ausschnitt');
  await grip.focus(); await page.keyboard.press('0');
  await page.waitForFunction((w) => Math.abs(Number(document.querySelector('.sheet-row defs g:first-child image').getAttribute('width')) - w) < 0.01, w0);
  await btn('Kontur').click();
  await page.getByRole('button', { name: 'kreis: mehr' }).click();
  await page.getByText('Sticker: 3, Bögen: 1').waitFor();
  assert.equal(await page.locator('.sheet-row use').count(), 3);
  await page.getByRole('switch', { name: 'Einen Bogen ganz füllen' }).check({ force: true });
  await page.waitForFunction(() => document.querySelectorAll('.sheet-row use').length > 12);
  await btn('Einzeln').click(); await page.getByText('Schneidet ganz durch.').waitFor();
  await shot('38-sticker');
  const many2 = await page.locator('.sheet-row use').count();
  await btn('Sticker anlegen').click();
  await page.locator('.layers').getByText('Druck', { exact: true }).waitFor();
  assert.equal(await page.locator('.canvas image[data-id]').count(), many2);
  await ready();

  // A holder the cutter cannot read: the person says what is in it.
  await page.getByRole('button', { name: 'Werkzeughalter 2: leer' }).click();
  await page.getByRole('menuitemradio', { name: 'Stift' }).waitFor(); await shot('37-halter');
  await page.getByRole('menuitemradio', { name: 'Stift' }).click();
  await page.getByRole('button', { name: 'Werkzeughalter 2: Stift' }).click();
  await page.getByRole('menuitemradio', { name: 'Automatisch: leer' }).click();
  await page.getByRole('button', { name: 'Werkzeughalter 2: leer' }).waitFor();

  // Drawing: the pointer goes on after letting go, or the tool changes on the way. Neither may empty the window.
  const objects = () => page.locator('.canvas [data-id]').evaluateAll((l) => new Set(l.map((e) => e.getAttribute('data-id'))).size), arrive = async (n) => { for (let i = 0; i < 40 && (await objects()) !== n; i++) await page.waitForTimeout(50); assert.equal(await objects(), n); };
  await btn('Neuer Tab').click(); await arrive(0);
  let n = 0;
  const pickShape = { Rechteck: () => page.keyboard.press('r'), Kreis: () => page.keyboard.press('o'), Linie: () => page.keyboard.press('l') };
  for (const name of ['Stern', 'Herz', 'Vieleck']) pickShape[name] = async () => { await btn('Weitere Formen').click(); await page.getByRole('menuitem', { name }).click(); };
  for (const pick of Object.values(pickShape)) {
    await pick(); await page.mouse.move(330, 260); await page.mouse.down(); await page.mouse.move(400, 330, { steps: 3 }); await page.mouse.move(420, 350, { steps: 3 });
    await page.mouse.up(); for (let i = 0; i < 12; i++) await page.mouse.move(430 + 9 * i, 360 + 5 * i);
    await arrive(++n);
  }
  // Another tool on the way gives up the shape.
  await page.keyboard.press('o'); await page.mouse.move(600, 500); await page.mouse.down(); await page.mouse.move(660, 560, { steps: 3 }); await page.keyboard.press('v'); await page.mouse.move(680, 580, { steps: 3 }); await page.mouse.up();
  await page.waitForTimeout(200); await arrive(n);
  // So does Escape, a mere click still makes one of the usual size.
  await page.keyboard.press('o'); await page.mouse.move(600, 500); await page.mouse.down(); await page.mouse.move(660, 560, { steps: 3 }); await page.keyboard.press('Escape'); await page.mouse.move(680, 580); await page.mouse.up();
  await page.waitForTimeout(200); await arrive(n);
  await page.keyboard.press('o'); await page.mouse.click(620, 620); await arrive(++n);
  assert.deepEqual(errors, []);

  // Should drawing the window fail after all, it says so and comes back.
  const broken = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  let harm = true;
  await broken.routeWebSocket(/\/ws/, (ws) => { const s = ws.connectToServer(); s.onMessage((m) => ws.send(harm ? String(m).replaceAll('"objects":[', '"objects":7,"was":[') : m)); });
  await broken.goto(url);
  await broken.getByText('Die Anzeige ist hängen geblieben').waitFor(); if (shots) await broken.screenshot({ path: join(shots, '38-anzeige.png') });
  harm = false; await broken.getByRole('button', { name: 'Neu laden' }).click();
  await broken.locator('.tabs-bar').waitFor();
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
