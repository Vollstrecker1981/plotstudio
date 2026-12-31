import { memo, useMemo } from 'react';
import type { DesignObject, Doc, Matrix } from '../core/types';
import { contoursToPath, mul, transformContours } from '../core/geometry';
import { glitters, showsFilm } from '../core/films';

/** Specks of a glitter film, light and dark ones. Always the same, so that nothing flickers while something moves. */
const specks = (() => {
  let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, out = ['', '', ''];
  for (let i = 0; i < 420; i++) { const r = 0.09 + rnd() * 0.16, x = 0.3 + rnd() * 11.4, y = 0.3 + rnd() * 11.4, a = rnd() * 3, p = [0, 1, 2, 3].map((k) => `${(x + Math.cos(a + (k * Math.PI) / 2) * r * (k % 2 ? 0.6 : 1)).toFixed(2)} ${(y + Math.sin(a + (k * Math.PI) / 2) * r * (k % 2 ? 0.6 : 1)).toFixed(2)}`); out[i % 7 === 0 ? 2 : i % 2] += `M${p.join('L')}Z`; }
  return out;
})();
/** `d` once more in the look of glitter. The id must be unique on the page. */
export function Glitter({ d, id }: { d: string; id: string }) {
  return <><pattern id={id} width={12} height={12} patternUnits="userSpaceOnUse"><path d={specks[0]} fill="#000" fillOpacity=".3" /><path d={specks[1]} fill="#fff" fillOpacity=".42" /><path d={specks[2]} fill="#fff" fillOpacity=".95" /></pattern><path d={d} fill={`url(#${id})`} fillRule="evenodd" /></>;
}

const paths = new WeakMap<DesignObject, string>();
/** The closed lines of an object. Only what the mouse holds is worked out anew. */
const pathOf = (o: DesignObject, move: Matrix | null) => {
  const make = (matrix: Matrix) => contoursToPath(transformContours(o.contours.filter((c) => c.closed), matrix));
  if (move) return make(mul(move, o.matrix));
  let d = paths.get(o);
  if (d === undefined) paths.set(o, (d = make(o.matrix)));
  return d;
};
/** What the cut film will look like. Everything of one layer is one piece of film, so a shape inside another one is a hole. */
export const FilmLayers = memo(function FilmLayers({ doc, pens, moved, move, hidden }: { doc: Doc; pens: Set<string>; /** Objects held by the mouse and where to */ moved: Set<string>; move: Matrix | null; /** Drawn by somebody else for the moment */ hidden: Set<string> }) {
  const films = useMemo(() => [...doc.layers].reverse().filter((l) => showsFilm(doc, l) && !pens.has(l.id)).map((l) => ({ l, d: doc.objects.filter((o) => o.layerId === l.id && o.type !== 'image' && !o.stones && !hidden.has(o.id)).map((o) => pathOf(o, move && moved.has(o.id) ? move : null)).join('') })), [doc, pens, moved, move, hidden]);
  return <g className="films" pointerEvents="none">{films.map(({ l, d }) => d && <g key={l.id}><path data-film={l.id} d={d} fill={l.color} fillRule="evenodd" />{glitters(doc, l) && <Glitter d={d} id={`film-${l.id}`} />}</g>)}</g>;
});
