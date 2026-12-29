import type { Contour, DesignObject, Doc, JobSetup, Matrix, Pt, TextParams } from './types';
import { boxOfPts, contoursToPath, flatten, IDENTITY, insideRings, mul, polyArea, polyToContour, rotateAbout, transformContours, translate } from './geometry';
import { booleanRings } from './boolean';
import { pick, tr, type Lang } from './i18n';
import { shapeContours } from './shapes';
import { emptyDoc, newId } from './commands';
import { fitName, type Slot } from './labels';
import { artSvg, BLEED, PLATE_PAD, type PatternId, type Plate } from './pattern';
import { REG } from './plan';

export type BoxKind = 'tuck' | 'lid' | 'explosion' | 'gable' | 'pillow' | 'polygon' | 'purse' | 'drawer' | 'round' | 'house' | 'pyramid' | 'basket' | 'card' | 'bow' | 'heart' | 'bag';
export type Window = 'none' | 'rect' | 'circle' | 'heart';
/** Inside sizes in mm */
export interface BoxSpec { kind: BoxKind; w: number; d: number; h: number; /** Paper thickness */ paper: number; window?: Window; /** Height of the lid */ lid?: number; /** Corners of a polygon box */ sides?: number; /** Boxes inside each other in an explosion box */ layers?: number }
type Text = { de: string; en: string };
interface Kind { id: BoxKind; name: Text; hint: Text; start: { w: number; d: number; h: number }; /** Sizes the person can set */ fields: ('w' | 'd' | 'h' | 'lid' | 'sides' | 'layers')[]; window?: boolean; /** How to put it together */ how: Text }
export const BOXES: Kind[] = [
  { id: 'tuck', name: { de: 'Faltschachtel', en: 'Tuck box' }, hint: { de: 'Oben und unten zum Einstecken', en: 'Tucks in at the top and bottom' }, start: { w: 55, d: 32, h: 85 }, fields: ['w', 'd', 'h'], window: true, how: { de: 'Klebe den langen Streifen innen an die letzte Seite. Boden und Deckel steckst du nur ein.', en: 'Glue the long strip inside the last side. Bottom and lid just tuck in.' } },
  { id: 'lid', name: { de: 'Schachtel mit Deckel', en: 'Box with lid' }, hint: { de: 'Boden und Deckel zum Aufsetzen', en: 'A base and a lid that slips over it' }, start: { w: 90, d: 70, h: 35 }, fields: ['w', 'd', 'h', 'lid'], window: true, how: { de: 'Stell die Seiten auf und klebe die vier Laschen je Teil innen an.', en: 'Raise the sides and glue the four tabs of each part inside.' } },
  { id: 'gable', name: { de: 'Tragebox', en: 'Gable box' }, hint: { de: 'Mit Dach und Griff zum Verschenken', en: 'With a roof and a handle, for gifts' }, start: { w: 80, d: 44, h: 55 }, fields: ['w', 'd', 'h'], window: true, how: { de: 'Klebe erst den Streifen, dann den Boden. Die Dreiecke am Dach knickst du nach innen.', en: 'Glue the strip first, then the bottom. The triangles of the roof fold inwards.' } },
  { id: 'purse', name: { de: 'Henkelbox', en: 'Handbag box' }, hint: { de: 'Rund wie eine Handtasche, hält ohne Kleber', en: 'Round like a handbag, holds without glue' }, start: { w: 52, d: 41, h: 56 }, fields: ['w', 'd', 'h'], window: true, how: { de: 'Biege die langen Klappen rund nach oben, eine über die andere, und steck beide Griffe durch die Schlitze.', en: 'Bend the long flaps up and over each other, then push both handles through the slots.' } },
  { id: 'pillow', name: { de: 'Kissenschachtel', en: 'Pillow box' }, hint: { de: 'Für Schmuck, Gutscheine und Kleines', en: 'For jewellery, vouchers and small things' }, start: { w: 70, d: 25, h: 110 }, fields: ['w', 'd', 'h'], window: true, how: { de: 'Klebe den Streifen flach an und drück dann die runden Enden nach innen.', en: 'Glue the strip down flat, then push the round ends in.' } },
  { id: 'explosion', name: { de: 'Explosionsbox', en: 'Exploding box' }, hint: { de: 'Klappt auf, sobald der Deckel ab ist', en: 'Falls open when the lid comes off' }, start: { w: 65, d: 65, h: 65 }, fields: ['w', 'h', 'lid', 'layers'], how: { de: 'Klebe nur den Deckel. Kleinere Lagen kommen mittig auf den Boden, der Deckel hält alles zusammen.', en: 'Glue only the lid. Smaller layers go in the middle of the base, the lid holds everything together.' } },
  { id: 'polygon', name: { de: 'Vieleckschachtel', en: 'Polygon box' }, hint: { de: 'Fünf bis acht Ecken, mit Deckel', en: 'Five to eight corners, with a lid' }, start: { w: 75, d: 75, h: 40 }, fields: ['w', 'h', 'lid', 'sides'], window: true, how: { de: 'Klebe den Streifen zum Ring und dann die Laschen am Boden innen an die Wände.', en: 'Glue the strip into a ring, then the tabs of the floor inside the walls.' } },
  { id: 'drawer', name: { de: 'Schubladenbox', en: 'Drawer box' }, hint: { de: 'Schublade in einer Hülle', en: 'A drawer in a sleeve' }, start: { w: 85, d: 60, h: 30 }, fields: ['w', 'd', 'h'], window: true, how: { de: 'Klebe die Hülle zum Ring und die vier Laschen der Schublade innen an.', en: 'Glue the sleeve into a ring and the four tabs of the drawer inside.' } },
  { id: 'round', name: { de: 'Runde Dose', en: 'Round box' }, hint: { de: 'Mit Deckel zum Aufsetzen', en: 'With a lid that slips over it' }, start: { w: 75, d: 75, h: 50 }, fields: ['w', 'h', 'lid'], window: true, how: { de: 'Klebe jeden Streifen zum Ring, knick die Zacken nach innen und klebe die Scheibe darauf.', en: 'Glue each strip into a ring, fold the teeth in and glue the disc onto them.' } },
  { id: 'house', name: { de: 'Häuschen', en: 'Little house' }, hint: { de: 'Mit Giebeldach, öffnet unten', en: 'With a pitched roof, opens at the bottom' }, start: { w: 55, d: 45, h: 50 }, fields: ['w', 'd', 'h'], window: true, how: { de: 'Klebe erst den Streifen, dann das Dach auf die Laschen. Den Boden steckst du nur ein.', en: 'Glue the strip first, then the roof onto its tabs. The bottom just tucks in.' } },
  { id: 'pyramid', name: { de: 'Pyramide', en: 'Pyramid' }, hint: { de: 'Hält mit einem Band, ohne Kleber', en: 'Held by a ribbon, without glue' }, start: { w: 60, d: 60, h: 80 }, fields: ['w', 'h'], window: true, how: { de: 'Stell die Seiten auf, die Laschen nach innen, und bind sie mit einem Band durch die Löcher zusammen.', en: 'Raise the sides with the tabs inside and tie them together with a ribbon through the holes.' } },
  { id: 'basket', name: { de: 'Körbchen', en: 'Basket' }, hint: { de: 'Offen, mit Henkel', en: 'Open, with a handle' }, start: { w: 80, d: 60, h: 40 }, fields: ['w', 'd', 'h'], how: { de: 'Klebe die Laschen innen an und dann die Enden des Henkels innen an die schmalen Seiten.', en: 'Glue the tabs inside, then the ends of the handle inside the narrow sides.' } },
  { id: 'card', name: { de: 'Gutscheinbox', en: 'Card wallet' }, hint: { de: 'Flach, für Karten und Gutscheine, ohne Kleber', en: 'Flat, for cards and vouchers, without glue' }, start: { w: 90, d: 6, h: 58 }, fields: ['w', 'h', 'd'], how: { de: 'Falte erst die linke und rechte Klappe ein, dann die untere. Die Lasche der oberen Klappe steckst du in den Schlitz.', en: 'Fold in the left and right flap, then the bottom one. Push the tongue of the top flap into the slit.' } },
  { id: 'bow', name: { de: 'Schleifenbox', en: 'Bow box' }, hint: { de: 'Oben mit einer Schleife aus Papier', en: 'With a paper bow on top' }, start: { w: 60, d: 45, h: 50 }, fields: ['w', 'd', 'h'], window: true, how: { de: 'Klebe den Streifen. Klapp unten die drei Laschen ein und kleb den Boden von außen darauf. Klapp oben erst die Seiten ein, dann die beiden Schleifenhälften hoch, und kleb das Band als Ring um ihre Mitte.', en: 'Glue the strip. At the bottom fold in the three tabs and glue the floor onto them from outside. At the top fold in the sides first, then stand both halves of the bow up and glue the band around their middle.' } },
  { id: 'heart', name: { de: 'Herzbox', en: 'Heart box' }, hint: { de: 'Herz zum Befüllen, oben offen', en: 'A heart to fill, open at the top' }, start: { w: 110, d: 25, h: 110 }, fields: ['w', 'd'], window: true, how: { de: 'Klapp beide Herzen übereinander und klebe die Laschen des schmalen Streifens innen an Wand und Herz.', en: 'Fold both hearts over each other and glue the tabs of the narrow strip inside the wall and the heart.' } },
  { id: 'bag', name: { de: 'Geschenktüte', en: 'Gift bag' }, hint: { de: 'Klappe mit Wellenrand', en: 'With a scalloped flap' }, start: { w: 75, d: 38, h: 100 }, fields: ['w', 'd', 'h'], window: true, how: { de: 'Klebe den Streifen, dann den Boden. Drück oben die Seiten nach innen, klapp die Wellen nach vorn und kleb einen Sticker darauf.', en: 'Glue the strip, then the bottom. Push the sides in at the top, fold the scallops to the front and close them with a sticker.' } },
];
export const findBox = (id: string) => BOXES.find((b) => b.id === id);

