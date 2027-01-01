import { LANGS, LANG_NAMES } from '../core/i18n';
import { DRAFTS } from '../core/i18n/message';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Cable, Crosshair, Palette, SlidersHorizontal, Sparkles } from 'lucide-react';
import { leAddress, type BluetoothDevice } from '../core/bluetooth';
import { PLOTTERS } from '../core/machines';
import type { InkscapeState } from '../engine/inkscape';
import type { Config } from '../engine/engine';
import { VERSION } from '../version';
import { act, app, MAC, msg, plotter, say, t, toast, USB_ONLY, WIN } from './api';
import { Calibrate } from './Calibrate';
import { Card, Dialog, Swatches, Toggle } from './controls';
import { Slots } from './MachineCard';
import { GREEN, paint, TINTS } from './theme';
import { ui } from './ui';
import { useUpdate } from './updates';

const close = () => ui.set({ dialog: null });
const set = (p: Partial<Config>) => void act('config', p);
const copy = (x: string) => void navigator.clipboard.writeText(x).then(() => toast(t('Kopiert', 'Copied')));

export type SettingsTab = 'machine' | 'calibrate' | 'look' | 'ai' | 'general';
/** What everybody looks for comes first, what belongs to the machine second. */
const GROUPS = (): { title: string; tabs: [SettingsTab, string, ReactNode][] }[] => [
  { title: 'PlotStudio', tabs: [['general', t('Allgemein', 'General'), <SlidersHorizontal />], ['look', t('Darstellung', 'Appearance'), <Palette />], ['ai', t('KI', 'AI'), <Sparkles />]] },
  { title: t('Maschine', 'Machine'), tabs: [['machine', t('Plotter', 'Cutter'), <Cable />], ['calibrate', t('Kalibrieren', 'Calibrate'), <Crosshair />]] },
];

export function SettingsDialog({ start }: { start: SettingsTab }) {
  const [tab, setTab] = useState(start), [page, setPage] = useState<'licenses' | 'report' | null>(null);
  const { config } = app.use(), update = useUpdate();
  if (!config) return null;
  if (page === 'licenses') return <Licenses back={() => setPage(null)} />;
  if (page === 'report') return <Report back={() => setPage(null)} />;
  const groups = GROUPS(), all = groups.flatMap((g) => g.tabs);
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const [next] = all[(all.findIndex(([k]) => k === tab) + d + all.length) % all.length];
    setTab(next); document.getElementById(`set-${next}`)?.focus();
  };
  return (
    <Dialog tone="settings" title={t('Einstellungen', 'Settings')} onClose={close} actions={<>
      <p className="note version">PlotStudio {VERSION} · {update && <><button type="button" className="link" onClick={() => ui.set({ dialog: 'update' })}>{t(`${update.version} ist da`, `${update.version} is out`)}</button> · </>}<a href="https://buymeacoffee.com/plotstudio" target="_blank" rel="noreferrer">{t('Einen Kaffee ausgeben', 'Buy me a coffee')}</a> · <button type="button" className="link" onClick={() => setPage('licenses')}>{t('Lizenzen', 'Licences')}</button></p>
      <button type="button" className="primary" onClick={close}>{t('Fertig', 'Done')}</button></>}>
      <nav role="tablist" aria-orientation="vertical" aria-label={t('Bereiche', 'Sections')} onKeyDown={keys}>{groups.map((g) => <div key={g.title} role="presentation"><small aria-hidden>{g.title}</small>{g.tabs.map(([k, name, icon]) => <button type="button" role="tab" key={k} id={`set-${k}`} aria-controls="set-page" aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}>{icon}{name}</button>)}</div>)}</nav>
      <div className="set-page" role="tabpanel" id="set-page" aria-labelledby={`set-${tab}`} key={tab}>
        {tab === 'machine' && <Cutter config={config} report={() => setPage('report')} />}
        {tab === 'calibrate' && <Calibrate close={close} />}
        {tab === 'look' && <Look config={config} />}
        {tab === 'ai' && <Assistant config={config} />}
        {tab === 'general' && <General config={config} />}
      </div>
    </Dialog>
  );
}

