import { leAddress, NEEDS_PAIRING, type BluetoothDevice } from '../core/bluetooth';
import { offsetContours } from '../core/boolean';
import { VERSION } from '../version';
import { releasePage, useUpdate } from './updates';
import { useEffect, useMemo, useState } from 'react';
import { trace, type TraceOptions, type Raster } from '../core/trace';
import { contoursToPath } from '../core/geometry';
import type { Config, CutRequest } from '../engine/engine';
import { PLOTTERS } from '../core/machines';
import { act, app, importFile, MAC, USB_ONLY, WIN, t, toast, pickLang, plotter } from './api';
import { select, ui } from './ui';
import { Calibrate } from './Calibrate';
import { Dialog, Num, Slider, Toggle } from './controls';

const close = () => ui.set({ dialog: null });

/** Live tracing preview on a reduced copy; the engine traces the original afterwards. */
export function ImportDialog({ file, width: real }: { file: File; width?: number }) {
  const [img, setImg] = useState<{ r: Raster; url: string; ratio: number; scale: number } | null>(null);
  const [mode, setMode] = useState<TraceOptions['mode'] | 'print'>('silhouette'), [threshold, setThreshold] = useState<number | null>(null);
  const [colors, setColors] = useState(4), [smooth, setSmooth] = useState(1), [invert, setInvert] = useState(false), [width, setWidth] = useState(real ? Math.max(5, Math.min(600, Math.round(real * 10) / 10)) : 80), [border, setBorder] = useState(2), [line, setLine] = useState(true), [busy, setBusy] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const k = Math.min(1, 480 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
      const g = c.getContext('2d')!;
      g.drawImage(im, 0, 0, c.width, c.height);
      setImg({ r: g.getImageData(0, 0, c.width, c.height), url, ratio: im.height / im.width, scale: k });
    };
    im.onerror = () => { toast(t('Das Bild lässt sich nicht lesen.', 'The image cannot be read.'), 'error'); close(); };
    im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const opts = { mode: mode === 'print' ? 'outline' as const : mode, colors, smooth, invert, ...(threshold !== null ? { threshold } : {}) };
  const result = useMemo(() => (img && (mode !== 'print' || line) ? trace(img.r, { ...opts, smooth: smooth * img.scale, despeckle: 12 * img.scale ** 2, width: 100 }) : []), [img, mode, line, threshold, colors, smooth, invert]);
  const nodes = result.reduce((s, x) => s + x.contours.length, 0);
  const add = async () => {
    setBusy(true);
    const ids = await importFile(file, mode === 'print' ? { asImage: true, width, ...(line ? { border, trace: opts } : {}) } : { trace: opts, width });
    setBusy(false);
    if (ids.length) { ui.set({ dialog: null, mode: 'design', tool: 'select' }); select(ids); }
  };
  return (
    <Dialog title={t('Bild einfügen', 'Add image')} onClose={close} actions={<><button type="button" onClick={close}>{t('Abbrechen', 'Cancel')}</button><button type="button" className="primary" disabled={busy || (mode !== 'print' && !nodes)} onClick={() => void add()}>{busy ? t('Einen Moment …', 'One moment …') : t('Einfügen', 'Add')}</button></>}>
      <div className="trace">
        <div className="trace-view">
          {img && <svg viewBox={`-2 -2 104 ${100 * img.ratio + 4}`}><image href={img.url} width={100} height={100 * img.ratio} opacity={mode === 'print' ? 1 : 0.25} />{result.map((r, i) => <path key={i} d={contoursToPath(mode === 'print' && border > 0 ? offsetContours(r.contours, (border * 100) / width, 'round', true) : r.contours)} fill={mode === 'colors' ? r.color : 'var(--cut)'} fillOpacity={mode === 'colors' ? 0.85 : 0.2} fillRule="evenodd" stroke={mode === 'colors' ? 'none' : 'var(--cut)'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}</svg>}
        </div>
        <div className="trace-opts">
          <div className="radios" role="radiogroup">{([['silhouette', t('Form', 'Shape'), t('Dunkle Flächen mit Löchern', 'Dark areas including holes')], ['outline', t('Außenkontur', 'Outer edge'), t('Nur der Umriss, gut für Sticker', 'Just the silhouette, good for stickers')], ['colors', t('Nach Farben', 'By colour'), t('Eine Ebene je Farbe', 'One layer per colour')], ['print', t('Drucken und schneiden', 'Print and cut'), t('Bedruckte Aufkleber und Sublimation', 'Printed stickers and sublimation')]] as const).map(([k, n, h]) => <label key={k} className={mode === k ? 'on' : ''}><input type="radio" name="mode" checked={mode === k} onChange={() => setMode(k)} /><b>{n}</b><small>{h}</small></label>)}</div>
          {(mode === 'silhouette' || mode === 'outline') && <><Slider label={t('Helligkeitsschwelle', 'Threshold')} min={1} max={254} value={threshold ?? 128} onChange={setThreshold} /><Toggle label={t('Umkehren', 'Invert')} checked={invert} onChange={setInvert} /></>}
          {mode === 'colors' && <Slider label={t('Anzahl Farben (mit Hintergrund)', 'Number of colours (incl. background)')} min={2} max={8} value={colors} onChange={setColors} />}
          {mode !== 'print' && <Slider label={t('Glätten', 'Smoothing')} min={0} max={5} value={smooth} onChange={setSmooth} />}
          {mode === 'print' && <><Toggle label={t('Schnittlinie um das Bild', 'Cut line around the picture')} hint={t('PlotStudio schaltet dazu die Passermarken ein', 'PlotStudio turns on the registration marks for this')} checked={line} onChange={setLine} />{line && <><Num label={t('Weißer Rand', 'White border')} value={border} min={0} max={50} step={0.5} onChange={setBorder} />{!nodes && <p className="note">{t('Kein freier Hintergrund erkannt. Geschnitten wird am Bildrand.', 'No clear background found. The cut follows the edge of the picture.')}</p>}</>}</>}
          <Num label={t('Breite', 'Width')} value={width} min={5} max={600} onChange={setWidth} />
          {mode !== 'print' && <p className="note">{nodes ? nodes === 1 ? t('1 Kontur', '1 outline') : t(`${nodes} Konturen`, `${nodes} outlines`) : t('Keine Kontur gefunden. Verschiebe die Schwelle.', 'No outline found. Move the threshold.')}</p>}
        </div>
      </div>
    </Dialog>
  );
}

/** Only needed when the cutter refuses the direct connection. Desktop settings cannot choose the kind of Bluetooth, so this takes the terminal. */
function PairClassic({ address }: { address: string }) {
  return <>
    <p className="note warn">{t('Der Plotter lehnt die Verbindung ab und muss zuerst gekoppelt werden, und zwar über klassisches Bluetooth.', 'The cutter refuses the connection. It has to be paired first, over classic Bluetooth.')}</p>
    <p className="note">{t('Entferne im Terminal eine alte Kopplung, schalte den Plotter aus und wieder ein und öffne das Bluetooth-Programm:', 'Remove an old pairing in a terminal, turn the cutter off and on again and open the Bluetooth tool:')}</p>
    <pre className="code" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{`bluetoothctl remove ${leAddress(address)}\nbluetoothctl`}</pre>
    <p className="note">{t('Gib darin die Suche ein, warte auf den Plotter und kopple ihn dann:', 'In there start the search, wait for the cutter, then pair it:')}</p>
    <pre className="code" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{`scan bredr\npair ${address}`}</pre>
  </>;
}
export type SettingsTab = 'machine' | 'calibrate' | 'ai' | 'look';
export function SettingsDialog({ start }: { start: SettingsTab }) {
  const [tab, setTab] = useState(start);
  const [cutters, setCutters] = useState<BluetoothDevice[] | 'searching' | null>(null);
  const search = () => { setCutters('searching'); void act<BluetoothDevice[]>('bluetooth.list').then((l) => setCutters(l ?? null)); };
  const [licenses, setLicenses] = useState(false), [reporting, setReporting] = useState(false);
  const { config, machine } = app.use(), update = useUpdate();
  if (!config) return null;
  const refused = !machine.kind && !!machine.problem?.startsWith(NEEDS_PAIRING);
  const set = (p: Partial<Config>) => void act('config', { simulator: config.simulator, aiCut: config.aiCut, lang: config.lang, theme: config.theme, ...p });
  const copy = (x: string) => void navigator.clipboard.writeText(x).then(() => toast(t('Kopiert', 'Copied')));
  const udev = `echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="0b4d|3844", TAG+="uaccess", MODE="0660", GROUP="lp"' | sudo tee /etc/udev/rules.d/70-plotstudio.rules && sudo udevadm control --reload && sudo udevadm trigger`;
  const mcp = `claude mcp add --transport http plotstudio ${location.origin}/mcp`;
  if (licenses) return <Licenses back={() => setLicenses(false)} />;
  if (reporting) return <Report back={() => setReporting(false)} />;
  return (
    <Dialog title={t('Einstellungen', 'Settings')} onClose={close} actions={<button type="button" className="primary" onClick={close}>{t('Fertig', 'Done')}</button>}>
      <div className="tabs" role="tablist">{([['machine', t('Plotter', 'Cutter')], ['calibrate', t('Kalibrieren', 'Calibrate')], ['ai', t('KI', 'AI')], ['look', t('Darstellung', 'Appearance')]] as const).map(([k, n]) => <button type="button" role="tab" key={k} aria-selected={tab === k} onClick={() => setTab(k)}>{n}</button>)}</div>
      {tab === 'machine' && <>
      <p className="note">{machine.kind ? `${machine.model}${machine.version ? ` · ${machine.version}` : ''}${machine.tool ? ` · ${t('Eingesetzt', 'Inserted')}: ${{ empty: t('nichts', 'nothing'), autoblade: 'AutoBlade', ratchet: t('Ratschenmesser', 'ratchet blade'), pen: t('Stift', 'pen'), deepcut: t('Tiefschnittmesser', 'deep cut blade'), kraft: t('Kraftmesser', 'kraft blade'), rotary: t('Rollmesser', 'rotary blade') }[machine.tool] ?? machine.tool}` : ''}` : USB_ONLY ? t('Kein Plotter gefunden. Ist er eingeschaltet und per USB verbunden?', 'No cutter found. Is it on and connected by USB?') : t('Kein Plotter gefunden. Ist er eingeschaltet und per USB oder Bluetooth verbunden?', 'No cutter found. Is it on and connected by USB or Bluetooth?')}{machine.problem && !refused ? ` (${pickLang(machine.problem)})` : ''}</p>
      {!MAC && !WIN && machine.status !== 'ready' && <details open={machine.status === 'no-permission'}><summary>{t('Zugriff unter Linux einrichten', 'Set up access on Linux')}</summary><p className="note">{t('Führe das einmal im Terminal aus und stecke danach das USB-Kabel neu ein:', 'Run this once in a terminal, then replug the USB cable:')}</p><button type="button" className="code" onClick={() => copy(udev)}>{udev}</button></details>}
      {(!machine.kind || machine.kind === 'simulator') && <label className="field"><span>{t('Dein Plotter', 'Your cutter')}</span><select value={plotter().id} onChange={(e) => void act('config', { plotter: e.target.value })}>{PLOTTERS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
      {!plotter().tested && <p className="note warn">{t(`Auf der ${plotter().name} ist PlotStudio noch nicht erprobt. Mach den ersten Schnitt mit einem Rest und bleib dabei. `, `PlotStudio has not been tried on a ${plotter().name} yet. Make the first cut on a leftover piece and stay with it. `)}<button type="button" className="link" onClick={() => setReporting(true)}>{t('Sag uns, ob es klappt', 'Tell us whether it works')}</button></p>}
      <Toggle label={t('Virtueller Plotter', 'Virtual cutter')} hint={t('Zum Ausprobieren ohne Maschine', 'Try everything without a machine')} checked={config.simulator} onChange={(simulator) => set({ simulator })} />
      <h3>Bluetooth</h3>
      {USB_ONLY ? <p className="note">{t('Unter Windows verbindet sich PlotStudio bisher nur per USB. Silhouette Studio darf dabei nicht laufen.', 'On Windows PlotStudio connects by USB only so far. Silhouette Studio must not be running.')}</p> : config.bluetooth ? <><p className="note">{t(`Ohne USB-Kabel verbindet sich PlotStudio mit „${config.bluetooth.name}“.`, `Without a USB cable PlotStudio connects to “${config.bluetooth.name}”.`)}{machine.problem && !machine.kind && !refused ? ` ${pickLang(machine.problem)}` : ''}</p>{refused && <PairClassic address={config.bluetooth.address} />}<button type="button" onClick={() => void act('config', { bluetooth: null })}>{t('Bluetooth nicht mehr verwenden', 'Stop using Bluetooth')}</button></>
        : <><p className="note">{t('Schalte Bluetooth am Plotter und am Computer ein.', 'Turn on Bluetooth on the cutter and on the computer.')}{MAC ? ` ${t('Fragt macOS nach dem Zugriff auf Bluetooth, erlaube ihn. In den Systemeinstellungen koppeln musst du nichts.', 'If macOS asks for access to Bluetooth, allow it. There is nothing to pair in System Settings.')}` : ''}</p>
          <button type="button" disabled={cutters === 'searching'} onClick={search}>{cutters === 'searching' ? t('Suche läuft, etwa 10 Sekunden …', 'Searching, about 10 seconds …') : t('Plotter suchen', 'Find the cutter')}</button>
          {Array.isArray(cutters) && (cutters.length ? <div className="chips">{cutters.map((c) => <button type="button" key={c.address} onClick={() => { setCutters(null); void act('config', { bluetooth: c }); }}>{c.name}</button>)}</div> : <p className="note warn">{t('Kein Plotter gefunden. Leuchtet oder blinkt die Bluetooth-Taste am Gerät? Ein anderes Programm oder Handy darf nicht verbunden sein.', 'No cutter found. Is the Bluetooth button on the machine lit or blinking? No other program or phone may be connected.')}</p>)}</>}
      <button type="button" className="link" onClick={() => setReporting(true)}>{t('Bericht über Plotter und System erstellen', 'Create a report on cutter and system')}</button>
      </>}
      {tab === 'calibrate' && <Calibrate close={close} />}
      {tab === 'ai' && <>
      <p className="note">{t('Assistenten wie Claude können hier mitgestalten. Du siehst jede Änderung sofort und kannst sie rückgängig machen. In Claude Code verbindest du PlotStudio so:', 'Assistants such as Claude can work on the design with you. You see and can undo every change. Connect it in Claude Code with:')}</p>
      <button type="button" className="code" onClick={() => copy(mcp)}>{mcp}</button>
      <label className="field"><span>{t('Darf die KI schneiden?', 'May the AI cut?')}</span><select value={config.aiCut} onChange={(e) => set({ aiCut: e.target.value as Config['aiCut'] })}><option value="ask">{t('Jedes Mal nachfragen', 'Ask every time')}</option><option value="never">{t('Nie', 'Never')}</option><option value="allow">{t('Ohne Nachfrage', 'Without asking')}</option></select></label>
      </>}
      {tab === 'look' && <>
      <label className="field"><span>{t('Sprache', 'Language')}</span><select value={config.lang ?? ''} onChange={(e) => set({ lang: (e.target.value || null) as Config['lang'] })}><option value="">{t('Wie das System', 'System')}</option><option value="de">Deutsch</option><option value="en">English</option></select></label>
      <label className="field"><span>{t('Farbschema', 'Theme')}</span><select value={config.theme ?? ''} onChange={(e) => set({ theme: (e.target.value || null) as Config['theme'] })}><option value="">{t('Wie das System', 'System')}</option><option value="light">{t('Hell', 'Light')}</option><option value="dark">{t('Dunkel', 'Dark')}</option></select></label>
      <label className="field"><span>{t('Zahlen auf deiner Matte', 'Numbers on your mat')}</span><select value={config.matUnit} onChange={(e) => set({ matUnit: e.target.value as Config['matUnit'] })}><option value="in">{t('Zoll', 'Inches')}</option><option value="cm">{t('Zentimeter', 'Centimetres')}</option></select></label>
      <Toggle label={t('Neue Versionen melden', 'Tell me about new versions')} hint={t('Fragt einmal am Tag bei GitHub nach. Installiert wird nichts.', 'Asks GitHub once a day. Nothing is installed.')} checked={config.updates} onChange={(updates) => void act('config', { updates })} />
      </>}
      <p className="note version">PlotStudio {VERSION} · {update && <><a href={releasePage(update.version)} target="_blank" rel="noreferrer">{t(`${update.version} ist da`, `${update.version} is out`)}</a> · </>}<a href="https://buymeacoffee.com/plotstudio" target="_blank" rel="noreferrer">{t('Einen Kaffee ausgeben', 'Buy me a coffee')}</a> · <button type="button" className="link" onClick={() => setLicenses(true)}>{t('Lizenzen', 'Licences')}</button></p>
    </Dialog>
  );
}

const ISSUE = 'https://github.com/Vollstrecker1981/plotstudio/issues/new';
/** Everything somebody else needs to know about this cutter and computer, to read first and then pass on */
function Report({ back }: { back: () => void }) {
  const [facts, setFacts] = useState(''), [note, setNote] = useState(''), { machine } = app.use();
  useEffect(() => { void act<string>('report').then((r) => r && setFacts(r)); }, []);
  const all = `${note.trim() || t('(Beschreibe kurz, was geklappt hat und was nicht.)', '(Say briefly what worked and what did not.)')}\n\n\`\`\`\n${facts}\n\`\`\`\n`, title = machine.kind && machine.kind !== 'simulator' ? machine.model : 'PlotStudio';
  return (
    <Dialog title={t('Bericht zum Weitergeben', 'Report to pass on')} onClose={back} actions={<><button type="button" onClick={back}>{t('Zurück', 'Back')}</button><button type="button" disabled={!facts} onClick={() => open(`${ISSUE}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(all)}`)}>{t('Auf GitHub melden', 'Report on GitHub')}</button><button type="button" className="primary" disabled={!facts} onClick={() => void navigator.clipboard.writeText(all).then(() => toast(t('Kopiert', 'Copied')))}>{t('Kopieren', 'Copy')}</button></>}>
      <p className="note">{t('Hilft, wenn etwas nicht klappt oder du PlotStudio mit einem anderen Plotter ausprobierst. Namen und Projekte stehen nicht darin. Es wird nichts verschickt, bevor du es selbst tust.', 'Helps when something does not work or you try PlotStudio with another cutter. It contains no names and no projects. Nothing is sent until you send it yourself.')}</p>
      <label className="field stack"><span>{t('Was ist passiert?', 'What happened?')}</span><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Zum Beispiel: Verbindung klappt, der Schnitt sitzt 2 mm zu weit rechts.', 'For example: it connects, the cut is 2 mm too far to the right.')} /></label>
      <pre className="licenses facts" tabIndex={0} aria-label={t('Technische Angaben', 'Technical details')}>{facts}</pre>
    </Dialog>
  );
}

function Licenses({ back }: { back: () => void }) {
  const [text, setText] = useState('');
  useEffect(() => { void fetch('/licenses.txt').then((r) => (r.ok ? r.text() : Promise.reject())).then(setText, () => setText(t('Die Lizenztexte lassen sich nicht laden. Du findest sie auch auf GitHub.', 'The licence texts cannot be loaded. You also find them on GitHub.'))); }, []);
  return (
    <Dialog title={t('Lizenzen', 'Licences')} onClose={back} actions={<button type="button" className="primary" onClick={back}>{t('Zurück', 'Back')}</button>}>
      <p>{t('PlotStudio ist freie Software unter der GPL, Version 3 oder neuer. Du darfst es nutzen, ändern und weitergeben. Es kommt ohne jede Garantie, soweit das Gesetz es erlaubt.', 'PlotStudio is free software under the GPL, version 3 or later. You may use, change and share it. It comes with no warranty, to the extent permitted by law.')} <a href={`https://github.com/Vollstrecker1981/plotstudio/tree/v${VERSION}`} target="_blank" rel="noreferrer">{t('Quellcode dieser Version', 'Source code of this version')}</a></p>
      <pre className="licenses" tabIndex={0} aria-label={t('Lizenztexte', 'Licence texts')}>{text}</pre>
    </Dialog>
  );
}

export function RequestDialog({ request }: { request: CutRequest }) {
  const { doc, machine } = app.use(), answer = (ok: boolean) => void act('answer', { id: request.id, ok });
  return (
    <Dialog tone="cut" title={request.kind === 'cut' ? t(`„${request.by}“ möchte jetzt schneiden`, `“${request.by}” wants to cut now`) : t(`„${request.by}“ möchte einen Testschnitt machen`, `“${request.by}” wants to make a test cut`)} onClose={() => answer(false)} actions={<><button type="button" onClick={() => answer(false)}>{t('Nicht schneiden', 'Do not cut')}</button><button type="button" className="go" onClick={() => answer(true)}>{t('Schneiden', 'Cut')}</button></>}>
      {request.kind !== 'cut' && <p>{t(`Der Test beginnt ${((request.at?.[0] ?? 5) / 10).toLocaleString('de')} cm von links und ${((request.at?.[1] ?? 5) / 10).toLocaleString('de')} cm von oben und braucht ${{ test: '1 × 1', matrix: '5,2 × 3,8', fine: '3,8 × 2,4', position: '1 × 1' }[request.kind]} cm.`, `The test starts ${(request.at?.[0] ?? 5) / 10} cm from the left and ${(request.at?.[1] ?? 5) / 10} cm from the top and needs ${{ test: '1 × 1', matrix: '5.2 × 3.8', fine: '3.8 × 2.4', position: '1 × 1' }[request.kind]} cm.`)}</p>}
      {request.ids && <p>{t(`Geschnitten werden nur ${request.ids.length} von ${doc?.objects.length} Objekten.`, `Only ${request.ids.length} of ${doc?.objects.length} objects will be cut.`)}</p>}
      {request.layer && <p>{t(`Geschnitten wird nur „${doc?.layers.find((l) => l.id === request.layer)?.name}“. Lege dafür das passende Material ein.`, `Only “${doc?.layers.find((l) => l.id === request.layer)?.name}” will be cut. Load the matching material.`)}</p>}
      <p>{t(`Projekt „${doc?.name}“ auf ${machine.model || 'dem Plotter'}. Prüfe, ob das richtige Material eingelegt ist und nichts im Weg liegt.`, `Project “${doc?.name}” on ${machine.model || 'the cutter'}. Make sure the right material is loaded and nothing is in the way.`)}</p>
    </Dialog>
  );
}