/** Panel that can carry a name: its middle, its size and which way it is turned on the flat sheet */
export interface Panel { x: number; y: number; w: number; h: number; angle: number }
/** One piece of paper: closed cut lines and open fold lines. `base` is the piece before it was turned to fit the sheet, `m` that turn. */
export interface Piece { name: Text; cut: Pt[][]; folds: Pt[][]; w: number; h: number; panel?: Panel; base?: Piece; m?: Matrix }

/** Collects panels. Their union is the outline, so slits and corners take care of themselves. */
class Net {
  private polys: Pt[][] = [];
  private holes: Pt[][] = [];
  private folds: Pt[][] = [];
  private panel?: Panel;
  add(p: Pt[]) { this.polys.push(p); return this; }
  rect(x: number, y: number, w: number, h: number) { return this.add([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); }
  hole(p: Pt[]) { this.holes.push(p); return this; }
  /** Where a name goes, seen from outside on the finished box */
  sign(x: number, y: number, w: number, h: number, angle = 0) { this.panel = { x, y, w, h, angle }; return this; }
  fold(...p: Pt[]) { this.folds.push(p); return this; }
  /** A tab outside of the edge a→b of a clockwise panel. `lean`: how far it gets narrower on each side. */
  tab(a: Pt, b: Pt, depth: number, lean = depth) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], s = Math.min(lean, l * 0.4), at = (along: number, out: number): Pt => [a[0] + u[0] * along + u[1] * out, a[1] + u[1] * along - u[0] * out];
    return this.add([a, at(s, depth), at(l - s, depth), b]).fold(a, b);
  }
  piece(name: Text): Piece {
    // One after the other: together, overlapping panels would cancel out.
    const [first, ...rest] = this.polys.map((r) => [polyToContour(r, true)]), area = (rings: Pt[][]) => rings.map((r) => polyToContour(r, true));
    let rings = booleanRings('union', first, rest);
    if (this.holes.length) rings = booleanRings('subtract', area(rings), this.holes.map((h) => area([h])));
    rings = rings.filter((r) => Math.abs(polyArea(r)) > 0.5);
    const b = boxOfPts(rings)!, move = (p: Pt): Pt => [p[0] - b.x, p[1] - b.y];
    return { name, cut: rings.map((r) => r.map(move)), folds: this.folds.map((f) => f.map(move)), w: b.w, h: b.h, ...(this.panel && { panel: { ...this.panel, x: this.panel.x - b.x, y: this.panel.y - b.y } }) };
  }
}
/** Flat arc through a and b, bulging by `rise` to the left of the way from a to b (up when going right) */
function arc(a: Pt, b: Pt, rise: number, n = 48): Pt[] {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], s = Math.abs(rise), r = (l * l) / 4 / 2 / s + s / 2, half = Math.asin(Math.min(1, l / 2 / r));
  return Array.from({ length: n + 1 }, (_, i) => {
    const q = -half + (2 * half * i) / n, along = l / 2 + r * Math.sin(q), out = Math.sign(rise) * (r * Math.cos(q) - (r - s));
    return i === 0 ? a : i === n ? b : [a[0] + u[0] * along + u[1] * out, a[1] + u[1] * along - u[0] * out] as Pt;
  });
}
const circle = (x: number, y: number, r: number): Pt[] => Array.from({ length: 48 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 24), y + r * Math.sin((i * Math.PI) / 24)] as Pt);
/** Rectangle with round corners at the far side of a→b, for flaps that are pushed in */
function tongue(x: number, y: number, w: number, h: number, up: boolean, r = Math.min(h * 0.7, w / 4)): Pt[] {
  const s = up ? -1 : 1, q = Array.from({ length: 9 }, (_, i) => (i * Math.PI) / 16);
  return [[x, y], ...q.map((a): Pt => [x + r - r * Math.cos(a), y + s * (h - r + r * Math.sin(a))]), ...q.slice().reverse().map((a): Pt => [x + w - r + r * Math.cos(a), y + s * (h - r + r * Math.sin(a))]), [x + w, y]];
}
/** Outline of a window in the middle of a panel, null if there is no room */
export function windowAt(kind: Window | undefined, x: number, y: number, w: number, h: number): Pt[] | null {
  const s = Math.min(w, h) * 0.62;
  if (!kind || kind === 'none' || s < 8) return null;
  if (kind === 'rect') { const a = w * 0.3, b = h * 0.3, r = Math.min(a, b) * 0.3; return [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].flatMap(([u, v, k]) => Array.from({ length: 9 }, (_, i): Pt => { const q = ((k + i / 8) * Math.PI) / 2; return [x + u * (a - r) + r * Math.cos(q), y + v * (b - r) + r * Math.sin(q)]; })); }
  if (kind === 'circle') return circle(x, y, s / 2);
  return flatten(transformContours(shapeContours({ kind: 'heart', w: s, h: s * 0.92 }), translate(x, y))[0], 0.05).slice(0, -1);
}
/** Glue tabs: easy to hold, but never wider than the walls allow */
const glue = (...limits: number[]) => Math.max(4, Math.min(12, ...limits));

function tray(name: Text, w: number, d: number, h: number, win?: Window, notch = false, sign?: 'top' | 'wall'): Piece {
  const n = new Net(), g = glue(d / 2 - 1, h * 0.9);
  n.rect(0, 0, w, d).rect(0, -h, w, h).rect(0, d, w, h).rect(-h, 0, h, d).rect(w, 0, h, d);
  n.fold([0, 0], [w, 0]).fold([0, d], [w, d]).fold([0, 0], [0, d]).fold([w, 0], [w, d]);
  n.tab([0, 0], [0, -h], g, h / 4).tab([w, -h], [w, 0], g, h / 4).tab([w, d], [w, d + h], g, h / 4).tab([0, d + h], [0, d], g, h / 4);
  const q = windowAt(win, w / 2, d / 2, w, d);
  if (q) n.hole(q);
  if (notch) n.hole(circle(w / 2, d + h, Math.min(9, w / 6, h / 2)));
  // The walls of a lid hang down, those of a basket stand up.
  if (sign === 'wall') n.sign(w / 2, -h / 2, w, h); else if (sign) { if (q) n.sign(w / 2, d + h / 2, w, h); else n.sign(w / 2, d / 2, w, d); }
  return n.piece(name);
}
const BASE: Text = { de: 'Boden', en: 'Base' }, LID: Text = { de: 'Deckel', en: 'Lid' }, ONE: Text = { de: 'Schachtel', en: 'Box' };
/** A lid has to go over the paper of the base on both sides, with a little air. */
const over = (s: BoxSpec, air = 1) => 2 * s.paper + air;

