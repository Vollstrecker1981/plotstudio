import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const home = homedir();
export const CONFIG_DIR = process.env.KLINGE_HOME ?? join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'klinge');
export const DATA_DIR = process.env.KLINGE_HOME ?? join(process.env.XDG_DATA_HOME ?? join(home, '.local/share'), 'klinge');

/** Walks up to the package root, which works from src/ (tsx), dist/ and inside an AppImage. */
export const ROOT = (() => {
  let d = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(d, 'assets/fonts')) && dirname(d) !== d) d = dirname(d);
  return d;
})();
