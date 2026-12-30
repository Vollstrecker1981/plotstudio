import { describe, expect, it } from 'vitest';
import { inUnit, lengths, typedUnit } from '../src/core/units';

describe('units', () => {
  it('writes lengths in the unit and language wanted', () => {
    expect(lengths([210, 297], 'mm', 'en')).toBe('210 × 297 mm');
    expect(lengths([12.34], 'mm', 'de')).toBe('12,3 mm');
    expect(lengths([12.5, 5], 'cm', 'de')).toBe('1,25 × 0,5 cm');
    expect(lengths([25.4, 304.8], 'in', 'en')).toBe('1 × 12 in');
    expect(lengths([50.8], 'in', 'de')).toBe('2 Zoll');
    expect(lengths([12.5, 5], 'cm', 'es')).toBe('1,25 × 0,5 cm');
  });
  it('converts the lengths in a sentence and nothing else', () => {
    expect(inUnit('needs 14.2 × 8 cm, there are only 100 mm.', 'mm', 'en')).toBe('needs 142 × 80 mm, there are only 100 mm.');
    expect(inUnit('zwischen 15 und 280 mm liegen', 'cm', 'de')).toBe('zwischen 1,5 und 28 cm liegen');
    expect(inUnit('A 12 × 12″ mat, 3 parts of 25.4 mm', 'in', 'en')).toBe('A 12 × 12″ mat, 3 parts of 1 in');
    expect(inUnit('5 bis 30 cm breit und 10 bis 150 cm lang', 'mm', 'de')).toBe('50 bis 300 mm breit und 100 bis 1500 mm lang');
    expect(inUnit('between 0.05 and 2 mm', 'mm', 'en')).toBe('between 0.05 and 2 mm');
    expect(inUnit('between 0.05 and 2 mm', 'in', 'en')).toBe('between 0.002 and 0.079 in');
    // Both ends of a range are converted, in every language.
    expect(inUnit('de 5 a 10 cm, entre 15 y 280 mm', 'mm', 'es')).toBe('de 50 a 100 mm, entre 15 y 280 mm');
    expect(inUnit('de 5 à 10 cm, entre 15 et 280 mm', 'cm', 'fr')).toBe('de 5 à 10 cm, entre 1,5 et 28 cm');
    expect(inUnit('entre 2 et 40\u00a0cm', 'mm', 'fr')).toBe('entre 20 et 400\u00a0mm');
    expect(inUnit('A4 y 10 mm', 'cm', 'es')).toBe('A4 y 1 cm');
    expect(inUnit('„3 à 10 cm“', 'mm', 'de')).toBe('„3 à 100 mm“');
    expect(inUnit('20 mm/s', 'in', 'en')).toBe('0.79 in/s');
    // Converted once, a second pass changes nothing.
    for (const u of ['mm', 'cm', 'in'] as const) { const s = inUnit('from 11 to 152 mm', u, 'en'); expect(inUnit(s, u, 'en')).toBe(s); }
  });
  it('takes a typed unit over the one that is set', () => {
    expect(typedUnit('5', 'cm')).toEqual(['5', 10]);
    expect(typedUnit('5 mm', 'in')).toEqual(['5', 1]);
    expect(typedUnit('120/2 cm', 'mm')).toEqual(['120/2', 10]);
    expect(typedUnit('1,5"', 'mm')).toEqual(['1,5', 25.4]);
    expect(typedUnit('2 Zoll', 'mm')).toEqual(['2', 25.4]);
  });
});
