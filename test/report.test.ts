import { homedir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { linuxName, report, type ReportInput } from '../src/engine/report';
import { emptyDoc } from '../src/core/commands';
import { VERSION } from '../src/version';

const input = (p: Partial<ReportInput> = {}): ReportInput => ({
  machine: { status: 'ready', model: 'Silhouette Cameo 5', kind: 'usb', version: 'CAMEO 5 V1.10    ', tool: 'autoblade', tools: ['autoblade', 'empty'], reported: ['autoblade', 'empty'], plotter: 'cameo5' }, job: { phase: 'done', progress: 1, label: '', step: 1, steps: 1 }, running: 'cut',
  doc: { ...emptyDoc('Geheimes Geschenk für Anna') }, custom: [], plotter: 'cameo5', offset: { x: 0, y: 0.4 }, search: { x: 0, y: 0 }, printer: null, troubles: [], hasBluetooth: false, ...p,
});
describe('report for testers', () => {
  it('names everything one needs to help', () => {
    const r = report(input());
    for (const s of [`PlotStudio: ${VERSION}`, 'Cutter: Silhouette Cameo 5', 'Firmware: CAMEO 5 V1.10', 'Connection: USB', 'Last job: cut, done, 100 %', 'Material: Vinyl, glossy, 304.8 × 304.8 mm, mat 12x12', 'position 0 / 0.4 mm', 'System: ']) expect(r).toContain(s);
  });
  it('keeps private things out', () => {
    const doc = emptyDoc('Geheimes Geschenk für Anna'), own = { id: 'm1', name: { de: 'Annas Folie', en: 'Annas Folie' }, group: 'custom' as const, settings: { force: 7, speed: 3, passes: 1, depth: 1, tool: 1 as const, bladeOffset: 0.9, overcut: 0.5 } };
    const r = report(input({ doc: { ...doc, job: { ...doc.job, materialId: 'm1' }, objects: [{ id: 'o', name: 'Anna', type: 'path', layerId: 'cut', matrix: [1, 0, 0, 1, 0, 0], contours: [{ closed: false, nodes: [{ x: 0, y: 0 }, { x: 9, y: 9 }] }] }] }, custom: [own], troubles: [{ at: Date.now() - 180000, text: `cannot open ${homedir()}/x, AA:BB:CC:DD:EE:0F gone` }] }));
    expect(r).not.toMatch(/Anna|AA:BB/);
    expect(r).not.toContain(homedir());
    expect(r).toContain('Problem: 3 min ago: cannot open ~/x, (address) gone');
    expect(r).toContain('Material: custom');
    expect(r).toContain('cut: force 7, speed 3');
  });
  it('asks for the blade where the cutter cannot tell', () => {
    const r = (plotter: string) => report(input({ machine: { ...input().machine, plotter, tool: null } }));
    expect(r('cameo3')).toContain('blade: this model does not tell');
    expect(r('cameo5')).not.toContain('blade');
  });
  it('knows the name of the distribution', () => {
    expect(linuxName('NAME="CachyOS Linux"\nPRETTY_NAME="CachyOS"\nID=cachyos')).toBe('CachyOS');
    expect(linuxName('PRETTY_NAME=Debian')).toBe('Debian');
  });
});
