// Photo of the mat, stickers and sublimation. Drives the built app in a real browser against the virtual Cameo. Usage: npm run build && npm run test:e2e [screenshot dir]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2], home = mkdtempSync(join(tmpdir(), 'plotstudio-e2e-print-')), port = 5100 + (process.pid % 90); // 5060 and 5061 are blocked by Chromium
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
  const shot = (n) => (shots ? page.screenshot({ path: join(shots, `${n}.png`) }) : null);
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const until = async (n) => { for (let i = 0; i < 50 && (await objects()) !== n; i++) await page.waitForTimeout(100); assert.equal(await objects(), n); };
  const objects = () => page.locator('.canvas [data-id]').count();
  await page.goto(url);
  await page.locator('.canvas').waitFor();
  // A picture is painted in the page and handed over as a file
  const paint = async (name, w, h, code) => { const b = await page.evaluate(([w, h, code]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; new Function('g', code)(c.getContext('2d')); return c.toDataURL('image/png').split(',')[1]; }, [w, h, code]), f = join(home, name); writeFileSync(f, Buffer.from(b, 'base64')); return f; };
  const choose = async (click, file) => { const c = page.waitForEvent('filechooser'); await click(); await (await c).setFiles(file); };

  // Leftover pieces from a photo of the mat
  const shape = btn('Weitere Formen'), box = await page.locator('.canvas').boundingBox();
  await shape.click();
  await page.getByRole('menuitem', { name: 'Herz' }).click();
  await page.mouse.move(box.x + 500, box.y + 400); await page.mouse.down(); await page.mouse.move(box.x + 600, box.y + 500, { steps: 4 }); await page.mouse.up();
  await until(1);
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.getByText('Reststück verwenden').click();
  // Grid from 200/100 to 1000/900 px: 2.625 px per mm; pieces at 30/40 (100 x 80 mm) and 180/160 (70 x 90 mm)
  const photo = await paint('matte.png', 1200, 1000, `g.fillStyle='#555';g.fillRect(0,0,1200,1000);g.fillStyle='#8fc4bb';g.fillRect(160,60,880,880);g.strokeStyle='#fff';for(let i=0;i<=30;i++){const p=i*26.25;g.beginPath();g.moveTo(200+p,100);g.lineTo(200+p,900);g.moveTo(200,100+p);g.lineTo(1000,100+p);g.stroke();}g.fillStyle='#c22338';g.fillRect(278.7,205,262.5,210);g.fillStyle='#20304f';g.fillRect(672.4,520,183.7,236);`);
  // The same photo once by phone: the code leads to a small page, the picture appears on the computer.
  await page.evaluate(() => { const s = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { if (!this.seen) { this.seen = true; this.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.result?.urls) window.phoneUrl = m.result.urls[0]; }); } return s.call(this, d); }; });
  await btn('Per Foto').click();
  await page.locator('.phone svg path').waitFor();
  await page.getByText('Die Seite öffnet sich nicht?').click();
  await shot('19-handy-code');
  const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  await phone.goto(await page.evaluate(() => window.phoneUrl));
  if (shots) await phone.screenshot({ path: join(shots, '19-handy.png') });
  await phone.locator('input[type=file]').setInputFiles(photo);
  await phone.getByText('Angekommen').waitFor();
  await phone.close();
  await page.locator('.corners > svg circle').first().waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.corners').waitFor({ state: 'detached' });
  await choose(async () => { await btn('Per Foto').click(); await btn('Foto von diesem Computer').click(); }, photo);
  const svg = page.locator('.corners > svg');
  await svg.locator('circle').first().waitFor();
  for (const [i, x, y] of [[0, 200, 100], [1, 1000, 100], [2, 1000, 900], [3, 200, 900]]) {
    const from = await svg.locator('circle').nth(i * 2).boundingBox(), to = await svg.evaluate((s, [x, y]) => { const p = new DOMPoint(x, y).matrixTransform(s.getScreenCTM()); return [p.x, p.y]; }, [x, y]);
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down(); await page.mouse.move(...to, { steps: 4 }); await page.mouse.up();
  }
  await shot('20-foto-ecken');
  await btn('Reststück suchen').click();
  await page.getByText('Erkannte Stücke, wähle eines:').waitFor();
  assert.equal(await page.locator('.scrap .chips button').count(), 2);
  assert.match(await page.locator('.scrap .chips button.on').innerText(), /^1: 9\d(,\d)? × 7\d(,\d)? mm$/, 'the larger piece is chosen');
  await page.getByText('PlotStudio nutzt die ganze Form des Stücks', { exact: false }).waitFor();
  await btn('Motiv hineinsetzen').click();
  await page.waitForTimeout(300);
  await shot('21-foto-matte');
  await page.locator('.scrap .chips button').nth(1).click();
  await btn('Motiv hineinsetzen').click();
  await btn('Schnitt simulieren').and(page.locator(':enabled')).waitFor();
  await btn('Foto ausblenden').click();

  // Printed sticker with a cut line, then the same for sublimation
  await page.getByRole('tab', { name: 'Gestalten' }).click();
  const n = await objects(), motif = await paint('katze.png', 500, 400, `g.fillStyle='#fff';g.fillRect(0,0,500,400);g.fillStyle='#e0852f';g.beginPath();g.ellipse(250,230,170,120,0,0,7);g.fill();g.fillStyle='#2b5fae';g.fillRect(110,60,60,120);`);
  await choose(() => page.getByRole('navigation').getByRole('button', { name: 'Importieren (SVG, PDF, PNG …)' }).click(), motif);
  await page.getByText('Drucken und schneiden').click();
  await page.getByLabel('Weißer Rand').waitFor();
  await page.waitForTimeout(300);
  await shot('22-aufkleber');
  assert.equal(await page.getByText('Hintergrund entfernen').count(), 0, 'white paper needs no choice');
  await btn('Einfügen').click();
  await until(n + 2);
  // A coloured background can go, or stay.
  const dark = await paint('nacht.png', 500, 400, `g.fillStyle='#060407';g.fillRect(0,0,500,400);g.fillStyle='#e0852f';g.beginPath();g.ellipse(250,230,170,120,0,0,7);g.fill();g.fillStyle='#060407';g.fillRect(225,205,50,50);`), alpha = [];
  for (const bare of [true, false]) {
    await choose(() => page.getByRole('navigation').getByRole('button', { name: 'Importieren (SVG, PDF, PNG …)' }).click(), dark);
    await page.getByText('Drucken und schneiden').click();
    await page.getByText('Hintergrund entfernen').waitFor();
    if (!bare) await page.getByText('Hintergrund entfernen').click();
    else {
      // A click takes away what is left in the middle, and can be undone.
      const b = await page.locator('.trace-view image').boundingBox(), undo = page.getByRole('button', { name: 'Letzte Korrektur zurücknehmen' }), look = () => page.locator('.trace-view image').getAttribute('href'), first = await look();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.57); await undo.waitFor(); assert.notEqual(await look(), first);
      await undo.click(); await undo.waitFor({ state: 'hidden' }); assert.equal(await look(), first);
    }
    const before = await objects(); await btn('Einfügen').click(); await until(before + 2);
    alpha.push(await page.evaluate(async () => { const l = [...document.querySelectorAll('.canvas image')], im = new Image(); im.src = l.at(-1).getAttribute('href'); await im.decode(); const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = im.width; c.height = im.height; g.drawImage(im, 0, 0); return g.getImageData(1, 1, 1, 1).data[3]; }));
    await page.keyboard.press('Control+z'); await until(before);
  }
  assert.deepEqual(alpha, [0, 255]);
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.getByLabel('Material', { exact: true }).selectOption('sublimation');
  await page.getByText('Der Druck ist schon gespiegelt.').waitFor();
  // White film for sublimation is cut first and without marks, the picture shows on the shirt.
  await page.getByLabel('Material', { exact: true }).selectOption('htv-sublimation');
  await btn('2. Übertragungspapier drucken').waitFor(); await btn('1. Schnitt simulieren').waitFor();
  await page.getByRole('tab', { name: 'Gestalten' }).click(); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Vorschau auf dem Shirt/ }).click();
  await page.locator('.tee-view .shirt image').first().waitFor(); await shot('22-shirt');
  await btn('Fertig').click();
  await page.getByRole('tab', { name: 'Fertigen' }).click();
  await page.getByLabel('Material', { exact: true }).selectOption('sublimation');
  await page.getByText('Der Druck ist schon gespiegelt.').waitFor();
  // A printer that shrinks the page: measured once in the settings, every cut follows
  await btn('Drucker kalibrieren').click();
  await btn('Messblatt drucken (A4)').waitFor();
  await page.getByLabel('A, nach unten').fill('266,4');
  await page.getByLabel('A, nach unten').press('Enter');
  await page.getByLabel('B, nach rechts').fill('182,9');
  await page.getByLabel('B, nach rechts').press('Enter');
  await btn('96,2 % übernehmen').click();
  await page.getByText('Kalibriert auf A4: 96,2 %.').waitFor();
  await shot('25-kalibrieren');
  await btn('Fertig').click();
  await page.getByText('Drucker kalibriert: 96,2 %.').scrollIntoViewIfNeeded();
  await shot('24-ausdruck');
  await page.getByRole('button', { name: 'Ändern' }).first().click();
  await btn('Zurücksetzen').click();
  await btn('Fertig').click();
  await page.getByText('Drucker kalibriert').waitFor({ state: 'detached' });
  const sheet = await (await fetch(`${url}/print?test=210x297`)).text();
  assert.match(sheet, /V287/, 'arrow A ends level with the lower mark');
  await page.waitForTimeout(300);
  await shot('23-sublimation');
  const print = await (await fetch(`${url}/print`)).text();
  assert.match(print, /matrix\(-1 0 0 1 210 0\)/);

  // After a real cut with own settings PlotStudio offers to keep them. The virtual cutter is passed off as a real one here.
  const real = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
  await real.route('https://api.github.com/**', (r) => r.fulfill({ json: {} }));