function tuck({ w, d, h, paper, window }: BoxSpec): Piece {
  const n = new Net(), a = d - Math.min(0.5, paper), g = glue(d * 0.6), k = Math.min(18, d * 0.7), dust = Math.min(d * 0.75, w / 2 - 1), x = [0, w, w + d, 2 * w + d, 2 * w + d + a];
  n.rect(0, 0, x[4], h).tab([0, h], [0, 0], g, 4);
  for (const i of [1, 2, 3]) n.fold([x[i], 0], [x[i], h]);
  // Lid and bottom hang on the back, the narrow sides get flaps against dust.
  for (const up of [true, false]) {
    const y = up ? 0 : h, s = up ? -1 : 1, f = 0.4;
    n.rect(x[2] + f, up ? -d : h, w - 2 * f, d).fold([x[2], y], [x[3], y]).add(tongue(x[2] + 1, y + s * d, w - 2, k, up)).fold([x[2] + f, y + s * d], [x[3] - f, y + s * d]);
    for (const [p, q] of [[x[1], x[2]], [x[3], x[4]]]) if (up) n.tab([p, 0], [q, 0], dust, Math.min(4, d / 6)); else n.tab([q, h], [p, h], dust, Math.min(4, d / 6));
  }
  n.hole(circle(w / 2, 0, Math.min(9, w / 6)));
  const q = windowAt(window, w / 2, h / 2, w, h);
  if (q) n.hole(q);
  n.sign((q ? x[2] : 0) + w / 2, h / 2, w, h);
  return n.piece(ONE);
}

/** Roof like a milk carton. The gusset folds flat exactly if its tip lies in the middle of the top edge. */
const roof = (d: number) => Math.max(d * 0.7, d / 2 + 8);
function gable({ w, d, h, paper, window }: BoxSpec): Piece {
  const n = new Net(), a = d - Math.min(0.5, paper), g = glue(d * 0.6), r = roof(d), grip = 30, x = [0, w, w + d, 2 * w + d, 2 * w + d + a];
  n.rect(0, -r, x[4], r + h).tab([0, h], [0, 0], g, 4).tab([0, 0], [0, -r], g, 6);
  for (const i of [1, 2, 3]) n.fold([x[i], -r], [x[i], h]);
  for (const [p, q] of [[x[0], x[1]], [x[1], x[2]], [x[2], x[3]], [x[3], x[4]]]) n.fold([p, 0], [q, 0]);
  for (const [p, q] of [[x[1], x[2]], [x[3], x[4]]]) { n.fold([p, 0], [(p + q) / 2, -r]).fold([q, 0], [(p + q) / 2, -r]); n.tab([q, h], [p, h], Math.min(d * 0.75, w / 2 - 1), Math.min(4, d / 6)); }
  for (const [p, depth] of [[x[0], d], [x[2], d * 0.7]]) n.rect(p + 0.4, h, w - 0.8, depth).fold([p, h], [p + w, h]);
  const hand = Math.min(75, w * 0.55), slot = 18;
  for (const p of [x[0], x[2]]) {
    n.add(tongue(p, -r, w, grip, true)).fold([p, -r], [p + w, -r]);
    const y = -r - grip / 2, m = p + w / 2, e = slot / 2;
    // Small boxes are closed with a ribbon through a round hole.
    n.hole(hand < 36 ? circle(m, y, 4) : [...circle(m + hand / 2 - e, y, e).filter(([X]) => X >= m + hand / 2 - e - 1e-6).sort((s, t) => s[1] - t[1]), ...circle(m - hand / 2 + e, y, e).filter(([X]) => X <= m - hand / 2 + e + 1e-6).sort((s, t) => t[1] - s[1])]);
  }
  const q = windowAt(window, w / 2, h / 2, w, h);
  if (q) n.hole(q);
  n.sign((q ? x[2] : 0) + w / 2, h / 2, w, h);
  return n.piece(ONE);
}

function pillow({ w, d, h, window }: BoxSpec): Piece {
  const n = new Net(), b = d / 2;
  n.rect(0, 0, 2 * w, h).tab([0, h], [0, 0], glue(w / 4), 6).fold([w, 0], [w, h]);
  for (const x of [0, w]) {
    n.add(arc([x, 0], [x + w, 0], b)).fold(...arc([x, 0], [x + w, 0], -b));
    n.add(arc([x + w, h], [x, h], b)).fold(...arc([x + w, h], [x, h], -b));
  }
  // Room for a finger on the outer flaps
  for (const y of [-b, h + b]) n.hole(circle(w / 2, y, Math.min(8, b * 0.7)));
  const q = windowAt(window, w / 2, h / 2, w, h - 2 * d), m = (q ? 1.5 : 0.5) * w;
  if (q) n.hole(q);
  if (h - 2 * d > w) n.sign(m, h / 2, h - 2 * d, w, -90); else n.sign(m, h / 2, w, h - 2 * d);
  return n.piece(ONE);
}

const cubic = (a: Pt, b: Pt, c: Pt, d: Pt, n = 24): Pt[] => Array.from({ length: n }, (_, i) => { const t = (i + 1) / n, u = 1 - t, f = (k: 0 | 1) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]; return [f(0), f(1)]; });
/** Right edge of the handbag seen from the front: from the floor around the belly to the neck. x counts from the middle, y upwards. */
export function purseEdge(w: number, h: number): Pt[] {
  const a = w / 2, b = w * 0.695;
  return [[a, 0], ...cubic([a, 0], [w * 0.625, h * 0.115], [b, h * 0.272], [b, h * 0.458]), ...cubic([b, h * 0.458], [b, h * 0.8], [w * 0.583, h], [w / 3, h])];
}
/** Half the width of the handle where it stands on the panel */
export const purseGrip = (w: number) => Math.min(45, w / 3 - 0.6);
export const GRIP = 30;
/** Handle without its hole, from the panel upwards. The shoulders are wider than the slot and hold the box shut. */
export function purseHandle(half: number, height: number, low = 0): Pt[] {
  const top = Array.from({ length: 33 }, (_, i): Pt => [half * Math.cos((i * Math.PI) / 32), 10 + (height - 10) * Math.sin((i * Math.PI) / 32)]);
  return [[half, low], ...top, [-half, low]];
}
/** One piece without glue: front and back lean together, the flaps bend around them and lie over each other on top. */
function purse({ w, d, h, paper, window }: BoxSpec): Piece {
  const n = new Net().rect(0, 0, w, d), edge = purseEdge(w, h), m = w / 2, half = purseGrip(w), slot = half + 0.9, thick = Math.max(1.6, 2 * paper + 0.8);
  // The flap runs along the edge of the panel, so its slot sits where that way reaches the middle of the top.
  const way = edge.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - edge[i][0], p[1] - edge[i][1]), 0), mid = way + w / 3, end = mid + slot + 5, r = Math.min(8.4, d / 4);
  const round = Array.from({ length: 9 }, (_, i) => (i * Math.PI) / 16);
  for (const s of [-1, 1]) {
    const y = s < 0 ? 0 : d, at = ([px, py]: Pt): Pt => [m + px, y + s * py], up = (p: Pt[], by: number) => p.map(([px, py]): Pt => at([px, py + by]));
    n.add([...edge.map(at), ...edge.slice().reverse().map(([px, py]) => at([-px, py]))]);
    n.add(up([[half, -0.5], [half, 2.5], ...purseHandle(half + 1.35, GRIP, 5.8), [-half, 2.5], [-half, -0.5]], h)).hole(up(purseHandle(half - 6, GRIP - 7.5, 4), h));
    n.fold(at([-half, h]), at([half, h])).fold([0, y], [w, y]);
    const side = (px: number, py: number): Pt => [m + s * (m + px), py];
    n.add([side(-0.5, 0), ...round.map((q) => side(end - r + r * Math.sin(q), r - r * Math.cos(q))), ...round.map((q) => side(end - r + r * Math.cos(q), d - r + r * Math.sin(q))), side(-0.5, d)]);
    n.fold(side(0, 0), side(0, d)).hole([side(mid - slot, d / 2 - thick / 2), side(mid + slot, d / 2 - thick / 2), side(mid + slot, d / 2 + thick / 2), side(mid - slot, d / 2 + thick / 2)]);
  }
  const q = windowAt(window, m, d + h * 0.48, w, h * 0.9);
  if (q) n.hole(q);
  n.sign(m, -h * 0.48, w * 1.1, h * 0.9);
  return n.piece(ONE);
}

