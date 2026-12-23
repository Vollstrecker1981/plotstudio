import { useMemo, useState } from 'react';
import { contoursToPath } from '../core/geometry';
import { qrContours, wifiText } from '../core/qr';
import { t } from './api';
import { activeLayer, centreNew, run, ui } from './ui';
import { Dialog, Num } from './controls';

export function QrDialog() {
  const [wifi, setWifi] = useState(false), [text, setText] = useState(''), [ssid, setSsid] = useState(''), [password, setPassword] = useState(''), [size, setSize] = useState(60);
  const content = wifi ? ssid && wifiText({ ssid, password }) : text.trim(), close = () => ui.set({ dialog: null });
  const qr = useMemo(() => { if (!content) return null; try { return qrContours(content, size); } catch { return 'long' as const; } }, [content, size]);
  const ok = qr && qr !== 'long' ? qr : null, module = ok ? size / ok.modules : 0;
  const add = async () => {
    if (!ok) return;
    close();
    ui.set({ tool: 'select' });
    await centreNew(await run({ type: 'add', objects: [{ type: 'path', layerId: activeLayer(), name: wifi ? `QR-Code ${ssid}` : 'QR-Code', contours: ok.contours }] }));
  };
  return (
    <Dialog title={t('QR-Code', 'QR code')} onClose={close} actions={<><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button><button type="button" className="primary" disabled={!ok} onClick={() => void add()}>{t('Einfügen', 'Insert')}</button></>}>
      <div className="qr">
        <svg viewBox={`${-size * 0.1} ${-size * 0.1} ${size * 1.2} ${size * 1.2}`} aria-label={t('Vorschau', 'Preview')}>{ok && <path d={contoursToPath(ok.contours)} fill="#111" fillRule="evenodd" />}</svg>
        <div>
          <div className="chips"><button type="button" className={wifi ? '' : 'on'} onClick={() => setWifi(false)}>{t('Link oder Text', 'Link or text')}</button><button type="button" className={wifi ? 'on' : ''} onClick={() => setWifi(true)}>{t('WLAN', 'Wi-Fi')}</button></div>
          {wifi ? <>
            <label className="field"><span>{t('Name des WLANs', 'Network name')}</span><input value={ssid} maxLength={32} onChange={(e) => setSsid(e.target.value)} /></label>
            <label className="field"><span>{t('Passwort', 'Password')}</span><input value={password} maxLength={63} autoComplete="off" onChange={(e) => setPassword(e.target.value)} /></label>
            <p className="note">{t('Wer den Code scannt, kommt in dein WLAN und kann das Passwort auslesen.', 'Anyone who scans the code can join your network and read the password.')}</p>
          </> : <label className="field"><span>{t('Link oder Text', 'Link or text')}</span><input value={text} placeholder="https://" onChange={(e) => setText(e.target.value)} /></label>}
          <Num label={t('Breite', 'Width')} value={size} min={10} max={600} step={5} onChange={setSize} />
          {qr === 'long' ? <p className="note warn">{t('Der Text ist zu lang für einen QR-Code.', 'The text is too long for a QR code.')}</p>
            : ok && module < 1.5 ? <p className="note warn">{t(`Die Kästchen wären nur ${module.toFixed(1).replace('.', ',')} mm groß und kaum zu entgittern. Nimm mindestens ${Math.ceil(ok.modules * 1.5)} mm Breite.`, `The squares would be only ${module.toFixed(1)} mm and hard to weed. Use at least ${Math.ceil(ok.modules * 1.5)} mm.`)}</p>
              : <p className="note">{t('Nimm dunkle Folie auf hellem Grund und lass rundherum etwas Rand frei.', 'Use dark material on a light surface and leave a margin around it.')}</p>}
        </div>
      </div>
    </Dialog>
  );
}
