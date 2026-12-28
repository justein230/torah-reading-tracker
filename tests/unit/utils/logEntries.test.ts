import { describe, it, expect } from 'vitest';
import {
  collectReadings, collectSpecialEntries, collectWeekdayEntries, collectHosafotEntries, uniqueTotals,
  groupDoubleParsha, groupBySession, sessionKey, weekdayService, occasionService, type DisplayEntry,
} from '../../../src/utils/logEntries.js';
import { makeRow, makeOA, makeWR, makeHosafah, makeSpecial } from '../../helpers/fixtures.js';
import type { Filters, Stats } from '../../../src/types/index.js';

const FILTERS: Filters = { sefarim: [], years: [], includeFutureDates: false, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false };
const STATS = { totalPseukim: 100 } as Stats;

// A3 is one regular aliyah of a double parsha: how it was read can differ from one date to the next.
describe('collectReadings — double parsha is decided per date', () => {
  const withRereads = { ...FILTERS, includeFutureDates: true };
  const row = (doubleDates: string[]) => makeRow({
    isRead: true, orig: '2024-01-06', yearRead: 2024, hasFuture: true, futDates: ['2025-04-05'], doubleDates,
  });
  const asDoubleByDate = (doubleDates: string[]) =>
    collectReadings([row(doubleDates)], withRereads).map(e => [e.displayDate, e.readAsDouble]);

  it('individually first, then as the double: only the re-read is a double', () => {
    expect(asDoubleByDate(['2025-04-05'])).toEqual([['2024-01-06', false], ['2025-04-05', true]]);
  });

  it('as the double first, then individually: only the first read is a double', () => {
    expect(asDoubleByDate(['2024-01-06'])).toEqual([['2024-01-06', true], ['2025-04-05', false]]);
  });
});

describe('collectReadings — a re-read has its own occasion and location', () => {
  const row = makeRow({
    directOrig: '2024-01-06', orig: '2024-01-06', occasion: 'Shabbat Chazon', location: 'First shul',
    hasFuture: true, futDates: ['2025-04-05'],
  });
  const withRereads = { ...FILTERS, includeFutureDates: true };
  const details = (entries: ReturnType<typeof collectReadings>) => entries.map(e => [e.occasion, e.location]);

  it('takes them from the record of that date', () => {
    const out = collectReadings([row], withRereads, (_parsha, _aliyah, date) =>
      (date === '2025-04-05' ? { occasion: 'Bar Mitzvah', location: 'Second shul' } : undefined));
    expect(details(out)).toEqual([['Shabbat Chazon', 'First shul'], ['Bar Mitzvah', 'Second shul']]);
  });

  it("never shows the first read's when there is no record", () => {
    expect(details(collectReadings([row], withRereads))[1]).toEqual(['', '']);
  });
});

describe('collectReadings — holiday-derived suppression', () => {
  it('keeps a genuinely-read standard aliyah (directOrig set)', () => {
    const row = makeRow({ isRead: true, orig: '2024-03-01', directOrig: '2024-03-01', yearRead: 2024 });
    const out = collectReadings([row], FILTERS);
    expect(out).toHaveLength(1);
    expect(out[0]!.displayDate).toBe('2024-03-01');
    expect(out[0]!.displayYear).toBe(2024);
  });

  it('suppresses a row whose read date came only from holiday coverage (orig set, directOrig empty)', () => {
    const row = makeRow({ isRead: true, orig: '2024-04-23', directOrig: '', yearRead: 2024 });
    expect(collectReadings([row], FILTERS)).toHaveLength(0);
  });

  it('uses directOrig (not orig) as the display date when they differ', () => {
    const row = makeRow({ isRead: true, orig: '2024-04-23', directOrig: '2024-05-10', yearRead: 2024 });
    const out = collectReadings([row], FILTERS);
    expect(out[0]!.displayDate).toBe('2024-05-10');
  });

  it('respects the sefer filter', () => {
    const row = makeRow({ sefer: 'Genesis', isRead: true, orig: '2024-03-01', directOrig: '2024-03-01' });
    expect(collectReadings([row], { ...FILTERS, sefarim: ['Exodus'] })).toHaveLength(0);
  });

  it('respects the year filter', () => {
    const row = makeRow({ isRead: true, orig: '2024-03-01', directOrig: '2024-03-01' });
    expect(collectReadings([row], { ...FILTERS, years: [2023] })).toHaveLength(0);
  });

  it('still emits future re-reads even when the base read is holiday-derived', () => {
    const row = makeRow({
      isRead: true, orig: '2024-04-23', directOrig: '', hasFuture: true, futDates: ['2099-06-01'],
    });
    const out = collectReadings([row], { ...FILTERS, includeFutureDates: true });
    expect(out).toHaveLength(1);
    expect(out[0]!.reread).toBe(true);
    expect(out[0]!.displayDate).toBe('2099-06-01');
  });
});

