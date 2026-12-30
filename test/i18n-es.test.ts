import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { advise, type Outcome } from '../src/core/advice';
import { BOXES, boxPieces } from '../src/core/boxes';
import { applyCommand, emptyDoc, type Command, type NewObject } from '../src/core/commands';
import { LANGS, hasText, pick, systemLang, tr, trMsg } from '../src/core/i18n';
import { DISAMBIG } from '../src/core/i18n/es/disambig';
import { MSG_ES } from '../src/core/i18n/es/messages';
import { NAMES_ES } from '../src/core/i18n/es/names';
import { TPL_ES } from '../src/core/i18n/es/tpl';
import { UI_ES } from '../src/core/i18n/es/ui';
import { MATS } from '../src/core/machines';
import { MATERIALS } from '../src/core/materials';
import { searchMotifs, type MotifData } from '../src/core/motifs';
import { preflight } from '../src/core/preflight';
import { pressSteps } from '../src/core/press';
import { TEES, teeSpec } from '../src/core/tees';
import type { Doc, Layer } from '../src/core/types';

interface Entry { file: string; line: number; de: string; en: string }
const out = join(mkdtempSync(join(tmpdir(), 'i18n-es-')), 'inventory.json');
execFileSync(process.execPath, ['scripts/i18n-scan.mjs', '--json', out], { stdio: 'ignore' });
const inv = JSON.parse(readFileSync(out, 'utf8')) as Record<'t' | 'tTpl' | 'sayCalls' | 'langObjs', Entry[]> & { bilingual: { raw: string }[] };

const WORDS_ES: Record<string, string> = { ...NAMES_ES, ...MSG_ES, ...UI_ES };
const exact = (x: { de: string; en: string }) => x.en in WORDS_ES || `${x.de}\0${x.en}` in DISAMBIG;
const es = (en: string) => tr('es', '', en);
/** The holes of a sentence, filled with a number */
const filled = (s: string) => s.replace(/\$\{…\}/g, '12');

/** Messages with values, which the scan leaves out. Every value becomes a number, and may hold braces and quotes of its own. */
function errors(): string[] {
  const found: string[] = [];
  for (const dir of ['src/core', 'src/engine']) for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const code = readFileSync(join(dir, f), 'utf8');
    for (const at of code.matchAll(/Error\(`/g)) {
      let text = '', depth = 0;
      for (let i = at.index + 7; depth || code[i] !== '`'; i++) {
        if (code.startsWith('${', i)) { if (!depth++) text += '12'; i++; } else if (depth) depth += code[i] === '{' ? 1 : code[i] === '}' ? -1 : 0; else text += code[i];
      }
      if (text.includes(' / ') && text !== '12 / 12') found.push(text.replace(/([a-z])12$/, '$1'));
    }
  }
  return found;
}

