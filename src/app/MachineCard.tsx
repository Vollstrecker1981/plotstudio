import type { MachineStatus } from '../engine/machine';
import { app, t } from './api';
import { ui } from './ui';

/** Name of a tool as the machine reports it */
export const toolName = (id: string) => ({ empty: t('leer', 'empty'), autoblade: 'AutoBlade', ratchet: t('Ratschenmesser', 'Ratchet blade'), pen: t('Stift', 'Pen'), deepcut: t('Tiefschnittmesser', 'Deep cut blade'), kraft: t('Kraftmesser', 'Kraft blade'), rotary: t('Rollmesser', 'Rotary blade'), error: t('nicht erkannt', 'not recognised') }[id] ?? t('unbekannt', 'unknown'));

const stateName = (s: MachineStatus) => ({ ready: t('bereit', 'ready'), moving: t('in Bewegung', 'moving'), unloaded: t('kein Material', 'no material'), paused: t('angehalten', 'paused'), cancelled: t('abgebrochen', 'cancelled') }[s as 'ready'] ?? '');
/** What sits in each holder. Older cutters do not tell; for them there is nothing to show. */
export const Slots = ({ tools }: { tools: string[] }) => (tools.length > 0 ? <span className="slots">{tools.map((id, n) => <span key={n} className="slot" data-tool={id} title={t(`Werkzeughalter ${n + 1}: ${toolName(id)}`, `Tool holder ${n + 1}: ${toolName(id)}`)}><b>{n + 1}</b>{toolName(id)}</span>)}</span> : null);

/** The cutter in the top bar: on one line: which one it is, what sits in each tool holder and whether material is in. A click leads to its settings. */
export function MachineCard({ lost }: { lost: boolean }) {
  const { machine: m } = app.use(), away = m.status === 'offline' || m.status === 'no-permission';
  const status = lost ? t('Plotter getrennt', 'Cutter disconnected') : m.status === 'offline' ? t('Kein Plotter gefunden', 'No cutter found') : m.status === 'no-permission' ? t('Kein Zugriff auf den Plotter', 'No access to the cutter') : `${m.model.replace('Silhouette ', '')}${m.kind === 'simulator' ? t(' (virtuell)', ' (virtual)') : ''}`;
  return (
    <button type="button" className={`machine ${lost ? 'lost' : m.status}`} onClick={() => ui.set({ dialog: 'cutter' })}>
      <span className="state"><i />{status}</span>
      {!away && !lost && <span className="inside"><Slots tools={m.tools} /><small>{stateName(m.status)}</small></span>}
    </button>
  );
}
