import { spawn } from 'node:child_process';

const [program, ...first] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler'] : ['xdg-open'];
/** Opens an address in the person's browser; without one nothing happens. */
export const openUrl = (url: string) => { spawn(program, [...first, url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); };
