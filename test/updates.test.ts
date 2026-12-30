import { describe, expect, it } from 'vitest';
import { isNewer, newsSince, readyVersion } from '../src/app/updates';

describe('hint on new versions', () => {
  it('compares versions by number, not by letter', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('1.0.0', '0.99.0')).toBe(true);
    expect(isNewer('0.8.0', '0.8.0')).toBe(false);
    expect(isNewer('0.7.9', '0.8.0')).toBe(false);
  });
  it('lists what is new in every version that was skipped, by language', () => {
    const assets = [{ name: 'x.AppImage' }], r = (v: string, body: unknown, more = {}) => ({ tag_name: `v${v}`, assets, body, ...more });
    const news = newsSince([r('0.9.0', 'Nine\r\n\r\n---\r\n\r\nNeun\n\n---\n\nNeuf'), r('0.10.0', 'Ten - or --- so'), r('0.8.0', 'old'), r('0.11.0', 'soon', { draft: true }), r('0.12.0', 'try', { prerelease: true }), { ...r('0.13.0', 'x'), assets: [] }, r('0.8.5', null), null], '0.8.0');
    expect(news).toEqual([{ version: '0.10.0', text: { en: 'Ten - or --- so' } }, { version: '0.9.0', text: { en: 'Nine', de: 'Neun', fr: 'Neuf' } }, { version: '0.8.5', text: { en: '' } }]);
    expect(newsSince([r('0.9.0', 'Nine\n\n---\n\nNeun\n\n---\n\nNeuf\n\n---\n\nNueve')], '0.8.0')[0].text).toEqual({ en: 'Nine', de: 'Neun', fr: 'Neuf', es: 'Nueve' });
    expect(newsSince({}, '0.8.0')).toEqual([]); expect(newsSince(null, '0.8.0')).toEqual([]);
  });
  it('waits until the files are there and ignores odd answers', () => {
    const assets = [{ name: 'PlotStudio-0.9.0-x86_64.AppImage' }];
    expect(readyVersion({ tag_name: 'v0.9.0', assets })).toBe('0.9.0');
    expect(readyVersion({ tag_name: 'v0.9.0', assets: [] })).toBeNull();
    expect(readyVersion({ tag_name: 'v0.9.0/../../x', assets })).toBeNull();
    expect(readyVersion({})).toBeNull();
    expect(readyVersion(null)).toBeNull();
  });
});
