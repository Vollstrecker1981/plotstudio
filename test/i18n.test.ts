import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findMaterial } from '../src/core/materials';
import { pressSteps } from '../src/core/press';
import type { Layer } from '../src/core/types';
import { count, hasFrench, pick, tr, trMsg } from '../src/core/i18n';

/**
 * La table française est indexée sur le texte anglais du code. Si l'upstream reformule une
 * phrase, sa traduction ne s'applique plus : ce test le voit tout de suite (couverture),
 * au lieu de laisser passer un écran à moitié anglais après un rebase.
 */
function scan() {
  const dir = mkdtempSync(join(tmpdir(), 'i18n-'));
  const out = join(dir, 'inventaire.json');
  execFileSync(process.execPath, ['scripts/i18n-scan.mjs', '--json', out], { stdio: 'ignore' });
  return JSON.parse(readFileSync(out, 'utf8')) as {
    t: { file: string; line: number; de: string; en: string }[];
    tTpl: { file: string; line: number; de: string; en: string }[];
    sayCalls: { file: string; line: number; de: string; en: string }[];
    langObjs: { file: string; line: number; de: string; en: string }[];
  };
}

const inv = scan();
const HOLES = /\$\{…\}/g;

describe('i18n français', () => {
  it('traduit les trois langues comme il faut', () => {
    expect(tr('de', 'Abbrechen', 'Cancel')).toBe('Abbrechen');
    expect(tr('en', 'Abbrechen', 'Cancel')).toBe('Cancel');
    expect(tr('fr', 'Abbrechen', 'Cancel')).toBe('Annuler');
    // un texte inconnu retombe sur l'anglais, jamais sur du vide
    expect(tr('fr', 'Unbekannt', 'Something new')).toBe('Something new');
    expect(pick('fr', { de: 'Rot', en: 'Red' })).toBe('Rouge');
    expect(trMsg('fr', 'Ebene nicht gefunden / layer not found')).toBe('Calque introuvable');
    expect(trMsg('de', 'Ebene nicht gefunden / layer not found')).toBe('Ebene nicht gefunden');
  });

  it('homonymes anglais départagés par l’allemand', () => {
    expect(tr('fr', 'Zurück', 'Back')).toBe('Retour');
    expect(tr('fr', 'Rücken', 'Back')).toBe('Dos');
    expect(tr('fr', 'Motiv', 'Design')).toBe('Motif');
    expect(tr('fr', 'Gestalten', 'Design')).not.toBe('Motif');
  });

  it('phrases à trous et textes composés', () => {
    // gabarits simples (t(`…${…}…`))
    expect(tr('fr', 'Version ${…} ist da', 'Version ${…} is out').replace('${…}', '0.11')).toBe('La version 0.11 est disponible');
    expect(tr('fr', '2 Bögen, jeder in einem eigenen Tab', '2 sheets, each in a tab of its own')).toBe('2 feuilles, chacune dans son propre onglet');
    // phrases composées à l'exécution par le moteur
    expect(tr('fr', '', 'One object extends past the material.')).toBe('Un objet dépasse du matériau.');
    expect(tr('fr', '', '3 objects extend past the material.')).toBe('3 objets dépassent du matériau.');
    expect(tr('fr', '', 'The cutter reports that no blade is inserted. Push it all the way into the left holder and lock it.')).toContain('porte-lame de gauche');
    expect(tr('fr', '', 'Lay “Motiv” on with the carrier facing up. Press for 4 seconds at 155 °C. Let the carrier cool until it is lukewarm, then peel it. Short is enough, the full time comes at the end.')).toBe(
      'Posez « Motiv », film support vers le haut. Appuyez 4 secondes à 155 °C. Laissez le film support tiédir, puis retirez-le. Un temps court suffit, le temps complet vient à la fin.',
    );
    expect(tr('fr', '', 'Force 5 was too little and 6 too much. The right value lies in between.')).toContain('La force 5');
    // nom de tapis dans le message du pré-vol : centimètres et virgule française
    expect(tr('fr', '', 'The 30.5 × 30.5 cm mat does not fit the Portrait 3.')).toBe('Le tapis 30,5 × 30,5 cm ne convient pas au traceur Portrait 3.');
    expect(tr('fr', '', 'Use the 20.3 × 30.5 cm mat')).toBe('Utiliser le tapis 20,3 × 30,5 cm');
  });

  it('no press step stays in English', () => {
    const film = (name: string) => ({ id: name, name, color: '#ff0000', visible: true, locked: false, action: 'cut' }) as Layer;
    for (const id of ['htv-smooth', 'sublimation']) for (const n of [1, 2, 3]) for (const peel of ['hot', 'warm', 'cold'] as const) {
      for (const { text } of pressSteps(findMaterial(id), { temp: 150, time: 15, peel }, ['Rot', 'Blau', 'Gelb'].slice(0, n).map(film), true)) expect(pick('fr', text), text.en).not.toBe(text.en);
    }
  });

  it('chaque texte du code a sa traduction (couverture complète)', () => {
    const missing: string[] = [];
    const plain = [...inv.t, ...inv.sayCalls, ...inv.langObjs, ...inv.tTpl];
    for (const x of plain) {
      // les textes interpolés du moteur (preflight, press…) sont composés à l'exécution : vérifiés plus haut
      if (x.de.includes('${') || x.en.includes('${')) continue;
      if (!hasFrench(x.de, x.en)) missing.push(`${x.file}:${x.line}  ${x.en}`);
    }
    for (const x of inv.tTpl) {
      const de = x.de.replace(HOLES, '12'), en = x.en.replace(HOLES, '12');
      if (!hasFrench(de, en)) missing.push(`${x.file}:${x.line}  (gabarit) ${x.en}`);
    }
    expect(missing.slice(0, 40)).toEqual([]);
    expect(missing.length).toBe(0);
  });

  it('tables complètes (le français est bien livré, pas un squelette)', () => {
    expect(count.ui).toBeGreaterThan(600);
    expect(count.names).toBeGreaterThan(200);
    expect(count.messages).toBeGreaterThan(70);
    expect(count.tpl).toBeGreaterThanOrEqual(inv.tTpl.length + inv.sayCalls.length);
    expect(count.disambig).toBeGreaterThan(5);
  });

  it('qualité : vouvoiement, unités métriques', () => {
    let source = '';
    for (const f of ['ui', 'names', 'messages', 'tpl', 'composed']) source += readFileSync(`src/core/i18n/fr/${f}.ts`, 'utf8');
    const values = [...source.matchAll(/:\s*"(?:[^"\\]|\\.)*"/g)].map((m) => m[0]);
    const voisin = /(?<![\p{L}])(tu|ton|ta|tes|toi)(?![\p{L}])/iu;
    const tut = values.filter((v) => voisin.test(v));
    expect(tut.slice(0, 10)).toEqual([]);
    const imperial = values.filter((v) => /\b(inch|inches|°F)\b/.test(v));
    expect(imperial.slice(0, 10)).toEqual([]);
  });
});
