import { app, t } from './api';
import { ui } from './ui';

/** Name of a tool as the machine reports it */
export const toolName = (id: string) => ({ empty: t('leer', 'empty'), autoblade: 'AutoBlade', ratchet: t('Ratschenmesser', 'Ratchet blade'), pen: t('Stift', 'Pen'), deepcut: t('Tiefschnittmesser', 'Deep cut blade'), kraft: t('Kraftmesser', 'Kraft blade'), rotary: t('Rollmesser', 'Rotary blade'), error: t('nicht erkannt', 'not recognised') }[id] ?? t('unbekannt', 'unknown'));

/** The cutter in the top bar: its state, and below it what sits in each tool holder. */
export function MachineCard({ lost }: { lost: boolean }) {
  const { machine: m } = app.use(), away = m.status === 'offline' || m.status === 'no-permission';
  const state = away ? '' : { ready: t('bereit', 'ready'), moving: t('in Bewegung', 'moving'), unloaded: t('kein Material', 'no material'), paused: t('angehalten', 'paused'), cancelled: t('abgebrochen', 'cancelled') }[m.status as 'ready'];
  const status = lost ? t('Plotter getrennt', 'Cutter disconnected') : m.status === 'offline' ? t('Kein Plotter gefunden', 'No cutter found') : m.status === 'no-permission' ? t('Kein Zugriff auf den Plotter', 'No access to the cutter') : `${m.model.replace('Silhouette ', '')}${m.kind === 'simulator' ? t(' (virtuell)', ' (virtual)') : ''} · ${state}`;
  // Older cutters do not tell what is inserted; for them the card stays a single line.
  const tools = away ? [] : m.tools;
  return (
    <button type="button" className={`machine ${lost ? 'lost' : m.status}`} onClick={() => ui.set(away ? { dialog: 'settings' } : { mode: 'cut', home: false })}>
      <span className="state"><i />{status}</span>
      {tools.length > 0 && <span className="slots">{tools.map((id, n) => <span key={n} className="slot" data-tool={id} title={t(`Werkzeughalter ${n + 1}: ${toolName(id)}`, `Tool holder ${n + 1}: ${toolName(id)}`)}><b>{n + 1}</b>{toolName(id)}</span>)}</span>}
    </button>
  );
}
