import { useEffect, useRef, useState } from 'react';
import { House, Plus, X } from 'lucide-react';
import { act, app, t } from './api';
import { closeTab, newProject, showTab, ui } from './ui';
import { IconBtn, Rename } from './controls';

export function Tabs() {
  const { tabs, tab, jobTab, anyJob } = app.use(), { home } = ui.use(), [naming, setNaming] = useState<string | null>(null), ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab, home, tabs.length]);
  const busy = !['idle', 'done', 'cancelled', 'error'].includes(anyJob.phase);
  return (
    <nav className="tabs-bar" aria-label={t('Offene Projekte', 'Open projects')}>
      <IconBtn label={t('Startseite', 'Start page')} active={home} onClick={() => ui.set({ home: true, menu: null })}><House /></IconBtn>
      <section ref={ref}>
        {tabs.map((x) => (
          <span key={x.id} className={`tab${!home && x.id === tab ? ' on' : ''}`} onAuxClick={(e) => { if (e.button === 1) void closeTab(x.id); }}>
            {naming === x.id ? <Rename value={x.name} label={t('Projektname', 'Project name')} onDone={(name) => { setNaming(null); if (name) void act('project.rename', { id: x.id, name }); }} />
              : <button type="button" aria-current={!home && x.id === tab ? 'page' : undefined} title={t(`${x.name} (Doppelklick zum Umbenennen)`, `${x.name} (double-click to rename)`)} onClick={() => void showTab(x.id)} onDoubleClick={() => setNaming(x.id)}>{busy && x.id === jobTab && <i title={t('Wird gerade geschnitten', 'Being cut right now')} />}<span>{x.name}</span></button>}
            <button type="button" className="tab-x" aria-label={t(`${x.name} schließen`, `Close ${x.name}`)} title={t('Schließen. Das Projekt bleibt gespeichert.', 'Close. The project stays saved.')} onClick={() => void closeTab(x.id)}><X /></button>
          </span>))}
      </section>
      <IconBtn label={t('Neuer Tab', 'New tab')} keys={t('Strg+T', 'Ctrl+T')} onClick={() => void newProject()}><Plus /></IconBtn>
    </nav>
  );
}