/** Two flaps against dust and a floor that is pushed in, below a strip with its walls between the given corners */
function tuckFloor(n: Net, x: number[], w: number, d: number, h: number) {
  const f = 0.4;
  n.rect(x[2] + f, h, w - 2 * f, d).fold([x[2], h], [x[3], h]).add(tongue(x[2] + 1, h + d, w - 2, Math.min(18, d * 0.7), false)).fold([x[2] + f, h + d], [x[3] - f, h + d]);
  for (const [p, q] of [[x[1], x[2]], [x[3], x[4]]]) n.tab([q, h], [p, h], Math.min(d * 0.75, w / 2 - 1), Math.min(4, d / 6));
}
/** A floor to glue: tabs on the front and on both sides, the whole floor on the back goes over them. */
function gluedFloor(n: Net, x: number[], w: number, d: number, h: number) {
  const f = 0.4;
  n.rect(x[2] + f, h, w - 2 * f, d - 0.5).fold([x[2], h], [x[3], h]).tab([x[1], h], [x[0], h], Math.min(18, d * 0.5), Math.min(6, d / 5));
  for (const [p, q] of [[x[1], x[2]], [x[3], x[4]]]) n.tab([q, h], [p, h], Math.min(d * 0.75, w / 2 - 1), Math.min(4, d / 6));
}
function house({ w, d, h, paper, window }: BoxSpec): Piece {
  const n = new Net(), a = d - Math.min(0.5, paper), top = w / 2, r = w / Math.SQRT2, g = Math.min(8, w / 6), x = [0, w, w + d, 2 * w + d, 2 * w + d + a];
  n.rect(0, 0, x[4], h).tab([0, h], [0, 0], glue(d * 0.6), 4);
  for (const i of [1, 2, 3]) n.fold([x[i], 0], [x[i], h]);
  for (const p of [x[0], x[2]]) n.add([[p, 0], [p + top, -top], [p + w, 0]]).tab([p, 0], [p + top, -top], g, g * 1.7).tab([p + top, -top], [p + w, 0], g, g * 1.7);
  for (const i of [1, 3]) n.rect(x[i], -r, x[i + 1] - x[i], r).fold([x[i], 0], [x[i + 1], 0]);
  // One half of the roof carries the strip along the ridge.
  n.tab([x[1], -r], [x[2], -r], g, g);
  tuckFloor(n, x, w, d, h);
  const q = windowAt(window, top, h * 0.45, w, h);
  if (q) n.hole(q);
  n.sign((q ? x[2] : 0) + top, h * 0.45, w, h);
  return n.piece(ONE);
}
/** Star of a square and four triangles. Two of them carry tabs that keep the edges closed. */
function pyramid({ w, h, window }: BoxSpec): Piece {
  const n = new Net().rect(0, 0, w, w), l = Math.hypot(h, w / 2), g = glue(w / 5), m = w / 2, hole = Math.max(9, (9 * l) / w), turn = (k: number, [x, y]: Pt): Pt => [[x, y], [w - y, x], [w - x, w - y], [y, w - x]][k] as Pt;
  for (const k of [0, 1, 2, 3]) {
    const a = turn(k, [0, 0]), b = turn(k, [w, 0]), t = turn(k, [m, -l]);
    n.add([a, t, b]).fold(a, b);
    // The tabs stay clear of the hole for the ribbon.
    const s = (hole + 5) / l, clear = (p: Pt): Pt => [t[0] + (p[0] - t[0]) * s, t[1] + (p[1] - t[1]) * s];
    if (k % 2 === 0) n.tab(a, clear(a), g).tab(clear(b), b, g);
    n.hole(circle(...turn(k, [m, -l + hole]), 2));
  }
  const q = windowAt(window, m, -l * 0.3, w * 0.75, l * 0.5);
  if (q) n.hole(q);
  if (q) n.sign(m, w + l * 0.26, w * 0.72, l * 0.4, 180); else n.sign(m, -l * 0.26, w * 0.72, l * 0.4);
  return n.piece(ONE);
}
/** Half the thickness of a card wallet's flaps: how far the top one reaches down */
export const CARD_FLAP = 0.5;
/** Flat box for a card: walls all around, four flaps over the front, the last one holds with a tongue. */
function card({ w, d, h, paper }: BoxSpec): Piece {
  const side = w * 0.55, top = h * CARD_FLAP, bottom = h * 0.7, k = Math.min(12, h * 0.2), tw = Math.min(40, w * 0.45), thick = Math.max(1, 2 * paper), f = 0.5;
  const n = new Net().rect(0, 0, w, h).rect(0, -d, w, d).rect(0, h, w, d).rect(-d, 0, d, h).rect(w, 0, d, h);
  n.fold([0, 0], [w, 0]).fold([0, h], [w, h]).fold([0, 0], [0, h]).fold([w, 0], [w, h]);
  n.rect(-d - side, f, side, h - 2 * f).rect(w + d, f, side, h - 2 * f).fold([-d, f], [-d, h - f]).fold([w + d, f], [w + d, h - f]);
  n.rect(f, -d - top, w - 2 * f, top).fold([f, -d], [w - f, -d]);
  n.add(tongue((w - tw) / 2, -d - top, tw, k, true)).fold([(w - tw) / 2, -d - top], [(w + tw) / 2, -d - top]);
  n.rect(f, h + d, w - 2 * f, bottom).fold([f, h + d], [w - f, h + d]);
  // Where the tongue lands when both flaps lie on the front
  const y = h + d + (h - top);
  n.hole([[(w - tw) / 2 - 0.6, y - thick / 2], [(w + tw) / 2 + 0.6, y - thick / 2], [(w + tw) / 2 + 0.6, y + thick / 2], [(w - tw) / 2 - 0.6, y + thick / 2]]);
  return n.sign(w / 2, h / 2, w, h).piece(ONE);
}
/** Sizes of the bow: width and height of one half, width of the knot it stands on */
export const bowSize = (w: number) => ({ wide: Math.min(w - 4, 90), tall: Math.max(20, Math.min(35, w * 0.4)), knot: w * 0.2 });
/** One half of the bow from the right foot of the knot to the left one. x counts from the middle, y upwards. */
export function bowEdge(w: number): Pt[] {
  const { wide, tall, knot } = bowSize(w), k = knot / 2, x = wide / 2;
  const right: Pt[] = [[k, 0], [k, tall * 0.3], ...cubic([k, tall * 0.3], [x * 0.6, tall * 0.05], [x, -tall * 0.05], [x, tall * 0.4]), ...cubic([x, tall * 0.4], [x, tall * 1.1], [x * 0.55, tall * 1.1], [k, tall * 0.7]), [k, tall * 0.8]];
  return [...right, ...right.slice().reverse().map(([px, py]): Pt => [-px, py])];
}
/** A box with a flap over the top from the front and from the back. Each ends in half a bow, a band holds both. */
function bow({ w, d, h, paper, window }: BoxSpec): Piece[] {
  const n = new Net(), a = d - Math.min(0.5, paper), x = [0, w, w + d, 2 * w + d, 2 * w + d + a], half = d / 2, { tall, knot } = bowSize(w);
  n.rect(0, 0, x[4], h).tab([0, h], [0, 0], glue(d * 0.6), 4);
  for (const i of [1, 2, 3]) n.fold([x[i], 0], [x[i], h]);
  for (const p of [x[0], x[2]]) {
    const m = p + w / 2;
    n.rect(p + 0.4, -half, w - 0.8, half).fold([p, 0], [p + w, 0]);
    n.add(bowEdge(w).map(([px, py]): Pt => [m + px, -half - py])).fold([m - knot / 2, -half], [m + knot / 2, -half]);
  }
  for (const [p, q] of [[x[1], x[2]], [x[3], x[4]]]) n.tab([p, 0], [q, 0], Math.min(d * 0.75, w / 2 - 1), Math.min(4, d / 6));
  gluedFloor(n, x, w, d, h);
  const q = windowAt(window, w / 2, h / 2, w, h);
  if (q) n.hole(q);
  n.sign((q ? x[2] : 0) + w / 2, h / 2, w, h);
  const long = 2 * knot + 4 * paper + 10, wide = tall * 0.3;
  return [n.piece(ONE), new Net().rect(0, 0, long, wide).piece({ de: 'Band', en: 'Band' })];
}
/** A heart is a square on its corner with half circles on the two upper sides. This is the side of that square. */
export const heartSide = (w: number) => w / (1 + Math.SQRT1_2);
/** Outline of the heart with the point at (s, s) and the cleft at (0, 0) */
export function heartOutline(s: number): Pt[] {
  const r = s / 2, lobe = (f: (q: number) => Pt) => Array.from({ length: 48 }, (_, i) => f((i * Math.PI) / 48));
  return [[s, s], ...lobe((q) => [r + r * Math.cos(q), -r * Math.sin(q)]), ...lobe((q) => [-r * Math.sin(q), r - r * Math.cos(q)]), [0, s]];
}
/** Two hearts with a wall along both straight sides, filled between the lobes */
function heart({ w, d, window }: BoxSpec): Piece {
  const s = heartSide(w), far = 2 * s + d, one = heartOutline(s), g = glue(d * 0.6);
  const n = new Net().add(one).add(one.map(([x, y]): Pt => [far - x, y])).rect(s, 0, d, s).rect(0, s, s, d);
  n.fold([s, 0], [s, s]).fold([s + d, 0], [s + d, s]).fold([0, s], [s, s]).tab([s, s], [s, s + d], g).tab([s, s + d], [0, s + d], g);
  // The window stands upright when the point of the heart is at the bottom.
  const m = s / 2, q = windowAt(window, 0, 0, s, s);
  if (q) n.hole(q.map(([x, y]): Pt => [far - m + (x - y) * Math.SQRT1_2, m + (x + y) * Math.SQRT1_2]));
  if (q) n.sign(m, m, s, s * 0.6, -45); else n.sign(far - m, m, s, s * 0.6, 45);
  return n.piece(ONE);
}
export const bagFlap = (h: number) => Math.min(35, h * 0.28);
/** Lower edge of the flap: a row of half circles from the left to the right, y grows with the flap */
export function scallops(w: number): Pt[] {
  const count = Math.max(3, Math.round(w / 14)), r = w / count / 2;
  return Array.from({ length: count }, (_, k) => Array.from({ length: 17 }, (_, i): Pt => [r * (2 * k + 1 - Math.cos((i * Math.PI) / 16)), r * Math.sin((i * Math.PI) / 16)])).flat();
}
/** Back with the flap, gusset, front, gusset. The sides carry the folds that let the bag close and lie flat. */
function bag({ w, d, h, paper, window }: BoxSpec): Piece {
  const n = new Net(), a = d - Math.min(0.5, paper), x = [0, w, w + d, 2 * w + d, 2 * w + d + a], f = bagFlap(h);
  n.rect(0, 0, x[4], h).tab([0, h], [0, 0], glue(d * 0.45), 4).add([[0, 0], ...scallops(w).map(([px, py]): Pt => [px, -f - py]), [w, 0]]).fold([0, 0], [w, 0]);
  for (const i of [1, 2, 3]) n.fold([x[i], 0], [x[i], h]);
  for (const i of [0, 2]) n.fold([x[i], h], [x[i + 1], h]);
  for (const [p, q] of [[x[1], x[2]], [x[3], x[4]]]) {
    const m = (p + q) / 2, tip = h - (q - p) / 2;
    n.fold([m, 0], [m, tip]).fold([p, h], [m, tip]).fold([q, h], [m, tip]);
    n.tab([q, h], [p, h], Math.min(d * 0.75, w / 2 - 1), Math.min(4, d / 6));
  }
  for (const [p, depth] of [[x[0], d], [x[2], d * 0.7]]) n.rect(p + 0.4, h, w - 0.8, depth);
  const q = windowAt(window, x[2] + w / 2, h * 0.62, w, h * 0.6);
  if (q) n.hole(q);
  if (q) n.sign(w / 2, h * 0.5, w, h * 0.8); else n.sign(x[2] + w / 2, h * 0.66, w, h * 0.6);
  return n.piece(ONE);
}
const HANDLE: Text = { de: 'Henkel', en: 'Handle' };
function strap(w: number, d: number, h: number): Piece {
  const long = (w * Math.PI) / 2 + 2 * Math.min(h * 0.8, 30), b = Math.min(18, d * 0.4), r = 3, q = Array.from({ length: 7 }, (_, i) => (i * Math.PI) / 12);
  return new Net().add([[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].flatMap(([u, v, k]) => q.map((a): Pt => [u * (long / 2 - r) + r * Math.cos(a + (k * Math.PI) / 2), v * (b / 2 - r) + r * Math.sin(a + (k * Math.PI) / 2)]))).piece(HANDLE);
}
function sleeve(w: number, d: number, h: number, win?: Window): Piece {
  const n = new Net().rect(0, 0, 2 * (w + h) - 0.3, d).tab([0, d], [0, 0], glue(h * 0.9), 4);
  for (const x of [w, w + h, 2 * w + h]) n.fold([x, 0], [x, d]);
  const q = windowAt(win, w / 2, d / 2, w, d);
  if (q) n.hole(q);
  n.sign(q ? w + h + w / 2 : w / 2, d / 2, w, d);
  return n.piece({ de: 'Hülle', en: 'Sleeve' });
}
/** Wall with teeth, and the disc that goes onto them */
function drum(name: Text, w: number, h: number, paper: number, win?: Window, sign = false): Piece[] {
  const n = new Net(), l = Math.PI * w, g = Math.min(7, w / 6), count = Math.round(l / 8), s = l / count;
  // The notches end just short of the fold, so the ring stays whole there.
  n.rect(0, 0, l, h + 0.5).tab([0, h], [0, 0], glue(w / 5), Math.min(3, h / 5)).fold([0, h], [l, h]);
  for (let i = 0; i < count; i++) n.add([[i * s, h + 0.45], [(i + 1) * s, h + 0.45], [(i + 0.72) * s, h + g], [(i + 0.28) * s, h + g]]);
  const r = w / 2 + paper, disc = new Net().add(Array.from({ length: 120 }, (_, i): Pt => [r * Math.cos((i * Math.PI) / 60), r * Math.sin((i * Math.PI) / 60)])), q = windowAt(win, 0, 0, w - 2 * g, w - 2 * g);
  if (q) disc.hole(q);
  if (sign) { if (q) n.sign(l / 2, h / 2, w, h, 180); else disc.sign(0, 0, w * 0.9, w * 0.7); }
  return [n.piece(name), disc.piece({ de: `Scheibe ${name.de}`, en: `Disc ${name.en}` })];
}

/** Four walls that fall outwards, held only by the lid */
function cross(name: Text, s: number, h: number): Piece {
  const n = new Net().rect(0, 0, s, s), r = 0.5;
  n.add(tongue(r, 0, s - 2 * r, h, true, 3)).add(tongue(r, s, s - 2 * r, h, false, 3));
  const turn = (p: Pt[]) => p.map(([x, y]): Pt => [y, x]);
  n.add(turn(tongue(r, 0, s - 2 * r, h, true, 3))).add(turn(tongue(r, s, s - 2 * r, h, false, 3)));
  return n.fold([0, 0], [s, 0]).fold([0, s], [s, s]).fold([0, 0], [0, s]).fold([s, 0], [s, s]).piece(name);
}

export const sideOf = (w: number, sides: number) => w * Math.tan(Math.PI / sides);
/** A strip of walls with the floor hanging on one of them. `w` is measured from side to side. */
function prism(name: Text, sides: number, w: number, h: number, win?: Window, sign = false): Piece {
  const n = new Net(), a = sideOf(w, sides), g = glue(a / 4, h * 0.8), k = Math.floor((sides - 1) / 2), step = (2 * Math.PI) / sides;
  n.rect(0, 0, a * sides, h).tab([0, h], [0, 0], g, Math.min(4, h / 5));
  for (let i = 1; i < sides; i++) n.fold([i * a, 0], [i * a, h]);
  const floor: Pt[] = [[k * a, h], [(k + 1) * a, h]];
  for (let i = 1; i < sides - 1; i++) { const p = floor[i], q = step * i; floor.push([p[0] + a * Math.cos(q), p[1] + a * Math.sin(q)]); }
  n.add(floor).fold(floor[0], floor[1]);
  // Tabs on the floor; with eight corners there is little room between floor and wall.
  const lean = g / Math.tan(Math.min(Math.PI / 4, step - 0.17));
  for (let i = 1; i < sides; i++) n.tab(floor[i], floor[(i + 1) % sides], g, lean);
  const q = windowAt(win, (k + 0.5) * a, h + w / 2, w, w);
  if (q) n.hole(q);
  if (sign) { if (q) n.sign((k + 0.5) * a, h / 2, a, h, 180); else n.sign((k + 0.5) * a, h + w / 2, w * 0.95, w * 0.7); }
  return n.piece(name);
}

/** Why a size cannot work, in words that help */
export function checkBox(s: BoxSpec): Text | null {
  const kind = findBox(s.kind), bad = (de: string, en: string) => ({ de, en });
  if (!kind) return bad('Diese Schachtel gibt es nicht.', 'There is no such box.');
  const square = !kind.fields.includes('d'), sizes = square ? [s.w, s.h] : s.kind === 'card' ? [s.w, s.h] : s.kind === 'heart' ? [s.w, s.d] : [s.w, s.d, s.h];
  if (!sizes.every((v) => v >= 15 && v <= 500)) return bad('Jedes Maß muss zwischen 15 und 500 mm liegen.', 'Every size has to be between 15 and 500 mm.');
  if (!(s.paper >= 0.05 && s.paper <= 2)) return bad('Die Papierstärke muss zwischen 0,05 und 2 mm liegen.', 'The paper thickness has to be between 0.05 and 2 mm.');
  if (kind.fields.includes('lid') && !(lidOf(s) >= 8 && lidOf(s) <= s.h)) return bad('Der Deckel muss mindestens 8 mm hoch sein und darf nicht höher sein als die Schachtel.', 'The lid has to be at least 8 mm high and not higher than the box.');
  if (s.kind === 'gable' && s.w < s.d) return bad('Bei der Tragebox darf die Tiefe nicht größer sein als die Breite, sonst stößt das Dach innen an.', 'A gable box must not be deeper than it is wide, or the roof collides inside.');
  if (s.kind === 'purse' && s.w < 45) return bad('Die Henkelbox muss mindestens 45 mm breit sein, sonst passt kein Finger durch den Griff.', 'A handbag box has to be at least 45 mm wide, or no finger fits through the handle.');
  if (s.kind === 'purse' && s.d > s.h) return bad('Bei der Henkelbox darf die Tiefe nicht größer sein als die Höhe, sonst treffen sich die Griffe oben nicht.', 'A handbag box must not be deeper than it is high, or the handles do not meet at the top.');
  if (s.kind === 'card' && !(s.d >= 3 && s.d <= 30)) return bad('Bei der Gutscheinbox muss die Dicke zwischen 3 und 30 mm liegen.', 'The thickness of a card wallet has to be between 3 and 30 mm.');
  if (s.kind === 'card' && (s.w < 40 || s.h < 30)) return bad('Die Gutscheinbox muss mindestens 40 mm breit und 30 mm hoch sein.', 'A card wallet has to be at least 40 mm wide and 30 mm high.');
  if (s.kind === 'heart' && s.w < 50) return bad('Die Herzbox muss mindestens 50 mm breit sein.', 'A heart box has to be at least 50 mm wide.');
  if (s.kind === 'bag' && (s.w < 40 || s.d > s.w)) return bad('Die Tüte muss mindestens 40 mm breit sein und darf nicht tiefer als breit sein, sonst stoßen die Seiten innen zusammen.', 'The bag has to be at least 40 mm wide and not deeper than wide, or the sides collide inside.');
  if (s.kind === 'bag' && s.h < s.d + 25) return bad('Die Tüte muss mindestens 25 mm höher als tief sein, sonst lässt sie sich oben nicht schließen.', 'The bag has to be at least 25 mm higher than deep, or it does not close at the top.');
  if (s.kind === 'bow' && (s.w < 45 || s.d < 20)) return bad('Für die Schleife braucht die Box mindestens 45 mm Breite und 20 mm Tiefe.', 'For the bow the box has to be at least 45 mm wide and 20 mm deep.');
  if (s.kind === 'house' && s.w < 30) return bad('Das Häuschen muss mindestens 30 mm breit sein.', 'The little house has to be at least 30 mm wide.');
  if (s.kind === 'pyramid' && (s.w < 30 || s.h < s.w * 0.6)) return bad('Die Pyramide braucht mindestens 30 mm Breite und muss höher sein, damit sie sich oben schließen lässt.', 'The pyramid has to be at least 30 mm wide and higher, so that it closes at the top.');
  if (s.kind === 'round' && s.w < 30) return bad('Unter 30 mm Durchmesser lässt sich das Papier nicht sauber rund biegen.', 'Below 30 mm across the paper does not bend into a clean circle.');
  if (s.kind === 'pillow' && s.d > s.w / 2) return bad('Eine Kissenschachtel darf höchstens halb so dick wie breit sein, sonst reißt das Papier beim Falten.', 'A pillow box can be at most half as thick as it is wide, or the paper tears when folded.');
  if (s.kind === 'pillow' && s.h < s.d * 1.5) return bad('Die Kissenschachtel ist zu kurz für ihre Dicke.', 'The pillow box is too short for its thickness.');
  if (s.kind === 'polygon' && ![5, 6, 7, 8].includes(s.sides ?? 6)) return bad('Möglich sind fünf bis acht Ecken.', 'Five to eight corners are possible.');
  if (s.kind === 'polygon' && sideOf(s.w, s.sides ?? 6) < 16) return bad('Die Seiten werden zu schmal zum Kleben. Nimm weniger Ecken oder mehr Breite.', 'The sides get too narrow to glue. Use fewer corners or more width.');
  if (s.kind === 'explosion' && !([1, 2, 3].includes(s.layers ?? 1) && s.w - STEP * ((s.layers ?? 1) - 1) >= 25)) return bad('Für so viele Lagen ist die Box zu klein.', 'The box is too small for that many layers.');
  return null;
}
export const lidOf = (s: BoxSpec) => s.lid ?? Math.max(12, Math.round(s.h * (s.kind === 'explosion' ? 0.3 : 0.5)));
/** Each layer of an explosion box is this much smaller than the one around it. */
const STEP = 12;
export function boxPieces(s: BoxSpec): Piece[] {
  const wrong = checkBox(s);
  if (wrong) throw new Error(`${wrong.de} / ${wrong.en}`);
  const lid = lidOf(s), more = over(s);
  if (s.kind === 'tuck') return [tuck(s)];
  if (s.kind === 'gable') return [gable(s)];
  if (s.kind === 'pillow') return [pillow(s)];
  if (s.kind === 'purse') return [purse(s)];
  if (s.kind === 'house') return [house(s)];
  if (s.kind === 'card') return [card(s)];
  if (s.kind === 'bow') return bow(s);
  if (s.kind === 'heart') return [heart(s)];
  if (s.kind === 'bag') return [bag(s)];
  if (s.kind === 'pyramid') return [pyramid(s)];
  if (s.kind === 'basket') return [tray({ de: 'Korb', en: 'Basket' }, s.w, s.d, s.h, undefined, false, 'wall'), strap(s.w, s.d, s.h)];
  if (s.kind === 'round') return [...drum(BASE, s.w, s.h, s.paper), ...drum(LID, s.w + more + 2 * s.paper, lid, s.paper, s.window, true)];
  if (s.kind === 'drawer') return [sleeve(s.w + more, s.d, s.h + more, s.window), tray({ de: 'Schublade', en: 'Drawer' }, s.w, s.d, s.h, undefined, true)];
  if (s.kind === 'lid') return [tray(BASE, s.w, s.d, s.h), tray(LID, s.w + more, s.d + more, lid, s.window, false, 'top')];
  if (s.kind === 'polygon') { const n = s.sides ?? 6; return [prism(BASE, n, s.w, s.h), prism(LID, n, s.w + more, lid, s.window, true)]; }
  // Loose walls lean outwards a little, so this lid needs more air.
  const wide = s.w + over(s, 2), layers = s.layers ?? 1;
  return [...Array.from({ length: layers }, (_, i) => cross(i ? { de: `Lage ${i + 1}`, en: `Layer ${i + 1}` } : BASE, s.w - STEP * i, s.h - (STEP / 2) * i)), tray(LID, wide, wide, lid, undefined, false, 'top')];
}

/** Papers that hold a fold, with their thickness in mm */
export const PAPERS = [['paper-medium', 0.2], ['cardstock', 0.3], ['cardstock-heavy', 0.4]] as const;

const EDGE = 4, SPACE = 4;
/** Printed sheets: the marks stand at `inset`, and the print around a piece keeps clear of them. */
const PRINT_EDGE = 2, KEEP = REG.arm + PRINT_EDGE + 1;
const move = (p: Piece, m: Matrix): Pick<Piece, 'base' | 'm'> => ({ base: p.base ?? p, m: mul(m, p.m ?? IDENTITY) });
const turned = (p: Piece): Piece => { const t = (q: Pt[]) => q.map(([x, y]): Pt => [p.h - y, x]); return { ...p, ...move(p, [0, 1, -1, 0, p.h, 0]), cut: p.cut.map(t), folds: p.folds.map(t), w: p.h, h: p.w }; };
/** Turned by any angle. Long pieces often fit a sheet only slanted. */
function slanted(p: Piece, deg: number): Piece {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), t = (q: Pt[]) => q.map(([x, y]): Pt => [x * c - y * s, x * s + y * c]), cut = p.cut.map(t), b = boxOfPts(cut)!, to = (q: Pt[]) => q.map(([x, y]): Pt => [x - b.x, y - b.y]);
  return { ...p, ...move(p, [c, s, -s, c, -b.x, -b.y]), cut: cut.map(to), folds: p.folds.map(t).map(to), w: b.w, h: b.h };
}
export interface Placed { piece: Piece; x: number; y: number }
type Room = { x: number; y: number; w: number; h: number };
/** Largest empty rectangles once `r` is taken; they may overlap. */
function take(free: Room[], r: Room): Room[] {
  const x1 = r.x + r.w, y1 = r.y + r.h, cut = free.flatMap((f) => (r.x >= f.x + f.w || x1 <= f.x || r.y >= f.y + f.h || y1 <= f.y ? [f] : [
    { ...f, w: r.x - f.x }, { ...f, x: x1, w: f.x + f.w - x1 }, { ...f, h: r.y - f.y }, { ...f, y: y1, h: f.y + f.h - y1 }].filter((e) => e.w > 5 && e.h > 5)));
  return cut.filter((f, k) => !cut.some((e, j) => j !== k && e.x <= f.x && e.y <= f.y && e.x + e.w >= f.x + f.w && e.y + e.h >= f.y + f.h && (j < k || e.w > f.w || e.h > f.h)));
}
/** A spot where the outline itself stays out of the corners, for pieces whose rectangle does not */
function dodge(p: Piece, W: number, H: number, corners: Room[]): Pt | null {
  const pts = p.cut.flatMap((r) => r.flatMap(([x, y], i): Pt[] => { const [u, v] = r[(i + 1) % r.length], n = Math.max(1, Math.ceil(Math.hypot(u - x, v - y))); return Array.from({ length: n }, (_, k) => [x + ((u - x) * k) / n, y + ((v - y) * k) / n]); }));
  const free = (x: number, y: number) => corners.every((c) => !pts.some(([u, v]) => u + x > c.x && u + x < c.x + c.w && v + y > c.y && v + y < c.y + c.h) && !insideRings(c.x + c.w / 2 - x, c.y + c.h / 2 - y, p.cut));
  for (let y = 0; y <= H - p.h + 1e-6; y += 2) for (let x = 0; x <= W - p.w + 1e-6; x += 2) if (free(x, y)) return [x, y];
  return null;
}
const cornersOf = (W: number, H: number): Room[] => { const k = KEEP - PRINT_EDGE + BLEED; return [{ x: 0, y: 0, w: k, h: k }, { x: W - k, y: 0, w: k, h: k }, { x: 0, y: H - k, w: k, h: k }]; };
/** One piece on a sheet, upright or turned by a quarter. Printed ones keep clear of the marks, others lie in the middle. */
export function placeOne(p: Piece, sheet: { w: number; h: number }, inset?: number): Placed | null {
  const edge = inset === undefined ? EDGE : inset + PRINT_EDGE, W = sheet.w - 2 * edge, H = sheet.h - 2 * edge;
  for (const q of [p, turned(p)]) {
    if (q.w > W + 1e-6 || q.h > H + 1e-6) continue;
    if (inset === undefined) return { piece: q, x: (sheet.w - q.w) / 2, y: (sheet.h - q.h) / 2 };
    const at = dodge(q, W, H, cornersOf(W, H));
    if (at) return { piece: q, x: edge + at[0], y: edge + at[1] };
  }
  return null;
}
/** Puts the pieces on as few sheets as possible, long pieces first. Returns the first piece that is too large instead. `inset`: where the registration marks of a printed sheet stand. */
export function layoutPieces(pieces: Piece[], sheet: { w: number; h: number }, inset?: number): Placed[][] | Piece {
  const edge = inset === undefined ? EDGE : inset + PRINT_EDGE, W = sheet.w - 2 * edge, H = sheet.h - 2 * edge, fits = (p: Piece) => p.w <= W + 1e-6 && p.h <= H + 1e-6;
  const corners: Room[] = inset === undefined ? [] : cornersOf(W, H), blank = corners.reduce(take, [{ x: 0, y: 0, w: W, h: H }]);
  const out: { free: Room[]; list: Placed[] }[] = [];
  for (const p of [...pieces].sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h))) {
    const upright = [p, turned(p)].filter(fits), room = (q: Piece) => Math.min(W - q.w, H - q.h);
    const slant = () => Array.from({ length: 59 }, (_, i) => slanted(p, (i + 1) * 3)).filter(fits).sort((a, b) => room(b) - room(a));
    const ways = upright.length ? upright : slant().slice(0, 1);
    if (!ways.length) return p;
    for (let i = 0; ; i++) {
      const fresh = !out[i], now = (out[i] ??= { free: blank, list: [] });
      const best = ways.flatMap((q) => now.free.filter((f) => q.w <= f.w + 1e-6 && q.h <= f.h + 1e-6).map((f) => ({ q, x: f.x, y: f.y, left: Math.min(f.w - q.w, f.h - q.h) }))).sort((a, b) => a.left - b.left)[0]
        ?? (fresh ? [...upright, ...upright.map((q) => turned(turned(q))), ...slant()].map((q) => ({ q, at: dodge(q, W, H, corners) })).flatMap(({ q, at }) => (at ? [{ q, x: at[0], y: at[1] }] : []))[0] : undefined);
      if (!best) { if (fresh) return p; continue; }
      const { q, x, y } = best;
      now.list.push({ piece: q, x: edge + x, y: edge + y });
      now.free = take(now.free, { x: x - SPACE, y: y - SPACE, w: q.w + 2 * SPACE, h: q.h + 2 * SPACE });
      break;
    }
  }
  return out.map((o) => o.list);
}
/** The largest version of the same box that fits the sheet, null if none does */
export function shrinkToFit(s: BoxSpec, sheet: { w: number; h: number }, inset?: number): BoxSpec | null {
  const kind = findBox(s.kind)!;
  for (let k = 0.98; k > 0.2; k -= 0.02) {
    const r = (v: number) => Math.floor(v * k), t: BoxSpec = { ...s, w: r(s.w), h: r(s.h), d: s.kind === 'card' ? s.d : kind.fields.includes('d') ? r(s.d) : r(s.w), ...(s.lid && { lid: r(s.lid) }) };
    if (checkBox(t)) return null;
    if (Array.isArray(layoutPieces(boxPieces(t), sheet, inset))) return t;
  }
  return null;
}

