import { expect, it } from 'vitest';
import { keepSame } from '../src/core/same';

it('keeps the parts of a message that have not changed', () => {
  const old = { config: { custom: [{ id: 'a', force: 3 }], printer: { x: 1 } }, tools: ['pen', null], job: { progress: 0.1, step: 1 } };
  const next = keepSame(old, { config: { custom: [{ id: 'a', force: 3 }], printer: { x: 2 } }, tools: ['pen', null], job: { progress: 0.2, step: 1 } });
  expect(next).toEqual({ config: { custom: [{ id: 'a', force: 3 }], printer: { x: 2 } }, tools: ['pen', null], job: { progress: 0.2, step: 1 } });
  expect([next.config.custom === old.config.custom, next.config === old.config, next.tools === old.tools, next.job === old.job]).toEqual([true, false, true, false]);
});

it('sees added, removed and emptied values', () => {
  const old = { a: 1, b: undefined as unknown, list: [1, 2] };
  expect(keepSame(old, { a: 1, list: [1, 2] })).not.toBe(old);
  expect(keepSame(old, { a: 1, c: undefined, list: [1, 2] })).not.toBe(old);
  expect(keepSame(old, { a: 1, b: undefined, list: [1] }).list).toEqual([1]);
  expect(keepSame({ x: { y: 1 } }, { x: null })).toEqual({ x: null });
  expect(keepSame([], {})).toEqual({});
  expect(keepSame(old, { a: 1, b: undefined, list: [1, 2] })).toBe(old);
});