describe('Spanish', () => {
  it('has a text for everything the window and the data say', () => {
    const missing = [...inv.t, ...inv.sayCalls, ...inv.langObjs, ...inv.tTpl]
      .map((x) => ({ ...x, de: filled(x.de), en: filled(x.en) }))
      // Sentences the engine puts together are covered one by one below.
      .filter((x) => !x.de.includes('${') && !x.en.includes('${') && !hasText('es', x.de, x.en));
    expect(missing.map((x) => `${x.file}:${x.line}  ${x.en}`)).toEqual([]);
  });

  it('sees the texts behind a regular expression with a quote', () => {
    expect(inv.t.filter((x) => x.file === 'src/app/News.tsx').map((x) => x.en)).toContain('Later');
  });

  it('finds motifs by their Spanish name', () => {
    const list = [{ id: 'dog', de: 'Hund', en: 'Dog', k: '', g: 'animals', d: '' }, { id: 'star', de: 'Stern', en: 'Star', k: '', g: 'shapes', d: '' }] as unknown as MotifData[];
    expect(searchMotifs(list, pick('es', list[0]).toLowerCase(), null, 'es').map((m) => m.id)).toEqual(['dog']);
    expect(searchMotifs(list, 'dog', null, 'es').map((m) => m.id)).toEqual(['dog']);
  });

  it('does not take a fixed text for a sentence with values', () => {
    // “Use ${…}” would also fit the button “Use it” and leave half of it in English.
    expect([...inv.t, ...inv.langObjs].filter((x) => x.en && !x.en.includes('${') && !exact(x)).map((x) => `${x.file}:${x.line}  ${x.en}`)).toEqual([]);
  });

  it('has a text for every message of the engine', () => {
    // The scan also catches code and addresses with a slash, so only sentences count: German, a slash, English.
    const plain = inv.bilingual.map((x) => x.raw).filter((x) => !x.includes('${') && !x.includes('\n') && !x.includes('0 / 0') && /^(\p{Lu}[\p{L} ]|macOS )/u.test(x));
    const pairs = [...plain, ...errors()].map((x) => x.split(' / ')).filter((x) => x.length === 2 && /^[“\p{L}\d]/u.test(x[1]));
    expect(errors().length).toBeGreaterThan(20);
    expect(pairs.length).toBeGreaterThan(100);
    expect(pairs.filter(([de, en]) => !hasText('es', de, en)).map((x) => x.join(' / '))).toEqual([]);
  });

  it('has a text for what small helpers say', () => {
    // The scan only knows `t`, `say` and data. The checks of the boxes use a helper of their own, other files `tr`.
    const found = ['src/core', 'src/engine'].flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.ts')).flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/(?:\bbad\(|\btr\([\w.]+, )'((?:[^'\\]|\\.)*)', '((?:[^'\\]|\\.)*)'/g)]));
    expect(found.length).toBeGreaterThan(20);
    expect(found.filter((m) => !hasText('es', m[1], m[2])).map((m) => m[2])).toEqual([]);
  });

  it('falls back to English and tells words with two meanings apart', () => {
    expect(tr('es', 'Unbekannt', 'Something new')).toBe('Something new');
    // Settings of a newer version may name a language this one does not have.
    expect(tr('xx' as never, 'Abbrechen', 'Cancel')).toBe('Cancel');
    expect(trMsg('xx' as never, 'Ebene nicht gefunden / layer not found')).toBe('layer not found');
    expect(tr('es', 'Zurück', 'Back')).toBe('Atrás');
    expect(tr('es', 'Rücken', 'Back')).toBe('Espalda');
    expect(tr('es', 'Zeichenfeder', 'Pen')).toBe('Pluma');
    expect(tr('es', 'Stift', 'Pen')).toBe('Bolígrafo');
    expect(tr('es', 'Gestalten', 'Design')).toBe('Diseñar');
    expect(tr('es', 'Rechtsbündig', 'Right')).toBe('Alinear a la derecha');
    expect(tr('es', 'Nach rechts', 'Right')).toBe('Hacia la derecha');
    expect(tr('es', 'schneiden', 'cut')).toBe('cortar');
    expect(pick('es', { de: 'Motiv', en: 'Design' })).toBe('Diseño');
    expect(trMsg('es', 'Ebene nicht gefunden / layer not found')).toBe('No se encontró la capa');
    expect(trMsg('es', 'USB: keine Antwort der Maschine / device does not respond')).toBe('USB: la máquina no responde');
  });

  it('knows every sentence with values of the check before cutting, in French too', () => {
    // Taken from the code itself, so that a sentence somebody rewords there is missed here.
    const code = readFileSync('src/core/preflight.ts', 'utf8'), said: string[] = [];
    const words: Record<string, string> = { 'machine.name': 'Cameo 4', 'side.en': 'left ', 'holder.en': 'into the right holder' };
    /** A template and all its variants. Values become a number. */
    const variants = (s: string): string[] => {
      const at = s.indexOf('${');
      if (at < 0) return [s];
      let end = at + 2;
      for (let depth = 1; depth; end++) depth += s[end] === '{' ? 1 : s[end] === '}' ? -1 : 0;
      const hole = s.slice(at + 2, end - 1), pick = /\? (?:'([^']*)'|`(.*)`) : (?:'([^']*)'|`(.*)`)$/s.exec(hole);
      const to = pick ? [pick[1] ?? pick[2], pick[3] ?? pick[4]].flatMap(variants) : [hole.startsWith('matLabel') ? '12 × 12″' : words[hole] ?? '12'];
      return to.flatMap((x) => variants(s.slice(end)).map((rest) => s.slice(0, at) + x + rest));
    };
    for (const m of code.matchAll(/\ben: `/g)) {
      let end = m.index + 5;
      for (let depth = 0; depth || code[end] !== '`'; end++) depth += code.startsWith('${', end) ? 1 : code[end] === '}' ? -1 : 0;
      said.push(...variants(code.slice(m.index + 5, end)));
    }
    const heads = ['The cut is not entirely on the leftover piece.', 'The alignment crosses are off the mat.', 'The alignment crosses are off the material.'];
    for (const h of heads) expect(code).toContain(`'${h}'`);
    const whole = said.flatMap((s) => (s.startsWith(' ') ? heads.map((h) => h + s) : [s])).concat(heads.map((h) => `${h} It does not fit the shape of the piece, not even turned.`));
    expect(whole.length).toBeGreaterThan(20);
    for (const lang of ['es', 'fr'] as const) expect(whole.filter((s) => !hasText(lang, '', s) || /\b(the|at most|with|its|there)\b/i.test(tr(lang, '', s)))).toEqual([]);
  });

  it('puts the sentences of the check before cutting together', () => {
    expect(es('One object extends past the material.')).toBe('Un objeto sobresale del material.');
    expect(es('3 objects extend past the material.')).toBe('3 objetos sobresalen del material.');
    expect(es('1 object(s) are exact duplicates and would be cut twice.')).toBe('1 objeto es un duplicado exacto y se cortaría dos veces.');
    expect(es('2 object(s) are exact duplicates and would be cut twice.')).toBe('2 objetos son duplicados exactos y se cortarían dos veces.');
    expect(es('The 30.5 × 30.5 cm mat does not fit the Portrait 3.')).toBe('La base de corte de 30,5 × 30,5 cm no cabe en la Portrait 3.');
    expect(es('Use the 12 × 12″ mat')).toBe('Usar la base de corte de 12 × 12″');
    expect(es('The cut is not entirely on the leftover piece. The design needs 12.5 × 8.0 cm with its crosses, there are only 10.0 × 8.0 cm.')).toBe('El corte no queda entero sobre el sobrante. El diseño necesita 12,5 × 8,0 cm con sus cruces y solo hay 10,0 × 8,0 cm.');
    expect(es('The cut is not entirely on the leftover piece. It does not fit the shape of the piece, not even turned.')).toBe('El corte no queda entero sobre el sobrante. No cabe en la forma del sobrante, ni siquiera girado.');
    for (const [side, word] of [['', 'portaherramientas y'], ['left ', 'izquierdo'], ['right ', 'derecho']]) expect(es(`The cutter reports that no blade is inserted. Push it all the way into the ${side}holder and lock it.`)).toContain(word);
    expect(es('Put the pen into the left holder, where the blade usually sits, and lock it. Thin pens need a pen adapter for this.')).toBe('Coloca el bolígrafo en el portaherramientas izquierdo, donde suele ir la cuchilla, y asegúralo. Los bolígrafos finos necesitan un adaptador.');
    expect(es('The cut spans 1.0 to 5.0 cm from the left and 2.0 to 6.0 cm from the top. Cover that area with material.')).toMatch(/^El corte va de /);
    expect(es('The design spans 1 to 5 cm from the left and 2 to 6 cm from the top. Cover that area with material.')).toMatch(/^El diseño va de /);
  });

  it('has the warning about a sheet past the mat, as the check really words it', () => {
    const run = (d: Doc, c: Command) => applyCommand(d, c, { layoutText: () => [] }).doc;
    const square = { type: 'shape', shape: { kind: 'rect', w: 20, h: 20, radius: 0 }, matrix: [1, 0, 0, 1, 50, 50] } as NewObject;
    const wide = run(run(emptyDoc(), { type: 'job', patch: { mat: '12x12', media: { w: MATS['12x12'].w + 5.2, h: 200 } } }), { type: 'add', objects: [square] });
    const text = preflight(wide).find((i) => i.id === 'overhang')?.text;
    expect(text && pick('es', text)).toMatch(/^El material sobresale 5,2 mm por la derecha /);
  });

  it('puts advice, pressing and the parts of boxes together', () => {
    expect(es('There is no step left between force 5 and 6. Check whether the blade is dull or dirty.')).toBe('Ya no queda ningún paso entre la fuerza 5 y la 6. Revisa si la cuchilla está gastada o sucia.');
    expect(es('Lay “Rojo” on with the carrier facing up. Press for 4 seconds at 155 °C. Let the carrier cool until it is lukewarm, then peel it. Short is enough, the full time comes at the end.')).toBe('Coloca “Rojo” con la lámina de soporte hacia arriba. Prensa durante 4 segundos a 155\u00a0°C. Deja que la lámina de soporte se enfríe hasta quedar tibia y luego retírala. Basta con poco tiempo, el tiempo completo viene al final.');
    expect(es('Lay “Rojo” exactly in place, baking paper on top. Press for 15 seconds at 155 °C, then peel.')).toBe('Coloca “Rojo” encima, exactamente en su lugar, con papel para hornear encima. Prensa durante 15 segundos a 155\u00a0°C, y luego retira la lámina de soporte.');
    expect(es('1 shirts need 0,4 m of film')).toBe('1 camiseta necesita 0,4 m de vinilo');
    expect(es('12 shirts on 2 pieces, 3,5 m of film por color altogether')).toBe('12 camisetas en 2 piezas, en total 3,5 m de vinilo por color');
    expect(es('Could not place 1 part(s). Nothing moved.')).toBe('1 pieza no cabe. No se movió nada.');
    expect(es('Disc Lid')).toBe('Disco: tapa');
    expect(es('Layer 2')).toBe('Capa 2');
    expect(es('The test starts 0.5 cm from the left and 1.5 cm from the top and needs 5.2 × 3.8 cm.')).toBe('La prueba empieza a 0,5 cm desde la izquierda y 1,5 cm desde arriba, y necesita 5,2 × 3,8 cm.');
    expect(es('The piece “Disc Lid” needs a sheet of 210 × 300 mm. Use a larger sheet or smaller sizes.')).toBe('La pieza “Disco: tapa” necesita una hoja de 210 × 300 mm. Usa una hoja más grande o medidas más pequeñas.');
    expect(es('Printed, the piece “Drawer” does not fit A4, because the registration marks need room.')).toBe('Impresa, la pieza “Cajón” no cabe en A4 porque las marcas de registro necesitan espacio.');
    expect(es('The squares would be only 1.2 mm and hard to weed. Use at least 45 mm.')).toContain('solo 1,2 mm');
    expect(es('the film may be 5 to 30.5 cm wide and 10 to 300 cm long')).toBe('El vinilo puede medir de 5 a 30,5 cm de ancho y de 10 a 300 cm de largo');
    expect(es('Project “A” on the cutter. Make sure the right material is loaded and nothing is in the way.')).toContain('en la máquina.');
    expect(es('DXF contains no supported entities (HATCH)')).toBe('En este archivo DXF no hay nada que cortar (HATCH)');
    expect(es('the piece “Drawer” needs 210 × 300 mm, use a larger sheet or smaller sizes')).toBe('La pieza “Cajón” necesita 210 × 300 mm. Usa una hoja más grande o medidas más pequeñas.');
  });

  it('knows what pressing, advice and boxes really say', () => {
    const films = ['Rojo', 'Azul', 'Negro'].map((name) => ({ name }) as Layer), said: { de: string; en: string }[] = [];
    for (const id of ['htv-smooth', 'sublimation']) for (const peel of ['hot', 'warm', 'cold'] as const) for (const n of [1, 2, 3])
      said.push(...pressSteps(MATERIALS.find((m) => m.id === id)!, { temp: 155, time: 15, peel }, films.slice(0, n), true).map((s) => s.text));
    const s = MATERIALS[0].settings;
    for (const outcome of ['none', 'partial', 'clean', 'deep'] as Outcome[]) for (const manual of [false, true]) for (const force of [1, 10, 33]) for (const speed of [1, 5])
      for (const other of [force - 1, force + 1, force + 5]) for (const was of ['partial', 'deep'] as Outcome[]) said.push(advise(outcome, { ...s, force, speed }, [{ force: other, outcome: was }], manual).text);
    for (const b of BOXES) said.push(b.name, b.hint, b.how, ...boxPieces({ kind: b.id, ...b.start, d: b.start.d ?? b.start.w, paper: 0.3 }).map((x) => x.name));
    expect([...new Set(said.filter((x) => !hasText('es', x.de, x.en)).map((x) => x.en))]).toEqual([]);
    // A rule that only fits in part would leave English words behind.
    expect([...new Set(said.map((x) => pick('es', x)).filter((x) => /\b(the|and|with|press|peel|carrier|force|disc|layer)\b/i.test(x)))]).toEqual([]);
  });

  it('knows the layers, the label templates and the texts on the shirts', () => {
    const engine = readFileSync('src/engine/engine.ts', 'utf8'), words = /const WORDS: Record<string, string> = \{(.+)\};/.exec(engine)![1];
    const layers = [...words.matchAll(/'?([\p{L} ]+)'?: '([^']+)'/gu)].map((m) => ({ de: m[1].trim(), en: m[2] }));
    expect(layers.length).toBeGreaterThan(20);
    const labels = (JSON.parse(readFileSync('assets/templates.json', 'utf8')) as { name: { de: string; en: string } }[]).map((x) => x.name);
    expect(labels.length).toBeGreaterThan(90);
    const shirts = TEES.flatMap((x) => x.texts.de.map((de, i) => ({ de, en: x.texts.en[i] }))).filter((x) => /\p{L}/u.test(x.en) && !['Emma', 'Ben'].includes(x.en));
    // Looked up as they are: a sentence that happens to fit would only translate half of them.
    expect([...layers, ...labels, ...shirts].filter((x) => !exact(x)).map((x) => x.en)).toEqual([]);
    expect(teeSpec(TEES.find((x) => x.id === 'coffee')!, 'es').texts).toEqual(['Primero', 'café', 'luego hablamos']);
  });

  it('never translates half a name', () => {
    // Names go through the same lookup as sentences, so “Open ${…}” would also fit the motif “Open book”.
    const motifs = JSON.parse(gunzipSync(readFileSync('assets/motifs.json.gz')).toString()) as { de: string; en: string }[];
    expect(motifs.length).toBeGreaterThan(1000);
    expect(motifs.filter((x) => !exact(x) && hasText('es', x.de, x.en)).map((x) => pick('es', x))).toEqual([]);
  });

  it('keeps the spaces around a text', () => {
    const ends = (s: string) => [/^\s/.test(s), /\s$/.test(s)].join();
    expect([...Object.entries(WORDS_ES), ...TPL_ES.map((x): [string, string] => [x.en, x.es])].filter(([en, text]) => ends(en) !== ends(text)).map(([en]) => en)).toEqual([]);
  });

  it('keeps every hole of a sentence', () => {
    const holes = (s: string) => s.split('${…}').length;
    expect(TPL_ES.filter((x) => holes(x.en) !== holes(x.es)).map((x) => x.en)).toEqual([]);
  });

  it('speaks one neutral Spanish with the same words everywhere', () => {
    const texts = [...[UI_ES, NAMES_ES, MSG_ES, DISAMBIG].flatMap((x) => Object.values(x)), ...TPL_ES.map((x) => x.es), readFileSync('src/core/i18n/es/composed.ts', 'utf8')];
    const having = (words: string) => texts.filter((x) => new RegExp(`(?<!\\p{L})(${words})(?!\\p{L})`, 'iu').test(x));
    // One way to talk to the person: tú
    expect(having('usted|ustedes|vosotros|vosotras|vos|vuestr[oa]s?|os|haga|elija|seleccione|coloque|haced|elegid|poned|elegí|hacé|poné|podés|tenés|querés')).toEqual([]);
    // The word list of docs/TRADUCCION-ES.md
    expect(having('cortadoras?|pl[oó]ters?|computadoras?|ordenador(es)?|tapetes?|esterillas?|navajas?|ficheros?|vinil(es)?')).toEqual([]);
    // Inches only name the numbers printed on the mat.
    expect(having('pulgadas?|pulg|°F').sort()).toEqual(['Pulgadas', 'pulg.', 'pulgadas']);
  });

  it('follows the language of the system', () => {
    for (const tag of ['es', 'es-419', 'es-PY', 'es-ES', 'ES-mx']) expect(systemLang(tag)).toBe('es');
    expect(['de-AT', 'fr-CA', 'en-GB', 'pt-BR', 'est'].map(systemLang)).toEqual(['de', 'fr', 'en', 'en', 'en']);
    expect(LANGS).toContain('es');
  });
});
