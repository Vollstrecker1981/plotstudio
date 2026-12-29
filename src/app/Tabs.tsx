import { useEffect, useRef, useState, type ReactNode } from 'react';
import { House, Plus, X } from 'lucide-react';
import { act, app, ctrl, t } from './api';
import { closeTab, newProject, showTab, ui } from './ui';
import { IconBtn, Rename } from './controls';

export function Tabs({ tools }: { tools: ReactNode }) {
  const { tabs, tab, jobTab, anyJob } = app.use(), { home } = ui.use(), [naming, setNaming] = useState<string | null>(null), ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab, home, tabs.length]);
  const start = t('Startseite', 'Start page');
  const busy = !['idle', 'done', 'cancelled', 'error'].includes(anyJob.phase);
  return (
    <>
      <button type="button" className={`tab home-tab${home ? ' on' : ''}`} aria-current={home ? 'page' : undefined} aria-label={start} title={start} onClick={() => ui.set({ home: true, menu: null })}><House /></button>
      <nav ref={ref} aria-label={t('Offene Projekte', 'Open projects')}>
        {tabs.map((x) => (
          <span key={x.id} className={`tab${!home && x.id === tab ? ' on' : ''}`} onAuxClick={(e) => { if (e.button === 1) void closeTab(x.id); }}>
            {naming === x.id ? <Rename value={x.name} label={t('Projektname', 'Project name')} onDone={(name) => { setNaming(null); if (name) void act('project.rename', { id: x.id, name }); }} />
              : <button type="button" aria-current={!home && x.id === tab ? 'page' : undefined} title={t(`${x.name} (Doppelklick zum Umbenennen)`, `${x.name} (double-click to rename)`)} onClick={() => void showTab(x.id)} onDoubleClick={() => setNaming(x.id)}>{busy && x.id === jobTab && <i title={t('Wird gerade geschnitten', 'Being cut right now')} />}<span>{x.name}</span></button>}
            {!home && x.id === tab && tools}
            <button type="button" className="tab-x" aria-label={t(`${x.name} schließen`, `Close ${x.name}`)} title={t('Schließen. Das Projekt bleibt gespeichert.', 'Close. The project stays saved.')} onClick={() => void closeTab(x.id)}><X /></button>
          </span>))}
      </nav>
      <IconBtn label={t('Neuer Tab', 'New tab')} keys={ctrl('T', '+')} onClick={() => void newProject()}><Plus /></IconBtn>
    </>
  );
}
