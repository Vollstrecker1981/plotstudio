import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import opentype, { type Font } from 'opentype.js';
import type { Contour, TextParams } from '../core/types';
import { parsePath, rotateAbout, transformContours, translate, mul, boxOfContours } from '../core/geometry';
import { weldNonZero } from '../core/boolean';
import { addBridges } from '../core/bridges';
import { ROOT } from './paths';

export interface FontInfo { name: string; file: string; bundled?: string }
const BUNDLED: Record<string, string> = { Pacifico: 'pacifico', Lobster: 'lobster', Fredoka: 'fredoka', 'Allerta Stencil': 'allerta-stencil', 'Bebas Neue': 'bebas-neue' };

export class FontLibrary {
  private fonts = new Map<string, FontInfo>();
  private parsed = new Map<string, Font>();
  readonly ready: Promise<void>;

  constructor() {
    for (const [name, f] of Object.entries(BUNDLED)) this.fonts.set(name, { name, file: join(ROOT, 'assets/fonts', `${f}-latin-400-normal.woff`), bundled: f });
    this.ready = this.scan();
  }
  private async scan() {
    try {
      const { stdout } = await promisify(execFile)('fc-list', ['--format', '%{file}\t%{family[0]}\t%{style[0]}\n'], { maxBuffer: 1 << 26 });
      for (const l of stdout.split('\n')) {
        const [file, family, style] = l.split('\t');
        // Font collections and bitmap formats cannot be read by the outline parser.
        if (!family || !/\.(ttf|otf|woff)$/i.test(file)) continue;
        const name = /^(regular|book|normal|roman)$/i.test(style ?? '') || !style ? family : `${family} ${style}`;
        if (!this.fonts.has(name)) this.fonts.set(name, { name, file });
      }
    } catch {
      for (const d of ['/usr/share/fonts', '/usr/local/share/fonts', join(process.env.HOME ?? '', '.local/share/fonts'), join(process.env.HOME ?? '', '.fonts')]) {
        try {
          for (const e of readdirSync(d, { recursive: true, encoding: 'utf8' })) if (/\.(ttf|otf)$/i.test(e)) { const name = e.split('/').pop()!.replace(/\.\w+$/, ''); this.fonts.set(name, { name, file: join(d, e) }); }
        } catch { /* folder does not exist */ }
      }
    }
  }
  list(): FontInfo[] {
    return [...this.fonts.values()].sort((a, b) => Number(!!b.bundled) - Number(!!a.bundled) || a.name.localeCompare(b.name));
  }
  find(name: string): FontInfo | undefined {
    const n = name.toLowerCase();
    return this.fonts.get(name) ?? this.list().find((f) => f.name.toLowerCase() === n) ?? this.list().find((f) => f.name.toLowerCase().startsWith(n));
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

  /** Outlines with the baseline of the first line at y = 0 and the alignment edge at x = 0. */
  layout = (t: TextParams): Contour[] => {
    const font = this.load(t.font), k = t.size / font.unitsPerEm, out: Contour[] = [];
    t.text.slice(0, 5000).split('\n').forEach((line, row) => {
      const glyphs = font.stringToGlyphs(line), at: number[] = [];
      let x = 0;
      glyphs.forEach((g, i) => {
        if (i) x += font.getKerningValue(glyphs[i - 1], g) * k + t.letterSpacing;
        at.push(x);
        x += (g.advanceWidth ?? 0) * k;
      });
      const shift = t.align === 'center' ? -x / 2 : t.align === 'right' ? -x : 0, y = row * t.size * t.lineHeight;
      // Bent lines share one circle whose arc length matches the straight line.
      const radius = t.bend ? x / ((t.bend * Math.PI) / 180) : 0;
      glyphs.forEach((g, i) => {
        const d = g.getPath(0, 0, t.size, undefined, font).commands
          .map((c) => (c.type === 'Z' ? 'Z' : c.type === 'C' ? `C${c.x1} ${c.y1} ${c.x2} ${c.y2} ${c.x} ${c.y}` : c.type === 'Q' ? `Q${c.x1} ${c.y1} ${c.x} ${c.y}` : `${c.type}${c.x} ${c.y}`)).join('');
        if (!d) return;
        const adv = (g.advanceWidth ?? 0) * k;
        let m = translate(at[i] + shift, y);
        if (radius) {
          const deg = (((at[i] + adv / 2 - x / 2) / radius) * 180) / Math.PI;
          m = mul(translate(shift + x / 2, y), mul(rotateAbout(deg, 0, radius), translate(-adv / 2, 0)));
        }
        out.push(...transformContours(parsePath(d).map((c) => ({ ...c, closed: true })), m));
      });
    });
    const text = t.weld && out.length && boxOfContours(out) ? weldNonZero(out) : out;
    return t.bridge ? addBridges(text, t.bridge) : text;
  };
}