/** What is printed on the box. Without a pattern the paper stays white. */
export interface BoxPrint { pattern?: PatternId; color: string; name?: string }
export const NAME_FONT = 'Pacifico';
/** Room for the name on a panel, around the middle of that panel */
export const nameSlot = (p: Panel): Slot => ({ font: NAME_FONT, x: 0, y: 0, w: p.w * 0.7 - 2 * PLATE_PAD, h: Math.min(p.h * 0.6, p.w * 0.45) - 2 * PLATE_PAD, white: false });
/** Drawing for the outside of a piece that has not been turned, `BLEED` larger on every side */
export function pieceArt(p: Piece, print: BoxPrint, uid: string, name?: { w: number; h: number }): string {
  if (!print.pattern) return '';
  const plate: Plate | undefined = p.panel && name && { ...p.panel, w: name.w, h: name.h };
  return artSvg(p.cut, p.w, p.h, print.pattern, print.color, uid, plate, Math.abs(p.panel?.angle ?? 0) === 45 ? p.panel!.angle : 0);
}
/** Turns a drawing with its viewBox into a PNG data URL */
export type PaintSvg = (inner: string, box: Room) => string;

export const FOLD_COLOR = '#0077c8';
const open = (p: Pt[]): Contour => polyToContour(p, false);
/** Finished projects, one per sheet. `job` carries material, mat and sheet. */
export function buildBox(spec: BoxSpec, setup: JobSetup, title: string, lang: Lang = 'de', print?: BoxPrint & { layout: (t: TextParams) => Contour[]; paint: PaintSvg }): Doc[] {
  const job = print ? { ...setup, regmarks: true, scrap: null } : setup, inset = print && job.regInset, pieces = boxPieces(spec), placed = layoutPieces(pieces, job.media, inset), e = 2 * (inset === undefined ? EDGE : inset + PRINT_EDGE);
  if (!Array.isArray(placed) && print) throw new Error(`Bedruckt passt das Teil „${placed.name.de}“ nicht auf dieses Blatt, weil die Passermarken Platz brauchen. Nimm ein größeres Blatt oder kleinere Maße. / printed, the piece “${placed.name.en}” does not fit this sheet, because the registration marks need room; use a larger sheet or smaller sizes`);
  if (!Array.isArray(placed)) throw new Error(`Das Teil „${placed.name.de}“ braucht ${Math.ceil(placed.w + e)} × ${Math.ceil(placed.h + e)} mm. Nimm ein größeres Blatt oder kleinere Maße. / the piece “${placed.name.en}” needs ${Math.ceil(placed.w + e)} × ${Math.ceil(placed.h + e)} mm, use a larger sheet or smaller sizes`);
  const base = emptyDoc(title), layer = (id: string, name: string, color: string, action: 'cut' | 'perforate' | 'print') => ({ id, name, color, action, visible: true, locked: false });
  const word = print?.name?.trim().slice(0, 60), panel = word ? pieces.find((p) => p.panel)?.panel : undefined, name = panel && fitName(word!, nameSlot(panel), print!.layout);
  if (panel && !name) throw new Error(`„${word}“ lässt sich mit dieser Schrift nicht schreiben / “${word}” cannot be written in this font`);
  const ink = name ? boxOfPts(name.contours.map((c) => flatten(c, 0.05)))! : undefined;
  /** Pattern and name of a piece, moved and turned like the piece */
  const printed = (piece: Piece, x: number, y: number, groupId: string): DesignObject[] => {
    if (!print) return [];
    const flat = piece.base ?? piece, m = mul(translate(x, y), piece.m ?? IDENTITY), own = flat.panel === panel ? panel : undefined, box = { x: -BLEED, y: -BLEED, w: flat.w + 2 * BLEED, h: flat.h + 2 * BLEED };
    const art = pieceArt(flat, print, 'c', own && ink), label = pick(lang, piece.name), out: DesignObject[] = [];
    if (art) out.push({ id: newId('o'), type: 'image', name: `${label} ${tr(lang, 'Muster', 'pattern')}`, layerId: 'art', groupId, matrix: mul(m, translate(-BLEED, -BLEED)), contours: [], image: { href: print.paint(art, box), w: box.w, h: box.h } });
    if (own && name) out.push({ id: newId('o'), type: 'text', name: word!, layerId: 'name', groupId, matrix: mul(m, mul(translate(own.x, own.y), mul(rotateAbout(own.angle, 0, 0), name.matrix))), text: name.text, contours: name.contours });
    return out;
  };
  return placed.map((sheet, i) => ({
    ...base, name: placed.length > 1 ? `${title} ${i + 1}/${placed.length}` : title, job,
    layers: [...(name ? [layer('name', 'Name', print!.color, 'print')] : []), layer('fold', 'Falzen', FOLD_COLOR, 'perforate'), layer('cut', 'Kontur', '#d6006d', 'cut'), ...(print?.pattern ? [layer('art', 'Muster', print.color, 'print')] : [])],
    objects: sheet.flatMap(({ piece, x, y }): DesignObject[] => {
      const groupId = newId('g'), matrix = translate(x, y), name = pick(lang, piece.name);
      const cut: DesignObject = { id: newId('o'), type: 'path', name, layerId: 'cut', groupId, matrix, contours: piece.cut.map((r) => polyToContour(r, true)) };
      const art = printed(piece, x, y, groupId);
      if (!piece.folds.length) return [...art, { ...cut, groupId: art.length ? groupId : undefined }];
      return [...art, cut, { id: newId('o'), type: 'path', name: `${name} ${tr(lang, 'Falze', 'folds')}`, layerId: 'fold', groupId, matrix, contours: piece.folds.map(open) }];
    }),
  }));
}
export const piecePaths = (p: Piece) => ({ cut: contoursToPath(p.cut.map((r) => polyToContour(r, true))), folds: contoursToPath(p.folds.map(open)) });
/** Short dashes with longer gaps: the card folds along them without falling apart. */
export const FOLD_DASH = { cut: 1.5, gap: 2.5 };
