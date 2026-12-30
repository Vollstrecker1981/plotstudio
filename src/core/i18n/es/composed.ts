/**
 * Textos que el código arma al ejecutar uniendo fragmentos en inglés (revisión previa, prensado,
 * consejos, piezas de cajas). Cada regla vuelve a armar la frase completa en español.
 *
 * `lookup` da la traducción de un nombre que ya está en las tablas.
 */
type Lookup = (en: string) => string | undefined;
type Rule = [RegExp, (m: RegExpMatchArray, lookup: Lookup) => string];

/** Los números llegan con punto decimal; en español llevan coma. */
const num = (s: string) => s.replace(/(\d)\.(\d)/g, '$1,$2');
const objects = (n: string) => (n === '1' ? '1 objeto' : `${n} objetos`);
const shirts = (n: string) => (n === '1' ? '1 camiseta' : `${n} camisetas`);
/** Una pieza de caja: `Base`, `Disc Base`, `Layer 2` */
const piece = (en: string, l: Lookup): string => l(en) ?? composed(en, l) ?? en;

const PEEL: [string, string][] = [
  ['. Peel the carrier right away while it is hot', '. Retira la lámina de soporte enseguida, mientras está caliente'],
  ['. Let the carrier cool until it is lukewarm, then peel it', '. Deja que la lámina de soporte se enfríe hasta quedar tibia y luego retírala'],
  ['. Let the carrier cool down completely, then peel it', '. Deja que la lámina de soporte se enfríe del todo y luego retírala'],
  ['. Short is enough, the full time comes at the end', '. Basta con poco tiempo, el tiempo completo viene al final'],
  [', then peel', ', y luego retira la lámina de soporte'],
];
const PEN: Record<string, string> = {
  'into the right holder': 'en el portaherramientas derecho',
  'into the left holder, where the blade usually sits,': 'en el portaherramientas izquierdo, donde suele ir la cuchilla,',
  'into the holder, where the blade usually sits,': 'en el portaherramientas, donde suele ir la cuchilla,',
};
const SIDE: Record<string, string> = { '': '', 'left ': ' izquierdo', 'right ': ' derecho' };

