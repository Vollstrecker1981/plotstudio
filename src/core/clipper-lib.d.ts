declare module 'clipper-lib' {
  export interface IntPoint { X: number; Y: number }
  export type Path = IntPoint[];
  export type Paths = Path[];
  const lib: {
    Clipper: {
      new (init?: number): {
        AddPaths(p: Paths, type: number, closed: boolean): boolean;
        Execute(op: number, out: Paths | object, subj?: number, clip?: number): boolean;
      };
      SimplifyPolygons(p: Paths, fill?: number): Paths;
      OpenPathsFromPolyTree(t: object): Paths;
      CleanPolygons(p: Paths, d: number): Paths;
    };
    PolyTree: new () => object;
    ClipperOffset: new (miter?: number, arc?: number) => {
      AddPaths(p: Paths, join: number, end: number): void;
      Execute(out: Paths, delta: number): void;
    };
    ClipType: { ctIntersection: number; ctUnion: number; ctDifference: number; ctXor: number };
    PolyType: { ptSubject: number; ptClip: number };
    PolyFillType: { pftEvenOdd: number; pftNonZero: number };
    JoinType: { jtSquare: number; jtRound: number; jtMiter: number };
    EndType: { etClosedPolygon: number; etOpenRound: number };
  };
  export default lib;
}