describe('collectSpecialEntries', () => {
  it('maps a holiday reading using its occasion aliyah for the verse range', () => {
    const oa = makeOA({ id: 7, sefer: 'Genesis', chapterStart: 12, verseStart: 1, chapterEnd: 12, verseEnd: 8 });
    const sr = makeSpecial({ occasionAliyahId: 7, occasionEn: 'Pesach', pseukim: 8, dateRead: '2024-04-23' });
    const out = collectSpecialEntries([sr], [oa], STATS, FILTERS);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      occasion: 'Pesach', pseukim: 8, pct: 8, displayDate: '2024-04-23',
      chapterStart: 12, verseEnd: 8,
    });
  });

  it('skips a holiday reading with no dateRead', () => {
    const sr = makeSpecial({ dateRead: '' });
    expect(collectSpecialEntries([sr], [], STATS, FILTERS)).toHaveLength(0);
  });

  it('filters by the occasion aliyah sefer', () => {
    const oa = makeOA({ id: 7, sefer: 'Genesis' });
    const sr = makeSpecial({ occasionAliyahId: 7 });
    expect(collectSpecialEntries([sr], [oa], STATS, { ...FILTERS, sefarim: ['Exodus'] })).toHaveLength(0);
  });
});

describe('collectWeekdayEntries', () => {
  it('maps a weekday reading', () => {
    const out = collectWeekdayEntries([makeWR({ dateRead: '2024-01-15', pseukim: 5, aliyahNum: 3 })], STATS, FILTERS);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ aliyah: 3, pseukim: 5, pct: 5, displayDate: '2024-01-15' });
  });

  it('lists an aliyah read at Mincha and again on Monday twice, each with its own details', () => {
    const out = collectWeekdayEntries([
      makeWR({ id: 7, dateRead: '2025-01-04', note: 'mincha', location: 'Shul' }),
      makeWR({ id: 8, dateRead: '2025-01-06', note: 'monday', location: 'Home' }),
    ], STATS, FILTERS);
    expect(out.map(e => [e.recordId, e.service, e.note, e.location])).toEqual([
      [7, 'mincha', 'mincha', 'Shul'],
      [8, 'morning', 'monday', 'Home'],
    ]);
  });
});

describe('collectHosafotEntries', () => {
  it('maps a hosafah and respects the sefer filter', () => {
    const hr = makeHosafah({ sefer: 'Genesis', dateRead: '2024-02-01', pseukim: 4 });
    expect(collectHosafotEntries([hr], STATS, FILTERS)).toHaveLength(1);
    expect(collectHosafotEntries([hr], STATS, { ...FILTERS, sefarim: ['Exodus'] })).toHaveLength(0);
  });
});

// ── uniqueTotals — the year heading ──────────────────────────────────────────

describe('uniqueTotals', () => {
  const SEFER_MAP = { Genesis: { en: 'Genesis', color: '#000', chapterVerses: [] } };
  const verses = (verseStart: number, verseEnd: number) => ({ verseStart, verseEnd, pseukim: verseEnd - verseStart + 1 });
  const weekday = (over = {}) => collectWeekdayEntries([makeWR({ ...verses(1, 5), ...over })], STATS, FILTERS);
  const aliyah = (number: number, range: object) =>
    collectReadings([makeRow({ aliyah: number, directOrig: '2025-01-04', chapterEnd: 1, ...range })], FILTERS);
  const hosafah = collectHosafotEntries([makeHosafah({ sefer: 'Genesis', dateRead: '2024-02-01', ...verses(4, 8) })], STATS, FILTERS);

  it.each([
    ['one reading',                             weekday(),                                              5],
    ['the same aliyah at Mincha and on Monday', [...weekday(), ...weekday({ dateRead: '2024-01-18' })], 5],
    ['a maftir inside the seventh aliyah',      [...aliyah(7, verses(1, 10)), ...aliyah(8, verses(8, 10))], 10],
    ['a maftir read on its own',                aliyah(8, verses(8, 10)),                               3],
    ['partly overlapping kinds',                [...weekday(), ...hosafah],                             8],
    ['the same verses of another sefer',        [...weekday(), ...weekday({ sefer: 'Exodus' })],        10],
  ])('counts each pasuk once: %s', (_name, entries, pseukim) => {
    expect(uniqueTotals(entries, STATS, SEFER_MAP)).toEqual({ pseukim, pct: pseukim });
  });

  it('has no share of the Torah before stats load', () => {
    expect(uniqueTotals(weekday(), null, SEFER_MAP)).toEqual({ pseukim: 5, pct: 0 });
  });
});

