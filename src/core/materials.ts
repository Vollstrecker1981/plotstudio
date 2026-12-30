import type { CutSettings } from './types';
import type { Press } from './press';

export interface Material {
  id: string;
  name: { de: string; en: string };
  group: 'vinyl' | 'htv' | 'paper' | 'special' | 'pen' | 'custom';
  settings: CutSettings;
  /** Has to be cut mirrored because it is applied face down */
  mirrored?: boolean;
  /** Needs a carrier mat even when it could be fed directly */
  needsMat?: boolean;
  tip?: { de: string; en: string };
  /** Values for the press that somebody has set */
  press?: Press;
}

export const BLADE: Pick<CutSettings, 'tool' | 'bladeOffset' | 'overcut' | 'passes'> = { tool: 1, bladeOffset: 0.9, overcut: 0.5, passes: 1 };
const s = (depth: number, force: number, speed: number, passes = 1): CutSettings => ({ ...BLADE, depth, force, speed, passes });

/** The template that holds the stones until they stick to the transfer film */
export const STONE_FILM = 'rhinestone-film';
/** White film that takes the ink from sublimation paper: it is cut and pressed first, the print comes on top. */
export const INK_FILM = 'htv-sublimation';
/**
 * Starting points for the Cameo 4 AutoBlade, gathered from vendor tables (see docs/RECHERCHE.md).
 * Brands and blade wear vary, which is why the app always offers a test cut.
 */
