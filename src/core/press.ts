import type { Doc, Layer } from './types';
import { INK_FILM, type Material } from './materials';

/** `peel`: how warm the carrier is when it comes off */
export interface Press { temp: number; time: number; peel: 'hot' | 'warm' | 'cold' }
/** Usual values. Every maker has its own, and those count. */
const PRESS: Record<string, Press> = { 'htv-smooth': { temp: 155, time: 15, peel: 'warm' }, 'htv-glitter': { temp: 160, time: 18, peel: 'warm' }, 'htv-flock': { temp: 160, time: 18, peel: 'cold' }, sublimation: { temp: 195, time: 55, peel: 'hot' } };
export const pressOf = (m: Material): Press | null => m.press ?? PRESS[m.id] ?? (m.group === 'htv' || (m.group === 'custom' && m.mirrored) ? PRESS['htv-smooth'] : null);
export const cleanPress = (p: Press): Press => ({ temp: Math.round(Math.max(80, Math.min(230, p.temp))), time: Math.round(Math.max(1, Math.min(300, p.time))), peel: p.peel });
type Say = { de: string; en: string };
export interface PressStep { text: Say; /** The film this step is about */ film?: Layer }
const PEEL: Record<Press['peel'], Say> = {
  hot: { de: 'Zieh die Trägerfolie sofort ab, solange sie heiß ist', en: 'Peel the carrier right away while it is hot' }, warm: { de: 'Lass die Trägerfolie kurz abkühlen, bis sie handwarm ist, und zieh sie dann ab', en: 'Let the carrier cool until it is lukewarm, then peel it' }, cold: { de: 'Lass die Trägerfolie ganz abkühlen und zieh sie dann ab', en: 'Let the carrier cool down completely, then peel it' },
};
/** What to do after the cut, the lowest film first. `films` come as the layers do, the top one first. */
export function pressSteps(material: Material, p: Press, films: Layer[], marks: boolean): PressStep[] {
  if (material.id === 'sublimation') return [
    { text: { de: 'Nimm Stoff aus Polyester, am besten weiß. Auf Baumwolle hält die Tinte nicht.', en: 'Use polyester fabric, white is best. The ink does not hold on cotton.' } },
    { text: { de: 'Presse das Shirt 5 Sekunden leer vor, damit Feuchtigkeit und Falten verschwinden.', en: 'Press the empty shirt for 5 seconds to remove moisture and creases.' } },
    { text: { de: 'Leg das Papier mit dem Druck nach unten auf, kleb es mit Hitzeklebeband fest und leg Backpapier darüber.', en: 'Lay the paper on with the print facing down, fix it with heat tape and cover it with baking paper.' } },
    { text: { de: `Presse ${p.time} Sekunden bei ${p.temp} °C und zieh das Papier sofort ab.`, en: `Press for ${p.time} seconds at ${p.temp} °C and peel the paper right away.` } },
  ];
  const ink = material.id === INK_FILM, order = [...films].reverse(), last = order.length - 1, tack = Math.max(3, Math.round(p.time / 4)), out: PressStep[] = [
    { text: { de: 'Entferne alles, was nicht auf das Shirt soll. Das Motiv bleibt spiegelverkehrt auf der Trägerfolie.', en: 'Weed everything that should not go onto the shirt. The design stays on the carrier, mirrored.' } },
    { text: { de: 'Presse das Shirt 5 Sekunden leer vor, damit Feuchtigkeit und Falten verschwinden.', en: 'Press the empty shirt for 5 seconds to remove moisture and creases.' } },
  ];
  if (marks && last > 0) out.push({ text: { de: 'Kleb Hitzeklebeband auf das Shirt, wo die Passkreuze liegen. Mit dem Band gehen sie am Ende wieder ab.', en: 'Put heat tape on the shirt where the alignment crosses will lie. They come off with the tape at the end.' } });
  // What is the same for every film is only said once, where it first matters.
  order.forEach((film, i) => {
    const time = i < last ? tack : p.time, n = film.name;
    const on = i ? { de: `Leg „${n}“ genau passend darüber`, en: `Lay “${n}” exactly in place` } : { de: `Leg „${n}“ mit der Trägerfolie nach oben auf`, en: `Lay “${n}” on with the carrier facing up` };
    const why = i === 0 ? { de: `. ${PEEL[p.peel].de}${last ? '. Kurz genügt, die volle Zeit kommt am Schluss' : ''}`, en: `. ${PEEL[p.peel].en}${last ? '. Short is enough, the full time comes at the end' : ''}` } : { de: ', dann abziehen', en: ', then peel' };
    const cover = i === 1 ? { de: ' und Backpapier darauf, das schützt die Farben, die schon halten', en: ' with baking paper on top, which protects the colours that already hold' } : i ? { de: ', Backpapier darauf', en: ', baking paper on top' } : { de: '', en: '' };
    out.push({ film, text: { de: `${on.de}${cover.de}. ${time} Sekunden bei ${p.temp} °C pressen${why.de}.`, en: `${on.en}${cover.en}. Press for ${time} seconds at ${p.temp} °C${why.en}.` } });
  });
  if (ink) {
    const { temp, time } = PRESS.sublimation;
    out.push({ text: { de: 'Druck das Bild gespiegelt und mit 100 % auf Sublimationspapier. Miss nach: Es muss so groß sein wie die Folie.', en: 'Print the picture mirrored and at 100 % on sublimation paper. Measure it: it has to be as large as the film.' } });
    out.push({ text: { de: 'Schneide das Papier rundherum etwas größer aus. Leg es mit dem Druck nach unten genau auf die Folie und kleb es mit Hitzeklebeband fest.', en: 'Cut out the paper with some margin around the picture. Lay it exactly onto the film with the print facing down and fix it with heat tape.' } });
    out.push({ text: { de: `Leg Backpapier darüber, presse ${time} Sekunden bei ${temp} °C und zieh das Papier sofort ab. Es gilt, was der Hersteller der Folie angibt.`, en: `Cover it with baking paper, press for ${time} seconds at ${temp} °C and peel the paper right away. What the maker of the film says counts.` } });
  } else out.push({ text: { de: 'Leg Backpapier auf und presse zum Schluss noch einmal 5 Sekunden.', en: 'Cover with baking paper and press once more for 5 seconds.' } });
  out.push({ text: { de: 'Wasch das Shirt frühestens nach 24 Stunden, auf links und bei höchstens 40 °C.', en: 'Wait 24 hours before washing, inside out and at no more than 40 °C.' } });
  return out;
}
/** Films in the order they are cut, only what is pressed */
export const pressFilms = (doc: Doc) => doc.layers.filter((l) => l.visible && l.action === 'cut' && doc.objects.some((o) => o.layerId === l.id && o.type !== 'image' && o.contours.length > 0));
