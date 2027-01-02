import { describe, expect, it } from 'vitest';
import { bagFlap, heartOutline, heartSide, heartSides, BOXES, boxPieces, buildBox, checkBox, FOLD_DASH, layoutPieces, lidOf, PAPERS, shrinkToFit, sideOf, type BoxSpec, type Piece } from '../src/core/boxes';
import { boxView } from '../src/core/boxview';
import { emptyDoc, objectBox } from '../src/core/commands';
import { boxOfPts, flatten, insideRings, mul, translate, polyArea } from '../src/core/geometry';
import { buildPlan } from '../src/core/plan';
import { preflight } from '../src/core/preflight';
import { findMaterial } from '../src/core/materials';
import { objectContours } from '../src/core/shapes';
import type { Contour, Pt, TextParams } from '../src/core/types';

const job = { ...emptyDoc().job, materialId: 'cardstock', media: { w: 210, h: 297 }, mat: '12x12' as const, perforation: FOLD_DASH };
const start = (k: typeof BOXES[number]): BoxSpec => ({ kind: k.id, ...k.start, paper: 0.3 });
const len = (f: Pt[]) => f.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - f[i][0], p[1] - f[i][1]), 0);
/** A fold has to run inside the paper from end to end. */
const onPaper = (p: Piece) => p.folds.every((f) => { const m = Math.floor(f.length / 2), a = f[m - 1], b = f[m]; return [0.02, 0.5, 0.98].every((t) => insideRings(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, p.cut)); });
/** Largest outline first */
const outer = (p: Piece) => p.cut.map((r) => Math.abs(polyArea(r))).sort((a, b) => b - a);

