// Drives the built app in a real browser against the virtual Cameo. Usage: npm run build && npm run test:e2e [screenshot dir]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lockedPdf, makePdf, rect, scanPage } from './pdf-files.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2], home = mkdtempSync(join(tmpdir(), 'plotstudio-e2e-')), port = 4900 + (process.pid % 90);
const server = spawn('node', ['dist/engine/cli.js', '--no-open', '--simulator', '--port', String(port)], { env: { ...process.env, PLOTSTUDIO_HOME: home }, stdio: 'inherit' });
const gone = new Promise((r) => server.once('exit', r));
const url = `http://127.0.0.1:${port}`;
for (let i = 0; i < 100; i++) { try { await fetch(`${url}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'de-DE', deviceScaleFactor: shots ? 2 : 1 });
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: [
    { tag_name: 'v99.0.0', assets: [{ name: 'PlotStudio.AppImage' }], body: 'Better cards.\n\n---\n\n**Karten** werden noch besser. <img src=x onerror=alert(1)>\n- **Rückseiten** mit eigenem Muster\n- Danke an [Snip & String](https://snip-and-string.com/), nicht [so](javascript:alert(1))\n\n## Besser\n- Der Schnitt startet schneller, `create_cards` auch' },
    { tag_name: 'v98.0.0', assets: [{ name: 'PlotStudio.AppImage' }], body: 'Older news.\n\n---\n\nWas dazwischen neu war.' }] }));
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = (n) => (shots ? page.screenshot({ path: join(shots, `${n}.png`) }) : null);
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const until = async (n) => { for (let i = 0; i < 50 && (await objects()) !== n; i++) await page.waitForTimeout(100); assert.equal(await objects(), n); };
  const objects = () => page.locator('.canvas [data-id]').count();
  const holdCommand = (type) => page.evaluate((type) => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      const msg = JSON.parse(data);
      if (msg.method !== 'dispatch' || msg.params[0]?.type !== type) return send.call(this, data);
      WebSocket.prototype.send = send;
      window.releaseCommand = () => send.call(this, data);
    };
  }, type);
  const releaseCommand = () => page.evaluate(() => { window.releaseCommand(); delete window.releaseCommand; });
  await page.goto(url);
  await page.locator('.canvas').waitFor();
  assert.equal(await page.getByText('Was möchtest du schneiden?').count(), 0, 'a blank project opens directly on the canvas');
  await shot('1-leer');

  const addText = async () => {
    await btn('Text').click();
    await page.locator('.canvas').click();
  };

  // Text
  await addText();
  await page.locator('textarea').fill('Lieblingsmensch');
  await page.waitForTimeout(500);
  await page.getByLabel('Schriftgröße').fill('38');
  await page.keyboard.press('Enter');
  await btn('Mittig aufs Material').click();
  // The slider and the field show the same distance, down to 0. The first outline is undone again.
  const reach = page.getByLabel('Abstand der Kontur'), distance = page.getByLabel('Kontur mit Abstand', { exact: false }).first();
  await reach.fill('0'); assert.equal(await distance.inputValue(), '0');
  await btn('Erstellen').first().click(); await until(2);
  await btn('Rückgängig').first().click(); await until(1);
  await page.locator('.canvas').focus(); await page.keyboard.press('ControlOrMeta+a');
  await reach.scrollIntoViewIfNeeded(); await shot('1b-kontur');
  await reach.fill('6'); assert.equal(await distance.inputValue(), '3');
  await btn('Erstellen').first().click();
  await until(2);

  // Shapes by mouse: heart, star with snapping off the text
  const box = await page.locator('.canvas').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  for (const [name, x, y] of [['Herz', cx - 170, cy - 220], ['Stern', cx + 70, cy - 220]]) {
    await btn('Weitere Formen').click();
    await page.getByRole('menuitem', { name }).click();
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 100, y + 95, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(150);
  }
  await until(4);
  await shot('2-gestalten');

  // Move, undo, redo
  const star = page.locator('.canvas [data-id]').last(), before = await star.boundingBox();
  await page.mouse.move(before.x + 50, before.y + 50); await page.mouse.down(); await page.mouse.move(before.x + 90, before.y + 260, { steps: 6 });
  const target = await star.boundingBox(), outline = page.locator('.canvas .sel-box').first(), targetBox = await outline.boundingBox();
  await holdCommand('transform');
  await page.mouse.up();
  await page.mouse.move(before.x + 120, before.y + 280);
  const samePosition = (actual, expected, message) => {
    for (const axis of ['x', 'y']) assert.ok(Math.abs(actual[axis] - expected[axis]) < 0.1, message);
  };
  samePosition(await star.boundingBox(), target, 'the released star stays put while the engine is busy');
  samePosition(await outline.boundingBox(), targetBox, 'the selection follows the released star');
  await releaseCommand();
  await page.waitForTimeout(200);
  const moved = await star.boundingBox();
  samePosition(moved, target, 'the document takes over at the same position');
  assert.ok(Math.abs(moved.x - before.x - 40) < 9, `star moved by ${moved.x - before.x}`);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
  assert.ok(Math.abs((await star.boundingBox()).x - before.x) < 1, 'undo restores the position');
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(200);

  // A typed number counts once, whether it ends with Enter or Tab, and Escape drops it.
  const wide = page.locator('.panel').getByLabel(/^Breite/).first(), was = await wide.inputValue();
  await wide.click(); await page.keyboard.type('40'); await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.equal(await wide.inputValue(), '40');
  await wide.click(); await page.keyboard.type('99'); await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.equal(await wide.inputValue(), '40');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  assert.equal(await wide.inputValue(), was);

  // Another unit changes what is shown and typed, not the design. A unit typed along wins.
  const units = async (u) => { await btn('Einstellungen').click(); await page.getByLabel('Maßeinheit').selectOption(u); await btn('Fertig').click(); };
  await units('in');
  const inches = async () => Number((await wide.inputValue()).replace(',', '.')) * 25.4;
  await page.waitForFunction(() => [...document.querySelectorAll('.num-box i')].some((i) => i.textContent === 'Zoll'));
  assert.ok(Math.abs(await inches() - Number(was.replace(',', '.'))) < 0.06, `${await inches()} instead of ${was}`);
  await wide.click(); await page.keyboard.type('5 cm'); await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.ok(Math.abs(await inches() - 50) < 0.06);
  await page.keyboard.press('Control+z');
  await shot('2b-zoll');
  await units('mm');
  await page.waitForTimeout(300);
  assert.equal(await wide.inputValue(), was);

  // Node editing turns the star into a path with ten draggable points
  await page.mouse.dblclick(moved.x + 50, moved.y + 57);
  await page.locator('[data-node]').nth(9).waitFor();
  assert.equal(await page.locator('[data-node]').count(), 10);
  await shot('3-punkte');
  const mid = async (l) => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const near = (a, b, why) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1, `${why}: ${a} instead of ${b}`);
  const corners = page.locator('[data-node]'), [tip, dent] = [await mid(corners.nth(4)), await mid(corners.nth(5))]; // at the bottom, clear of the lettering
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

  // Points near a path land on it: the pen on a corner and on a line, free with Alt. A dragged node does the same.
  await page.keyboard.press('p');
  await page.mouse.move(tip[0] + 5, tip[1] + 4);
  await page.locator('.snap.node').waitFor();
  near(await mid(page.locator('.snap')), tip, 'the mark sits on the corner');
  await shot('3a-einrasten');
  await page.mouse.down(); await page.mouse.up();
  const side = [(tip[0] + dent[0]) / 2, (tip[1] + dent[1]) / 2], len = Math.hypot(dent[0] - tip[0], dent[1] - tip[1]), across = [-(dent[1] - tip[1]) / len, (dent[0] - tip[0]) / len];
  await page.mouse.move(side[0] + across[0] * 5, side[1] + across[1] * 5);
  await page.locator('.snap.line').waitFor();
  near(await mid(page.locator('.snap')), side, 'the mark sits on the line');
  await page.keyboard.down('Alt');
  await page.mouse.move(tip[0] + 6, tip[1] + 5);
  await page.locator('.snap').waitFor({ state: 'detached' });
  await page.keyboard.up('Alt');
  const free = [tip[0] + 60, tip[1] + 60];
  await page.mouse.move(...free); await page.mouse.down(); await page.mouse.up();
  await page.keyboard.press('Enter');
  await until(6); // an open line has a second, wider one to grab it by
  await page.keyboard.press('a');
  await page.waitForFunction(() => document.querySelectorAll('[data-node]').length === 2);
  near(await mid(corners.nth(0)), tip, 'the drawing starts on the corner');
  near(await mid(corners.nth(1)), free, 'far from everything the point stays');
  await page.waitForTimeout(450); // else this counts as a double click
  await page.mouse.move(...free); await page.mouse.down(); await page.mouse.move(dent[0] + 20, dent[1] + 40, { steps: 3 }); await page.mouse.move(dent[0] + 3, dent[1] + 5, { steps: 3 });
  await page.locator('.snap.node').waitFor();
  await page.mouse.up();
  await page.waitForTimeout(200);
  near(await mid(corners.nth(1)), dent, 'the dragged node lands on the corner');
  await page.keyboard.press('Escape');
  // Switched off in the settings, points stay where they are put.
  const snapping = async () => { await btn('Einstellungen').click(); await page.getByRole('tab', { name: 'Allgemein', selected: true }).waitFor(); await page.getByRole('switch', { name: /Punkte rasten/ }).click(); await shot('3b-einrasten-aus'); await btn('Fertig').click(); };
  await snapping();
  await page.getByText(/Nahe an einem Pfad/).waitFor({ state: 'detached' });
  await page.keyboard.press('p');
  await page.mouse.move(tip[0] + 5, tip[1] + 4);
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.snap').count(), 0);
  await snapping();
  // The setting may arrive after the first move, so keep moving like a hand does.
  for (let i = 0; i < 40 && !await page.locator('.snap.node').count(); i++) { await page.mouse.move(tip[0] + 4 + i % 2, tip[1] + 4); await page.waitForTimeout(50); }
  await page.locator('.snap.node').waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  await until(4);
  await page.keyboard.press('Escape');

  const more = async () => { if (await page.locator('details.more').getAttribute('open') === null) await page.getByText('Weitere Einstellungen').click(); };
  // Cut mode: heat transfer film mirrors by itself, switching it off is caught by the check
  // A single design path can become several machine paths. Compare the styles for the same ink.
  const strokes = (ink) => page.locator(`.canvas path[stroke="${ink}"]`).evaluateAll((paths) =>
    [...new Set(paths.map((p) => {
      const s = getComputedStyle(p);
      return [s.strokeWidth, s.strokeOpacity, s.strokeLinejoin].join(' ');
    }))].sort());
  const cutInk = await page.locator('.canvas path[data-id]:not([stroke="transparent"])').first().getAttribute('stroke');
  const cutStyles = await strokes(cutInk);
  assert.ok(cutStyles.length);
  const matRect = page.locator('.canvas .mat'), designBounds = await matRect.boundingBox();
  assert.ok(designBounds);
  const modes = page.locator('.modes'), canvasTop = (await page.locator('.canvas').boundingBox()).y;
  const checkTabTop = async () => {
    assert.equal((await modes.locator('[aria-selected="true"]').boundingBox()).y, canvasTop);
    assert.equal(await modes.evaluate((bar) => getComputedStyle(bar, '::after').top), '0px');
  };
  await checkTabTop();
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.locator('.rail').waitFor({ state: 'hidden' });
  await checkTabTop();
  assert.deepEqual(await strokes(cutInk), cutStyles, 'cut contours keep their Design strokes in Make');
  for (const keys of ['Control+a', 'Meta+a']) {
    await page.keyboard.press(keys);
    assert.equal(await page.evaluate(() => getSelection().toString()), '', 'Make never selects interface text');
  }
  assert.deepEqual(await matRect.boundingBox(), designBounds);
  await page.getByRole('tab', { name: 'Gestalten' }).click();
  await page.getByRole('navigation', { name: 'Werkzeuge' }).waitFor();
  assert.equal(await page.locator('.sel-box').count(), 0, 'Make left the design selection alone');
  assert.deepEqual(await matRect.boundingBox(), designBounds);
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.getByLabel('Material', { exact: true }).selectOption('htv-smooth');
  await page.getByText('Gespiegelte Ansicht').waitFor();
  await more();
  await page.getByRole('switch', { name: /Gespiegelt schneiden/ }).click();
  await btn('Spiegeln einschalten').click();
  await page.getByText('Gespiegelte Ansicht').waitFor();
  await page.getByRole('switch', { name: /Entgitterrahmen/ }).click();
  await page.waitForTimeout(300);
  await page.getByLabel('Vorschau', { exact: true }).fill('550');
  await page.getByText(/Der Schnitt liegt [\d,]+ bis [\d,]+ mm von links/).waitFor();
  assert.ok((await page.locator('.rim text').count()) > 80, 'the mat rim is numbered');
  // The unit that the grid does not follow has a mark for every number.
  assert.equal((await page.locator('.rim path').getAttribute('d')).match(/v1\.6/g).length, 31);
  await shot('4-schneiden');
  const go = btn('Schnitt simulieren');
  await page.waitForFunction(() => !document.querySelector('.go')?.disabled);
  await go.click();
  await page.getByText('Simuliert', { exact: true }).waitFor();
  await shot('5-laeuft');
  await btn('Anhalten').click();
  await btn('Weiter').waitFor();
  await btn('Abbrechen').click();
  await page.getByText('Abgebrochen').waitFor();
  await btn('Schließen').click();

  // Material comparison
  await btn('Grob vergleichen').click();
  await page.getByText('Welches Kästchen').waitFor({ timeout: 60000 });
  await page.locator('.matrix button').first().scrollIntoViewIfNeeded();
  await page.locator('.matrix button').nth(1).click();
  await shot('6-vergleich');
  await btn('Weiter testen').click();

  // A single test: choose a spot, judge it, take over the advice, save the result as a material
  await btn('Stelle wählen').waitFor();
  const field = await page.locator('.canvas').boundingBox();
  await page.mouse.click(field.x + field.width / 2 + 40, field.y + field.height - 130);
  const spot = await page.locator('.test-figure').getAttribute('transform');
  assert.notEqual(spot, 'translate(5 5)');
  await page.getByText(/Jetzt liegt es [\d,]+ mm von links/).waitFor();
  await shot('6b-stelle');
  await btn('Ein Kästchen').click();
  await page.getByRole('button', { name: /^Nicht ganz durch/ }).click({ timeout: 30000 });
  const take = page.getByRole('button', { name: /^Kraft \d+ übernehmen/ }), force = Number(/\d+/.exec(await take.innerText())[0]);
  await shot('6c-rat');
  await take.click();
  await page.waitForTimeout(400);
  assert.equal(await page.getByRole('slider', { name: /^Kraft/ }).inputValue(), String(force));
  assert.notEqual(await page.locator('.test-figure').getAttribute('transform'), spot, 'the next test goes to a fresh spot');
  await btn('Ein Kästchen').click();
  await page.getByRole('button', { name: /^Sauber/ }).click({ timeout: 30000 });
  // Good values stay with the material; the original ones are one click away.
  await btn('Werte merken').first().click();
  await page.getByText('Gemerkt für „').waitFor();
  assert.equal(await page.getByRole('slider', { name: /^Kraft/ }).inputValue(), String(force));
  await btn('Auf Original zurücksetzen').click();
  await btn('Auf Original zurücksetzen').waitFor({ state: 'detached' });
  await page.getByRole('slider', { name: /^Kraft/ }).press('ArrowRight');
  await btn('Als neues Material').click();
  await page.getByLabel('Name des Materials').fill('Meine Folie');
  await btn('Speichern').click();
  await page.getByText('„Meine Folie“ gespeichert').waitFor();
  assert.equal(await page.getByLabel('Material', { exact: true }).locator('option:checked').innerText(), 'Meine Folie');

  // A design wider than the mat is spread over several sheets.
  await page.getByRole('button', { name: 'Neuer Tab' }).click();
  await page.getByRole('button', { name: 'Weitere Formen' }).click();
  await page.getByRole('menuitem', { name: 'Herz' }).click();
  await page.mouse.move(400, 300); await page.mouse.down(); await page.mouse.move(520, 420, { steps: 3 }); await page.mouse.up();
  await page.getByRole('button', { name: 'Projekt', exact: true }).click();
  assert.equal(await page.getByRole('menuitem', { name: 'Neues Projekt' }).count(), 0, 'the menu in the tab is about this project only');
  await page.getByRole('menuitem', { name: 'Auf mehrere Bögen teilen' }).click();
  await page.getByText('Das Motiv passt auf einen Bogen.').waitFor();
  await page.getByLabel('Breite des fertigen Motivs').fill('700');
  await page.getByLabel('Breite des fertigen Motivs').press('Enter');
  await page.getByRole('button', { name: /^[78] Bögen anlegen$/ }).waitFor();
  await shot('6d-teilen');
  await page.getByLabel('Blatt').selectOption('none');
  await btn('3 Bögen anlegen').click();
  await page.getByText('3 Bögen, jeder in einem eigenen Tab.', { exact: false }).waitFor();
  await page.locator('.tabs-bar').getByText('3/3').waitFor();
  await shot('6e-bogen');
  for (const n of [3, 2, 1]) await btn(`Unbenannt ${n}/3 schließen`).click();
  await btn('Unbenannt schließen').last().click();
  await btn('Unbenannt schließen').nth(1).waitFor({ state: 'detached' });

  // Tracing a picture
  await page.getByRole('tab', { name: 'Gestalten' }).click();
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 500; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 500); g.fillStyle = '#e0452f'; g.beginPath(); g.ellipse(300, 260, 190, 170, 0, 0, 7); g.fill(); g.fillStyle = '#fff'; for (const [x, y] of [[230, 220], [370, 210], [300, 310], [200, 310], [390, 320]]) { g.beginPath(); g.arc(x, y, 28, 0, 7); g.fill(); } g.fillStyle = '#2b7a3d'; g.fillRect(285, 40, 30, 70); return c.toDataURL().split(',')[1]; });
  writeFileSync(join(home, 'pilz.png'), Buffer.from(png, 'base64'));
  const n = await objects(), chooser = page.waitForEvent('filechooser');
  await page.getByRole('navigation').getByRole('button', { name: 'Importieren (SVG, PDF, PNG …)' }).click();
  await (await chooser).setFiles(join(home, 'pilz.png'));
  await page.getByText('Nach Farben').click();
  await page.waitForTimeout(400);
  await shot('7-bild');
  await btn('Einfügen').click();
  await page.locator('dialog').waitFor({ state: 'detached' });
  assert.ok((await objects()) >= n + 2, 'one object per colour');

  // PDF: choose a page with the keyboard, a scanned page goes on to the tracing, a protected file explains itself
  const scan = scanPage(), bring = async (name, data) => {
    writeFileSync(join(home, name), data);
    const c = page.waitForEvent('filechooser');
    await page.getByRole('navigation').getByRole('button', { name: 'Importieren (SVG, PDF, PNG …)' }).click();
    await (await c).setFiles(join(home, name));
  };
  const template = makePdf([{ content: 'BT /F1 24 Tf 60 700 Td (Anleitung) Tj ET' }, { content: `1 g ${rect(0, 0, 210, 297)} f 1 0 0 RG ${rect(30, 40, 120, 80)} S 0 0 1 rg ${rect(60, 60, 30, 30)} f` }, scan.page, { content: '' }], scan.objects);
  const p = await objects(), size = (name, at = page) => at.locator('label.num', { hasText: new RegExp(`^${name}`) }).locator('input').inputValue();
  await bring('Vorlage.pdf', template);
  await btn('Seite 2 einfügen').waitFor();
  assert.equal(await page.getByRole('radio', { name: 'Seite 4' }).isDisabled(), true, 'an empty page cannot be chosen');
  await shot('7b-pdf-seiten');
  assert.equal(await page.getByRole('radio', { name: 'Seite 2' }).evaluate((x) => x === document.activeElement), true, 'the suggested page has the focus');
  await page.keyboard.press('Enter');
  await until(p + 2);
  assert.equal(await size('Breite'), '120');
  assert.equal(await size('Links'), '30');
  await bring('Vorlage.pdf', template);
  await page.getByRole('radio', { name: 'Seite 2' }).press('ArrowRight');
  await btn('Seite 3 einfügen').click();
  await page.getByText('Nach Farben').waitFor();
  assert.equal(await size('Breite', page.locator('dialog')), '100', 'a scan starts at its true width');
  await btn('Einfügen').click();
  await page.locator('dialog').waitFor({ state: 'detached' });
  await until(p + 3);
  await bring('Geheim.pdf', lockedPdf('geheim', `${rect(10, 10, 10, 10)} f`));
  await page.getByText(/mit einem Passwort geschützt/).waitFor();

  // Two colours on a leftover piece, one run each
  await page.evaluate(async () => {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    await new Promise((r) => { ws.onopen = r; });
    let id = 0;
    const call = (method, params) => new Promise((ok, no) => { const n = ++id, on = (e) => { const m = JSON.parse(e.data); if (m.id !== n) return; ws.removeEventListener('message', on); m.error ? no(new Error(JSON.stringify(m.error))) : ok(m.result); }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: n, method, params })); });
    await call('dismiss');
    await call('new', { name: 'Zwei Farben' });
    const { created: [red] } = await call('dispatch', [{ type: 'layer.add', layer: { name: 'Rot', color: '#d8342c' } }]);
    await call('dispatch', [
      { type: 'job', patch: { overrides: { speed: 30 } } },
      { type: 'layer.update', id: 'cut', patch: { name: 'Blau', color: '#2456c7' } },
      { type: 'add', objects: [{ type: 'shape', layerId: 'cut', shape: { kind: 'rect', w: 60, h: 40, radius: 6 }, matrix: [1, 0, 0, 1, 180, 120] }] },
      { type: 'add', objects: [{ type: 'shape', layerId: red, shape: { kind: 'ellipse', w: 24, h: 24 }, matrix: [1, 0, 0, 1, 198, 128] }] },
    ]);
    ws.close();
  });
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  assert.ok(await page.getByRole('radio', { name: /^Alles in einem Durchgang/ }).isChecked());
  await btn('Ebene für Ebene').click();
  await page.waitForFunction(() => [...document.querySelectorAll('input[name=separate]')][1].checked);
  await page.getByRole('radio', { name: /^Blau/ }).waitFor();
  await page.getByText('Reststück verwenden').click();
  await page.getByText('Zeig zuerst, wo dein Reststück liegt.').waitFor();
  assert.ok(await page.locator('.go').isDisabled(), 'nothing is cut before the place is known');
  const mat = await page.locator('.canvas .no-sheet').boundingBox(), mm = mat.width / 304.8;
  await page.mouse.move(mat.x + 30 * mm, mat.y + 40 * mm); await page.mouse.down(); await page.mouse.move(mat.x + 130 * mm, mat.y + 120 * mm, { steps: 6 });
  await shot('10-rest-aufziehen');
  await page.mouse.up();
  await page.waitForTimeout(300);
  // The same piece shown with the cutter: arrows, a click on the mat, two corners, then back to what was drawn
  const drawnAt = await page.locator('.canvas .sheet').boundingBox();
  await btn('Mit dem Plotter').click();
  await btn('Zum Nullpunkt fahren').click();
  await page.getByText('Steht 0 mm von links und 0 mm von oben.').waitFor();
  assert.ok(await page.locator('.pointer .head').isVisible());
  await btn('Nach rechts').click(); await page.getByText('Steht 10 mm von links').waitFor();
  await page.keyboard.press('ArrowDown'); await page.getByText('und 10 mm von oben.').waitFor();
  await page.getByRole('radio', { name: '1 mm', exact: true }).click();
  await page.keyboard.press('ArrowLeft'); await page.getByText('Steht 9 mm von links').waitFor();
  await page.mouse.click(mat.x + 30 * mm, mat.y + 40 * mm);
  await page.getByText(/^Steht (29|30|31) mm von links und (39|40|41) mm von oben/).waitFor();
  await btn('Ecke 1 ist hier').click();
  await page.mouse.click(mat.x + 130 * mm, mat.y + 120 * mm);
  await page.getByText(/^Steht (129|130|131) mm von links/).waitFor();
  await btn('Ecke 2 ist hier').click();
  await page.waitForTimeout(300);
  await shot('10b-mit-dem-plotter');
  const shownAt = await page.locator('.canvas .sheet').boundingBox();
  for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(shownAt[k] - drawnAt[k]) < 2.5 * mm, 'the piece shown with the cutter lies where it was drawn');
  await btn('Zu Ecke 1 fahren').click();
  await page.getByText(/^Steht (29|30|31) mm von links/).waitFor();
  await page.locator('.locate').getByRole('button', { name: 'Fertig', exact: true }).click();
  await page.getByText('Maße eintippen').click();
  assert.ok(Math.abs(Number((await page.getByLabel('Von links').inputValue()).replace(',', '.')) - 30) <= 1, 'the scrap starts where it was drawn');
  await btn('Motiv hineinsetzen').click();
  await page.waitForTimeout(400);
  assert.equal(await btn('Motiv hineinsetzen').count(), 0);
  await shot('11-farbe-1');
  await btn('„Blau“ simulieren').click();
  await btn('Weiter: Rot').click({ timeout: 60000 });
  await btn('„Rot“ simulieren').waitFor();
  await shot('12-farbe-2');
  await btn('„Rot“ simulieren').click();
  await page.getByText(/^Alle Farben sind geschnitten/).waitFor({ timeout: 60000 });
  await shot('13-fertig');
  // One part again: click it on the mat, everything else stays out
  await btn('Schließen').click();
  await more();
  await page.getByText('Nur einzelne Teile').click();
  await page.getByText('Klicke auf der Matte die Teile an').waitFor();
  const part = await page.locator('.left-out').last().boundingBox();
  await page.mouse.click(part.x + part.width / 2, part.y + part.height / 2);
  await page.getByText(/^1 von 2 Objekten gewählt/).waitFor();
  await shot('15-teile');
  await btn('Teile simulieren').click();
  await page.getByText('Simulation fertig').waitFor({ timeout: 30000 });
  await btn('Schließen').click();
  await page.getByText('Nur einzelne Teile').click();

  // Position: the cross was measured 1.5 mm too far right
  const calibrate = async () => { await btn('Einstellungen').click(); await page.getByRole('tab', { name: 'Kalibrieren' }).click(); };
  await calibrate();
  await btn('Messkreuz schneiden').click();
  const left = page.getByLabel('Gemessen von links');
  await left.waitFor({ timeout: 30000 });
  await left.fill(String(Number((await left.inputValue()).replace(',', '.')) + 1.5).replace('.', ','));
  await left.press('Enter');
  await page.getByText('PlotStudio schneidet künftig 1,5 mm nach links.').waitFor();
  await shot('16-position');
  await btn('Korrektur übernehmen').click();
  await calibrate();
  await page.getByText(/^Korrektur aktiv: 1,5 mm nach links/).waitFor();
  await btn('Korrektur entfernen').click();
  await page.getByText(/^Schneide ein Kreuz/).waitFor();
  await btn('Fertig').click();

  await page.getByRole('tab', { name: 'Gestalten' }).click();
  await page.waitForTimeout(300);
  await shot('14-gestalten-rest');

  // QR code for a Wi-Fi network
  await btn('Weitere Formen').click();
  await page.getByRole('menuitem', { name: 'QR-Code' }).click();
  await btn('WLAN').click();
  await page.getByLabel('Name des WLANs').fill('Gäste');
  await page.getByLabel('Passwort').fill('geheim;123');
  await shot('17-qr');
  const had = await objects();
  await btn('Einfügen').click();
  await until(had + 1);

  // Tabs, context menu, start page
  const tabs = page.locator('.tabs-bar'), item = (name) => page.getByRole('menuitem', { name }), all = await objects();
  const canvas = page.locator('.canvas'), empty = { position: { x: 60, y: 60 }, button: 'right' };
  await canvas.click(empty);
  await item('Alles auswählen').click();
  const text = page.locator('.canvas [data-id]').first();
  await text.click({ button: 'right', force: true });
  await item('Gruppieren').waitFor();
  assert.equal(await item('Text bearbeiten').count(), 0);
  await shot('18-kontextmenue');
  await item('Kopieren').click();
  await tabs.getByRole('button', { name: 'Neuer Tab' }).click();
  await until(0);
  await canvas.click(empty);
  await item('Einfügen').click();
  await until(all);
  await page.keyboard.press('Control+z');
  await until(0);
  await page.evaluate(() => dispatchEvent(new ClipboardEvent('paste')));
  await until(all);
  await page.keyboard.press('Control+z');
  await until(0);

  // The rear circle's right edge is inside the front circle, clear of its handles.
  for (const dx of [0, 45]) {
    await btn('Kreis').click();
    await page.mouse.move(cx - 100 + dx, cy - 70);
    await page.mouse.down();
    await page.mouse.move(cx + 40 + dx, cy + 70, { steps: 4 });
    // Hold the add command until the mouse moves again. The preview must already be gone.
    if (dx) await holdCommand('add');
    await page.mouse.up();
    if (dx) {
      await page.mouse.move(cx + 55 + dx, cy + 80);
      assert.equal(await canvas.locator('.preview').count(), 0);
      assert.equal(await objects(), 1);
      await releaseCommand();
    }
    await until(dx ? 2 : 1);
  }
  const arrange = page.locator('.panel section').filter({ has: page.getByRole('heading', { name: 'Anordnen', exact: true }) });
  await arrange.getByRole('button', { name: 'Alle anordnen' }).waitFor();
  const nestOptions = btn('Anordnung einstellen'), nestRotation = arrange.getByRole('switch', { name: /Drehen erlauben/ });
  await nestOptions.click();
  assert.equal(await nestRotation.isChecked(), true);
  const pop = await arrange.locator('[popover]').boundingBox(), trigger = await nestOptions.boundingBox();
  assert.ok(Math.abs(pop.x + pop.width - trigger.x - trigger.width) < 1, 'nest options align with the arrow');
  await arrange.getByLabel('Teileabstand').fill('4');
  await arrange.getByLabel('Teileabstand').press('Enter');
  await nestRotation.click();
  await page.keyboard.press('Escape');
  await arrange.locator('[popover]').waitFor({ state: 'hidden' });
  assert.equal(await btn('Alle anordnen').locator('small').innerText(), '4 mm');
  assert.equal(await page.locator('.row3').getByLabel(/^Abstand/).inputValue(), '2');
  await canvas.focus();
  await page.keyboard.press('Control+a');
  await btn('Platz sparen').waitFor();
  // The same in the context menu, for the selection and for everything
  const spots = () => canvas.locator('[data-id]').evaluateAll((l) => l.map((e) => JSON.stringify(e.getBoundingClientRect())).join());
  const entry = (name) => page.getByRole('menuitem', { name, exact: true }), unpacked = await spots();
  await canvas.locator('path[data-id]').first().click({ button: 'right', force: true });
  await entry('Platz sparen').click();
  for (let i = 0; i < 60 && (await spots()) === unpacked; i++) await page.waitForTimeout(50);
  assert.notEqual(await spots(), unpacked);
  await canvas.focus();
  await page.keyboard.press('Control+z');
  for (let i = 0; i < 60 && (await spots()) !== unpacked; i++) await page.waitForTimeout(50);
  assert.equal(await spots(), unpacked);
  await page.keyboard.press('Escape');
  await arrange.getByRole('button', { name: 'Alle anordnen' }).waitFor();
  await canvas.click({ position: { x: 60, y: 60 }, button: 'right' });
  await entry('Alle anordnen').waitFor();
  await page.keyboard.press('Escape');
  await canvas.focus();
  await page.keyboard.press('Control+a');
  assert.equal(await page.evaluate(() => getSelection().toString()), '');
  await nestOptions.click();
  assert.equal(await nestRotation.isChecked(), false);
  assert.equal(await arrange.getByLabel('Teileabstand').inputValue(), '4');
  await nestOptions.click();
  await page.keyboard.press('Escape');

  // Only the tint changes. Both the stroke and the interior stay selectable.
  const circle = canvas.locator('path[data-id]').first();
  const cutFill = page.getByRole('switch', { name: /Schnittflächen einfärben/ });
  const appearance = async () => {
    await btn('Einstellungen').click();
    await page.getByRole('tab', { name: 'Darstellung' }).click();
  };
  assert.equal(await circle.getAttribute('fill'), 'none');
  await appearance();
  assert.equal(await cutFill.isChecked(), false);
  assert.equal(await cutFill.evaluate((input) => input.closest('section').querySelector('h3').textContent), 'Arbeitsfläche');
  await cutFill.click();
  await canvas.locator('path[data-id][fill-opacity="0.14"]:not([fill="none"])').first().waitFor();
  assert.equal(await circle.getAttribute('fill'), await circle.getAttribute('stroke'));
  await btn('Fertig').click();
  await appearance();
  assert.equal(await cutFill.isChecked(), true);
  await cutFill.click();
  await canvas.locator('path[data-id][fill="none"]').first().waitFor();
  await btn('Fertig').click();
  const rear = await canvas.locator('[data-id]').first().boundingBox(), front = await canvas.locator('[data-id]').last().boundingBox();
  const frame = canvas.locator('.sel-box').first();
  await page.mouse.click(rear.x + rear.width, rear.y + rear.height / 2);
  const rearFrame = await frame.boundingBox();
  assert.ok(Math.abs(rearFrame.x - rear.x) < 3, 'a visible stroke wins over the interior above it');
  await page.mouse.click(front.x + front.width / 2, front.y + front.height / 2);
  const frontFrame = await frame.boundingBox();
  assert.ok(Math.abs(frontFrame.x - front.x) < 3, 'the centre still selects the front circle');

  // Measure frame against frame so the stroke width cancels out.
  const bothWidth = frontFrame.x + frontFrame.width - rearFrame.x;
  // The same rectangle encloses the rear circle and crosses the front one.
  const startBox = [rear.x - 15, rear.y - 15], endBox = [rear.x + rear.width + 15, rear.y + rear.height + 15];
  for (const [from, to, crossing] of [[startBox, endBox, false], [endBox, startBox, true]]) {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 4 });
    assert.equal(await canvas.locator('.marquee').getAttribute('stroke-dasharray'), crossing ? '6 4' : null);
    await page.mouse.up();
    const width = crossing ? bothWidth : rearFrame.width;
    assert.ok(Math.abs((await frame.boundingBox()).width - width) < 1, 'drag direction changes which circles are selected');
  }

  // Leaving node editing on empty canvas must allow selecting and editing the group again without Escape.
  await btn('Gruppieren').click();
  await btn('Gruppe lösen').waitFor();
  const clickAway = () => page.mouse.click(rear.x - 50, rear.y - 30);
  await clickAway();
  await frame.waitFor({ state: 'detached' });
  for (const x of [front.x + front.width - 20, rear.x + 35]) {
    await page.mouse.click(rear.x + 20, rear.y + rear.height / 2);
    assert.ok(Math.abs((await frame.boundingBox()).width - bothWidth) < 1, 'the frame spans both circles');
    await page.mouse.dblclick(x, rear.y + rear.height / 2);
    await corners.first().waitFor();
    await clickAway();
    await corners.first().waitFor({ state: 'detached' });
  }
  await page.keyboard.press('Control+z');
  await page.keyboard.press('ControlOrMeta+a');
  await btn('Gruppieren').waitFor();
  await page.keyboard.press('Control+z'); await until(1);
  await page.keyboard.press('Control+z'); await until(0);

  await addText();
  await page.locator('textarea').fill('Katzen');
  await until(1);
  await tabs.getByRole('button', { name: 'Unbenannt', exact: true }).last().dblclick();
  await page.getByLabel('Projektname').fill('Aufkleber');
  await page.keyboard.press('Enter');
  await tabs.getByRole('button', { name: 'Aufkleber', exact: true }).waitFor();
  await page.locator('.canvas [data-id]').click({ button: 'right' });
  await item('Text bearbeiten').waitFor();
  assert.equal(await item('Gruppieren').count(), 0);
  await shot('19-kontextmenue-text');
  await item('Text bearbeiten').click();
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA');
  const homeTab = btn('Startseite');
  await homeTab.click();
  assert.equal(await homeTab.getAttribute('aria-current'), 'page');
  assert.equal(await tabs.locator('nav [aria-current]').count(), 0);
  const homeBox = await homeTab.boundingBox();
  assert.equal(homeBox.y + homeBox.height, (await page.locator('.home').boundingBox()).y);
  assert.equal(await page.locator('.update .news-open').textContent(), 'Version 99.0.0 ist da');
  await shot('update');
  await btn('Hinweis schließen').click();
  assert.equal(await page.locator('.update').count(), 0);
  await btn('Aufkleber öffnen').waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.project img')].every((i) => i.complete && i.naturalWidth > 0));
  await shot('20-startseite');
  await btn('Mehr zu Aufkleber').click();
  await item('Umbenennen').click();
  await page.getByLabel('Projektname').fill('Katzen');
  await page.keyboard.press('Enter');
  await btn('Mehr zu Katzen').click();
  await item('Duplizieren').click();
  await btn('Mehr zu Katzen Kopie').click();
  await item('Löschen').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
  await btn('Katzen Kopie öffnen').waitFor({ state: 'detached' });
  await btn('Zwei Farben öffnen').click();
  await until(all);
  assert.equal(await homeTab.getAttribute('aria-current'), null);
  assert.equal(await tabs.locator('nav [aria-current]').count(), 1);
  await btn('Katzen schließen').click();
  // Both in the same instant, before the window hears that the first one is gone.
  await page.evaluate(() => { for (const n of ['Unbenannt', 'Zwei Farben']) document.querySelector(`[aria-label="${n} schließen"]`).click(); });
  await btn('Zwei Farben öffnen').waitFor(); // the last tab leads to the start page
  await page.reload();
  await btn('Zwei Farben öffnen').click();
  await until(all);

  await page.locator('.tabs-bar .machine .state').click(); // the cutter in the top bar leads to its own page of the settings
  await page.getByRole('tab', { name: 'Plotter', selected: true }).waitFor();
  await page.locator('.version', { hasText: `PlotStudio ${createRequire(import.meta.url)('../package.json').version}` }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Einen Kaffee ausgeben' }).getAttribute('href'), 'https://buymeacoffee.com/plotstudio');
  await shot('8-einstellungen');
  await btn('Lizenzen').click();
  for (const x of ['GNU GENERAL PUBLIC LICENSE', 'react-dom', 'Boost Software License', 'tiny-skia', 'pacifico']) await page.locator('.licenses', { hasText: x }).waitFor();
  await shot('8-lizenzen');
  await btn('Zurück').click();
  await page.getByRole('tab', { name: 'Darstellung' }).click();
  const green = await page.evaluate(() => getComputedStyle(document.querySelector('.mat')).fill);
  const tint = page.locator('.swatches input[type=color]');
  await tint.fill('#e1ff75');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.mat')).fill === 'rgb(225, 255, 117)');
  assert.equal(await page.locator('.rim text').first().evaluate((el) => getComputedStyle(el).fill), 'rgb(22, 33, 31)');
  await tint.fill('#152333');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.mat')).fill === 'rgb(21, 35, 51)');
  assert.equal(await page.locator('.rim text').first().evaluate((el) => getComputedStyle(el).fill), 'rgb(255, 255, 255)');
  await page.getByRole('radio', { name: 'Blau' }).click();
  await page.waitForFunction((g) => getComputedStyle(document.querySelector('.mat')).fill !== g, green);
  await page.waitForTimeout(500); // stored a moment after the last change
  await page.reload();
  await page.waitForFunction((g) => { const m = document.querySelector('.mat'); return m && getComputedStyle(m).fill !== g; }, green);
  await btn('Einstellungen').click();
  await page.getByRole('tab', { name: 'Darstellung' }).click();
  await shot('look');
  await page.getByRole('radio', { name: 'Mattengrün' }).click();
  await page.waitForFunction((g) => getComputedStyle(document.querySelector('.mat')).fill === g, green);
  await page.getByRole('radio', { name: 'Dunkel' }).click();
  await page.getByRole('tab', { name: 'Allgemein' }).click();
  await page.locator('.version', { hasText: '99.0.0 ist da' }).waitFor();
  // What is new comes first, then the download page. Nothing from the notes runs as HTML.
  await page.locator('.version .link', { hasText: '99.0.0 ist da' }).click();
  await page.getByRole('heading', { name: 'Neu in Version 99.0.0' }).waitFor();
  assert.deepEqual(await page.locator('.news h3').allTextContents(), ['Version 99.0.0', 'Version 98.0.0']);
  assert.equal(await page.locator('.news img').count(), 0);
  assert.deepEqual(await page.locator('.news a').evaluateAll((l) => l.map((a) => a.href)), ['https://snip-and-string.com/']);
  assert.equal(await page.locator('.coffee a').getAttribute('href'), 'https://buymeacoffee.com/plotstudio');
  await page.waitForTimeout(250); await shot('neuerungen');
  await page.evaluate(() => { window.open = (u) => { window.opened = u; return null; }; });
  await page.getByRole('button', { name: 'Zum Download' }).click();
  assert.match(await page.evaluate(() => window.opened), /releases\/tag\/v99\.0\.0$/);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('tab', { name: 'Allgemein' }).click();
  await page.getByRole('switch', { name: /Neue Versionen melden/ }).click();
  await page.locator('.version', { hasText: '99.0.0' }).waitFor({ state: 'detached' });
  await btn('Fertig').click();
  await page.waitForTimeout(300);
  await shot('9-dunkel');
  // Labels: a list of names becomes a printable sheet, and the name on a label can still be changed.
  await page.getByRole('button', { name: 'Startseite', exact: true }).click();
  await page.getByRole('button', { name: /^Sticker und Etiketten/ }).click();
  await page.getByRole('button', { name: 'Mit Namen und Text' }).click();
  await page.getByLabel('Texte, einer pro Zeile').fill('Karen\nPaul\nOma Jutta');
  await btn('Weihnachten').click();
  await btn('Schlagzeug').click();
  await btn('Schneekugel').click();
  await page.waitForTimeout(500);
  await btn('Oma Jutta: Motiv tauschen').click();
  await btn('Farbe').click();
  await btn('Tiere').click();
  await btn('Katze').waitFor();
  await page.waitForTimeout(500);
  await shot('21-schilder');
  await btn('Vorrat und Pflanzen').click();
  await btn('Glas: Erdbeere').click();
  await page.getByLabel('Zweite Zeile, z. B. das Jahr').fill('2026');
  await page.waitForTimeout(500);
  await shot('21b-glaeser');
  await btn('Glas: Erdbeere').click();
  await btn('Karen: mehr').click();
  await btn('4 Stück anlegen').click();
  await until(12);
  const label = await page.locator('.canvas [data-id]').last().boundingBox();
  await page.mouse.click(label.x + label.width / 2, label.y + label.height / 2);
  assert.equal(await page.locator('textarea[aria-label="Text"]').inputValue(), 'Oma Jutta');
  assert.equal(await page.locator('.canvas image[data-id]').count(), 4, 'the motifs are in colour');
  await shot('22-schilder-bogen');
  await page.getByText('Stege für Schablonen').click();
  await page.getByLabel('Breite der Stege').waitFor();
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.locator('.cutbar li.error').waitFor({ state: 'detached' });

  // A shirt from a template: text, motif and colours change the preview, the project has one layer per film.
  await page.locator('.tabs-bar button').first().click();
  await page.getByRole('button', { name: /^T-Shirts/ }).click();
  await page.locator('.tees button', { hasText: 'Für Mama' }).click();
  await page.getByLabel('Zeile 2').fill('Oma');
  await page.getByText('2 Folien: Weiß, Rot').waitFor();
  await btn('Fläche').click();
  await page.getByRole('radio', { name: 'Weiß' }).last().click();
  await page.getByText('Eine Folie: Weiß').waitFor();
  await page.getByRole('radio', { name: 'Lila' }).click();
  await page.getByText('2 Folien: Weiß, Lila').waitFor();
  await shot('24b-shirt');
  await btn('Projekt anlegen').click();
  await page.locator('.layers').getByText('Lila').waitFor();
  await page.locator('.shirt-btn').click();
  await btn('Rücken').click();
  await btn('Fertig').click();
  await page.locator('.shirt-btn', { hasText: 'Rücken' }).waitFor();
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.locator('.cutbar li.error').waitFor({ state: 'detached' });
  await page.getByText('Überlappungen aussparen').click();
  await page.getByLabel('Rand unter der oberen Folie').waitFor();
  await btn('Anleitung').click();
  assert.equal(await page.locator('.steps li:has(i)').count(), 2, 'one step per film');
  await shot('24c-pressen');
  await btn('Fertig').click();

  // A motif from the collection, then a name and a number for two shirts.
  await page.getByRole('tab', { name: 'Gestalten' }).click();
  const onShirt = await objects();
  await btn('Motive').click();
  await page.getByRole('searchbox').fill('fussball');
  await btn('Fußball').click();
  await until(onShirt + 1);
  await page.locator('.tabs-bar button').first().click();
  await page.getByRole('button', { name: /^T-Shirts/ }).click();
  await page.getByRole('tab', { name: 'Namen und Nummern' }).click();
  await page.getByLabel('Name, Nummer, Größe').fill('Emma, 7, 128\nJana, 23, M');
  await btn('2 Shirts anlegen').click();
  await page.locator('.tabs-bar').getByText('Trikot Emma 7').waitFor();
  // The same from the roll: one piece without a mat, and every shirt has its own preview.
  await page.locator('.tabs-bar button').first().click();
  await page.getByRole('button', { name: /^T-Shirts/ }).click();
  await page.getByRole('tab', { name: 'Namen und Nummern' }).click();
  await page.getByLabel('Name, Nummer, Größe').fill('Laurenz, 10, XS\nPeter, 1, XS\nKaren, 2, 128');
  await page.locator('label.field', { hasText: 'Von der Rolle' }).locator('select').selectOption('none');
  await btn('3 Shirts anlegen').click();
  await page.getByText(/3 Shirts brauchen .* m Folie/).waitFor();
  await page.locator('.shirt-btn', { hasText: '3 Shirts' }).click();
  await page.getByRole('button', { name: /^Peter 1/ }).click();
  await page.getByLabel('Shirtgröße').selectOption('M');
  await page.getByRole('button', { name: /^Peter 1 M/ }).waitFor();
  await shot('24d-team-vorschau');
  await btn('Fertig').click();

  // A folded box: sizes that cannot work are explained, the rest becomes a project with folds and outline.
  await page.locator('.tabs-bar button').first().click();
  await page.getByRole('button', { name: /^Schachteln/ }).click();
  await page.locator('.box-kinds button', { hasText: 'Tragebox' }).click();
  await page.getByLabel('Tiefe').fill('120');
  await page.getByLabel('Tiefe').press('Enter');
  await page.getByText('darf die Tiefe nicht größer sein').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Schachtel anlegen' }).isDisabled(), true);
  await page.getByLabel('Tiefe').fill('45');
  await page.getByLabel('Tiefe').press('Enter');
  await page.getByRole('button', { name: 'Herz', exact: true }).click();
  await shot('23-schachteln');
  await page.getByRole('button', { name: 'Schachtel anlegen' }).click();
  await page.locator('.layers').getByText('Falzen').waitFor();
  await page.locator('.layers').getByText('Kontur').waitFor();
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.locator('.cutbar li.error').waitFor({ state: 'detached' });
  await shot('24-schachtel-schneiden');

  // The report for testers opens from the settings and goes to the clipboard.
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('tab', { name: 'Plotter' }).click();
  await page.getByText('Bericht über Plotter und System erstellen').click();
  await page.locator('pre.facts', { hasText: 'PlotStudio: ' }).waitFor();
  assert.match(await page.locator('pre.facts').innerText(), /Cutter: .*nothing was really cut/);
  await shot('26-bericht');
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Fertig' }).click();

  // With pattern and name: too large for the marks at first, shrunk with one click, then ready to print and cut.
  await page.locator('.tabs-bar button').first().click();
  await page.getByRole('button', { name: /^Schachteln/ }).click();
  await page.locator('.box-form').getByLabel(/^Höhe/).fill('260');
  await page.locator('.box-form').getByLabel(/^Höhe/).press('Enter');
  await page.getByRole('button', { name: 'Herzen', exact: true }).click();
  await page.getByLabel('Name auf der Schachtel').fill('Mia');
  await page.getByRole('button', { name: /^Verkleinern auf/ }).click();
  await page.locator('.box-sheets .cut.printed').waitFor();
  await shot('25-schachtel-bedruckt');
  await page.getByRole('button', { name: 'Schachtel anlegen' }).click();
  await page.locator('.layers').getByText('Muster').waitFor();
  assert.equal(await page.locator('.canvas image[data-id]').count(), 1);
  assert.equal(new Set(await page.locator('.canvas [data-id]').evaluateAll((l) => l.map((e) => e.dataset.id))).size, 4, 'pattern, name, folds and outline');
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.locator('.cutbar li.error').waitFor({ state: 'detached' });

  // An envelope written with the pen, only with the keyboard in the font list. The hint moves the writing off the cutting layer.
  await page.locator('.tabs-bar').getByRole('button', { name: 'Neuer Tab' }).click();
  await page.getByLabel('Größe').selectOption({ label: 'Umschlag DL' });
  await addText();
  await page.locator('textarea').fill('Käthe Groß\nWeg 5');
  const fontBox = page.getByLabel('Schriftart suchen');
  await fontBox.fill('capitol');
  await fontBox.press('ArrowDown');
  await fontBox.press('Enter');
  await page.getByText('Diese Schrift ist zum Schreiben mit dem Stift.').waitFor();
  assert.equal(await fontBox.inputValue(), 'Capitol');
  assert.equal(await page.getByText('Buchstaben verschmelzen').count(), 0);
  await page.getByRole('button', { name: 'Mit dem Stift zeichnen' }).click();
  await page.getByText('Diese Schrift ist zum Schreiben mit dem Stift.').waitFor({ state: 'detached' });
  assert.equal(await page.getByText('Ausmalen').count(), 0, 'single lines have nothing to colour in');
  await page.getByRole('button', { name: 'Mittig aufs Material' }).click();
  await fontBox.fill('pacifico');
  await fontBox.press('Enter');
  const colourIn = page.getByRole('switch', { name: /Ausmalen/ });
  await colourIn.focus();
  await colourIn.press('Space');
  await page.locator('.pen-fill').waitFor();
  const linesAt = await page.locator('.pen-fill').getAttribute('d');
  await page.getByLabel(/^Abstand/).first().fill('2');
  await page.getByLabel(/^Abstand/).first().press('Enter');
  await page.waitForFunction((d) => document.querySelector('.pen-fill').getAttribute('d').length < d, linesAt.length);
  await page.getByRole('button', { name: 'Ringe', exact: true }).click();
  await page.getByLabel('Winkel').waitFor({ state: 'detached' });
  const penInk = await page.locator('.pen-fill').getAttribute('stroke'), penStyles = await strokes(penInk);
  assert.equal(penStyles.length, 2, 'hatching and pen outlines are distinct');
  await shot('27-umschlag');
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.getByRole('heading', { name: 'Stift', exact: true }).waitFor();
  assert.deepEqual(await strokes(penInk), penStyles, 'pen hatching and contours keep their Design strokes in Make');
  assert.equal(await page.getByRole('heading', { name: 'Messer', exact: true }).count(), 0);
  // A new project keeps the marks of the job before; an envelope has no room for them.
  const marks = page.getByRole('switch', { name: /^Passermarken/ });
  if (await marks.isVisible() && await marks.isChecked()) await marks.click();
  await page.getByText('Setz den Stift in den linken Halter').waitFor();
  await page.locator('button.go:enabled', { hasText: 'Zeichnen simulieren' }).waitFor();
  await shot('28-umschlag-zeichnen');
  // With something to cut as well, the button says both, and only drawing is one click away.
  await page.evaluate(async () => {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    await new Promise((r) => { ws.onopen = r; });
    const call = (id, params) => new Promise((ok) => { const on = (e) => { const m = JSON.parse(e.data); if (m.id !== id) return; ws.removeEventListener('message', on); ok(m.result); }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id, method: 'dispatch', params })); });
    const { created: [edge] } = await call(1, [{ type: 'layer.add', layer: { name: 'Rand', color: '#d6006d' } }]);
    await call(2, [{ type: 'add', objects: [{ type: 'shape', layerId: edge, shape: { kind: 'rect', w: 40, h: 20, radius: 0 }, matrix: [1, 0, 0, 1, 60, 40] }] }]);
    ws.close();
  });
  const drawAndCut = btn('Zeichnen und Schneiden simulieren');
  await drawAndCut.waitFor();
  assert.equal(await drawAndCut.locator('svg').count(), 0);
  await page.getByText('Erst zeichnen, dann schneiden, auf demselben Material').waitFor();
  await shot('29-zeichnen-und-schneiden');
  await page.locator('.job-layers label', { hasText: 'Rand' }).click();
  await btn('Zeichnen simulieren').waitFor();

  // Losing the engine must be announced without covering any button. Checked in the smallest window.
  const quiet = [...errors];
  await page.setViewportSize({ width: 900, height: 600 });
  server.kill();
  await gone;
  const warning = page.locator('.tabs-bar .offline');
  await warning.waitFor();
  const w = await warning.boundingBox();
  // The tabs scroll within their row, so the row counts and not each tab. The open one has to stay in sight in it.
  const row = await page.locator('.tabs-bar nav').boundingBox(), undo = await btn('Rückgängig').boundingBox();
  assert(undo.x >= row.x && undo.x + undo.width <= row.x + row.width, 'undo is out of sight');
  for (const b of await page.locator('.tabs-bar > button:visible, .tabs-bar > nav, .status button:visible').all()) {
    const q = await b.boundingBox();
    assert(q.x >= w.x + w.width || q.x + q.width <= w.x || q.y >= w.y + w.height || q.y + q.height <= w.y, 'the warning covers a button');
  }
  assert.deepEqual(quiet, []);
  console.log('e2e ok');
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages())) await p.screenshot({ path: join(shots ?? tmpdir(), 'plotstudio-e2e-fail.png') });
  throw e;
} finally {
  await browser.close();
  server.kill();
  await gone;
  rmSync(home, { recursive: true, force: true });
}
