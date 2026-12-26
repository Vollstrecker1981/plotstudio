import { spawn } from 'node:child_process';

/** Opens an address in the person's browser; without one nothing happens. */
export const openUrl = (url: string) => { spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); };
