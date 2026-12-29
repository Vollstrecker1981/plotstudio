/** The green of the usual cutting mat. It has hand-picked shades in styles.css and is stored as "no colour of one's own". */
export const GREEN = '#2f6b5e';
export const TINTS = [
  { hex: GREEN, de: 'Mattengrün', en: 'Mat green' }, { hex: '#10a567', de: 'Smaragd', en: 'Emerald' }, { hex: '#0797b0', de: 'Türkis', en: 'Turquoise' }, { hex: '#2b72ee', de: 'Blau', en: 'Blue' }, { hex: '#7d4ff0', de: 'Violett', en: 'Violet' },
  { hex: '#cc3a9f', de: 'Beere', en: 'Berry' }, { hex: '#e8573a', de: 'Koralle', en: 'Coral' }, { hex: '#d48806', de: 'Honig', en: 'Honey' }, { hex: '#5a7690', de: 'Schiefer', en: 'Slate' },
];
// Choose contrasting lettering from the relative luminance of the actual sRGB swatch.
function matInk(hex: string) {
  const linear = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return light >= 0.25 ? '#16211f' : light > 0.179 ? '#000' : '#fff';
}

export function paint(tint: string | null) {
  const { dataset, style } = document.documentElement;
  if (tint) {
    dataset.tint = '';
    style.setProperty('--mat', tint);
    style.setProperty('--mat-ink', matInk(tint));
  } else {
    delete dataset.tint;
    style.removeProperty('--mat');
    style.removeProperty('--mat-ink');
  }
}
