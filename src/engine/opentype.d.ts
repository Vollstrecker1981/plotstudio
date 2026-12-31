declare module 'opentype.js' {
  export interface PathCommand { type: 'M' | 'L' | 'C' | 'Q' | 'Z'; x: number; y: number; x1: number; y1: number; x2: number; y2: number }
  export interface Glyph { index: number; advanceWidth?: number; getPath(x: number, y: number, size: number, o?: object, f?: Font): { commands: PathCommand[] } }
  export interface Font { unitsPerEm: number; stringToGlyphs(s: string): Glyph[]; charToGlyph(c: string): Glyph; getKerningValue(a: Glyph, b: Glyph): number }
  const lib: { parse(b: ArrayBuffer): Font };
  export default lib;
}
