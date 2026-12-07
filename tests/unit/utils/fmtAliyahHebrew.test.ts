import { describe, it, expect } from 'vitest';
import { fmtAliyahHebrew } from '../../../src/utils/format.js';

describe('fmtAliyahHebrew', () => {
  it.each([
    [1,   'עליה 1'],
    ['3', 'עליה 3'],
    [7,   'עליה 7'],
  ])('labels numbered aliyah %s', (aliyah, label) => {
    expect(fmtAliyahHebrew(aliyah)).toBe(label);
  });

  it.each([
    ['aliyah 8',         8],
    ['aliyah "8"',       '8'],
    ["the occasion 'M'", 'M'],
  ])('labels %s as the maftir', (_name, aliyah) => {
    expect(fmtAliyahHebrew(aliyah)).toBe('מפטיר');
  });

  it('labels a hosafah', () => {
    expect(fmtAliyahHebrew('hosafah')).toBe('הוספה');
  });
});
