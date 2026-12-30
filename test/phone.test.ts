import { afterEach, describe, expect, it } from 'vitest';
import { lanAddresses, PhoneDoor, phonePage } from '../src/engine/phone';

const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(400, 7)]);
const doors: PhoneDoor[] = [];
const make = () => { const d = new PhoneDoor(0, () => ['127.0.0.1']); doors.push(d); return d; };
const gone = (url: string) => fetch(url).then((r) => r.status, () => 'closed');
afterEach(() => { for (const d of doors.splice(0)) d.close(); });

describe('photo from the phone', () => {
  it('takes one photo at its secret address and closes', async () => {
    const d = make(), { urls: [url] } = await d.open('de'), photo = d.wait();
    const page = await fetch(url);
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await page.text()).toContain('Matte fotografieren');
    expect((await fetch(url, { method: 'POST', body: jpg })).status).toBe(204);
    expect(Buffer.from((await photo)!, 'base64').equals(jpg)).toBe(true);
    expect(await gone(url)).toBe('closed');
  });
  it('knows nothing but that address', async () => {
    const d = make(), { urls: [url] } = await d.open('en'), base = new URL(url).origin;
    for (const u of ['/', '/ws', '/mcp', '/health', `${new URL(url).pathname}x`, `/${'0'.repeat(32)}`, `${new URL(url).pathname}/../ws`]) expect((await fetch(base + u)).status).toBe(404);
    expect((await fetch(`${base}/${'0'.repeat(32)}`, { method: 'POST', body: jpg })).status).toBe(404);
    expect(await (await fetch(url)).text()).toContain('Photograph the mat');
  });
  it('refuses what is not a photo and stays open for the next try', async () => {
    const d = make(), { urls: [url] } = await d.open('de');
    expect((await fetch(url, { method: 'POST', body: '<svg onload="alert(1)">'.padEnd(300) })).status).toBe(415);
    expect((await fetch(url, { method: 'DELETE' })).status).toBe(405);
    expect((await fetch(url, { method: 'POST', body: jpg })).status).toBe(204);
  });
  it('a new code makes the old one useless, and closing ends the wait', async () => {
    const d = make(), a = await d.open('de'), first = d.wait(), b = await d.open('de'), second = d.wait();
    expect(await first).toBeNull();
    expect(new URL(a.urls[0]).pathname).not.toBe(new URL(b.urls[0]).pathname);
    d.close();
    expect(await second).toBeNull();
    expect(await gone(b.urls[0])).toBe('closed');
  });
  it('shows a translation as text, whatever is in it', () => {
    const page = phonePage('de', () => '</script><img src=x onerror="alert(1)"> & Co');
    expect(page.match(/<\/script>/g)).toHaveLength(1); // the one of the page itself
    expect(page).not.toContain('<img');
    expect(page).toContain('<h1 id="h">&#60;/script&#62;&#60;img src=x onerror=&#34;alert(1)&#34;&#62; &#38; Co</h1>');
    expect(phonePage('"><b>' as 'de')).toContain('<html lang="en">');
  });
  it('offers addresses of the home network only', () => {
    const v4 = (address: string, internal = false) => ({ address, internal, family: 'IPv4' as const, netmask: '', mac: '', cidr: null });
    expect(lanAddresses({ lo: [v4('127.0.0.1', true)], docker0: [v4('172.17.0.1')], wlan0: [v4('192.168.1.7')], enp3s0: [v4('192.168.1.5'), v4('169.254.3.3')], virbr0: [v4('192.168.122.1')] })).toEqual(['192.168.1.5', '192.168.1.7']);
  });
});
