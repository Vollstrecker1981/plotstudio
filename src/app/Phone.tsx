import { ImagePlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { contoursToPath } from '../core/geometry';
import { qrContours } from '../core/qr';
import { call, MAC, WIN, pickLang, t, lang, toast } from './api';
import { ui } from './ui';
import { Dialog } from './controls';

type Door = { urls: string[]; port: number };
/** Shows the code for the phone and waits for its photo. The door in the network is open only as long as this is visible. */
export function PhoneDialog() {
  const [door, setDoor] = useState<Door | null>(null), [at, setAt] = useState(0), [round, setRound] = useState(0), [problem, setProblem] = useState('');
  const close = () => ui.set({ dialog: null });
  const pick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/jpeg,image/png,image/webp'; i.onchange = () => { if (i.files?.[0]) ui.set({ dialog: { photo: i.files[0] } }); }; i.click(); };
  useEffect(() => {
    let live = true;
    setDoor(null); setProblem('');
    void (async () => {
      try {
        const d = await call<Door>('phone.open', { lang: lang() });
        if (!live) return;
        setDoor(d);
        const photo = await call<string | null>('phone.wait');
        if (!live) return;
        if (!photo) { setDoor(null); setProblem(t('Der Code ist abgelaufen.', 'The code has expired.')); return; }
        const bytes = Uint8Array.from(atob(photo), (c) => c.charCodeAt(0));
        ui.set({ dialog: { photo: new File([bytes], 'matte.jpg', { type: bytes[0] === 0xff ? 'image/jpeg' : 'image/png' }) } });
      } catch (e) { if (live) setProblem(pickLang((e as Error).message)); }
    })();
    return () => { live = false; void call('phone.close').catch(() => {}); };
  }, [round]);
  const url = door?.urls[at] ?? '', code = useMemo(() => (url ? qrContours(url, 100).contours : null), [url]);
  const rule = `sudo ufw allow ${door?.port ?? 4748}/tcp`, copy = (x: string) => void navigator.clipboard.writeText(x).then(() => toast(t('Kopiert', 'Copied')));
  return (
    <Dialog title={t('Foto der Matte', 'Photo of the mat')} onClose={close} actions={<><button type="button" className="first" onClick={pick}><ImagePlus />{t('Foto von diesem Computer', 'Photo from this computer')}</button><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button></>}>
      <div className="phone">
        <svg viewBox="-8 -8 116 116" role="img" aria-label={t('QR-Code für das Handy', 'QR code for the phone')}><rect x="-8" y="-8" width="116" height="116" rx="5" fill="#fff" />{code && <path d={contoursToPath(code)} fill="#111" fillRule="evenodd" />}</svg>
        <div>
          {problem ? <><p className="note warn" role="alert">{problem}</p><button type="button" className="primary" onClick={() => setRound(round + 1)}>{t('Neuer Code', 'New code')}</button></> : <>
            <p><b>{t('Scanne den Code mit der Kamera deines Handys.', 'Scan the code with the camera of your phone.')}</b></p>
            <p className="note">{t('Das Handy muss im selben WLAN sein wie dieser Rechner. Fotografiere die ganze Matte, das Bild erscheint dann hier von selbst.', 'The phone has to be in the same Wi-Fi as this computer. Photograph the whole mat, then the picture appears here by itself.')}</p>
            <p className="note">{t('Das Foto geht direkt an diesen Rechner und nicht ins Internet.', 'The photo goes straight to this computer and not to the internet.')}</p></>}
          {door && door.urls.length > 1 && <div className="chips" role="group" aria-label={t('Netzwerk', 'Network')}>{door.urls.map((u, i) => <button type="button" key={u} className={i === at ? 'on' : ''} aria-pressed={i === at} onClick={() => setAt(i)}>{new URL(u).hostname}</button>)}</div>}
          {door && <details><summary>{t('Die Seite öffnet sich nicht?', 'The page does not open?')}</summary>
            {door.urls.length > 1 && <p className="note">{t('Dieser Rechner hat mehrere Adressen. Probiere die andere.', 'This computer has several addresses. Try the other one.')}</p>}
            {WIN ? <p className="note">{t('Meist hält die Firewall das Handy ab. Fragt Windows nach dem Zugriff, erlaube PlotStudio private Netzwerke. Das WLAN muss in Windows als privates Netzwerk eingestellt sein.', 'Usually the firewall keeps the phone out. When Windows asks, allow PlotStudio on private networks. Your Wi-Fi has to be set to private in Windows.')}</p> : MAC ? <p className="note">{t('Meist hält die Firewall das Handy ab. Erlaube PlotStudio eingehende Verbindungen in den Systemeinstellungen unter Netzwerk, Firewall.', 'Usually the firewall keeps the phone out. Allow incoming connections for PlotStudio in System Settings under Network, Firewall.')}</p> : <><p className="note">{t('Meist hält die Firewall das Handy ab. Bei CachyOS und Ubuntu erlaubst du es einmalig im Terminal:', 'Usually the firewall keeps the phone out. On CachyOS and Ubuntu allow it once in a terminal:')}</p>
            <button type="button" className="code" onClick={() => copy(rule)}>{rule}</button></>}
            <p className="note">{t('Im Gäste-WLAN sehen sich die Geräte oft nicht.', 'In a guest Wi-Fi devices often cannot see each other.')}</p></details>}
        </div>
      </div>
    </Dialog>
  );
}
