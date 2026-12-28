import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { tr, type Lang } from '../core/i18n';

/** Fixed, so that somebody with a firewall needs to allow it only once */
export const PHONE_PORT = 4748;
const MAX = 25e6, OPEN_FOR = 10 * 60_000;

/** Addresses of this computer in the home network, the most likely one first. Virtual networks of containers lead nowhere. */
export function lanAddresses(all = networkInterfaces()): string[] {
  const rank = (n: string) => (/^(en|eth)/.test(n) ? 0 : /^wl/.test(n) ? 1 : 2);
  return Object.entries(all).filter(([n]) => !/^(lo|docker|br-|virbr|veth|vmnet|vboxnet|podman|tun|tap|wg|tailscale|zt|utun|bridge|awdl|llw)/.test(n)).sort(([a], [b]) => rank(a) - rank(b))
    .flatMap(([, l]) => (l ?? []).filter((x) => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.')).map((x) => x.address));
}

const page = (lang: Lang) => {
  const t = (a: string, b: string) => tr(lang, a, b);
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PlotStudio</title><style>
body{margin:0;min-height:100vh;box-sizing:border-box;padding:28px 22px;background:#2f6b5e;color:#fff;font:18px/1.45 system-ui,sans-serif;display:flex;flex-direction:column;gap:18px;justify-content:center;text-align:center}
h1{font-size:26px;line-height:1.2;margin:0;text-wrap:balance}p{margin:0;text-wrap:balance}label{background:#fff;color:#16211f;border-radius:14px;padding:20px;font-size:20px;font-weight:650}input{position:absolute;opacity:0;width:1px;height:1px}label:focus-within{outline:4px solid #9fd8ff}
svg{width:min(56vw,230px);margin:0 auto}[hidden]{display:none}</style>
<h1 id="h">${t('Matte fotografieren', 'Photograph the mat')}</h1>
<svg id="s" viewBox="0 0 100 100" fill="none" stroke="#fff" stroke-width="2" aria-hidden="true"><rect x="14" y="14" width="72" height="72" rx="3" opacity=".6"/><path d="M4 18V4h14M82 4h14v14M96 82v14H82M18 96H4V82" stroke-width="4"/><path d="M34 40l26-6 8 24-30 8z" fill="#fff" fill-opacity=".35"/></svg>
<p id="p">${t('Halte das Handy gerade über die Matte. Alle vier Ecken des Gitters müssen im Bild sein.', 'Hold the phone straight above the mat. All four corners of the grid have to be in the picture.')}</p>
<label id="l">${t('Kamera öffnen', 'Open the camera')}<input id="f" type="file" accept="image/*" capture="environment"></label>
<script>
const $=(i)=>document.getElementById(i),say=(h,p,b)=>{$('h').textContent=h;$('p').textContent=p;$('l').hidden=$('s').hidden=!b};
$('f').onchange=async()=>{const f=$('f').files[0];if(!f)return;say(${JSON.stringify(t('Einen Moment …', 'One moment …'))},${JSON.stringify(t('Das Foto wird übertragen.', 'The photo is being sent.'))},false);
try{const u=URL.createObjectURL(f),i=new Image();i.src=u;await i.decode();const k=Math.min(1,3000/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=Math.round(i.naturalWidth*k);c.height=Math.round(i.naturalHeight*k);c.getContext('2d').drawImage(i,0,0,c.width,c.height);
const b=await new Promise((r)=>c.toBlob(r,'image/jpeg',.9)),r=await fetch(location.pathname,{method:'POST',headers:{'content-type':'image/jpeg'},body:b});if(!r.ok)throw 0;
say(${JSON.stringify(t('Angekommen', 'Received'))},${JSON.stringify(t('Schau auf den Computer, dort geht es weiter. Diese Seite kannst du schließen.', 'Look at the computer to go on. You can close this page.'))},false)}
catch(e){$('f').value='';say(${JSON.stringify(t('Das hat nicht geklappt', 'That did not work'))},${JSON.stringify(t('Versuch es noch einmal. Hilft das nicht, öffne am Computer einen neuen Code.', 'Try again. If that does not help, open a new code on the computer.'))},true)}};
</script></html>`;
};

/** Raw bytes that are really a JPEG or PNG */
const isPhoto = (b: Buffer) => b.length > 100 && ((b[0] === 0xff && b[1] === 0xd8) || b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));

/**
 * A door for exactly one photo. PlotStudio itself never listens to the network; this server exists only while the
 * window shows its code, knows a single secret address, and closes after the first photo or after ten minutes.
 */
export class PhoneDoor {
  private http: Server | null = null;
  private timer?: NodeJS.Timeout;
  private done: ((photo: string | null) => void) | null = null;
  private photo: Promise<string | null> = Promise.resolve(null);

  constructor(private port = PHONE_PORT, private addresses = lanAddresses) {}

  async open(lang: Lang): Promise<{ urls: string[]; port: number }> {
    this.close();
    const hosts = this.addresses();
    if (!hosts.length) throw new Error('Dieser Rechner ist in keinem Netzwerk. Verbinde ihn mit demselben WLAN wie dein Handy. / this computer is not in a network, connect it to the same Wi-Fi as your phone');
    const secret = randomBytes(16).toString('hex'), want = Buffer.from(`/${secret}`);
    const http = createServer((req, res) => { this.handle(http, req, res, want, lang).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }); });
    http.requestTimeout = 60_000;
    http.maxConnections = 12;
    this.http = http;
    this.photo = new Promise((r) => { this.done = r; });
    const port = await listen(http, this.port);
    if (this.http !== http) { http.close(); throw new Error('Abgebrochen / cancelled'); }
    this.timer = setTimeout(() => this.close(), OPEN_FOR);
    this.timer.unref?.();
    return { urls: hosts.map((h) => `http://${h}:${port}/${secret}`), port };
  }
  /** Base64 of the photo, or null once the door is closed without one */
  wait() { return this.photo; }
  close(photo: string | null = null) {
    clearTimeout(this.timer);
    const h = this.http;
    this.http = null;
    this.done?.(photo); this.done = null;
    // The phone still has to get its answer.
    if (h) { h.close(); setTimeout(() => h.closeAllConnections(), photo ? 1500 : 0).unref?.(); }
  }

  private async handle(http: Server, req: IncomingMessage, res: ServerResponse, want: Buffer, lang: Lang) {
    const got = Buffer.from(req.url ?? '');
    if (this.http !== http || got.length !== want.length || !timingSafeEqual(got, want)) { res.writeHead(404, { connection: 'close' }).end(); return; }
    res.setHeader('cache-control', 'no-store'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('connection', 'close');
    if (req.method === 'GET') {
      res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src blob:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'");
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(page(lang));
      return;
    }
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > MAX) { res.writeHead(413).end(); req.destroy(); return; } chunks.push(c); }
    const b = Buffer.concat(chunks);
    if (!isPhoto(b)) { res.writeHead(415).end(); return; }
    if (this.http !== http) { res.writeHead(410).end(); return; }
    res.writeHead(204).end();
    this.close(b.toString('base64'));
  }
}
function listen(http: Server, port: number): Promise<number> {
  return new Promise((ok, fail) => {
    http.once('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EADDRINUSE' && port) listen(http, 0).then(ok, fail); else fail(e); });
    http.listen(port, '0.0.0.0', () => { const a = http.address(); ok(typeof a === 'object' && a ? a.port : port); });
  });
}
