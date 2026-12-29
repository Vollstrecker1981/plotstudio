import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import opentype, { type Font } from 'opentype.js';
import type { Contour, TextParams } from '../core/types';
import { contoursToPath, parsePath, rotateAbout, transformContours, translate, mul, boxOfContours } from '../core/geometry';
import { weldNonZero } from '../core/boolean';
import { addBridges } from '../core/bridges';
import { trackOf } from '../core/text-path';
import { ROOT } from './paths';
import { readPenFont, type PenFont } from './penfonts';

interface Letter { adv: number; /** Moves it closer to the letter before */ kern: number; contours: () => Contour[] }
export interface FontInfo { name: string; file: string; bundled?: string; /** Letters are single strokes for a pen; the picture shows the name in its own writing */ pen?: { d: string; w: number } }
const BUNDLED: Record<string, string> = { Pacifico: 'pacifico', Lobster: 'lobster', Fredoka: 'fredoka', 'Allerta Stencil': 'allerta-stencil', 'Bebas Neue': 'bebas-neue', Graduate: 'graduate', 'Alfa Slab One': 'alfa-slab-one', Bangers: 'bangers', 'Permanent Marker': 'permanent-marker', 'Titan One': 'titan-one', 'Lilita One': 'lilita-one' };

const PEN = ['EMS Neato', 'EMS Casual Hand', 'EMS Capitol', 'EMS Allure', 'EMS Little Princess', 'EMS Delight', 'EMS Tech'];
/** Height of the picture of a pen font, with the baseline at 0 */
const LINE = 20;

/** Parts of macOS itself: names with a dot in front, and one Noto font for each rare script */
const INTERNAL = /^\.|^Noto(Sans|Serif)[A-Z]/;

/** "Arial Bold (TrueType)    REG_SZ    arialbd.ttf" */
export const registryFonts = (text: string) => [...text.matchAll(/^\s+(.+?)\s+(?:\([^()]*\)\s+)?REG_SZ\s+(.+\.(?:ttf|otf))\s*$/gim)].map((m) => [m[1], m[2]] as const);
export class FontLibrary {
  private pens = new Map<string, PenFont>();
  private fonts = new Map<string, FontInfo>();
  private parsed = new Map<string, Font>();
  readonly ready: Promise<void>;

  constructor() {
    for (const [name, f] of Object.entries(BUNDLED)) this.fonts.set(name, { name, file: join(ROOT, 'assets/fonts', `${f}-latin-400-normal.woff`), bundled: f });
    for (const name of PEN) this.fonts.set(name, { name, file: join(ROOT, 'assets/fonts', `${name.toLowerCase().replaceAll(' ', '-')}.svg`), bundled: name.toLowerCase().replaceAll(' ', '-'), pen: { d: '', w: 0 } });
    this.ready = this.scan();
  }
  /** The registry knows the proper names; the files are called ARIBLK.TTF and the like. */
  private async windowsFonts() {
    const root = process.env.SystemRoot ?? 'C:\\Windows';
    for (const hive of ['HKLM', 'HKCU']) {
      const { stdout } = await promisify(execFile)(join(root, 'System32/reg.exe'), ['query', `${hive}\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts`], { maxBuffer: 1 << 26 }).catch(() => ({ stdout: '' }));
      for (const [name, file] of registryFonts(stdout)) if (!this.fonts.has(name)) this.fonts.set(name, { name, file: isAbsolute(file) ? file : join(root, 'Fonts', file) });
    }
  }
  private async scan() {
    if (process.platform === 'win32') return this.windowsFonts();
    try {
      // Few Macs have fontconfig. All of them take the way below, so that fonts have the same names everywhere.
      if (process.platform === 'darwin') throw new Error('no fontconfig');
      const { stdout } = await promisify(execFile)('fc-list', ['--format', '%{file}\t%{family[0]}\t%{style[0]}\n'], { maxBuffer: 1 << 26 });
      for (const l of stdout.split('\n')) {
        const [file, family, style] = l.split('\t');
        // Font collections and bitmap formats cannot be read by the outline parser.
        if (!family || !/\.(ttf|otf|woff)$/i.test(file)) continue;
        const name = /^(regular|book|normal|roman)$/i.test(style ?? '') || !style ? family : `${family} ${style}`;
        if (!this.fonts.has(name)) this.fonts.set(name, { name, file });
      }
    } catch {
      for (const d of process.platform === 'darwin' ? ['/System/Library/Fonts', '/Library/Fonts', join(homedir(), 'Library/Fonts')] : ['/usr/share/fonts', '/usr/local/share/fonts', join(process.env.HOME ?? '', '.local/share/fonts'), join(process.env.HOME ?? '', '.fonts')]) {
        try {
          for (const e of readdirSync(d, { recursive: true, encoding: 'utf8' })) { const name = e.split('/').pop()!.replace(/\.\w+$/, ''); if (!/\.(ttf|otf)$/i.test(e) || INTERNAL.test(name)) continue; this.fonts.set(name, { name, file: join(d, e) }); }
        } catch { /* folder does not exist */ }
      }
    }
  }
  list(): FontInfo[] {
    for (const f of this.fonts.values()) if (f.pen && !f.pen.d) {
      const cs = this.layout({ text: f.name.replace('EMS ', ''), font: f.name, size: LINE, letterSpacing: 0, lineHeight: 1, align: 'left', weld: false, bend: 0 }), b = boxOfContours(cs)!;
      f.pen = { d: contoursToPath(transformContours(cs, translate(-b.x, 0))), w: b.w };
    }
    return [...this.fonts.values()].sort((a, b) => Number(!!b.bundled) - Number(!!a.bundled) || a.name.localeCompare(b.name));
  }
  find(name: string): FontInfo | undefined {
    const n = name.toLowerCase();
    return this.fonts.get(name) ?? this.list().find((f) => f.name.toLowerCase() === n) ?? this.list().find((f) => f.name.toLowerCase().startsWith(n));
  }
  private pen(name: string): PenFont | null {
    const info = this.find(name);
    if (!info?.pen) return null;
    let p = this.pens.get(info.file);
    if (!p) { p = readPenFont(info.file); this.pens.set(info.file, p); }
    return p;
  }
  private load(name: string): Font {
    // A project may name a font this computer does not have; the text must still open.
    const info = this.find(name) ?? this.fonts.get('Fredoka')!;
    let f = this.parsed.get(info.file);
    if (!f) {
      const b = readFileSync(info.file);
      f = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
      this.parsed.set(info.file, f);
    }
    return f;
  }

