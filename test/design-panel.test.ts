import { DOMParser } from '@xmldom/xmldom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { ContextMenu } from '../src/app/ContextMenu';
import { DesignPanel } from '../src/app/DesignPanel';
import { app } from '../src/app/api';
import { ui } from '../src/app/ui';
import { applyCommand, DEFAULT_TEXT, emptyDoc, type NewObject } from '../src/core/commands';
import { parsePath } from '../src/core/geometry';

const box: NewObject = { type: 'path', contours: parsePath('M0 0H20V20H0Z') };
const stroke: NewObject = { type: 'path', contours: parsePath('M0 0L10 10') };
const image: NewObject = { type: 'image', image: { w: 10, h: 10, href: '' } };

function sections(...objects: NewObject[]) {
  const { doc, created } = applyCommand(emptyDoc(), { type: 'add', objects }, { layoutText: () => box.contours! });
  vi.spyOn(app, 'use').mockReturnValue({ ...app.get(), doc });
  vi.spyOn(ui, 'use').mockReturnValue({ ...ui.get(), sel: created, menu: { x: 0, y: 0 } });
  vi.stubGlobal('navigator', { language: 'en' });
  const html = renderToStaticMarkup(createElement(DesignPanel, { onOpen: () => {} }));
  const panel = new DOMParser().parseFromString(html, 'text/html');
  return Object.fromEntries(Array.from(panel.getElementsByTagName('section'), (section) => [
    section.getElementsByTagName('h3')[0]?.textContent,
    Array.from(section.getElementsByTagName('button'), (button) => button.getAttribute('aria-label') || button.textContent),
  ]));
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('keeps offset, boolean operations and grouping in separate sections', () => {
  const panel = sections(box, box);
  expect(panel.Outline).toEqual(['Create']);
  expect(panel['Boolean Operations']).toEqual(['Weld', 'Subtract', 'Intersect', 'Exclude']);
  expect(panel.Arrange).toEqual(['Group', 'Nest', 'Nest options']);
  expect(panel.Copies).not.toContain('Nest');
});

it('hides empty sections for a single path', () => {
  const panel = sections(box);
  expect(panel.Outline).toEqual(['Create']);
  expect(panel['Boolean Operations']).toBeUndefined();
  expect(panel.Arrange).toBeUndefined();
});

it('only offers welding when one object has no closed contour', () => {
  expect(sections(stroke, box)['Boolean Operations']).toEqual(['Weld']);
  const menu = renderToStaticMarkup(createElement(ContextMenu, { onImport: () => {} }));
  expect(menu).toContain('Weld');
  expect(menu).not.toContain('Subtract the upper one');
});

it('can ungroup images without offering path operations', () => {
  const panel = sections({ ...image, groupId: 'g' }, { ...image, groupId: 'g' });
  expect(panel.Outline).toBeUndefined();
  expect(panel['Boolean Operations']).toBeUndefined();
  expect(panel.Arrange).toEqual(['Ungroup']);
});

it('keeps path tools accessible outside the boolean operations', () => {
  const panel = sections({ type: 'text', text: { ...DEFAULT_TEXT, text: 'Name' } }, { type: 'path', contours: parsePath('M0 0H30 M0 20H30') });
  expect(panel.Arrange).toEqual(['Group', 'Break apart', 'Put text on line', 'Nest', 'Nest options']);
});

it('keeps grouping available for a path and an image', () => {
  const panel = sections(box, image);
  expect(panel['Boolean Operations']).toBeUndefined();
  expect(panel.Arrange).toEqual(['Group']);
});