let state, socket;
  await real.routeWebSocket(/\/ws$/, (ws) => { socket = ws; const to = ws.connectToServer(); to.onMessage((m) => { const text = String(m).replaceAll('"kind":"simulator"', '"kind":"usb"'); if (text.startsWith('{"event":"machine"')) state = JSON.parse(text); ws.send(text); }); });
  const holds = (tool) => socket.send(JSON.stringify({ ...state, machine: { ...state.machine, tool, tools: [tool, 'empty'], reported: [tool, 'empty'] } }));
  real.setDefaultTimeout(6000);
  await real.goto(url);
  // The menu closes when the new tab arrives, so wait for that first.
  const tabs = real.locator('.tabs-bar .tab'); await real.locator('.tabs-bar').waitFor();
  const before = await tabs.count();
  await real.getByRole('button', { name: 'Neuer Tab' }).click();
  await tabs.nth(before).waitFor();
  await real.getByRole('button', { name: 'Weitere Formen' }).click();
  await real.getByRole('menuitem', { name: 'Herz' }).click();
  await real.mouse.move(400, 300); await real.mouse.down(); await real.mouse.move(430, 330, { steps: 3 }); await real.mouse.up();
  await real.getByRole('tab', { name: 'Fertigen' }).click();
  await real.getByRole('slider', { name: /^Kraft/ }).press('ArrowRight');
  const kept = await real.getByRole('slider', { name: /^Kraft/ }).inputValue();
  await real.getByRole('button', { name: /schneiden$/i }).last().click();
  await real.getByText(`War der Schnitt gut? Dann merkt sich PlotStudio Kraft ${kept} für „`).waitFor({ timeout: 40000 });
  if (shots) await real.screenshot({ path: join(shots, '26-werte-merken.png') });
  await real.getByRole('button', { name: 'Ja, merken' }).click();
  await real.getByRole('button', { name: 'Auf Original zurücksetzen' }).waitFor();
  assert.equal(await real.getByRole('slider', { name: /^Kraft/ }).inputValue(), kept);

  // A blade must not draw by accident: PlotStudio asks first, and stops asking once the pen is in.
  if (await real.getByRole('button', { name: 'Schließen', exact: true }).count()) await real.getByRole('button', { name: 'Schließen', exact: true }).click();
  await real.getByRole('tab', { name: 'Gestalten' }).click();
  await real.getByLabel('Aktion der Ebene').first().selectOption('pen');
  await real.getByRole('tab', { name: 'Fertigen' }).click();
  const draw = real.getByRole('button', { name: 'Jetzt zeichnen', exact: true }), asks = real.getByRole('dialog', { name: 'Wirklich mit dem Messer zeichnen?' });
  await draw.click();
  await asks.waitFor();
  if (shots) await real.screenshot({ path: join(shots, '27-messer-statt-stift.png') });
  assert.equal(await asks.getByRole('button', { name: 'Nicht starten' }).evaluate((b) => b === document.activeElement), true, 'the safe answer has the focus');
  await real.keyboard.press('Enter');
  await asks.waitFor({ state: 'detached' });
  assert.equal(state.job.phase, 'idle');
  await draw.click();
  await asks.waitFor();
  holds('pen');
  await asks.waitFor({ state: 'detached' });
  assert.equal(state.job.phase, 'idle');
  holds('autoblade');
  await draw.click();
  await asks.getByRole('button', { name: 'Trotzdem starten' }).click();
  await real.getByRole('button', { name: 'Schließen', exact: true }).waitFor({ timeout: 40000 });
  assert.equal(state.job.phase, 'done');
  assert.deepEqual(errors, []);
  console.log('e2e print ok');
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages())) await p.screenshot({ path: join(shots ?? tmpdir(), 'plotstudio-e2e-print-fail.png') });
  throw e;
} finally {
  await browser.close();
  server.kill();
  await new Promise((r) => server.once('exit', r));
  rmSync(home, { recursive: true, force: true });
}