// ── groupDoubleParsha — the totals-sensitive core ────────────────────────────

function dpComponent(over: Partial<DisplayEntry>): DisplayEntry {
  return {
    sefer: 'Leviticus', parsha: 'Tazria', aliyah: 1,
    pairName: 'תזריע-מצורע', pairNameEn: 'Tazria-Metzora', combinedAliyah: 1, readAsDouble: true,
    pseukim: 0, pct: 0, occasion: '', location: '', reread: false,
    displayDate: '2024-04-13', displayYear: 2024,
    ...over,
    kind: over.kind ?? 'standard',
    service: over.service ?? 'morning',
  };
}

describe('groupDoubleParsha', () => {
  it('collapses the components of one combined aliyah into a single summed summary', () => {
    const day = [
      dpComponent({ aliyah: 1, pseukim: 13, pct: 3 }),
      dpComponent({ aliyah: 2, pseukim: 12, pct: 2 }),
      dpComponent({ aliyah: 3, pseukim: 6,  pct: 1 }),
    ];
    const { combined, singles } = groupDoubleParsha(day);
    expect(singles).toHaveLength(0);
    expect(combined).toHaveLength(1);
    expect(combined[0]!.components).toHaveLength(3);
    expect(combined[0]!.summary).toMatchObject({
      isDoubleParsha: true, pairNameEn: 'Tazria-Metzora', combinedAliyah: 1,
      pseukim: 31, pct: 6,
    });
  });

  it('keeps distinct combined aliyot read on the same date as separate groups', () => {
    const day = [
      dpComponent({ combinedAliyah: 1, aliyah: 1, pseukim: 10 }),
      dpComponent({ combinedAliyah: 2, aliyah: 4, pseukim: 5 }),
    ];
    const { combined } = groupDoubleParsha(day);
    expect(combined).toHaveLength(2);
    expect(combined.map(c => c.summary.combinedAliyah)).toEqual([1, 2]);
  });

  it('marks the summary re-read only when every component is a re-read', () => {
    const allReread = groupDoubleParsha([
      dpComponent({ aliyah: 1, reread: true }),
      dpComponent({ aliyah: 2, reread: true }),
    ]);
    expect(allReread.combined[0]!.summary.reread).toBe(true);

    const mixed = groupDoubleParsha([
      dpComponent({ aliyah: 1, reread: true }),
      dpComponent({ aliyah: 2, reread: false }),
    ]);
    expect(mixed.combined[0]!.summary.reread).toBe(false);
  });

  it('groups a partially-read combined aliyah from only the components present', () => {
    const { combined } = groupDoubleParsha([dpComponent({ aliyah: 1, pseukim: 13, pct: 3 })]);
    expect(combined).toHaveLength(1);
    expect(combined[0]!.components).toHaveLength(1);
    expect(combined[0]!.summary.pseukim).toBe(13);
  });

  it('does NOT group a pairable parsha read standalone (carries pair metadata but readAsDouble is false)', () => {
    // Balak belongs to the Chukat-Balak pair, so its aliyot have pairName/combinedAliyah set even
    // when read on their own in a regular year. Only readAsDouble should trigger grouping.
    const standalone = dpComponent({ parsha: 'Balak', pairNameEn: 'Chukat-Balak', readAsDouble: false });
    const { combined, singles } = groupDoubleParsha([standalone]);
    expect(combined).toHaveLength(0);
    expect(singles).toEqual([standalone]);
  });

  it('leaves non-double-parsha entries as singles', () => {
    const single: DisplayEntry = {
      sefer: 'Genesis', parsha: 'Bereishit', aliyah: 1, pairName: '', pairNameEn: '', combinedAliyah: null,
      pseukim: 10, pct: 1, occasion: '', location: '', reread: false, displayDate: '2024-04-13', displayYear: 2024, kind: 'standard', service: 'morning',
    };
    const { combined, singles } = groupDoubleParsha([single]);
    expect(combined).toHaveLength(0);
    expect(singles).toEqual([single]);
  });

  it('does not double-count: summed summary pseukim equal the raw component total exactly once', () => {
    const day = [
      dpComponent({ aliyah: 1, pseukim: 13, pct: 3 }),
      dpComponent({ aliyah: 2, pseukim: 12, pct: 2 }),
    ];
    const { combined, singles } = groupDoubleParsha(day);
    const topTotal = [...combined.map(c => c.summary), ...singles]
      .reduce((s, r) => s + (Number(r.aliyah) === 8 ? 0 : r.pseukim), 0);
    expect(topTotal).toBe(25); // 13 + 12, components not counted on top of the summary
  });
});