  private outlines(t: TextParams): (line: string) => Letter[] {
    const font = this.load(t.font), k = t.size / font.unitsPerEm;
    return (line) => font.stringToGlyphs(line).map((g, i, all) => ({
      adv: (g.advanceWidth ?? 0) * k, kern: i ? font.getKerningValue(all[i - 1], g) * k : 0,
      contours: () => parsePath(g.getPath(0, 0, t.size, undefined, font).commands
        .map((c) => (c.type === 'Z' ? 'Z' : c.type === 'C' ? `C${c.x1} ${c.y1} ${c.x2} ${c.y2} ${c.x} ${c.y}` : c.type === 'Q' ? `Q${c.x1} ${c.y1} ${c.x} ${c.y}` : `${c.type}${c.x} ${c.y}`)).join('')).map((c) => ({ ...c, closed: true })),
    }));
  }

  /** Outlines (single strokes for pen fonts) with the baseline of the first line at y = 0 and the alignment edge at x = 0. */
  layout = (t: TextParams): Contour[] => {
    const pen = this.pen(t.font), out: Contour[] = [];
    const letters = pen ? (line: string): Letter[] => [...line.normalize('NFC')].map(pen).map((g) => ({ adv: g.adv * t.size, kern: 0, contours: () => transformContours(g.contours, [t.size, 0, 0, t.size, 0, 0]) })) : this.outlines(t);
    const track = t.path ? trackOf(t.path, t.align, t.size) : null;
    t.text.slice(0, 5000).split('\n').forEach((line, row) => {
      const glyphs = letters(line), at: number[] = [];
      let x = 0;
      glyphs.forEach((g, i) => {
        if (i) x += g.kern + t.letterSpacing;
        at.push(x);
        x += g.adv;
      });
      const shift = t.align === 'center' ? -x / 2 : t.align === 'right' ? -x : 0, y = row * t.size * t.lineHeight;
      // Bent lines share one circle whose arc length matches the straight line.
      const on = track?.(x), radius = t.bend && !on ? x / ((t.bend * Math.PI) / 180) : 0;
      glyphs.forEach((g, i) => {
        const { adv } = g, cs = g.contours();
        if (!cs.length) return;
        let m = translate(at[i] + shift, y);
        if (on) m = mul(on(at[i] + adv / 2, -y), translate(-adv / 2, 0));
        else if (radius) {
          const deg = (((at[i] + adv / 2 - x / 2) / radius) * 180) / Math.PI;
          m = mul(translate(shift + x / 2, y), mul(rotateAbout(deg, 0, radius), translate(-adv / 2, 0)));
        }
        out.push(...transformContours(cs, m));
      });
    });
    // Single strokes have no area to weld and no inside to hold.
    if (pen) return out;
    const text = t.weld && out.length && boxOfContours(out) ? weldNonZero(out) : out;
    return t.bridge ? addBridges(text, t.bridge) : text;
  };
}
