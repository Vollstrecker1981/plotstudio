import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { flatten, insideRings, polyArea } from '../src/core/geometry';
import { qrContours, wifiText } from '../src/core/qr';

/** Draws the outlines that will be cut and reads them like a phone does. */
function scan(text: string) {
  const { contours, modules } = qrContours(text, modulesOf(text) * 1), rings = contours.map((c) => flatten(c)), px = 4, w = (modules + 8) * px, data = new Uint8ClampedArray(w * w * 4).fill(255);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (insideRings((x + 0.5) / px - 4, (y + 0.5) / px - 4, rings)) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return new TextDecoder().decode(Uint8Array.from(jsQR(data, w, w)!.binaryData));
}
const modulesOf = (t: string) => qrContours(t, 1).modules;

describe('QR code', () => {
  it.each(['https://example.org/?a=1&b=2', 'Grüße aus Köln', wifiText({ ssid: 'Mein;Netz', password: 'a"b\\c:d,e' }), 'x'.repeat(300)])('is readable: %s', (s) => expect(scan(s)).toBe(s));
  it('escapes Wi-Fi data', () => {
    expect(wifiText({ ssid: 'Mein;Netz', password: 'a:b' })).toBe('WIFI:T:WPA;S:Mein\\;Netz;P:a\\:b;;');
    expect(wifiText({ ssid: 'Gast', password: '' })).toBe('WIFI:T:nopass;S:Gast;;');
  });
  it('has the requested size and no stray points on straight edges', () => {
    const { contours } = qrContours('Klinge', 60), xs = contours.flatMap((c) => c.nodes.map((n) => n.x));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, expect.closeTo(60)]);
    for (const c of contours) {
      expect(Math.abs(polyArea(flatten(c)))).toBeGreaterThan(1);
      c.nodes.forEach((n, i) => { const p = c.nodes.at(i - 1)!, q = c.nodes[(i + 1) % c.nodes.length]; expect((p.x === n.x && n.x === q.x) || (p.y === n.y && n.y === q.y)).toBe(false); });
    }
  });
  it('refuses texts that do not fit', () => expect(() => qrContours('x'.repeat(5000), 60)).toThrow());
});
