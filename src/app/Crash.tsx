import { Component, type ErrorInfo, type ReactNode } from 'react';
import { call, t } from './api';

/** An error while drawing the window would leave it empty. The projects live in the engine, so loading again brings everything back. */
export class Crash extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }; }
  componentDidCatch(_: unknown, info: ErrorInfo) { void call('problem', { text: `${this.state.error} ${(info.componentStack ?? '').trim().split('\n').slice(0, 3).map((l) => l.trim().split(' (')[0]).join(' ')}` }).catch(() => {}); }
  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <main className="boot crash" role="alert">
        <img src="./icon.svg" alt="" width={56} />
        <h1>{t('Die Anzeige ist hängen geblieben', 'The display got stuck')}</h1>
        <p>{t('Deine Projekte sind gespeichert. Lade die Anzeige neu, dann geht es weiter. Ein laufender Schnitt läuft weiter.', 'Your projects are saved. Reload the display to go on. A running cut continues.')}</p>
        <button type="button" className="primary" onClick={() => location.reload()}>{t('Neu laden', 'Reload')}</button>
        <small>{this.state.error}</small>
      </main>
    );
  }
}
