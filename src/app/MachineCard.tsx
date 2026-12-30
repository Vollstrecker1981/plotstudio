import { useState } from 'react';
import { Check } from 'lucide-react';
import type { MachineStatus } from '../engine/machine';
import { act, app, t } from './api';
import { Popup } from './controls';
import { ui } from './ui';

/** Name of a tool as the machine reports it */
export const toolName = (id: string) => ({ empty: t('leer', 'empty'), autoblade: 'AutoBlade', ratchet: t('Ratschenmesser', 'Ratchet blade'), pen: t('Stift', 'Pen'), blade: t('Messer', 'Blade'), deepcut: t('Tiefschnittmesser', 'Deep cut blade'), kraft: t('Kraftmesser', 'Kraft blade'), rotary: t('Rollmesser', 'Rotary blade'), error: t('nicht erkannt', 'not recognised') }[id] ?? t('unbekannt', 'unknown'));

const stateName = (s: MachineStatus) => ({ ready: t('bereit', 'ready'), moving: t('in Bewegung', 'moving'), unloaded: t('kein Material', 'no material'), paused: t('angehalten', 'paused'), cancelled: t('abgebrochen', 'cancelled') }[s as 'ready'] ?? '');
/** What sits in each holder. Some cannot be read, for example printed ones; a click lets the person say what is in there. Older cutters do not tell; for them there is nothing to show. */
export function Slots() {
  const { machine: m, anyJob } = app.use(), { tools } = m, [at, setAt] = useState<{ n: number; x: number; y: number } | null>(null);
  const busy = ['registering', 'running', 'paused', 'toolchange'].includes(anyJob.phase), own = (n: number) => tools[n] !== m.reported[n];
  const pick = (as: 'pen' | 'blade' | null) => { if (at) void act('holder', { holder: at.n + 1, as }); };
  const item = (on: boolean, name: string, as: 'pen' | 'blade' | null) => <button type="button" role="menuitemradio" aria-checked={on} onClick={() => pick(as)}><Check style={on ? undefined : { visibility: 'hidden' }} />{name}</button>;
  if (!tools.length) return null;
  return <>
    <span className="slots">{tools.map((id, n) => { const name = t(`Werkzeughalter ${n + 1}: ${toolName(id)}`, `Tool holder ${n + 1}: ${toolName(id)}`); return <button type="button" key={n} className={`slot${own(n) ? ' own' : ''}`} data-tool={id} disabled={busy} aria-haspopup="menu" aria-label={name} title={own(n) ? `${name} (${t('von dir gewählt', 'chosen by you')})` : name} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt({ n, x: r.left, y: r.bottom + 6 }); }}><b>{n + 1}</b>{toolName(id)}</button>; })}</span>
    {at && !busy && tools[at.n] && <Popup x={at.x} y={at.y} label={t('Was steckt im Halter?', 'What is in the holder?')} onClose={() => setAt(null)}>
      <p className="menu-title">{at.n ? t('Rechter Halter', 'Right holder') : m.tools.length > 1 ? t('Linker Halter', 'Left holder') : t('Halter', 'Holder')}</p>
      {item(!own(at.n), t(`Automatisch: ${toolName(m.reported[at.n])}`, `Automatic: ${toolName(m.reported[at.n])}`), null)}
      {item(own(at.n) && tools[at.n] === 'pen', t('Stift', 'Pen'), 'pen')}
      {item(own(at.n) && tools[at.n] === 'blade', t('Messer', 'Blade'), 'blade')}
      <p className="menu-note">{t('Für Halter, die der Plotter nicht erkennt, etwa selbst gedruckte.', 'For holders the cutter does not recognise, such as printed ones.')}</p>
    </Popup>}
  </>;
}

/** The cutter in the top bar, on one line: which one it is, what sits in each tool holder and whether material is in. A click leads to its settings. */
export function MachineCard({ lost }: { lost: boolean }) {
  const { machine: m, anyJob } = app.use(), away = m.status === 'offline' || m.status === 'no-permission';
  // Between two packets the machine reports for a moment that it is ready. The job is not over for that.
  const shown = m.status === 'ready' && ['registering', 'running'].includes(anyJob.phase) ? 'moving' : m.status;
  const status = lost ? t('Plotter getrennt', 'Cutter disconnected') : m.status === 'offline' ? m.driver ? t('Plotter hat falschen Treiber', 'Cutter has the wrong driver') : t('Kein Plotter gefunden', 'No cutter found') : m.status === 'no-permission' ? t('Kein Zugriff auf den Plotter', 'No access to the cutter') : `${m.model.replace('Silhouette ', '')}${m.kind === 'simulator' ? t(' (virtuell)', ' (virtual)') : ''}`;
  return (
    <div className={`machine ${lost ? 'lost' : m.status}`} onClick={(e) => { if (!(e.target as Element).closest('.slots, .menu-pop')) ui.set({ dialog: 'cutter' }); }}>
      <button type="button" className="state"><i />{status}</button>
      {!away && !lost && <span className="inside"><Slots /><small>{stateName(shown)}</small></span>}
    </div>
  );
}