const RULES: Rule[] = [
  // Piezas de cajas
  [/^Disc (.+)$/, (m, l) => `Disco: ${piece(m[1], l).toLowerCase()}`],
  [/^Layer (\d+)$/, (m) => `Capa ${m[1]}`],
  [/^printed, the piece “(.+?)” does not fit (.+?), because the registration marks need room.*$/s, (m, l) => `Impresa, la pieza “${piece(m[1], l)}” no cabe en esta hoja porque las marcas de registro necesitan espacio. Usa una hoja más grande o medidas más pequeñas.`],
  [/^the piece “(.+?)” needs (.+?) mm, use a larger sheet or .+$/s, (m, l) => `La pieza “${piece(m[1], l)}” necesita ${m[2]} mm. Usa una hoja más grande o medidas más pequeñas.`],
  [/^“(.+?)” is (\d+) × (\d+) mm and does not fit this sheet, use a larger sheet or less height$/, (m, l) => `“${piece(m[1], l)}” mide ${m[2]} × ${m[3]} mm y no cabe en esta hoja. Usa una hoja más grande o menos altura.`],

  [/^Printed, the piece “(.+?)” does not fit (.+?), because the registration marks need room\.$/, (m, l) => `Impresa, la pieza “${piece(m[1], l)}” no cabe en ${m[2]} porque las marcas de registro necesitan espacio.`],
  [/^The piece “(.+?)” needs a sheet of (.+?)\. Use a larger sheet or smaller sizes\.$/, (m, l) => `La pieza “${piece(m[1], l)}” necesita una hoja de ${m[2]}. Usa una hoja más grande o medidas más pequeñas.`],

  // Con decimales o con un nombre que puede faltar
  [/^The squares would be only (.+?) mm and hard to weed\. Use at least (.+?) mm\.$/, (m) => `Los cuadraditos medirían solo ${num(m[1])} mm y serían difíciles de depilar. Usa al menos ${m[2]} mm de ancho.`],
  [/^the film may be 5 to (.+?) cm wide and 10 to (.+?) cm long$/, (m) => `El vinilo puede medir de 5 a ${num(m[1])} cm de ancho y de 10 a ${num(m[2])} cm de largo`],
  [/^Project “(.+)” on (.+?)\. Make sure the right material is loaded and nothing is in the way\.$/s, (m) => `Proyecto “${m[1]}” en ${m[2] === 'the cutter' ? 'la máquina' : m[2]}. Asegúrate de que esté cargado el material correcto y de que nada estorbe.`],

  // Dónde queda el corte
  [/^The (drawing|cut|design) spans (.+?) to (.+?) (\S+) from the left and (.+?) to (.+?) \S+ from the top\. Cover that area with material\.$/, (m) => `El ${{ cut: 'corte', drawing: 'dibujo', design: 'diseño' }[m[1]]} va de ${m[2]} a ${m[3]} ${m[4]} desde la izquierda y de ${m[5]} a ${m[6]} ${m[4]} desde arriba. Cubre esa zona con material.`],

  [/^The test starts (.+?) cm from the left and (.+?) cm from the top and needs (.+?) cm\.$/, (m) => `La prueba empieza a ${num(m[1])} cm desde la izquierda y ${num(m[2])} cm desde arriba, y necesita ${num(m[3])} cm.`],

  // Con un detalle al final que puede faltar
  [/^(\d+) shirts on (\d+) pieces, (.+?) m of film( .+)? altogether$/, (m) => `${shirts(m[1])} en ${m[2]} piezas, en total ${m[3]} m de vinilo${m[4] ?? ''}`],
  [/^(\d+) shirts need (\S+) m of film( .+)?$/, (m) => `${shirts(m[1])} ${m[1] === '1' ? 'necesita' : 'necesitan'} ${m[2]} m de vinilo${m[3] ?? ''}`],
  [/^(\d+) shirts( on this sheet)?$/, (m) => `${shirts(m[1])}${m[2] ? ' en esta hoja' : ''}`],
  [/^DXF contains no supported entities(?: (\(.+\)))?$/, (m) => `En este archivo DXF no hay nada que cortar${m[1] ? ` ${m[1]}` : ''}`],
  [/^this PDF has only (\d+) pages$/, (m) => `Este PDF solo tiene ${m[1]} ${m[1] === '1' ? 'página' : 'páginas'}.`],
  [/^Bluetooth connection lost$/, () => 'Se perdió la conexión Bluetooth'],

  // Revisión previa: lugar en el sobrante y en el material
  [/^(The cut is not entirely on the leftover piece\.|The alignment crosses are off the (?:mat|material)\.)( .+)$/, (m, l) => `${l(m[1]) ?? m[1]}${piece(m[2], l)}`],
  [/^ The design needs (.+?) × (.+?) cm( with its crosses)?, there are only (.+?) × (.+?) cm\.$/, (m) => ` El diseño necesita ${num(m[1])} × ${num(m[2])} cm${m[3] ? ' con sus cruces' : ''} y solo hay ${num(m[4])} × ${num(m[5])} cm.`],
  [/^One object extends past the material\.$/, () => 'Un objeto sobresale del material.'],
  [/^(\d+) objects extend past the material\.$/, (m) => `${m[1]} objetos sobresalen del material.`],
  [/^Could not place (\d+) part\(s\)\. Nothing moved\.$/, (m) => `${m[1] === '1' ? '1 pieza no cabe' : `${m[1]} piezas no caben`}. No se movió nada.`],

  // Revisión previa: base de corte y máquina
  [/^The (.+?) mat does not fit the (.+?)\.$/, (m) => `La base de corte de ${num(m[1])} no cabe en la ${m[2]}.`],
  [/^Use the (.+?) mat$/, (m) => `Usar la base de corte de ${num(m[1])}`],
  [/^The material is (larger than the machine width|too large for the mat) \(at most (.+?) × (.+?) mm\)\.$/, (m) => `El material ${m[1].endsWith('mat') ? 'es demasiado grande para la base de corte' : 'supera el ancho de la máquina'} (como máximo ${num(m[2])} × ${num(m[3])} mm).`],
  [/^The material sticks out (.+?) mm past the grid of the mat on the right\. This strip stays empty, the design has to lie on the mat\. Check that the material clears the pinch rollers, or lay it down upright\.$/, (m) => `El material sobresale ${num(m[1])} mm por la derecha de la cuadrícula de la base de corte. Esa franja queda vacía, el diseño tiene que estar sobre la base. Revisa que el material pase sin rozar los rodillos de presión, o colócalo en vertical.`],
  [/^The cut is too close to the edge\. The (.+?) cuts up to (.+?) mm wide\.$/, (m) => `El corte está demasiado cerca del borde. La ${m[1]} corta hasta ${num(m[2])} mm de ancho.`],
  [/^(\d+) object\(s\) are exact duplicates and would be cut twice\.$/, (m) => `${objects(m[1])} ${m[1] === '1' ? 'es un duplicado exacto y se cortaría' : 'son duplicados exactos y se cortarían'} dos veces.`],
  [/^Layer “(.+?)”: force must be 1–33, speed 1–(\d+) and depth 0–10\.$/, (m) => `Capa “${m[1]}”: la fuerza debe estar entre 1 y 33, la velocidad entre 1 y ${m[2]} y la profundidad entre 0 y 10.`],
  [/^The cutter reports that no blade is inserted\. Push it all the way into the (left |right |)holder and lock it\.$/, (m) => `La máquina avisa que no hay ninguna cuchilla colocada. Métela hasta el fondo en el portaherramientas${SIDE[m[1]]} y asegúrala.`],
  [/^Put the pen (into .+?) and lock it\. Thin pens need a pen adapter for this\.$/, (m) => `Coloca el bolígrafo ${PEN[m[1]] ?? 'en el portaherramientas'} y asegúralo. Los bolígrafos finos necesitan un adaptador.`],
  [/^The design has (\d+) colours, which would all be cut from the same material\. For different materials, cut one layer at a time\.$/, (m) => `El diseño tiene ${m[1]} colores y todos se cortarían del mismo material. Para usar materiales distintos, corta capa por capa.`],
  [/^There are (\d+) layers to draw in different colours\. They are all drawn with the same pen\. To change pens, draw one layer at a time\.$/, (m) => `Hay ${m[1]} capas para dibujar en colores distintos. Todas se dibujan con el mismo bolígrafo. Para cambiar de bolígrafo, dibuja capa por capa.`],

  // Consejos después del corte de prueba
  [/^There is no step left between force (\d+) and (\d+)\. Cutting more slowly gives a cleaner cut at the same force\.$/, (m) => `Ya no queda ningún paso entre la fuerza ${m[1]} y la ${m[2]}. Con la misma fuerza, un corte más lento queda más limpio.`],
  [/^There is no step left between force (\d+) and (\d+)\. Check whether the blade is dull or dirty\.$/, (m) => `Ya no queda ningún paso entre la fuerza ${m[1]} y la ${m[2]}. Revisa si la cuchilla está gastada o sucia.`],

  // Prensado: colocar, cubrir, tiempo y retirar la lámina
  [/^Lay “(.+?)” (exactly in place|on with the carrier facing up)( with baking paper on top, which protects the colours that already hold|, baking paper on top)?\. Press for (\d+) seconds at ([\d.,]+)\s°C(.+)\.$/s, (m) => {
    const on = m[2] === 'exactly in place' ? `Coloca “${m[1]}” encima, exactamente en su lugar` : `Coloca “${m[1]}” con la lámina de soporte hacia arriba`;
    const cover = !m[3] ? '' : m[3].startsWith(' with') ? ', con papel para hornear encima, que protege los colores ya fijados' : ', con papel para hornear encima';
    return `${on}${cover}. Prensa durante ${m[4]} segundos a ${num(m[5])}\u00a0°C${PEEL.reduce((s, [en, es]) => s.replace(en, es), m[6])}.`;
  }],
];

/** Traduce un texto armado al ejecutar; null si ninguna regla coincide. */
export function composed(en: string, lookup: Lookup): string | null {
  for (const [re, to] of RULES) {
    const m = re.exec(en);
    if (m) return to(m, lookup);
  }
  return null;
}
