import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pick, type Lang } from '../core/i18n';
import { DATA_DIR, ROOT } from './paths';

/** An entry in the Extensions menu of Inkscape that sends the drawing here. It consists of three files in the folder of the person. */
export type InkscapeState = 'none' | 'ready' | 'installed';
const NAMES = ['plotstudio_send.inx', 'plotstudio_send.py', 'plotstudio_send.json'] as const;

/** Where Inkscape keeps what belongs to the person, for each way to install it */
export function profiles(home = homedir(), env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string[] {
  const own = env.INKSCAPE_PROFILE_DIR ? [env.INKSCAPE_PROFILE_DIR] : [];
  if (platform === 'win32') return [...own, join(env.APPDATA || join(home, 'AppData/Roaming'), 'inkscape')];
  if (platform === 'darwin') return [...own, join(home, 'Library/Application Support/org.inkscape.Inkscape/config/inkscape')];
  return [...own, join(env.XDG_CONFIG_HOME || join(home, '.config'), 'inkscape'), join(home, '.var/app/org.inkscape.Inkscape/config/inkscape'), join(home, 'snap/inkscape/current/.config/inkscape')];
}
const found = () => profiles().filter((d) => existsSync(d)), folder = (d: string) => join(d, 'extensions'), has = (d: string) => existsSync(join(folder(d), NAMES[0]));

function files(lang: Lang): Record<(typeof NAMES)[number], string> {
  const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const name = pick(lang, { de: 'An PlotStudio senden', en: 'Send to PlotStudio' });
  const tip = pick(lang, { de: 'Öffnet die Auswahl oder die ganze Zeichnung als neues Projekt', en: 'Opens the selection or the whole drawing as a new project' });
  const texts = {
    off: pick(lang, { de: 'PlotStudio läuft gerade nicht. Starte es und versuche es noch einmal.', en: 'PlotStudio is not running. Start it and try again.' }),
    old: pick(lang, { de: 'PlotStudio konnte die Zeichnung nicht annehmen. Ist die neueste Version installiert?', en: 'PlotStudio could not take the drawing. Is the latest version installed?' }),
  };
  return {
    'plotstudio_send.inx': `<?xml version="1.0" encoding="UTF-8"?>
<inkscape-extension xmlns="http://www.inkscape.org/namespace/inkscape/extension">
  <name>${xml(name)}</name>
  <id>io.github.plotstudio.send</id>
  <effect needs-live-preview="false">
    <object-type>all</object-type>
    <effects-menu>
      <submenu name="PlotStudio"/>
    </effects-menu>
    <menu-tip>${xml(tip)}</menu-tip>
  </effect>
  <script>
    <command location="inx" interpreter="python">plotstudio_send.py</command>
  </script>
</inkscape-extension>
`,
    'plotstudio_send.py': readFileSync(join(ROOT, 'assets/inkscape/plotstudio_send.py'), 'utf8'),
    'plotstudio_send.json': JSON.stringify({ runtime: join(DATA_DIR, 'runtime.json'), texts }, null, 2),
  };
}
const write = (dirs: string[], lang: Lang) => { const all = Object.entries(files(lang)); for (const d of dirs) { mkdirSync(folder(d), { recursive: true }); for (const [name, text] of all) { const to = join(folder(d), name); if (!existsSync(to) || readFileSync(to, 'utf8') !== text) writeFileSync(to, text); } } };

export function inkscapeState(): InkscapeState { const dirs = found(); return !dirs.length ? 'none' : dirs.some(has) ? 'installed' : 'ready'; }
export function installInkscape(lang: Lang): InkscapeState { write(found(), lang); return inkscapeState(); }
export function removeInkscape(): InkscapeState { for (const d of found()) for (const n of NAMES) rmSync(join(folder(d), n), { force: true }); return inkscapeState(); }
/** A new version of PlotStudio, or another language, brings its own files along. Nothing is set up unasked. */
export function refreshInkscape(lang: Lang) { try { write(found().filter(has), lang); } catch (e) { console.error('Inkscape:', (e as Error).message); } }
