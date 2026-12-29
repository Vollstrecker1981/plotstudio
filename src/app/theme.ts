/** The green of the usual cutting mat. It has hand-picked shades in styles.css and is stored as "no colour of one's own". */
export const GREEN = '#2f6b5e';
export const TINTS = [
  { hex: GREEN, de: 'Mattengrün', en: 'Mat green' }, { hex: '#10a567', de: 'Smaragd', en: 'Emerald' }, { hex: '#0797b0', de: 'Türkis', en: 'Turquoise' }, { hex: '#2b72ee', de: 'Blau', en: 'Blue' }, { hex: '#7d4ff0', de: 'Violett', en: 'Violet' },
  { hex: '#cc3a9f', de: 'Beere', en: 'Berry' }, { hex: '#e8573a', de: 'Koralle', en: 'Coral' }, { hex: '#d48806', de: 'Honig', en: 'Honey' }, { hex: '#5a7690', de: 'Schiefer', en: 'Slate' },
];
/** Only hue and strength of the colour are used. The stylesheet sets the lightness, so white text stays readable on any choice. */
export function paint(tint: string | null) {
  const { dataset, style } = document.documentElement;
  if (tint) { dataset.tint = ''; style.setProperty('--tint', tint); } else { delete dataset.tint; style.removeProperty('--tint'); }
}
