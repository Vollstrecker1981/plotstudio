import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, Menu, session, shell } from 'electron';
import { VERSION } from '../src/version';

/** On the Mac the row of tabs is the title bar as well. The page learns through titlebar-area-x where the window buttons end. */
const MAC_BAR = process.platform === 'darwin' ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { height: 44 }, trafficLightPosition: { x: 14, y: 15 } } : {};
/** The window is only a frame around the local server, so the app and `plotstudio` in a browser behave the same. */
let win: BrowserWindow | null = null;
// PlotStudio works offline: no dictionary or component downloads.
app.commandLine.appendSwitch('disable-component-update');
if (process.argv.includes('--version')) { console.log(`PlotStudio ${VERSION}`); app.exit(0); }
else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.restore(); win?.focus(); });
  void app.whenReady().then(start).catch((e) => { console.error(e); app.exit(1); });
}

async function start() {
  const { Engine, startServer, runningUrl } = (await import(pathToFileURL(join(__dirname, '../engine/lib.js')).href)) as typeof import('../src/engine/lib');
  const running = await runningUrl();
  const engine = running ? null : new Engine(), own = engine && await startServer(engine);
  // Somebody sent a drawing here from another program.
  engine?.on('front', () => { if (win?.isMinimized()) win.restore(); win?.show(); win?.focus(); });
  const url = running ?? own!.url;
  // On the Mac copy, paste and quit only work through the menu bar. Closing with ⌘W belongs to the project tabs.
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { label: 'Fenster / Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'togglefullscreen' }] }]) : null);
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, ...MAC_BAR, backgroundColor: '#dbe2e0', icon: join(__dirname, '../../packaging/icon.png'), webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false } });
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    if (u.startsWith(`${url}/print`)) return { action: 'allow' };
    if (u.startsWith('https://')) void shell.openExternal(u);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, u) => { if (new URL(u).origin !== new URL(url).origin) e.preventDefault(); });
  // The projects live in this process. A window that has died comes back, but not over and over.
  let died = 0;
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason === 'clean-exit' || Date.now() - died < 10_000) return; died = Date.now(); win?.webContents.reload(); });
  await win.loadURL(url);
  let closing = false;
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (e) => { if (!own || closing) return; e.preventDefault(); closing = true; void own.close().finally(() => app.quit()); });
}
