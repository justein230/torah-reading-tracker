import { knownLocations, filterLocations } from '../../../src/utils/locationSuggestions.js';
import type { LocationStat } from '../../../src/types/index.js';

const stat = (location: string, count: number): LocationStat =>
  ({ location, count, past_count: count, upcoming_count: 0 });

describe('knownLocations', () => {
  it('returns an empty list for no rows', () => {
    expect(knownLocations([])).toEqual([]);
  });

  it('drops blank and whitespace-only locations', () => {
    expect(knownLocations([stat('', 9), stat('   ', 2), stat('Home', 1)])).toEqual(['Home']);
  });

  it('trims names', () => {
    expect(knownLocations([stat('  Shul ', 1)])).toEqual(['Shul']);
  });

  it('sorts by count descending, then by name', () => {
    expect(knownLocations([stat('Camp', 2), stat('Home', 5), stat('Beach', 2)]))
      .toEqual(['Home', 'Beach', 'Camp']);
  });

  it('merges case variants, summing counts and keeping the most-used spelling', () => {
    // 'shul' (1) + 'Shul' (3) = 4 beats Home (3), and 'Shul' is the spelling kept.
    expect(knownLocations([stat('Home', 3), stat('Shul', 3), stat('shul', 1)]))
      .toEqual(['Shul', 'Home']);
  });

  it('merges names that only differ by surrounding whitespace', () => {
    expect(knownLocations([stat('Shul', 1), stat('Shul ', 1)])).toEqual(['Shul']);
  });
});

describe('filterLocations', () => {
  const all = ['Shul', 'Home', 'Young Israel Shul', 'Camp Shalom', 'Hospital'];

  it('suggests nothing for an empty or whitespace search', () => {
    expect(filterLocations(all, '')).toEqual([]);
    expect(filterLocations(all, '  ')).toEqual([]);
  });

  it('matches case-insensitively, prefix matches first', () => {
    expect(filterLocations(all, 's')).toEqual(['Shul', 'Young Israel Shul', 'Camp Shalom', 'Hospital']);
    expect(filterLocations(all, 'H')).toEqual(['Home', 'Hospital', 'Shul', 'Young Israel Shul', 'Camp Shalom']);
  });

  it('keeps the incoming order within each group', () => {
    expect(filterLocations(all, 'sh')).toEqual(['Shul', 'Young Israel Shul', 'Camp Shalom']);
  });

  it('hides a place once the value matches it exactly', () => {
    expect(filterLocations(all, 'shul')).toEqual(['Young Israel Shul']);
  });

  it('returns nothing when no place matches', () => {
    expect(filterLocations(all, 'xyz')).toEqual([]);
  });

  it('caps the result at the limit', () => {
    expect(filterLocations(all, 'o', 2)).toEqual(['Home', 'Young Israel Shul']);
  });
});