describe('box templates', () => {
  const variants: [string, BoxSpec][] = BOXES.flatMap((k) => [
    [k.id, start(k)], [`${k.id} with heart`, { ...start(k), window: 'heart' as const }], [`${k.id} with square window`, { ...start(k), window: 'rect' as const }], [`${k.id} large`, { ...start(k), w: k.start.w * 2, d: k.start.d * 2, h: k.start.h * 2 }],
    [`${k.id} flat`, { ...start(k), h: k.id === 'pyramid' ? 40 : k.id === 'bag' ? 65 : ['pillow', 'purse', 'card'].includes(k.id) ? 45 : 16 }],
    ...(k.id === 'polygon' ? [5, 6, 7, 8].map((sides): [string, BoxSpec] => [`${sides} corners`, { ...start(k), sides }]) : []),
    ...(k.id === 'explosion' ? [2, 3].map((layers): [string, BoxSpec] => [`${layers} layers`, { ...start(k), layers }]) : []),
  ]);
  it.each(variants)('%s: each piece hangs together and folds on paper', (_, s) => {
    expect(checkBox(s)).toBeNull();
    for (const p of boxPieces(s)) {
      // One outline. Everything else is a window, a handle or nothing.
      const [big, ...rest] = outer(p), sum = p.cut.reduce((a, r) => a + polyArea(r), 0);
      expect(Math.abs(sum)).toBeCloseTo(big - rest.reduce((a, v) => a + v, 0), 3);
      if (!/Scheibe|Henkel|Band|Herz /.test(p.name.de)) expect(p.folds.length).toBeGreaterThan(0);
      expect(onPaper(p)).toBe(true);
      // A fold cut twice would fall apart.
      const ends = p.folds.map((f) => [f[0], f[f.length - 1]].map((q) => q.map((v) => v.toFixed(2)).join()).sort().join('|'));
      if (s.kind !== 'pillow') expect(new Set(ends).size).toBe(ends.length);
      const b = boxOfPts(p.cut)!;
      expect([b.x, b.y, b.w, b.h].map((v) => +v.toFixed(3))).toEqual([0, 0, +p.w.toFixed(3), +p.h.toFixed(3)]);
    }
  });
  it('starts every kind with a size that fits A4 even when printed', () => {
    for (const b of BOXES) for (const [, paper] of PAPERS) {
      const spec = { ...b.start, kind: b.id, paper, ...(b.fields.includes('d') ? {} : { d: b.start.w }) };
      expect(Array.isArray(layoutPieces(boxPieces(spec), { w: 210, h: 297 }, 10)), b.id).toBe(true);
    }
  });
  it('the lid is larger than the base by its paper and some air', () => {
    for (const kind of ['lid', 'polygon', 'explosion'] as const) {
      const s = start(BOXES.find((b) => b.id === kind)!), [base, lid] = boxPieces(s);
      const longest = (p: Piece) => Math.max(...p.folds.map(len));
      if (kind === 'polygon') expect(sideOf(s.w + 1.6, 6) - sideOf(s.w, 6)).toBeGreaterThan(0.6);
      else { expect(longest(lid) - longest(base)).toBeGreaterThan(1.5); expect(longest(lid) - longest(base)).toBeLessThan(3.1); }
    }
  });
  it('the walls of a ring are as long as the floor around', () => {
    for (const sides of [5, 6, 7, 8]) {
      const p = boxPieces({ kind: 'polygon', w: 80, d: 80, h: 40, paper: 0.3, sides })[0], a = sideOf(80, sides);
      expect(p.folds.filter((f) => Math.abs(len(f) - a) < 1e-6).length).toBeGreaterThanOrEqual(sides);
    }
  });
  it('the roof of the gable box folds in: its slanted lines reach the middle of the ridge', () => {
    const p = boxPieces(start(BOXES.find((b) => b.id === 'gable')!))[0], slanted = p.folds.filter((f) => Math.abs(f[0][0] - f[1][0]) > 1 && Math.abs(f[0][1] - f[1][1]) > 1);
    expect(slanted).toHaveLength(4);
    expect(Math.max(...slanted.map(len)) - Math.min(...slanted.map(len))).toBeLessThan(0.3); // the last side is a paper narrower
  });
  it('wall and disc of the round box match, and the lid goes over the base', () => {
    const s = start(BOXES.find((b) => b.id === 'round')!), [wall, disc, top, lid] = boxPieces(s), ring = (p: Piece) => len(p.folds.find((f) => Math.abs(f[0][1] - f[1][1]) < 1e-6)!);
    expect(ring(wall)).toBeCloseTo(Math.PI * s.w, 6); expect(disc.w).toBeCloseTo(s.w + 0.6, 1);
    expect(ring(top) / Math.PI).toBeGreaterThan(disc.w + 1); expect(lid.w).toBeGreaterThan(disc.w);
  });
  it('the drawer slides in its sleeve, the roof of the house meets at the ridge', () => {
    const d = start(BOXES.find((b) => b.id === 'drawer')!), [sleeve, drawer] = boxPieces(d);
    expect(sleeve.h).toBeCloseTo(d.d, 6); expect(drawer.w).toBeCloseTo(d.w + 2 * d.h, 6);
    const p = boxPieces(start(BOXES.find((b) => b.id === 'house')!))[0], slope = p.folds.filter((f) => Math.abs(f[0][0] - f[1][0]) > 1 && Math.abs(f[0][1] - f[1][1]) > 1);
    expect(slope).toHaveLength(4); for (const f of slope) expect(len(f)).toBeCloseTo(55 / Math.SQRT2, 6);
  });
  it('the card wallet closes without glue: the tongue lands in the slit', () => {
    const s = start(BOXES.find((b) => b.id === 'card')!), p = boxPieces(s)[0], size = (r: Pt[]) => boxOfPts([r])!;
    const [slit, ...more] = p.cut.map(size).filter((b) => b.h < 3);
    expect(more).toHaveLength(0);
    // Back panel between the two inner folds that run sideways, the top flap ends where the tongue starts.
    const level = p.folds.filter((f) => Math.abs(f[0][1] - f[1][1]) < 1e-6).map((f) => f[0][1]).sort((a, b) => a - b), [, frontTop, top, bottom, frontBottom] = level; // the first one is the tongue
    expect(bottom - top).toBeCloseTo(s.h, 6); expect(top - frontTop).toBeCloseTo(s.d, 6);
    // Seen from the front, the slit sits as far below the top edge as the top flap reaches.
    const lands = s.h - (slit.y + slit.h / 2 - frontBottom);
    expect(lands).toBeCloseTo(s.h * 0.5, 6);
    expect(slit.w).toBeGreaterThan(Math.min(40, s.w * 0.45));
  });
  it('the bow has two equal halves and a band that goes around both', () => {
    const s = start(BOXES.find((b) => b.id === 'bow')!), [box, band] = boxPieces(s), waist = box.folds.filter((f) => Math.abs(f[0][1] - f[1][1]) < 1e-6 && Math.abs(len(f) - s.w * 0.2) < 1e-6);
    expect(waist).toHaveLength(2);
    // Every wall has a flap at the bottom: three to glue on and the floor itself
    const bottom = Math.max(...box.folds.flat().map((p) => p[1])), low = box.folds.filter((f) => f.every((p) => Math.abs(p[1] - bottom) < 1e-6));
    expect(low.reduce((sum, f) => sum + len(f), 0)).toBeCloseTo(2 * (s.w + s.d), 0);
    expect(box.h - bottom).toBeGreaterThan(s.d - 1); expect(box.h - bottom).toBeLessThanOrEqual(s.d);
    expect(band.w).toBeGreaterThan(2 * len(waist[0]) + 8);
  });
  it('the heart box is as wide as asked, its walls run around the heart and the lid goes over the base', () => {
    const s = start(BOXES.find((b) => b.id === 'heart')!), a = heartSide(s.w), turned = heartOutline(a).map(([x, y]) => (x - y) * Math.SQRT1_2), [one, two, plate, top, , lid] = boxPieces(s);
    expect(Math.max(...turned) - Math.min(...turned)).toBeCloseTo(s.w, 1);
    const round = (o: number) => { const p = heartOutline(a, o); return len([...p, p[0]]); }, wall = (p: Piece) => Math.max(...p.folds.map(len));
    for (const o of [0, 0.3, 1.4]) expect(2 * (heartSides(a, o)[0] + heartSides(a, o)[1])).toBeCloseTo(round(o), 0);
    expect(wall(one) + wall(two)).toBeCloseTo(round(0), 0);
    // Mirrored, but each with a tab of its own, so that there is one at the point and one at the cleft
    const bare = (p: Piece) => p.cut[0].map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).sort(), mirror = { ...two, cut: two.cut.map((r) => r.map(([x, y]): Pt => [two.w - x, y])) };
    expect(two.w).toBeCloseTo(one.w, 6); expect(bare(mirror)).not.toEqual(bare(one));
    expect(wall(top)).toBeGreaterThan(wall(one) + 1); expect(lid.w - plate.w).toBeGreaterThan(1.5); expect(lid.w - plate.w).toBeLessThan(4);
    expect(checkBox({ ...s, w: 40 })?.de).toContain('50');
  });
  it('a whole heart box comes from one sheet of A4', () => expect(layoutPieces(boxPieces(start(BOXES.find((b) => b.id === 'heart')!)), { w: 210, h: 297 })).toHaveLength(1));
  it('the gift bag closes flat: its side folds are as long as half the depth needs, the flap covers no more than the front', () => {
    const s = start(BOXES.find((b) => b.id === 'bag')!), p = boxPieces(s)[0], slant = p.folds.filter((f) => Math.abs(f[0][0] - f[1][0]) > 1 && Math.abs(f[0][1] - f[1][1]) > 1);
    expect(slant).toHaveLength(4); for (const f of slant) expect(len(f)).toBeCloseTo((s.d / 2) * Math.SQRT2, 0);
    expect(bagFlap(s.h) + 10).toBeLessThan(s.h / 2);
    expect(checkBox({ ...s, d: 90 })?.de).toContain('tiefer'); expect(checkBox({ ...s, h: 50 })?.de).toContain('höher');
  });
  it('a card wallet may be thin, other boxes may not', () => {
    const c = start(BOXES.find((b) => b.id === 'card')!);
    expect(checkBox({ ...c, d: 3 })).toBeNull();
    expect(checkBox({ ...c, d: 40 })?.de).toContain('Dicke');
    expect(checkBox({ kind: 'bow', w: 30, d: 45, h: 50, paper: 0.3 })?.de).toContain('Schleife');
    expect(checkBox({ kind: 'tuck', w: 60, d: 6, h: 90, paper: 0.3 })?.de).toContain('15');
  });
  it('refuses what cannot be folded and says why', () => {
    const g = start(BOXES.find((b) => b.id === 'gable')!), p = start(BOXES.find((b) => b.id === 'pillow')!);
    expect(checkBox({ ...g, d: g.w + 10 })?.de).toContain('Tiefe');
    expect(checkBox({ ...p, d: p.w })?.de).toContain('halb so dick');
    expect(checkBox({ ...g, w: 5 })?.de).toContain('15');
    expect(checkBox({ kind: 'lid', w: 80, d: 60, h: 30, paper: 0.3, lid: 60 })?.de).toContain('Deckel');
    expect(checkBox({ kind: 'polygon', w: 30, d: 30, h: 30, paper: 0.3, sides: 8 })?.de).toContain('schmal');
    expect(checkBox({ kind: 'explosion', w: 40, d: 40, h: 40, paper: 0.3, layers: 3 })?.de).toContain('Lagen');
    expect(checkBox({ kind: 'pyramid', w: 60, d: 60, h: 20, paper: 0.3 })?.de).toContain('höher');
    expect(checkBox({ kind: 'purse', w: 60, d: 70, h: 60, paper: 0.3 })?.de).toContain('Griffe');
    expect(() => boxPieces({ ...g, w: NaN })).toThrow();
  });
  it('the lid follows the height until it is set', () => { expect(lidOf({ kind: 'lid', w: 1, d: 1, h: 60, paper: 0.3 })).toBe(30); expect(lidOf({ kind: 'lid', w: 1, d: 1, h: 60, paper: 0.3, lid: 20 })).toBe(20); });
});

