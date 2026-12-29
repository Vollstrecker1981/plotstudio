import { Fragment, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { VERSION } from '../version';
import { lang, t } from './api';
import { Dialog } from './controls';
import { ui } from './ui';
import { releasePage, useUpdate } from './updates';

const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;
/** Bold, code and links inside a line. Everything else stays plain text, nothing is ever taken as HTML. */
const inline = (s: string): ReactNode => s.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^\s)]+\))/).map((p, i) => {
  const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(p);
  return <Fragment key={i}>{link ? <Out href={link[2]}>{inline(link[1])}</Out> : /^\*\*.+\*\*$/.test(p) ? <b>{inline(p.slice(2, -2))}</b> : /^`.+`$/.test(p) ? <code>{p.slice(1, -1)}</code> : p}</Fragment>;
});
/** The little bit of Markdown that release notes are written in */
function Notes({ text }: { text: string }) {
  return <>{text.replace(/^#{1,6} .*$/gm, '\n$&\n').split(/\n\s*\n/).filter((b) => b.trim()).map((block, i) => {
    const head = /^#{1,6} (.*)/.exec(block.trim());
    if (head) return <h4 key={i}>{inline(head[1])}</h4>;
    // A list may follow its paragraph without an empty line.
    const lines = block.trim().split('\n'), at = lines.findIndex((l) => /^[-*] /.test(l)), before = at < 0 ? lines : lines.slice(0, at);
    const items: string[] = [];
    for (const l of at < 0 ? [] : lines.slice(at)) if (/^[-*] /.test(l)) items.push(l.slice(2)); else items[items.length - 1] += ` ${l.trim()}`;
    return <Fragment key={i}>{before.length > 0 && <p>{inline(before.join(' '))}</p>}{items.length > 0 && <ul>{items.map((l, k) => <li key={k}>{inline(l)}</li>)}</ul>}</Fragment>;
  })}</>;
}

/** What is new, before the download page opens. Versions that were skipped are listed too. */
export function UpdateDialog() {
  const update = useUpdate(), close = () => ui.set({ dialog: null });
  if (!update) return null;
  const page = releasePage(update.version);
  return (
    <Dialog title={t(`Neu in Version ${update.version}`, `New in version ${update.version}`)} onClose={close} actions={<>
      <button type="button" onClick={close}>{t('Später', 'Later')}</button>
      <button type="button" className="primary" onClick={() => { open(page, '_blank', 'noreferrer'); close(); }}><Download />{t('Zum Download', 'Go to the download')}</button></>}>
      <div className="news" tabIndex={0} role="region" aria-label={t('Neuerungen', 'What is new')}>
        {update.notes.length ? update.notes.map((n) => <section key={n.version}>{update.notes.length > 1 && <h3>{t(`Version ${n.version}`, `Version ${n.version}`)}</h3>}<Notes text={n.text[lang()] ?? n.text.en} /></section>)
          : <p>{t('Was sich geändert hat, steht auf der Download-Seite.', 'The download page tells you what has changed.')}</p>}
      </div>
      <p className="note">{t(`Du nutzt Version ${VERSION}. Deine Projekte und Einstellungen bleiben erhalten.`, `You are using version ${VERSION}. Your projects and settings stay as they are.`)}</p>
      <p className="note coffee">{t('PlotStudio ist kostenlos. Wenn es dir gefällt, freue ich mich über einen Kaffee.', 'PlotStudio is free. If you like it, a coffee makes me happy.')} <Out href="https://buymeacoffee.com/plotstudio">{t('Einen Kaffee ausgeben', 'Buy me a coffee')}</Out></p>
    </Dialog>
  );
}
