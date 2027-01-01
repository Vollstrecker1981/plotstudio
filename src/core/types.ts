import type { Stones } from './stones';
/** All lengths are millimetres, all angles degrees, y points down (like SVG and like the mat). */
export type Pt = [number, number];
export type Matrix = [number, number, number, number, number, number];

/** A path node with optional absolute bezier handles. */
export interface PathNode { x: number; y: number; hi?: Pt; ho?: Pt }
export interface Contour { closed: boolean; nodes: PathNode[] }
export interface Box { x: number; y: number; w: number; h: number }

/** What the machine does with everything on a layer. "print" is shown and printed but never cut. */
export type LayerAction = 'cut' | 'perforate' | 'pen' | 'print';

export interface CutSettings {
  /** 1..33, Cameo 4 tool 1 limit */
  force: number;
  /** 1..30 */
  speed: number;
  passes: number;
  /** AutoBlade depth 0..10; null leaves the blade alone (ratchet blade, pen) */
  depth: number | null;
  /** Tool holder: 1 = left, 2 = right */
  tool: 1 | 2;
  /** Distance blade tip to rotation axis in mm; 0 for pens */
  bladeOffset: number;
  /** Extra travel past the start point of closed shapes, mm */
  overcut: number;
}

export interface Layer {
  id: string;
  name: string;
  color: string;
  action: LayerAction;
  visible: boolean;
  locked: boolean;
  /** Printed on the other side of the sheet. The design shows it as seen through the paper. */
  side?: 'back';
  /** Film that glitters. It is only seen on the screen. */
  finish?: 'glitter' | 'plain';
  /** Overrides on top of the chosen material */
  settings?: Partial<CutSettings>;
}

/** Lines with which the pen colours in a closed shape. Only used where the object is drawn. */
export interface PenFill {
  kind: 'lines' | 'cross' | 'rings';
  /** Distance of the lines in mm */
  gap: number;
  /** Degrees, relative to the object */
  angle: number;
  /** Also draw the edge of the shape */
  outline: boolean;
}

/** What is special about one letter of a text. Its way is a share of the font size, so it keeps its place in larger or smaller text. */
export interface Letter { dx?: number; dy?: number; scale?: number; /** Degrees */ angle?: number }

export interface TextParams {
  text: string;
  font: string;
  /** Cap-to-descender em size in mm */
  size: number;
  letterSpacing: number;
  lineHeight: number;
  align: 'left' | 'center' | 'right';
  /** Merge overlapping letters so script fonts cut as one piece */
  weld: boolean;
  /** Bend: arc angle in degrees, 0 = straight, positive bends upwards */
  bend: number;
  /** Width in mm of the stencil bridges that hold the inside of letters like "a"; missing or 0 = none */
  bridge?: number;
  /** The line the letters stand on; `bend` has no effect then */
  path?: TextPath;
  /** Single letters that were moved, resized or turned, by their place in the text */
  letters?: Record<number, Letter>;
  /** The letters shown by this object. The others belong to objects with the same `link`, on layers of another colour. */
  only?: number[];
  link?: string;
}
export type TextPath =
  /** Height and length of one wave in mm */
  | { kind: 'wave'; height: number; length: number }
  /** Around a circle of this diameter, centred at its top, or upright along its lower half */
  | { kind: 'circle'; d: number; bottom?: boolean }
  /** Along any line, given as SVG path data in the coordinates of the text. `shift` moves the text along it, `gap` away from it. */
  | { kind: 'own'; d: string; flip?: boolean; shift?: number; gap?: number };

export type ShapeParams =
  | { kind: 'rect'; w: number; h: number; radius: number }
  | { kind: 'ellipse'; w: number; h: number }
  | { kind: 'polygon'; sides: number; r: number }
  | { kind: 'star'; points: number; r: number; inner: number }
  | { kind: 'heart'; w: number; h: number }
  | { kind: 'line'; length: number };

export interface BaseObject {
  id: string;
  name: string;
  layerId: string;
  groupId?: string;
  matrix: Matrix;
  /** Outline in local coordinates. Regenerated from params for text and shapes. */
  contours: Contour[];
  fill?: PenFill;
  /** Set with rhinestones: the outline stays editable, what gets cut are the holes of a template */
  stones?: Stones;
  /** A line to cut that follows a seam of an embroidery: the seam itself in local coordinates, and how much larger (mm) or, if negative, smaller the cut is. */
  seam?: { contours: Contour[]; by: number };
}
export type DesignObject =
  | (BaseObject & { type: 'path' })
  | (BaseObject & { type: 'shape'; shape: ShapeParams })
  | (BaseObject & { type: 'text'; text: TextParams })
  | (BaseObject & { type: 'image'; image: { href: string; w: number; h: number } });

export type MatKind = '12x12' | '12x24' | '8x12' | '8.5x12' | '15x15' | '24x24' | 'none';

/** The box is a rectangle that lies on the material for sure; `shape` is the full outline (even-odd) if it is known. */
export interface Scrap extends Box { shape?: Pt[][] }

export interface JobSetup {
  materialId: string;
  /** Mirrors at cut time only; the design on screen stays readable */
  mirror: boolean;
  mat: MatKind;
  /** Usable material placed on the mat, from its top left corner */
  media: { w: number; h: number };
  weedBox: boolean;
  weedMargin: number;
  /** Distance of helper lines through the weed box; 0 = none */
  weedLines: number;
  regmarks: boolean;
  /** Distance of the registration marks from the page edge */
  regInset: number;
  perforation: { cut: number; gap: number };
  /** Cut one colour after the other, each on its own piece of material */
  separate?: boolean;
  /** Crosses next to the design that show how the colours belong on top of each other */
  colorMarks?: boolean;
  /** A leftover piece of material, by its place on the mat as the machine sees it */
  scrap?: Scrap | null;
  overrides?: Partial<CutSettings>;
  /** Colours that lie on top of each other: the lower film gets a hole and only reaches this far (mm) under the upper one */
  knockout?: number;
  /** A sheet for trying holes for rhinestones, and the open project that wants to know */
  stoneTest?: { size: string; holes: number[]; tab: string };
  /** What the design is pressed onto, for the preview */
  shirt?: ShirtSetup;
}
export type ShirtPlace = 'chest' | 'left' | 'back' | 'neck' | 'sleeve';
export interface ShirtSetup { /** A cap instead of a shirt. Size, place and distance then wait until it is a shirt again. */ item?: 'cap'; size: string; place: ShirtPlace; color: string; /** Distance from the collar in mm, if it is not the usual one */ top?: number }

export interface Doc {
  version: 1;
  name: string;
  layers: Layer[];
  objects: DesignObject[];
  job: JobSetup;
}
