/**
 * Textes que le code compose à l'exécution en collant des fragments anglais
 * (preflight, press, conseils, noms de pièces de boîtes). Un simple gabarit à trous
 * ne suffit pas : la phrase française n'a pas le même ordre, et certains fragments
 * ont leur propre traduction. Chaque règle ci-dessous reconstruit la phrase en français.
 *
 * `lookup` rend la traduction française d'un mot ou d'un nom déjà connu de la table.
 */
type Lookup = (en: string) => string | undefined;
/** Les nombres viennent de l'anglais avec un point : en français, la virgule. */
const num = (s: string) => s.replace(/(\d)\.(\d)/g, '$1,$2');
type Rule = [RegExp, (m: RegExpMatchArray, lookup: Lookup) => string];

const RULES: Rule[] = [
  // --- boîtes : noms composés (« Disc Base » → « Disque fond ») et calques successifs
  [/^Disc (.+)$/, (m, l) => `Disque ${(l(m[1]) ?? m[1]).toLowerCase()}`],
  [/^Layer (\d+)$/, (m) => `Calque ${m[1]}`],

  // --- preflight : position sur la chute
  [/^(The cut is not entirely on the leftover piece\.|The alignment crosses are off the (?:mat|material)\.)( .+)$/, (m, l) => `${l(m[1]) ?? m[1]}${composed(m[2], l) ?? l(m[2]) ?? m[2]}`],
  [/^ The design needs (.+?) × (.+?) cm with its crosses, there are only (.+?) × (.+?) cm\.$/, (m) => ` Le motif a besoin de ${num(m[1])} × ${num(m[2])} cm, croix de repérage comprises, il n'y a que ${num(m[3])} × ${num(m[4])} cm.`],
  [/^ The design needs (.+?) × (.+?) cm, there are only (.+?) × (.+?) cm\.$/, (m) => ` Le motif a besoin de ${num(m[1])} × ${num(m[2])} cm, il n'y a que ${num(m[3])} × ${num(m[4])} cm.`],
  // --- preflight : objet hors matériau
  [/^One object extends past the material\.$/, () => 'Un objet dépasse du matériau.'],
  [/^(\d+) objects extend past the material\.$/, (m) => `${m[1]} objets dépassent du matériau.`],
  // --- preflight : tapis et machine
  [/^The (.+?) mat does not fit the (.+?)\.$/, (m) => `Le tapis ${num(m[1])} ne convient pas au traceur ${m[2]}.`],
  [/^Use the (.+?) mat$/, (m) => `Utiliser le tapis ${num(m[1])}`],
  [/^The material is larger than the machine width \(at most (.+?) × (.+?) mm\)\.$/, (m) => `Le matériau est plus grand que la largeur de la machine (${num(m[1])} × ${num(m[2])} mm au maximum).`],
  [/^The material is too large for the mat \(at most (.+?) × (.+?) mm\)\.$/, (m) => `Le matériau est trop grand pour le tapis (${num(m[1])} × ${num(m[2])} mm au maximum).`],
  [/^The material sticks out (.+?) mm past the grid of the mat on the right\. This strip stays empty, the design has to lie on the mat\. Check that the material clears the pinch rollers, or lay it down upright\.$/, (m) => `Le matériau dépasse de ${m[1].replace('.', ',')} mm à droite de la grille du tapis. Cette bande reste vide, le motif doit se trouver sur le tapis. Vérifiez que le matériau passe à côté des galets d’entraînement, ou posez-le en hauteur.`],
  [/^The cut is too close to the edge\. The (.+?) cuts up to (.+?) mm wide\.$/, (m) => `La découpe est trop proche du bord. Le traceur ${m[1]} coupe sur ${num(m[2])} mm de large au maximum.`],
  [/^(\d+) object\(s\) are exact duplicates and would be cut twice\.$/, (m) => `${m[1]} objet(s) se superposent exactement et seraient découpés deux fois.`],
  [/^Layer “(.+?)”: force must be 1–33, speed 1–(\d+) and depth 0–10\.$/, (m) => `Calque « ${m[1]} » : la force doit être comprise entre 1 et 33, la vitesse entre 1 et ${m[2]}, la profondeur entre 0 et 10.`],
  [/^The cutter reports that no blade is inserted\. Push it all the way into the left holder and lock it\.$/, () => 'Le traceur signale qu’aucune lame n’est insérée. Enfoncez-la à fond dans le porte-lame de gauche et verrouillez-la.'],
  [/^The cutter reports that no blade is inserted\. Push it all the way into the right holder and lock it\.$/, () => 'Le traceur signale qu’aucune lame n’est insérée. Enfoncez-la à fond dans le porte-lame de droite et verrouillez-la.'],
  [/^Put the pen into the right holder and lock it\. Thin pens need a pen adapter for this\.$/, () => 'Placez le stylo dans le porte-outil de droite et verrouillez-le. Les stylos fins nécessitent un adaptateur de stylo.'],
  [/^The cutter reports that no blade is inserted\. Push it all the way into the holder and lock it\.$/, () => 'Le traceur signale qu’aucune lame n’est insérée. Enfoncez-la à fond dans le porte-lame et verrouillez-la.'],
  [/^The design has (\d+) colours, which would all be cut from the same material\. For different materials, cut one layer at a time\.$/, (m) => `Le motif comporte ${m[1]} couleurs, qui seraient toutes découpées dans le même matériau. Pour des matériaux différents, découpez un calque à la fois.`],
  [/^Put the pen into the left holder, where the blade usually sits, and lock it\. Thin pens need a pen adapter for this\.$/, () => 'Placez le stylo dans le porte-outil de gauche, à la place de la lame, et verrouillez-le. Les stylos fins nécessitent un adaptateur de stylo.'],
  [/^Put the pen into the holder, where the blade usually sits, and lock it\. Thin pens need a pen adapter for this\.$/, () => 'Placez le stylo dans le porte-outil, à la place de la lame, et verrouillez-le. Les stylos fins nécessitent un adaptateur de stylo.'],
  [/^There are (\d+) layers to draw in different colours\. They are all drawn with the same pen\. To change pens, draw one layer at a time\.$/, (m) => `Il y a ${m[1]} calques à dessiner dans des couleurs différentes. Ils sont tous tracés avec le même stylo. Pour changer de stylo, dessinez un calque à la fois.`],

  // --- conseils après test de découpe : force encadrée par deux essais
  [/^There is no step left between force (\d+) and (\d+)\. Cutting more slowly gives a cleaner cut at the same force\.$/, (m) => `Il n’y a plus de niveau entre la force ${m[1]} et ${m[2]}. Découper plus lentement donne une coupe plus nette à force égale.`],
  [/^There is no step left between force (\d+) and (\d+)\. Check whether the blade is dull or dirty\.$/, (m) => `Il n’y a plus de niveau entre la force ${m[1]} et ${m[2]}. Vérifiez si la lame est émoussée ou sale.`],

  // --- pressage textile : phrase composée (pose + papier cuisson + temps + pelage)
  [/^Lay “(.+?)” (exactly in place|on with the carrier facing up)( with baking paper on top, which protects the colours that already hold|, baking paper on top)?\. Press for (\d+) seconds at ([\d.,]+) °C(.+)\.$/s, (m) => {
    const on = m[2] === 'exactly in place' ? `Posez « ${m[1]} » bien en place` : `Posez « ${m[1]} », film support vers le haut`;
    const cover = !m[3] ? '' : m[3].startsWith(' with') ? ', papier cuisson par-dessus, qui protège les couleurs déjà posées' : ', papier cuisson par-dessus';
    const why = m[6]
      .replace(/\. Short is enough, the full time comes at the end$/, '. Un temps court suffit, le temps complet vient à la fin')
      .replace(/^, then peel$/, ', puis retirez le film support')
      .replace(/^\. Peel the carrier right away while it is hot/, '. Retirez le film support tout de suite, tant qu’il est chaud')
      .replace(/^\. Let the carrier cool until it is lukewarm, then peel it/, '. Laissez le film support tiédir, puis retirez-le')
      .replace(/^\. Let the carrier cool down completely, then peel it/, '. Laissez le film support refroidir complètement, puis retirez-le');
    return `${on}${cover}. Appuyez ${m[4]} secondes à ${m[5]} °C${why}.`;
  }],
];

/** Traduit un texte composé ; null si aucune règle ne correspond (le texte reste alors anglais). */
export function composed(en: string, lookup: Lookup): string | null {
  for (const [re, to] of RULES) {
    const m = re.exec(en);
    if (m) return to(m, lookup);
  }
  return null;
}
