import { describe, expect, it } from 'vitest';
import { isNewer, readyVersion } from '../src/app/updates';

describe('hint on new versions', () => {
  it('compares versions by number, not by letter', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('1.0.0', '0.99.0')).toBe(true);
    expect(isNewer('0.8.0', '0.8.0')).toBe(false);
    expect(isNewer('0.7.9', '0.8.0')).toBe(false);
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
