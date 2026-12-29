import { expect, it } from 'vitest';
import { applyCommand, emptyDoc } from '../src/core/commands';
import { IDENTITY, polyLength } from '../src/core/geometry';
import { cutLength, encode, pathCommands } from '../src/core/gpgl';
import { buildPlan } from '../src/core/plan';

const line = (pen: boolean, x: number, y: number) => {
  let doc = emptyDoc();
  if (pen) doc = applyCommand(doc, { type: 'layer.update', id: 'cut', patch: { action: 'pen' } }).doc;
  doc = { ...doc, objects: [{ id: 'dot', name: '', type: 'path', layerId: 'cut', matrix: IDENTITY, contours: [{ closed: false, nodes: [{ x: 10, y: 10 }, { x: 10 + x, y: 10 + y }] }] } as never] };
  return buildPlan(doc).steps[0]?.paths ?? [];
};

it('a pen draws even the shortest dot, visibly and for long enough', () => {
  for (const [x, y] of [[0.03, 0], [0.3, 0], [0.1, 0.4]]) {
    const [p] = line(true, x, y);
    expect(polyLength(p)).toBeGreaterThanOrEqual(0.79);
    expect(Math.max(...p.map((q) => Math.hypot(q[0] - p[0][0], q[1] - p[0][1])))).toBeGreaterThan(0.19);
    expect(cutLength(encode(pathCommands([p])))).toBeGreaterThan(0.7);
  }
  // Longer strokes stay as they are, and a blade does not go over anything twice.
  expect(polyLength(line(true, 3, 0)[0])).toBeCloseTo(3);
  expect(polyLength(line(false, 0.3, 0)[0])).toBeCloseTo(0.3);
  expect(line(false, 0.03, 0)).toEqual([]);
});