describe('box projects', () => {
  it('every start size fits A4 sheets without overlaps and passes the check', () => {
    for (const k of BOXES) {
      const placed = layoutPieces(boxPieces(start(k)), job.media);
      expect(Array.isArray(placed), k.id).toBe(true);
      for (const sheet of placed as Exclude<typeof placed, Piece>) sheet.forEach((a, i) => {
        expect(a.x + a.piece.w).toBeLessThanOrEqual(job.media.w); expect(a.y + a.piece.h).toBeLessThanOrEqual(job.media.h);
        for (const b of sheet.slice(i + 1)) expect(a.x + a.piece.w < b.x || b.x + b.piece.w < a.x || a.y + a.piece.h < b.y || b.y + b.piece.h < a.y).toBe(true);
      });
      for (const doc of buildBox(start(k), job, 'Box')) expect(preflight(doc).filter((i) => i.level !== 'info'), k.id).toEqual([]);
    }
  });
  it('the handbag needs no glue: its slots meet over the middle and hold the handles', () => {
    const p = boxPieces({ ...start(BOXES.find((b) => b.id === 'purse')!), w: 56, d: 44, h: 60 })[0], size = (r: Pt[]) => boxOfPts([r])!, slots = p.cut.map(size).filter((b) => b.h < 3), handle = Math.max(...p.folds.filter((f) => f[0][1] < 40).map(len));
    expect(slots).toHaveLength(2);
    expect(slots[0].w).toBeGreaterThan(handle); expect(slots[0].w).toBeLessThan(handle + 2.7);
    // Too long for A4 straight, so it lies slanted.
    expect(p.w).toBeGreaterThan(280); expect(p.h).toBeGreaterThan(202);
    const placed = layoutPieces([p], job.media) as { piece: Piece }[][];
    expect(placed[0][0].piece.w).toBeLessThan(203); expect(onPaper(placed[0][0].piece)).toBe(true);
    expect(placed[0][0].piece.folds.map(len)[0]).toBeCloseTo(len(p.folds[0]), 6);
  });
  it('folds are dashed and come before the outline', () => {
    const [doc] = buildBox(start(BOXES[0]), job, 'Box'), plan = buildPlan(doc);
    expect(plan.steps.map((p) => p.layerId)).toEqual(['fold', 'cut']);
    expect(plan.steps[0].paths.length).toBeGreaterThan(50);
  });
  it('names the piece and the sheet it needs when it is too large', () => { expect(() => buildBox({ kind: 'lid', w: 200, d: 200, h: 80, paper: 0.3 }, job, 'Box')).toThrow(/Boden.*368 × 368 mm/); });
  it('papers are known materials', () => { for (const [id] of PAPERS) expect(findMaterial(id).id).toBe(id); });
  it('draws every box without broken numbers', () => { for (const k of BOXES) for (const window of ['none', 'rect', 'circle', 'heart'] as const) expect(boxView({ ...start(k), window }).map((f) => f.d).join('')).not.toMatch(/NaN|Infinity/); });
});

