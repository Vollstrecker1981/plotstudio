import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir, release } from 'node:os';
import { seenOnUsb } from './windows';
import { VERSION } from '../version';
import { findMaterial, type Material } from '../core/materials';
import { layerSettings, type Printer } from '../core/plan';
import { runLayers } from '../core/region';
import { findPlotter, VENDORS } from '../core/machines';
import { both } from '../core/i18n/message';
import type { Doc } from '../core/types';
import type { JobState, MachineState } from './machine';

/** Something that went wrong, for the report */
export interface Trouble { at: number; text: string }

const read = (f: string) => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };
export const linuxName = (osRelease = read('/etc/os-release')) => /^PRETTY_NAME="?([^"\n]*)"?$/m.exec(osRelease)?.[1] || process.platform;
// Windows 11 still calls itself 10 inside; the build number tells them apart.
const windowsName = () => (Number(release().split('.')[2]) >= 22000 ? 'Windows 11' : 'Windows 10');
const macName = () => { try { return `macOS ${execFileSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8', timeout: 2000 }).trim()}`; } catch { return 'macOS'; } };
/** Cutters on the USB bus, whether or not PlotStudio can talk to them. Only model numbers, no serial numbers. */
function usbCutters(dir = '/sys/bus/usb/devices'): string[] {
  try { return readdirSync(dir).map((d) => ({ v: read(`${dir}/${d}/idVendor`), p: read(`${dir}/${d}/idProduct`), n: read(`${dir}/${d}/product`) })).filter((x) => VENDORS.includes(parseInt(x.v, 16))).map((x) => `${x.v}:${x.p}${x.n ? ` ${x.n}` : ''}`); } catch { return []; }
}
/** Error messages may name files in the person's home. */
const clean = (s: string, home = homedir()) => (home.length > 1 ? s.replaceAll(home, '~') : s).replace(/\b([0-9A-F]{2}:){5}[0-9A-F]{2}\b/gi, '(address)').replace(/[\x00-\x1f]+/g, ' ').trim();

export interface ReportInput { /** See Pace.facts */ timing?: string; machine: MachineState; job: JobState; running: string; doc: Doc; custom: Material[]; plotter: string | null; offset: { x: number; y: number }; search: { x: number; y: number }; printer: Printer | null; troubles: Trouble[]; hasBluetooth: boolean; /** See Config */ gentle?: boolean }
/** Plain text that somebody can post. It names neither the person nor the project. In English, so that everyone can help. */
export function report(q: ReportInput, now = Date.now()): string {
  const { machine: m, doc, job } = q, mat = findMaterial(doc.job.materialId, q.custom), own = mat.group === 'custom', num = (v: number) => String(Math.round(v * 1000) / 1000);
  const app = process.env.APPIMAGE ? 'AppImage' : process.versions.electron ? 'package' : 'source', usb = process.platform === 'win32' ? seenOnUsb() : usbCutters(), away = (o: { x: number; y: number }) => (o.x || o.y ? `${num(o.x)} / ${num(o.y)} mm` : 'none');
  const settings = runLayers(doc).slice(0, 6).map((l) => { const s = layerSettings(doc, l, q.custom); return `${l.action}: force ${s.force}, speed ${s.speed}, passes ${s.passes}, depth ${s.depth ?? '–'}`; });
  const lines: [string, string][] = [
    ['PlotStudio', `${VERSION} (${app})`],
    ['System', clean(`${process.platform === 'darwin' ? macName() : process.platform === 'win32' ? windowsName() : linuxName()}, kernel ${release()}, ${process.arch}${process.env.XDG_CURRENT_DESKTOP ? `, ${process.env.XDG_CURRENT_DESKTOP}` : ''}${process.env.XDG_SESSION_TYPE ? ` (${process.env.XDG_SESSION_TYPE})` : ''}`)],
    ['Cutter', m.kind ? `${m.model}${m.kind === 'simulator' ? ' – nothing was really cut' : ''}` : `not connected (set up for ${findPlotter(q.plotter).name})`],
    ['Firmware', clean(m.version) || 'unknown'],
    ['Connection', m.kind ? { usb: 'USB', lp: 'USB (printer driver)', bluetooth: q.gentle ? 'Bluetooth, nothing sent ahead' : 'Bluetooth', simulator: 'virtual' }[m.kind] : q.hasBluetooth ? 'Bluetooth chosen, not connected' : 'none'],
    ['Seen on USB', usb.map((x) => clean(x)).join('; ') || (process.platform !== 'darwin' ? 'no cutter' : 'not checked')],
    ['State', `${m.status}${m.tool ? `, blade: ${m.tool}` : m.kind && findPlotter(m.plotter).dialect === 3 ? ', blade: this model does not tell, please add it' : ''}${m.problem ? `, ${clean(both(m.problem))}` : ''}`],
    ['Last job', job.phase === 'idle' ? 'none' : `${q.running}, ${job.phase}, ${Math.round(job.progress * 100)} %`],
    // The name of a custom material is the person's own.
    ['Material', `${own ? 'custom' : mat.name.en}, ${num(doc.job.media.w)} × ${num(doc.job.media.h)} mm, mat ${doc.job.mat}${doc.job.regmarks ? `, registration marks at ${num(doc.job.regInset)} mm` : ''}${doc.job.mirror ? ', mirrored' : ''}`],
    ...settings.map((s): [string, string] => ['Settings', s]),
    ['Correction', `position ${away(q.offset)}, mark search ${away(q.search)}, printer ${q.printer ? `${num(q.printer.x * 100)} % × ${num(q.printer.y * 100)} %` : 'not calibrated'}`],
    ...(q.timing ? [['Timing', q.timing] as [string, string]] : []),
    ...q.troubles.map((x): [string, string] => ['Problem', `${Math.max(0, Math.round((now - x.at) / 60000))} min ago: ${clean(x.text)}`]),
  ];
  return lines.map(([k, v]) => `${k}: ${v}`).join('\n');
}