// ── sessions: a Shabbat's Mincha is its own session ──────────────────────────

describe('service', () => {
  it('takes a weekday reading on a Saturday as Shabbat Mincha, and on Monday/Thursday as the morning', () => {
    expect(weekdayService('2025-01-04')).toBe('mincha');  // Saturday
    expect(weekdayService('2025-01-06')).toBe('morning'); // Monday
    expect(weekdayService('2025-01-09')).toBe('morning'); // Thursday
  });

  it('takes only a "(Mincha)" occasion as Mincha', () => {
    expect(occasionService('Yom Kippur (Mincha)')).toBe('mincha');
    expect(occasionService('Tzom Gedaliah (Mincha)')).toBe('mincha');
    expect(occasionService('Shabbat Chanukah Day 1')).toBe('morning');
    expect(occasionService(null)).toBe('morning');
  });

  it('tags every collector’s entries with their service', () => {
    const shabbat = '2025-01-04';
    expect(collectWeekdayEntries([makeWR({ dateRead: shabbat })], STATS, FILTERS)[0]?.service).toBe('mincha');
    expect(collectSpecialEntries([makeSpecial({ dateRead: shabbat, occasionEn: 'Yom Kippur (Mincha)' })], [], STATS, FILTERS)[0]?.service).toBe('mincha');
    expect(collectSpecialEntries([makeSpecial({ dateRead: shabbat, occasionEn: 'Rosh Chodesh (Shabbat)' })], [], STATS, FILTERS)[0]?.service).toBe('morning');
    expect(collectHosafotEntries([makeHosafah({ dateRead: shabbat })], STATS, FILTERS)[0]?.service).toBe('morning');
    expect(collectReadings([makeRow({ directOrig: shabbat, orig: shabbat })], FILTERS)[0]?.service).toBe('morning');
  });
});

describe('groupBySession', () => {
  const entry = (over: Partial<DisplayEntry>): DisplayEntry => ({
    sefer: 'Genesis', parsha: 'Bereishit', aliyah: 1, pseukim: 10, pct: 1, occasion: '', location: '', reread: false,
    displayDate: '2025-01-04', displayYear: 2025, kind: 'standard', service: 'morning', ...over,
  });

  const shabbat = [
    entry({ aliyah: 1 }),
    entry({ aliyah: 2 }),
    entry({ aliyah: 1, parsha: 'Noach', kind: 'weekday', service: 'mincha' }),
    entry({ aliyah: 2, parsha: 'Noach', kind: 'weekday', service: 'mincha' }),
    entry({ aliyah: 1, displayDate: '2025-01-06', kind: 'weekday' }),
  ];

  it('keeps a Shabbat’s Mincha apart from its morning reading, Mincha first in a newest-first list', () => {
    expect(groupBySession(shabbat, true).map(s => [s.key, s.singles.length])).toEqual([
      ['2025-01-06|morning', 1],
      ['2025-01-04|mincha',  2],
      ['2025-01-04|morning', 2],
    ]);
  });

  it('puts Mincha after the morning in an oldest-first list', () => {
    expect(groupBySession(shabbat, false).map(s => s.key)).toEqual(['2025-01-04|morning', '2025-01-04|mincha', '2025-01-06|morning']);
  });

  it('splits only the cards, never the entries: each entry lands in exactly one session', () => {
    const placed = groupBySession(shabbat, true).flatMap(s => [...s.singles, ...s.combined.flatMap(c => c.components)]);
    expect(placed).toHaveLength(shabbat.length);
    expect(placed.reduce((sum, e) => sum + e.pseukim, 0)).toBe(shabbat.reduce((sum, e) => sum + e.pseukim, 0));
  });

  it('still groups a double parsha inside its session', () => {
    const [session] = groupBySession([dpComponent({ aliyah: 1 }), dpComponent({ aliyah: 2 })], true);
    expect(session?.combined).toHaveLength(1);
    expect(sessionKey(session!.combined[0]!.summary)).toBe('2024-04-13|morning');
  });
});