export const MATERIALS: Material[] = [
  { id: 'vinyl-gloss', group: 'vinyl', name: { de: 'Vinylfolie glänzend', en: 'Vinyl, glossy' }, settings: s(1, 10, 5) },
  { id: 'vinyl-matte', group: 'vinyl', name: { de: 'Vinylfolie matt', en: 'Vinyl, matte' }, settings: s(2, 10, 5) },
  { id: 'vinyl-glitter', group: 'vinyl', name: { de: 'Vinylfolie Glitzer', en: 'Vinyl, glitter' }, settings: s(3, 16, 5) },
  { id: 'stencil-film', group: 'vinyl', name: { de: 'Schablonenfolie', en: 'Stencil film' }, settings: s(2, 7, 5) },
  { id: STONE_FILM, group: 'vinyl', name: { de: 'Schablonenfolie für Strass', en: 'Rhinestone template film' }, settings: s(5, 25, 4), tip: { de: 'Geschätzte Startwerte, mach zuerst einen Testschnitt. Mit der Trägerseite nach unten einlegen.', en: 'Estimated values, make a test cut first. Load with the backing down.' } },
  { id: 'sticker-paper', group: 'vinyl', name: { de: 'Stickerpapier (Kiss Cut)', en: 'Sticker paper (kiss cut)' }, settings: s(2, 14, 5), tip: { de: 'Nur die Oberseite schneiden, das Trägerpapier soll ganz bleiben.', en: 'Cut the top layer only, the backing should stay whole.' } },
  { id: 'sticker-through', group: 'vinyl', name: { de: 'Stickerpapier, ganz durchgeschnitten', en: 'Sticker paper, cut all the way through' }, needsMat: true, settings: s(4, 20, 4), tip: { de: 'Schneidet auch das Trägerpapier. Mach zuerst einen Testschnitt, Stickerpapier ist unterschiedlich dick.', en: 'Cuts the backing too. Do a test cut first, sticker paper varies in thickness.' } },
  { id: 'htv-smooth', group: 'htv', name: { de: 'Flexfolie glatt', en: 'Heat transfer, smooth' }, mirrored: true, settings: s(3, 6, 8), tip: { de: 'Mit der glänzenden Trägerseite nach unten einlegen.', en: 'Load with the shiny carrier side down.' } },
  { id: 'htv-glitter', group: 'htv', name: { de: 'Flexfolie Glitzer', en: 'Heat transfer, glitter' }, mirrored: true, settings: s(4, 11, 8), tip: { de: 'Mit der Trägerseite nach unten einlegen.', en: 'Load with the carrier side down.' } },
  { id: 'htv-flock', group: 'htv', name: { de: 'Flockfolie', en: 'Heat transfer, flocked' }, mirrored: true, settings: s(4, 18, 4), tip: { de: 'Mit der Trägerseite nach unten einlegen.', en: 'Load with the carrier side down.' } },
  { id: INK_FILM, group: 'htv', name: { de: 'Flexfolie, sublimierbar', en: 'Heat transfer, for sublimation' }, mirrored: true, settings: s(4, 9, 6), tip: { de: 'Geschätzte Startwerte, mach zuerst einen Testschnitt. Mit der Trägerseite nach unten einlegen. Zuerst kommt die Folie aufs Shirt, danach der Druck darauf.', en: 'Estimated values, make a test cut first. Load with the carrier side down. The film goes onto the shirt first, then the print on top.' } },
  { id: 'vinyl-printable', group: 'vinyl', name: { de: 'Bedruckbare Vinylfolie', en: 'Printable vinyl' }, settings: s(2, 12, 5), tip: { de: 'Den Druck erst ganz trocknen lassen. Dann mit Passermarken schneiden.', en: 'Let the print dry completely, then cut with registration marks.' } },
  { id: 'sublimation', group: 'htv', name: { de: 'Sublimationspapier/-folie, bedruckt', en: 'Sublimation paper or film, printed' }, mirrored: true, needsMat: true, settings: s(2, 8, 5), tip: { de: 'PlotStudio spiegelt Druck und Schnitt gemeinsam. Schalte das Spiegeln im Druckertreiber aus. Mit der bedruckten Seite nach oben einlegen.', en: 'PlotStudio mirrors print and cut together. Turn mirroring off in the printer driver. Load with the printed side up.' } },
  { id: 'paper-copy', group: 'paper', name: { de: 'Druckerpapier 80 g', en: 'Copy paper 80 gsm' }, needsMat: true, settings: s(2, 5, 8) },
  { id: 'paper-medium', group: 'paper', name: { de: 'Tonpapier 130 g', en: 'Medium paper 130 gsm' }, needsMat: true, settings: s(3, 12, 5) },
  { id: 'cardstock', group: 'paper', name: { de: 'Fotokarton 220 g', en: 'Cardstock 220 gsm' }, needsMat: true, settings: s(4, 20, 4) },
  { id: 'cardstock-heavy', group: 'paper', name: { de: 'Karton 300 g', en: 'Heavy cardstock 300 gsm' }, needsMat: true, settings: s(6, 28, 3, 2) },
  { id: 'photo-paper', group: 'paper', name: { de: 'Fotopapier', en: 'Photo paper' }, needsMat: true, settings: s(4, 20, 5) },
  { id: 'magnet', group: 'special', name: { de: 'Magnetfolie dünn', en: 'Magnetic sheet, thin' }, needsMat: true, settings: s(8, 30, 3, 2) },
  { id: 'acetate', group: 'special', name: { de: 'Klarsichtfolie', en: 'Acetate' }, needsMat: true, settings: s(5, 25, 4, 2) },
  { id: 'fabric-stiff', group: 'special', name: { de: 'Stoff, gestärkt', en: 'Fabric, stabilised' }, needsMat: true, settings: s(5, 20, 3) },
  { id: 'pen', group: 'pen', name: { de: 'Nur zeichnen (Stift)', en: 'Draw only (pen)' }, settings: { tool: 1, bladeOffset: 0, overcut: 0, passes: 1, depth: null, force: 10, speed: 10 } },
];
/** Layers with action "pen" use this regardless of the material. */
export const PEN_SETTINGS: CutSettings = MATERIALS[MATERIALS.length - 1].settings;

/** The whole list. Values that somebody keeps for a built-in material replace it, under the same id. */
export const allMaterials = (custom: Material[] = []): Material[] => [...custom.filter((c) => !MATERIALS.some((m) => m.id === c.id)), ...MATERIALS.map((m) => custom.find((c) => c.id === m.id) ?? m)];
/** The values of a built-in material as they come with PlotStudio */
export const builtIn = (id: string) => MATERIALS.find((m) => m.id === id);
export const findMaterial = (id: string, custom: Material[] = []): Material =>
  custom.find((m) => m.id === id) ?? MATERIALS.find((m) => m.id === id) ?? MATERIALS[0];
