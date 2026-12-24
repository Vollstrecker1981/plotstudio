import type { CutSettings } from './types';

/** What the person sees after a test cut */
export type Outcome = 'none' | 'partial' | 'clean' | 'deep';
export interface Tried { force: number; outcome: Outcome }
export interface Advice { text: { de: string; en: string }; change?: Partial<Pick<CutSettings, 'force' | 'speed' | 'depth' | 'passes'>> }

/** Force only compares between tests with the same other settings. */
export const testKey = (materialId: string, s: CutSettings) => [materialId, s.speed, s.depth, s.passes].join('|');

/**
 * Next settings after a test. `tried` holds earlier results with the same speed, depth and passes; together
 * they narrow the force down from both sides, so the advice never goes back to a value that already failed.
 */
export function advise(outcome: Outcome, s: CutSettings, tried: Tried[] = [], manualDepth = false): Advice {
  if (outcome === 'clean') return { text: { de: 'Diese Werte passen. Speichere sie als eigenes Material, dann findest du sie beim nächsten Mal wieder.', en: 'These settings work. Save them as your own material to find them again next time.' } };
  const weak = Math.max(0, ...tried.filter((t) => (t.outcome === 'partial' || t.outcome === 'none') && t.force !== s.force).map((t) => t.force), outcome === 'deep' ? 0 : s.force);
  const strong = Math.min(34, ...tried.filter((t) => t.outcome === 'deep' && t.force !== s.force).map((t) => t.force), outcome === 'deep' ? s.force : 34);
  // Contradicting results, for example after a blade change: only the latest one counts.
  if (weak >= strong) return advise(outcome, s, [], manualDepth);
  const known = weak > 0 && strong < 34, step = Math.max(1, Math.round(s.force * 0.15));

  if (outcome === 'none') {
    const force = Math.min(33, strong - 1, s.force + 2 * step), deeper = s.depth !== null && s.depth < 10 && !manualDepth;
    const change = { ...(force > s.force ? { force } : {}), ...(deeper ? { depth: s.depth! + 1 } : {}) };
    return {
      text: manualDepth ? { de: 'Das Messer berührt das Material nicht. Prüfe, ob es ganz unten sitzt und verriegelt ist, und stelle am Messer selbst eine Stufe tiefer.', en: 'The blade does not touch the material. Check that it is fully seated and locked, and set the blade itself one step deeper.' }
        : { de: 'Das Messer berührt das Material nicht. Prüfe zuerst, ob es ganz unten im Halter sitzt (bei zwei Haltern im linken) und verriegelt ist. Sitzt es richtig, geh mit den Werten etwas hoch.', en: 'The blade does not touch the material. First check that it is fully seated and locked in the holder (the left one if there are two). If it is, raise the settings a little.' },
      change: Object.keys(change).length ? change : undefined,
    };
  }
  if (known && strong - weak > 1) {
    const force = Math.round((weak + strong) / 2);
    return { text: { de: `Kraft ${weak} war zu wenig, ${strong} zu viel. Der passende Wert liegt dazwischen.`, en: `Force ${weak} was too little and ${strong} too much. The right value lies in between.` }, change: { force } };
  }
  if (known) {
    const text = (de: string, en: string) => ({ de: `Zwischen Kraft ${weak} und ${strong} gibt es keinen Schritt mehr. ${de}`, en: `There is no step left between force ${weak} and ${strong}. ${en}` });
    if (s.speed > 1) return { text: text('Langsamer schneidet das Messer bei gleicher Kraft sauberer.', 'Cutting more slowly gives a cleaner cut at the same force.'), change: { force: weak, speed: Math.max(1, s.speed - Math.max(1, Math.round(s.speed * 0.3))) } };
    return { text: text('Prüfe, ob das Messer stumpf oder verschmutzt ist.', 'Check whether the blade is dull or dirty.') };
  }
  if (outcome === 'partial') {
    if (s.force < 33) return { text: { de: 'Etwas mehr Kraft, damit das Messer ganz durchkommt.', en: 'A little more force so that the blade gets all the way through.' }, change: { force: Math.min(33, s.force + step) } };
    return s.passes < 5 ? { text: { de: 'Mehr Kraft gibt es nicht. Ein weiterer Durchgang hilft.', en: 'This is the maximum force. Another pass will help.' }, change: { passes: s.passes + 1 } } : { text: { de: 'Dieses Material ist für dieses Messer vermutlich zu dick.', en: 'This material is probably too thick for this blade.' } };
  }
  if (s.force > 1) return { text: { de: 'Etwas weniger Kraft, damit nur das Material geschnitten wird.', en: 'A little less force so that only the material is cut.' }, change: { force: Math.max(1, s.force - step) } };
  if (s.depth && !manualDepth) return { text: { de: 'Weniger Kraft gibt es nicht. Stelle das Messer eine Stufe flacher.', en: 'This is the minimum force. Set the blade one step shallower.' }, change: { depth: s.depth - 1 } };
  return { text: { de: 'Stelle das Messer selbst eine Stufe flacher.', en: 'Set the blade itself one step shallower.' } };
}