describe('printed boxes', () => {
  // A stand-in for the font library: every letter is a square.
  const layout = (t: TextParams): Contour[] => t.text.split('\n').flatMap((l, r) => [...l].map((_, i): Contour => ({ closed: true, nodes: ([[0, 0], [1, 0], [1, 1], [0, 1]] as Pt[]).map(([x, y]) => ({ x: (i + x * 0.8) * t.size, y: (r - y) * t.size })) })));
  const signs: string[] = [];
  const make = (s: BoxSpec, media = { w: 297, h: 420 }) => buildBox(s, { ...job, media, mat: '12x24' }, 'Test', 'de', { pattern: 'dots', color: '#c22f3d', name: 'Mia', layout, paint: (svg, b) => { if (svg.includes('fill="#fff"')) signs.push(svg); return `data:image/png;base64,${b.w.toFixed(1)}`; } });
  it.each(BOXES.flatMap((k) => (k.window ? ['none', 'rect'] as const : ['none'] as const).map((w) => [k.id, w, { ...start(k), window: w }] as const)))('%s (window: %s): pattern covers the paper, name stands on it, marks stay clear', (_, _w, s) => {
    const docs = make(s), names = docs.flatMap((d) => d.objects.filter((o) => o.layerId === 'name').map((o) => ({ d, o })));
    expect(names).toHaveLength(1);
    for (const d of docs) {
      expect(d.job.regmarks).toBe(true);
      expect(preflight(d).filter((i) => i.level === 'error')).toEqual([]);
      for (const o of d.objects.filter((x) => x.layerId === 'cut')) {
        // The picture is placed with the same turn as the outline, so its middle is the middle of the outline.
        const art = d.objects.find((x) => x.layerId === 'art' && x.groupId === o.groupId)!, m = art.matrix, c = objectBox(art)!, b = objectBox(o)!;
        expect(Math.hypot(m[0], m[1])).toBeCloseTo(1, 6);
        if (Math.abs(m[0] * m[1]) < 1e-9) { expect(c.x + c.w / 2).toBeCloseTo(b.x + b.w / 2, 1); expect(c.w - b.w).toBeCloseTo(3, 1); expect(c.h - b.h).toBeCloseTo(3, 1); }
      }
    }
    // The white sign lies behind the name.
    const art = names[0].d.objects.find((x) => x.layerId === 'art' && x.groupId === names[0].o.groupId)!, sign = /translate\(([-\d.]+) ([-\d.]+)\) rotate\([-\d.]+\)"><path/.exec(signs.at(-1)!)!, place = mul(art.matrix, translate(1.5 + Number(sign[1]), 1.5 + Number(sign[2]))), mid = objectBox(names[0].o)!;
    expect(Math.hypot(place[4] - mid.x - mid.w / 2, place[5] - mid.y - mid.h / 2)).toBeLessThan(2);
    const { d, o } = names[0], paper = d.objects.find((x) => x.layerId === 'cut' && x.groupId === o.groupId)!, rings = objectContours(paper).map((q) => flatten(q, 0.05)), folds = d.objects.find((x) => x.layerId === 'fold' && x.groupId === o.groupId);
    const text = objectContours(o).flatMap((q) => flatten(q, 0.05));
    expect(text.every(([x, y]) => insideRings(x, y, rings))).toBe(true);
    // No fold and no window runs through the name.
    const hull = boxOfPts([text])!, inside = ([x, y]: Pt) => x > hull.x && x < hull.x + hull.w && y > hull.y && y < hull.y + hull.h;
    if (folds && Math.abs(o.matrix[0] * o.matrix[1]) < 1e-9) for (const f of objectContours(folds)) { const p = flatten(f, 0.05); expect(p.some((a, i) => i > 0 && Array.from({ length: 50 }, (_, k): Pt => [p[i - 1][0] + ((a[0] - p[i - 1][0]) * k) / 50, p[i - 1][1] + ((a[1] - p[i - 1][1]) * k) / 50]).some(inside))).toBe(false); }
  });
  it('a printed box that is too large can be shrunk until it fits', () => {
    const s = { ...start(BOXES[0]), h: 260 }, sheet = { w: 210, h: 297 }, t = shrinkToFit(s, sheet, 10)!;
    expect(Array.isArray(layoutPieces(boxPieces(s), sheet, 10))).toBe(false);
    expect(t.w).toBeGreaterThanOrEqual(40);
    expect(preflight(make(t, sheet)[0]).filter((i) => i.level === 'error')).toEqual([]);
  });
});