function Cutter({ config, report }: { config: Config; report: () => void }) {
  const { machine } = app.use(), refused = !machine.kind && machine.problem?.msg?.id === 'bluetooth.pair';
  const udev = `echo 'SUBSYSTEM=="usb", ATTR{idVendor}=="0b4d|3844", TAG+="uaccess", MODE="0660", GROUP="lp"' | sudo tee /etc/udev/rules.d/70-plotstudio.rules && sudo udevadm control --reload && sudo udevadm trigger`;
  return <>
    <Card title={t('Dein Plotter', 'Your cutter')}>
      {machine.kind ? <Connected /> : machine.driver ? <OtherDriver name={machine.driver} /> : <p className="note">{USB_ONLY ? t('Kein Plotter gefunden. Ist er eingeschaltet und per USB verbunden?', 'No cutter found. Is it on and connected by USB?') : t('Kein Plotter gefunden. Ist er eingeschaltet und per USB oder Bluetooth verbunden?', 'No cutter found. Is it on and connected by USB or Bluetooth?')}{machine.problem && !refused ? ` (${say(machine.problem)})` : ''}</p>}
      {!MAC && !WIN && machine.status !== 'ready' && <details open={machine.status === 'no-permission'}><summary>{t('Zugriff unter Linux einrichten', 'Set up access on Linux')}</summary><p className="note">{t('Führe das einmal im Terminal aus und stecke danach das USB-Kabel neu ein:', 'Run this once in a terminal, then replug the USB cable:')}</p><button type="button" className="code" onClick={() => copy(udev)}>{udev}</button></details>}
      {(!machine.kind || machine.kind === 'simulator') && <label className="field"><span>{t('Modell', 'Model')}</span><select value={plotter().id} onChange={(e) => set({ plotter: e.target.value })}>{PLOTTERS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
      {!plotter().tested && <p className="note warn">{t(`Auf der ${plotter().name} ist PlotStudio noch nicht erprobt. Mach den ersten Schnitt mit einem Rest und bleib dabei. `, `PlotStudio has not been tried on a ${plotter().name} yet. Make the first cut on a leftover piece and stay with it. `)}<button type="button" className="link" onClick={report}>{t('Sag uns, ob es klappt', 'Tell us whether it works')}</button></p>}
    </Card>
    <Card title="Bluetooth"><Bluetooth config={config} refused={refused} /></Card>
    <Card title={t('Ausprobieren und Hilfe', 'Trying out and help')}>
      <Toggle label={t('Virtueller Plotter', 'Virtual cutter')} hint={t('Zum Ausprobieren ohne Maschine', 'Try everything without a machine')} checked={config.simulator} onChange={(simulator) => set({ simulator })} />
      <button type="button" className="link" onClick={report}>{t('Bericht über Plotter und System erstellen', 'Create a report on cutter and system')}</button>
    </Card>
  </>;
}

/** Windows: somebody has exchanged the driver with Zadig. The entries are called the way Windows shows them in each language. */
function OtherDriver({ name }: { name: string }) {
  return <>
    <p className="note warn" role="alert">{t(`Der Plotter ist da, aber unter Windows ist für ihn der Treiber „${name}“ eingestellt. Damit erreicht PlotStudio ihn nicht. Solche Treiber richtet meist das Programm Zadig ein, für ein anderes Schneideprogramm.`, `The cutter is there, but Windows uses the driver “${name}” for it, and PlotStudio cannot reach it that way. Such drivers are usually set up with Zadig, for another cutting program.`)}</p>
    <p>{t('So stellst du ihn zurück. Du brauchst dafür Administratorrechte.', 'To change it back you need administrator rights:')}</p>
    <ol className="steps">
      <li>{t('Klick mit rechts auf den Startknopf von Windows und öffne den Geräte-Manager.', 'Right-click the Windows start button and open Device Manager.')}</li>
      <li>{t(`Such den Plotter. Er steht meist unter „${name}“ oder „USB-Geräte“.`, `Find the cutter. It is usually listed under “${name}” or “Universal Serial Bus devices”.`)}</li>
      <li>{t('Klick ihn mit rechts an und wähle „Treiber aktualisieren“, dann „Auf meinem Computer nach Treibern suchen“ und „Aus einer Liste verfügbarer Treiber auf meinem Computer auswählen“.', 'Right-click it and choose “Update driver”, then “Browse my computer for drivers” and “Let me pick from a list of available drivers on my computer”.')}</li>
      <li>{t('Wähle „USB-Druckerunterstützung“ und klick auf „Weiter“.', 'Choose “USB Printing Support” and click “Next”.')}</li>
      <li>{t('Zieh das USB-Kabel ab und steck es wieder ein.', 'Unplug the USB cable and plug it in again.')}</li>
    </ol>
    <p className="note">{t('Silhouette Studio läuft mit diesem Treiber auch. Das andere Programm braucht vielleicht wieder seinen eigenen.', 'Silhouette Studio works with this driver too. The other program may need its own one again.')}</p>
  </>;
}

/** The model first, then what is in it, and the firmware last. How it is connected says the card below. */
function Connected() {
  const { machine: m } = app.use();
  return <div className="cutter">
    <b><i />{m.model}</b>
    <dl>
      {m.tools.length > 0 && <><dt>{t('Halter', 'Slots')}</dt><dd><Slots /></dd></>}
      <dt>{t('Material', 'Material')}</dt><dd>{m.status === 'unloaded' ? t('Nicht eingelegt', 'Not loaded') : t('Eingelegt', 'Loaded')}</dd>
      {m.version && <><dt>Firmware</dt><dd>{/V(\d[\d.]*)/.exec(m.version)?.[1] ?? m.version.trim()}</dd></>}
    </dl>
  </div>;
}

function Bluetooth({ config, refused }: { config: Config; refused: boolean }) {
  const { machine } = app.use(), [cutters, setCutters] = useState<BluetoothDevice[] | 'searching' | null>(null);
  const search = () => { setCutters('searching'); void act<BluetoothDevice[]>('bluetooth.list').then((l) => setCutters(l ?? null)); };
  if (USB_ONLY) return <p className="note">{t('Unter Windows verbindet sich PlotStudio bisher nur per USB. Silhouette Studio darf dabei nicht laufen.', 'On Windows PlotStudio connects by USB only so far. Silhouette Studio must not be running.')}</p>;
  if (config.bluetooth) return <>
    <p className="note">{t(`Ohne USB-Kabel verbindet sich PlotStudio mit „${config.bluetooth.name}“.`, `Without a USB cable PlotStudio connects to “${config.bluetooth.name}”.`)}{machine.problem && !machine.kind && !refused ? ` ${say(machine.problem)}` : ''}</p>
    {refused && <PairClassic address={config.bluetooth.address} />}
    {/* Over LE, as on a Mac, PlotStudio sends this way in any case. */}
    {!MAC && <Toggle label={t('Vorsichtig senden', 'Send gently')} hint={t('Zum Ausprobieren, falls die Verbindung beim Schneiden abbricht. Der Plotter hält dann öfter kurz an.', 'Worth a try if the connection drops while cutting. The cutter will make short stops more often.')} checked={config.gentle} onChange={(gentle) => set({ gentle })} />}
    <button type="button" onClick={() => set({ bluetooth: null })}>{t('Bluetooth nicht mehr verwenden', 'Stop using Bluetooth')}</button>
  </>;
  return <>
    <p className="note">{t('Schalte Bluetooth am Plotter und am Computer ein.', 'Turn on Bluetooth on the cutter and on the computer.')}{MAC ? ` ${t('Fragt macOS nach dem Zugriff auf Bluetooth, erlaube ihn. In den Systemeinstellungen koppeln musst du nichts.', 'If macOS asks for access to Bluetooth, allow it. There is nothing to pair in System Settings.')}` : ''}</p>
    <button type="button" disabled={cutters === 'searching'} onClick={search}>{cutters === 'searching' ? t('Suche läuft, etwa 10 Sekunden …', 'Searching, about 10 seconds …') : t('Plotter suchen', 'Find the cutter')}</button>
    {Array.isArray(cutters) && (cutters.length ? <div className="chips">{cutters.map((c) => <button type="button" key={c.address} onClick={() => { setCutters(null); set({ bluetooth: c }); }}>{c.name}</button>)}</div> : <p className="note warn">{t('Kein Plotter gefunden. Leuchtet oder blinkt die Bluetooth-Taste am Gerät? Ein anderes Programm oder Handy darf nicht verbunden sein.', 'No cutter found. Is the Bluetooth button on the machine lit or blinking? No other program or phone may be connected.')}</p>)}
  </>;
}

function Look({ config }: { config: Config }) {
  const themes = [[null, t('Wie das System', 'System')], ['light', t('Hell', 'Light')], ['dark', t('Dunkel', 'Dark')]] as const;
  return <>
    <Card title={t('Farben', 'Colours')}>
      <div className="field"><span id="set-theme">{t('Farbschema', 'Theme')}</span><div className="seg" role="radiogroup" aria-labelledby="set-theme">{themes.map(([v, name]) => <label key={name} className={config.theme === v ? 'on' : ''}><input type="radio" name="theme" checked={config.theme === v} onChange={() => set({ theme: v })} />{name}</label>)}</div></div>
      <Tint saved={config.accent} />
    </Card>
    <Card title={t('Schneidematte', 'Cutting mat')}>
      <label className="field"><span>{t('Zahlen auf deiner Matte', 'Numbers on your mat')}</span><select value={config.matUnit} onChange={(e) => set({ matUnit: e.target.value as Config['matUnit'] })}><option value="in">{t('Zoll', 'Inches')}</option><option value="cm">{t('Zentimeter', 'Centimetres')}</option></select></label>
      <p className="note">{t('Nur für die gezeichnete Matte, so wie sie bei deiner links und oben aufgedruckt sind. Die Maßeinheit stellst du unter Allgemein ein.', 'Only for the mat on the screen, as printed on the left and top of yours. The unit for lengths is under General.')}</p>
    </Card>
  </>;
}

/** The colour picker reports every step of a drag: all of them are shown at once, but only the last one is stored. */
function Tint({ saved }: { saved: string | null }) {
  const [now, setNow] = useState(saved), open = useRef<string | null | undefined>(undefined), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const store = () => { clearTimeout(timer.current); if (open.current !== undefined) set({ accent: open.current }); open.current = undefined; };
  useEffect(() => store, []);
  const pick = (hex: string) => { const c = hex === GREEN ? null : hex; setNow(c); paint(c); open.current = c; clearTimeout(timer.current); timer.current = setTimeout(store, 250); };
  return <div className="field stack"><span>{t('Farbe von Matte und Bedienung', 'Colour of mat and controls')}</span><Swatches list={TINTS} value={now ?? GREEN} label={t('Farbe von Matte und Bedienung', 'Colour of mat and controls')} onPick={pick} free />
    <small className="note">{t('Zahlen und Symbole wechseln je nach Farbe zwischen hell und dunkel.', 'Numbers and icons switch between light and dark to suit your colour.')}</small></div>;
}

function Assistant({ config }: { config: Config }) {
  const { mcpClients } = app.use(), mcp = `claude mcp add --transport http plotstudio ${location.origin}/mcp`;
  return <>
    <Card title={t('Verbinden', 'Connect')}>
      <p className={mcpClients > 0 ? 'linked on' : 'linked'} role="status"><i />{mcpClients > 0 ? t('Ein Assistent ist verbunden', 'An assistant is connected') : t('Kein Assistent verbunden', 'No assistant connected')}</p>
      <p className="note">{t('Assistenten wie Claude können hier mitgestalten. Du siehst jede Änderung sofort und kannst sie rückgängig machen. In Claude Code verbindest du PlotStudio so:', 'Assistants such as Claude can work on the design with you. You see and can undo every change. Connect it in Claude Code with:')}</p>
      <button type="button" className="code" onClick={() => copy(mcp)}>{mcp}</button>
    </Card>
    <Card title={t('Erlaubnis', 'Permission')}>
      <label className="field"><span>{t('Darf die KI schneiden?', 'May the AI cut?')}</span><select value={config.aiCut} onChange={(e) => set({ aiCut: e.target.value as Config['aiCut'] })}><option value="ask">{t('Jedes Mal nachfragen', 'Ask every time')}</option><option value="never">{t('Nie', 'Never')}</option><option value="allow">{t('Ohne Nachfrage', 'Without asking')}</option></select></label>
    </Card>
  </>;
}

/** One click puts an entry into the Extensions menu of Inkscape. */
function Inkscape() {
  const [state, setState] = useState<InkscapeState | null>(null), [fresh, setFresh] = useState(false), go = async (what?: 'install' | 'remove') => { const s = await act<InkscapeState>('inkscape', { do: what }); if (s) { setState(s); setFresh(what === 'install'); } };
  useEffect(() => { void go(); }, []);
  return (
    <Card title="Inkscape">
      <p className="note">{t('Schickt deine Zeichnung aus Inkscape hierher, als neues Projekt in Originalgröße.', 'Sends your drawing from Inkscape to PlotStudio, as a new project in its true size.')}</p>
      {state === 'installed' ? <>
        <p className="linked on" role="status"><i />{fresh ? t('Eingerichtet. Starte Inkscape neu.', 'Set up. Restart Inkscape.') : t('Die Erweiterung ist eingerichtet', 'The extension is set up')}</p>
        <p className="note">{t('In Inkscape: Erweiterungen › PlotStudio › An PlotStudio senden. Ist etwas ausgewählt, kommt nur das an.', 'In Inkscape: Extensions › PlotStudio › Send to PlotStudio. If something is selected, only that is sent.')}</p>
        <button type="button" className="link" onClick={() => void go('remove')}>{t('Erweiterung entfernen', 'Remove the extension')}</button>
      </> : state === 'none' ? <><p className="note warn">{t('Inkscape wurde auf diesem Computer nicht gefunden. Installiere es und starte es einmal.', 'Inkscape was not found on this computer. Install it and start it once.')}</p><button type="button" className="link" onClick={() => void go()}>{t('Noch einmal suchen', 'Search again')}</button></>
        : <button type="button" disabled={!state} onClick={() => void go('install')}>{t('Inkscape-Erweiterung einrichten', 'Set up the Inkscape extension')}</button>}
    </Card>
  );
}

function General({ config }: { config: Config }) {
  return <>
    <Card title={t('Sprache und Einheiten', 'Language and units')}>
      <label className="field"><span>{t('Sprache von PlotStudio', 'Language of PlotStudio')}</span><select value={config.lang ?? ''} onChange={(e) => set({ lang: (e.target.value || null) as Config['lang'] })}><option value="">{t('Wie das System', 'System')}</option>{LANGS.map((l) => <option key={l} value={l}>{LANG_NAMES[l]}{DRAFTS.includes(l) && ` (${msg('settings.draft')})`}</option>)}</select></label>
      <label className="field"><span>{t('Maßeinheit', 'Units')}</span><select value={config.unit} onChange={(e) => set({ unit: e.target.value as Config['unit'] })}><option value="mm">{t('Millimeter', 'Millimetres')}</option><option value="cm">{t('Zentimeter', 'Centimetres')}</option><option value="in">{t('Zoll', 'Inches')}</option></select></label>
    </Card>
    <Card title={t('Zeichnen', 'Drawing')}>
      <Toggle label={t('Punkte rasten an Pfaden ein', 'Points snap to paths')} hint={t('Mit der Zeichenfeder, bei Linien und beim Bearbeiten von Punkten. Mit Alt bleibt ein einzelner Punkt frei.', 'With the pen, for lines and when editing nodes. Hold Alt to keep a single point free.')} checked={config.snap} onChange={(snap) => set({ snap })} />
    </Card>
    <Inkscape />
    <Card title={t('Neue Versionen', 'New versions')}>
      <Toggle label={t('Neue Versionen melden', 'Tell me about new versions')} hint={t('Fragt einmal am Tag bei GitHub nach. Installiert wird nichts.', 'Asks GitHub once a day. Nothing is installed.')} checked={config.updates} onChange={(updates) => set({ updates })} />
    </Card>
  </>;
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
