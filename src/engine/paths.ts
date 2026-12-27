import { cpSync, existsSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const home = homedir();
// On the Mac and on Windows the folder above holds the browser data of the app window.
const own = process.env.PLOTSTUDIO_HOME ?? (process.platform === 'darwin' ? join(home, 'Library/Application Support/PlotStudio/data') : process.platform === 'win32' ? join(process.env.APPDATA || join(home, 'AppData/Roaming'), 'PlotStudio/data') : undefined), config = process.env.XDG_CONFIG_HOME || join(home, '.config'), data = process.env.XDG_DATA_HOME || join(home, '.local/share');
/** Until version 0.1.7 the program was called Klinge. Its files are copied once and left where they are. */
export function adopt(base: string): string {
  const to = join(base, 'plotstudio'), from = join(base, 'klinge'), tmp = `${to}.${process.pid}.tmp`;
  if (existsSync(to) || !existsSync(from)) return to;
  // Copy, then rename: a crash can never leave half of the settings behind.
  try { cpSync(from, tmp, { recursive: true }); renameSync(tmp, to); } catch (e) { rmSync(tmp, { recursive: true, force: true }); console.error('klinge → plotstudio:', (e as Error).message); }
  return to;
}
export const CONFIG_DIR = own ?? adopt(config);
export const DATA_DIR = own ?? adopt(data);

/** Walks up to the package root, which works from src/ (tsx), dist/ and inside an AppImage. */
export const ROOT = (() => {
  let d = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(d, 'assets/fonts')) && dirname(d) !== d) d = dirname(d);
  return d;
})();
