import { describe, it, expect, vi } from 'vitest';
import { computeStats, estimateCompletion, countPseukim, computeRing, effectivePseukimOf, committedPseukimOf, remainingPseukim, datedSpecialReads, pairAliyahState, isAliyahRead, isAliyahPartial, countReadAliyot, computePairTotalPseukim, computePairReadPseukim, pairCoveringRows } from '../../src/compute.js';
import { MAFTIR_ALIYAH } from '../../src/constants.js';
import { makeWA, makeHosafah } from '../helpers/fixtures.js';
import type { MappedRow, MappedOccasionAliyah, MappedHosafah, Filters } from '../../src/types/index.js';

// ── shared fixtures ───────────────────────────────────────────────────────────

const SEFER_ORDER = ['Genesis', 'Exodus'];
const GENESIS_CV = [
  31,25,24,26,32,22,24,22,29,32, // ch1-10
  32,20,18,24,21,16,27,33,38,18, // ch11-20
  34,24,20,67,34,35,46,22,35,43, // ch21-30
  54,33,20,31,29,43,36,30,23,23, // ch31-40
  57,38,34,34,28,34,31,22,33,26, // ch41-50
];
const SEFER_MAP = {
  Genesis: { en: 'Genesis', color: '#000', chapterVerses: GENESIS_CV },
  Exodus:  { en: 'Exodus',  color: '#111', chapterVerses: [] },
};
const NO_FILTERS: Filters = { sefarim: [], years: [], includeFutureDates: false, pctMode: 'pseukim', showHolidayRing: false, showWeekdayRing: false };

function makeRow(overrides: Partial<MappedRow> = {}): MappedRow {
  const aliyah  = overrides.aliyah  ?? 1;
  const pseukim = overrides.pseukim ?? 100;
  const chapter = Number(aliyah);
  return {
    sefer: 'Genesis', parsha: 'Bereishit', aliyah, pairName: '', pairNameEn: '', combinedAliyah: null, pseukim, pct: 1,
    // Each aliyah gets its own chapter by default so rows in the same sefer don't overlap.
    // Explicit chapterStart/verseStart/chapterEnd/verseEnd overrides win via the spread below.
    chapterStart: chapter, verseStart: 1, chapterEnd: chapter, verseEnd: pseukim,
    isRead: false, isReadPast: false, isReadFuture: false, isFuture: false, isReread: false,
    hasFuture: false, yearRead: null, futureYear: null, allYears: [],
    orig: '', directOrig: '', doubleDates: [], partialOrig: '', futurePartialOrig: '', isCoveredPast: false, futDates: [], occasion: '', location: '', rereadCount: 0,
    ...overrides,
  };
}

// ── computeStats ──────────────────────────────────────────────────────────────

describe('computeStats — empty input', () => {
  it('returns all zeros for empty rows', () => {
    const s = computeStats([], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.totalAliyot).toBe(0);
    expect(s.readAliyot).toBe(0);
    expect(s.totalPseukim).toBe(0);
    expect(s.readPseukim).toBe(0);
    expect(s.rereadCount).toBe(0);
  });
});

describe('computeStats — unread aliyot', () => {
  it('counts totals but nothing in read', () => {
    const rows = [makeRow({ pseukim: 50 }), makeRow({ aliyah: 2, pseukim: 60 })];
    const s = computeStats(rows, [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.totalAliyot).toBe(2);
    expect(s.totalPseukim).toBe(110);
    expect(s.readAliyot).toBe(0);
    expect(s.readPseukim).toBe(0);
    expect(s.rereadCount).toBe(0);
  });
});

describe('computeStats — sefer filter', () => {
  it('excludes aliyot from filtered-out sefarim', () => {
    const rows = [
      makeRow({ sefer: 'Genesis', pseukim: 100, isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023] }),
      makeRow({ sefer: 'Exodus',  pseukim: 80,  isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023] }),
    ];
    const s = computeStats(rows, [], SEFER_ORDER, SEFER_MAP, { ...NO_FILTERS, sefarim: ['Genesis'] });
    expect(s.totalAliyot).toBe(1);
    expect(s.readAliyot).toBe(1);
    expect(s.readPseukim).toBe(100);
  });
});

describe('computeStats — year filter', () => {
  it('excludes readings from other years', () => {
    const rows = [
      makeRow({ isReadPast: true, isRead: true, yearRead: 2022, allYears: [2022], pseukim: 50 }),
      makeRow({ aliyah: 2, isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023], pseukim: 70 }),
    ];
    const s = computeStats(rows, [], SEFER_ORDER, SEFER_MAP, { ...NO_FILTERS, years: [2023] });
    expect(s.readAliyot).toBe(1);
    expect(s.readPseukim).toBe(70);
  });
});

describe('computeStats — includeFutureDates', () => {
  it('excludes future readings when flag is false', () => {
    const rows = [makeRow({ isReadFuture: true, isRead: true, yearRead: 2026, allYears: [2026] })];
    const s = computeStats(rows, [], SEFER_ORDER, SEFER_MAP, { ...NO_FILTERS, includeFutureDates: false });
    expect(s.readAliyot).toBe(0);
  });
});

describe('computeStats — rereadCount', () => {
  it('sums rereadCount from rows', () => {
    const rows = [
      makeRow({ isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023], rereadCount: 2 }),
      makeRow({ aliyah: 2, isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023], rereadCount: 1 }),
    ];
    const s = computeStats(rows, [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.rereadCount).toBe(3);
  });
});

describe('computeStats — byYear chart data', () => {
  it('adds read past rows to byYear', () => {
    const rows = [
      makeRow({ isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023], pseukim: 50 }),
    ];
    const s = computeStats(rows, [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.byYear[2023]).toBeDefined();
    expect(s.byYear[2023]!.aliyot).toBe(1);
  });

  it('adds future rows to byYearFuture', () => {
    const rows = [
      makeRow({ isReadFuture: true, isRead: true, yearRead: 2026, allYears: [2026], pseukim: 50 }),
    ];
    const s = computeStats(rows, [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.byYearFuture[2026]).toBeDefined();
    expect(s.byYearFuture[2026]!.aliyot).toBe(1);
  });
});

describe('computeStats — byYear newPseukim / newAliyot', () => {
  it('newPseukim and newAliyot match raw counts when there is no verse overlap', () => {
    // Two non-overlapping aliyot in different years — unique = raw
    const rows = [
      makeRow({ aliyah: 1, pseukim: 10, chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10,
                isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023] }),
      makeRow({ aliyah: 2, pseukim: 8,  chapterStart: 2, verseStart: 1, chapterEnd: 2, verseEnd: 8,
                isReadPast: true, isRead: true, yearRead: 2024, allYears: [2024] }),
    ];
    const s = computeStats(rows, [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.byYear[2023]?.newPseukim).toBe(10);
    expect(s.byYear[2024]?.newPseukim).toBe(8);
    expect(s.byYear[2023]?.newAliyot).toBe(1);
    expect(s.byYear[2024]?.newAliyot).toBe(1);
  });

  it('newPseukim and uniquePseukim deduplicate overlapping aliyot in the same year; pseukim stays raw', () => {
    // aliyah7: ch7:v1–v30 (30 pseukim); maftir: ch7:v21–v30 (10 pseukim, strict subset)
    const aliyah7 = makeRow({ aliyah: 7, pseukim: 30, chapterStart: 7, verseStart: 1,  chapterEnd: 7, verseEnd: 30,
                              isReadPast: true, isRead: true, yearRead: 2024, allYears: [2024] });
    const maftir  = makeRow({ aliyah: 8, pseukim: 10, chapterStart: 7, verseStart: 21, chapterEnd: 7, verseEnd: 30,
                              isReadPast: true, isRead: true, yearRead: 2024, allYears: [2024] });
    const s = computeStats([aliyah7, maftir], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.byYear[2024]?.pseukim).toBe(40);        // raw: 30 + 10
    expect(s.byYear[2024]?.newPseukim).toBe(30);     // globally deduped: maftir's 10 overlap aliyah7
    expect(s.byYear[2024]?.uniquePseukim).toBe(30);  // within-year deduped: same result, maftir doesn't add
    expect(s.byYear[2024]?.newAliyot).toBe(2);       // both aliyot are first-reads
  });

  it('newPseukim attributes overlapping verses to the earlier year', () => {
    // Two separate aliyot covering identical verse ranges in different years (e.g. regular vs double-parsha)
    const row2023 = makeRow({ aliyah: 1, pseukim: 10, chapterStart: 5, verseStart: 1, chapterEnd: 5, verseEnd: 10,
                              isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023] });
    const row2024 = makeRow({ aliyah: 2, pseukim: 10, chapterStart: 5, verseStart: 1, chapterEnd: 5, verseEnd: 10,
                              isReadPast: true, isRead: true, yearRead: 2024, allYears: [2024] });
    const s = computeStats([row2023, row2024], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.byYear[2023]?.newPseukim).toBe(10); // earlier year claims all new pseukim
    expect(s.byYear[2024]?.newPseukim).toBe(0);  // later year: already seen, contributes 0
    expect(s.byYear[2023]?.pseukim).toBe(10);    // raw still counts both
    expect(s.byYear[2024]?.pseukim).toBe(10);
  });

  it('uniquePseukim counts re-reads per year; newPseukim does not', () => {
    // One aliyah read in 2023 with a re-read in 2025 (additional reading)
    const row = makeRow({ aliyah: 1, pseukim: 10, chapterStart: 3, verseStart: 1, chapterEnd: 3, verseEnd: 10,
                          isReadPast: true, isRead: true, yearRead: 2023, allYears: [2023, 2025],
                          hasFuture: true, futDates: ['2025-06-01'] });
    const s = computeStats([row], [], SEFER_ORDER, SEFER_MAP, { ...NO_FILTERS, includeFutureDates: true });
    // raw aliyot includes re-read year
    expect(s.byYear[2023]?.aliyot).toBe(1);
    expect(s.byYear[2025]?.aliyot).toBe(1);
    // newAliyot/newPseukim: first-read year only
    expect(s.byYear[2023]?.newAliyot).toBe(1);
    expect(s.byYear[2025]?.newAliyot).toBe(0);
    expect(s.byYear[2023]?.newPseukim).toBe(10);
    expect(s.byYear[2025]?.newPseukim).toBe(0);   // globally deduped: already seen in 2023
    // uniquePseukim: counts again in re-read year (within-year dedup only)
    expect(s.byYear[2023]?.uniquePseukim).toBe(10);
    expect(s.byYear[2025]?.uniquePseukim).toBe(10); // re-read year counts its own pseukim
  });

  it('bySef uniquePseukim deduplicates overlapping maftir within the same sefer/year; bySef.pseukim stays raw', () => {
    // Same setup as the year-level maftir test above, but checking the per-sefer breakdown
    // used by the chart tooltip (this is the bug: chart was reading raw bySef.pseukim).
    const aliyah7 = makeRow({ aliyah: 7, pseukim: 30, chapterStart: 7, verseStart: 1,  chapterEnd: 7, verseEnd: 30,
                              isReadPast: true, isRead: true, yearRead: 2024, allYears: [2024] });
    const maftir  = makeRow({ aliyah: 8, pseukim: 10, chapterStart: 7, verseStart: 21, chapterEnd: 7, verseEnd: 30,
                              isReadPast: true, isRead: true, yearRead: 2024, allYears: [2024] });
    const s = computeStats([aliyah7, maftir], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.byYear[2024]?.bySef['Genesis']?.pseukim).toBe(40);       // raw: 30 + 10
    expect(s.byYear[2024]?.bySef['Genesis']?.uniquePseukim).toBe(30); // deduped: maftir's 10 overlap aliyah7
  });
});

// ── estimateCompletion ────────────────────────────────────────────────────────

describe('estimateCompletion — insufficient data', () => {
  it('returns null when fewer than 2 rows are read', () => {
    const rows = [makeRow({ isRead: true, orig: '2023-01-01', pseukim: 100 })];
    expect(estimateCompletion(rows, { lookbackYears: null, paceOverride: null })).toBeNull();
  });

  it('returns null when no rows are read', () => {
    expect(estimateCompletion([makeRow()], { lookbackYears: null, paceOverride: null })).toBeNull();
  });
});

describe('estimateCompletion — paceOverride', () => {
  it('uses paceOverride and returns a future completion date', () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      makeRow({ isRead: true, orig: `2023-0${(i % 9) + 1}-01`, pseukim: 100 })
    );
    const result = estimateCompletion(rows, { lookbackYears: null, paceOverride: 500 });
    expect(result).not.toBeNull();
    expect(result!.ratePerYear).toBe(500);
    expect(result!.completion).toBeInstanceOf(Date);
  });
});

describe('estimateCompletion — lookback window', () => {
  it('excludes readings older than the window', () => {
    const recent = makeRow({ isRead: true, orig: '2024-01-01', pseukim: 200 });
    const old    = makeRow({ aliyah: 2, isRead: true, orig: '2020-01-01', pseukim: 50 });
    // With a 2-year window: old row should be excluded → only 1 row in window → returns null
    const result = estimateCompletion([recent, old], { lookbackYears: 2, paceOverride: null });
    expect(result).toBeNull();
  });

  it('includes a reading dated exactly on the lookback boundary (regression: local/UTC date mismatch dropped it a few hours early)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 13, 12, 0, 0)); // "today" = 2026-09-13, local noon
    try {
      const boundary = makeRow({ isRead: true, orig: '2025-09-13', pseukim: 200 }); // exactly 1 year before today
      const recent   = makeRow({ aliyah: 2, isRead: true, orig: '2026-06-01', pseukim: 100 });
      const result = estimateCompletion([boundary, recent], { lookbackYears: 1, paceOverride: null });
      // If the boundary row were excluded, only 1 row would remain in the window and this would be null.
      expect(result).not.toBeNull();
      expect(result!.ratePerYear).toBe(300);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('estimateCompletion — special readings count toward pace', () => {
  const CONFIG = { lookbackYears: 1, paceOverride: null };
  const NO_SPECIALS = { occasionAliyot: [], weekdayAliyot: [], hosafotReadings: [] };
  const withFakeToday = (fn: () => void) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 13, 12, 0, 0));
    try { fn(); } finally { vi.useRealTimers(); }
  };
  const base = () => [
    makeRow({ isRead: true, orig: '2025-10-01', pseukim: 100 }),
    makeRow({ aliyah: 2, isRead: true, orig: '2026-03-01', pseukim: 100 }),
  ];

  it('does not double count pseukim already read as a standard aliyah', () => {
    withFakeToday(() => {
      const oa = makeOA({ sefer: 'Genesis', chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 31, pseukim: 31, isReadPast: true, isRead: true, orig: '2026-02-01' });
      const without = estimateCompletion(base(), CONFIG, undefined, SEFER_MAP, []);
      const withOA  = estimateCompletion(base(), CONFIG, undefined, SEFER_MAP, datedSpecialReads({ ...NO_SPECIALS, occasionAliyot: [oa] }));
      expect(withOA!.ratePerYear).toBe(without!.ratePerYear);
    });
  });

  it('ignores special readings older than the lookback window', () => {
    withFakeToday(() => {
      const wa = makeWA({ sefer: 'Genesis', chapterStart: 10, verseStart: 1, chapterEnd: 10, verseEnd: 6, pseukim: 6, isReadPast: true, dateRead: '2020-01-01' });
      const without = estimateCompletion(base(), CONFIG, undefined, SEFER_MAP, []);
      const withWA  = estimateCompletion(base(), CONFIG, undefined, SEFER_MAP, datedSpecialReads({ ...NO_SPECIALS, weekdayAliyot: [wa] }));
      expect(withWA!.ratePerYear).toBe(without!.ratePerYear);
    });
  });
});

describe('datedSpecialReads', () => {
  const NONE = { occasionAliyot: [], weekdayAliyot: [], hosafotReadings: [] };

  it('keeps done and scheduled items, using orig for occasions and dateRead for weekday/hosafot', () => {
    const past   = makeOA({ isReadPast: true, orig: '2026-01-01' });
    const future = makeOA({ isReadPast: false, isReadFuture: true, orig: '2027-01-01' });
    const wa     = makeWA({ isReadPast: true, dateRead: '2026-02-02' });
    const hr     = makeHosafah({ isReadPast: true, dateRead: '2026-03-03' });
    const out = datedSpecialReads({ occasionAliyot: [past, future], weekdayAliyot: [wa], hosafotReadings: [hr] });
    expect(out.map(x => x.date)).toEqual(['2026-01-01', '2027-01-01', '2026-02-02', '2026-03-03']);
  });

  it('skips unread items', () => {
    const unread = makeOA({ orig: '' });
    expect(datedSpecialReads({ ...NONE, occasionAliyot: [unread] })).toEqual([]);
  });

  it('skips coversAliyahId occasion items (the standard aliyah already carries their date)', () => {
    const covered = makeOA({ isReadPast: true, orig: '2026-01-01', coversAliyahId: 327 });
    expect(datedSpecialReads({ ...NONE, occasionAliyot: [covered] })).toEqual([]);
  });
});

describe('estimateCompletion — scheduled readings count toward pace', () => {
  const CONFIG = { lookbackYears: 1, paceOverride: null };
  const NO_SPECIALS = { occasionAliyot: [], weekdayAliyot: [], hosafotReadings: [] };
  const withToday = (date: Date, fn: () => void) => {
    vi.useFakeTimers();
    vi.setSystemTime(date);
    try { fn(); } finally { vi.useRealTimers(); }
  };
  const TODAY = new Date(2026, 8, 13, 12, 0, 0); // 2026-09-13, 347 days after 2025-10-01
  // Two done aliyot (100 pseukim each), first on 2025-10-01.
  const done = () => [
    makeRow({ isRead: true, isReadPast: true, orig: '2025-10-01', pseukim: 100 }),
    makeRow({ aliyah: 2, isRead: true, isReadPast: true, orig: '2026-03-01', pseukim: 100 }),
  ];
  const scheduledRow = (date: string, aliyah = 3) => makeRow({ aliyah, isRead: true, isReadFuture: true, orig: date, pseukim: 100 });
  const scheduledWA  = (date: string, chapter = 3) => makeWA({ sefer: 'Genesis', chapterStart: chapter, verseStart: 1, chapterEnd: chapter, verseEnd: 100, pseukim: 100, isReadFuture: true, dateRead: date });

  it('credits the scheduled pseukim over the days from the first reading to today', () => {
    withToday(TODAY, () => {
      const result = estimateCompletion([...done(), scheduledRow('2026-10-13')], CONFIG, undefined, SEFER_MAP, []);
      expect(result!.ratePerYear).toBe(Math.round(300 / 347 * 365.25));
    });
  });

  it('treats a scheduled special reading exactly like a scheduled standard aliyah', () => {
    withToday(TODAY, () => {
      const viaStandard = estimateCompletion([...done(), scheduledRow('2026-10-13')], CONFIG, undefined, SEFER_MAP, []);
      const viaSpecial  = estimateCompletion(done(), CONFIG, undefined, SEFER_MAP, datedSpecialReads({ ...NO_SPECIALS, weekdayAliyot: [scheduledWA('2026-10-13')] }));
      expect(viaSpecial!.ratePerYear).toBe(viaStandard!.ratePerYear);
    });
  });

  it('a far-future scheduled reading adds only its own pseukim; it does not stretch the span', () => {
    withToday(TODAY, () => {
      const result = estimateCompletion([...done(), scheduledRow('2027-09-15')], CONFIG, undefined, SEFER_MAP, []);
      expect(result!.ratePerYear).toBe(Math.round(300 / 347 * 365.25));
    });
  });

  it('gives the same pace whether a reading is scheduled or already done (so nothing jumps when its day arrives)', () => {
    withToday(TODAY, () => {
      const asScheduled = estimateCompletion([...done(), scheduledRow('2026-09-13')], CONFIG, undefined, SEFER_MAP, []);
      const asDone      = estimateCompletion([...done(), { ...scheduledRow('2026-09-13'), isReadFuture: false, isReadPast: true }], CONFIG, undefined, SEFER_MAP, []);
      expect(asDone!.ratePerYear).toBe(asScheduled!.ratePerYear);

      const specialScheduled = estimateCompletion(done(), CONFIG, undefined, SEFER_MAP, datedSpecialReads({ ...NO_SPECIALS, weekdayAliyot: [scheduledWA('2026-09-13')] }));
      const specialDone      = estimateCompletion(done(), CONFIG, undefined, SEFER_MAP, datedSpecialReads({ ...NO_SPECIALS, weekdayAliyot: [{ ...scheduledWA('2026-09-13'), isReadFuture: false, isReadPast: true }] }));
      expect(specialDone!.ratePerYear).toBe(specialScheduled!.ratePerYear);
    });
  });

  it('does not double count a scheduled special reading over pseukim already read as a standard aliyah', () => {
    withToday(TODAY, () => {
      const overlapping = makeWA({ sefer: 'Genesis', chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 50, pseukim: 50, isReadFuture: true, dateRead: '2026-10-13' });
      const without = estimateCompletion(done(), CONFIG, undefined, SEFER_MAP, []);
      const withWA  = estimateCompletion(done(), CONFIG, undefined, SEFER_MAP, datedSpecialReads({ ...NO_SPECIALS, weekdayAliyot: [overlapping] }));
      expect(withWA!.ratePerYear).toBe(without!.ratePerYear);
    });
  });

  it('returns null when every reading in the window is still scheduled', () => {
    withToday(TODAY, () => {
      const rows = [scheduledRow('2026-10-13'), scheduledRow('2026-11-13', 4)];
      expect(estimateCompletion(rows, CONFIG, undefined, SEFER_MAP, [])).toBeNull();
    });
  });
});

describe('estimateCompletion — maftir pseukim deduplication', () => {
  it('does not double-count overlapping maftir pseukim in the reading rate', () => {
    // aliyah 7: ch7:v1-30; aliyah 2: ch2:v1-100; maftir: ch7:v21-30 (subset of aliyah 7)
    const aliyah7 = makeRow({ aliyah: 7, isRead: true, orig: '2023-01-01', pseukim: 30 });
    const aliyah2 = makeRow({ aliyah: 2, isRead: true, orig: '2024-01-01', pseukim: 100 });
    const maftir  = makeRow({ aliyah: 8, isRead: true, orig: '2023-06-01', pseukim: 10,
                              chapterStart: 7, verseStart: 21, chapterEnd: 7, verseEnd: 30 });
    const withMaftir    = estimateCompletion([aliyah7, aliyah2, maftir], { lookbackYears: null, paceOverride: null });
    const withoutMaftir = estimateCompletion([aliyah7, aliyah2],         { lookbackYears: null, paceOverride: null });
    expect(withMaftir).not.toBeNull();
    expect(withMaftir!.ratePerYear).toBe(withoutMaftir!.ratePerYear);
  });

  it('overlapping maftir pseukim reduce remaining proportionally', () => {
    // aliyah 7: ch7:v1-100 (unread); maftir: ch7:v1-50 (read, first half of aliyah 7)
    // unique total = 100, unique read = 50, remaining = 50
    const r1     = makeRow({ aliyah: 7, pseukim: 100 });
    const maftir = makeRow({ aliyah: 8, pseukim: 50, isRead: true, orig: '2023-06-01',
                             chapterStart: 7, verseStart: 1, chapterEnd: 7, verseEnd: 50 });
    const result = estimateCompletion([r1, maftir], { lookbackYears: null, paceOverride: 200 });
    expect(result).not.toBeNull();
    expect(result!.remaining).toBe(50);
  });
});

describe('estimateCompletion — zero / negative rate', () => {
  it('returns null when paceOverride is 0 (treated as no override, falls through to insufficient history)', () => {
    // paceOverride <= 0 means "use history"; with only 1 read row → null
    const rows = [makeRow({ isRead: true, orig: '2023-06-01', pseukim: 100 })];
    expect(estimateCompletion(rows, { lookbackYears: null, paceOverride: 0 })).toBeNull();
  });

  it('returns null when paceOverride is negative', () => {
    const rows = [makeRow({ isRead: true, orig: '2023-06-01', pseukim: 100 })];
    expect(estimateCompletion(rows, { lookbackYears: null, paceOverride: -100 })).toBeNull();
  });
});

// ── remainingPseukim (Forecast.tsx target-year calculator) ────────────────────

describe('remainingPseukim', () => {
  it('is standard total minus standard read when there are no special pseukim', () => {
    const r1 = makeRow({ pseukim: 100, isRead: true });
    const r2 = makeRow({ aliyah: 2, pseukim: 100 });
    const remaining = remainingPseukim([r1, r2], { specialTotalPseukim: 0, specialReadPseukim: 0, specialFuturePseukim: 0 });
    expect(remaining).toBe(100);
  });

  it('subtracts read and scheduled special pseukim and adds specialTotalPseukim, matching estimateCompletion.remaining', () => {
    const r1 = makeRow({ pseukim: 100, isRead: true, orig: '2023-01-01' });
    const r2 = makeRow({ aliyah: 2, pseukim: 100 });
    const stats = { specialTotalPseukim: 50, specialReadPseukim: 20, specialFuturePseukim: 10 };
    const remaining = remainingPseukim([r1, r2], stats);
    // (200 standard + 50 special) - (100 standard read + 20 special read + 10 special scheduled) = 120
    expect(remaining).toBe(120);

    const forecastResult = estimateCompletion([r1, r2], { lookbackYears: null, paceOverride: 200 }, stats);
    expect(forecastResult!.remaining).toBe(remaining);
  });

  // A0 regression: ALIYOT_SQL's `orig` COALESCE has no date filter on its holiday-coverage
  // branches, so a *future*-dated occasion reading that fully covers a standard aliyah still
  // sets that aliyah's `orig` — giving it isRead: true, isReadFuture: true (mapRow). Those
  // verses then land in buildVerseKeySets' readKeys via r.isRead, AND get credited a second
  // time to specialFuturePseukim by creditFutureKeys, which only skipped already-read keys.
  // estimateCompletionFromStats sums specialReadPseukim + specialFuturePseukim into the same
  // "already accounted for" bucket remainingPseukim subtracts, so the double credit silently
  // halved the reported remaining pseukim while the reading was future-dated — and the
  // estimate visibly "jumped" back to correct once the date passed and specialFuturePseukim
  // stopped applying. remainingPseukim must report the same value regardless of which side of
  // today the covering reading's date falls on.
  it('does not double-count a future-dated occasion reading that fully covers a standard aliyah (A0)', () => {
    const stdFuture = makeRow({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, pseukim: 10, isRead: true, isReadFuture: true, orig: '2999-01-01' });
    const oaFuture  = makeOA({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, pseukim: 10, isRead: true, isReadFuture: true, orig: '2999-01-01' });
    const statsFuture = computeStats([stdFuture], [oaFuture], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    const remainingFuture = remainingPseukim([stdFuture], statsFuture);

    const stdPast = makeRow({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, pseukim: 10, isRead: true, isReadPast: true, orig: '2020-01-01' });
    const oaPast  = makeOA({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, pseukim: 10, isRead: true, isReadPast: true, orig: '2020-01-01' });
    const statsPast = computeStats([stdPast], [oaPast], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    const remainingPast = remainingPseukim([stdPast], statsPast);

    expect(remainingFuture).toBe(remainingPast);
    expect(remainingFuture).toBe(0); // fully covered either way — nothing left in this aliyah
  });
});

// ── maftir (aliyah 8) ─────────────────────────────────────────────────────────

describe('computeStats — maftir (aliyah 8)', () => {
  // aliyah 7: ch7:v1-30; maftir: ch7:v21-30 (last 10 verses, a strict subset)
  const aliyah7Read = () => makeRow({ aliyah: 7, pseukim: 30, isRead: true, isReadPast: true, yearRead: 2024, allYears: [2024], orig: '2024-01-01' });
  const maftirRead  = () => makeRow({ aliyah: 8, pseukim: 10, chapterStart: 7, verseStart: 21, chapterEnd: 7, verseEnd: 30, isRead: true, isReadPast: true, yearRead: 2024, allYears: [2024], orig: '2024-01-01' });

  it('counts maftir as a separate aliyah; overlapping pseukim are deduplicated', () => {
    const s = computeStats([aliyah7Read(), maftirRead()], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.totalAliyot).toBe(2);
    expect(s.totalPseukim).toBe(30);   // maftir's 10 are already inside aliyah 7's 30
    expect(s.readAliyot).toBe(2);
    expect(s.readPseukim).toBe(30);
  });

  it('counts maftir in totalAliyot even when unread; pseukim still deduplicated', () => {
    const s = computeStats([makeRow({ aliyah: 7, pseukim: 30 }), makeRow({ aliyah: 8, pseukim: 10, chapterStart: 7, verseStart: 21, chapterEnd: 7, verseEnd: 30 })], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.totalAliyot).toBe(2);
    expect(s.totalPseukim).toBe(30);
    expect(s.readAliyot).toBe(0);
    expect(s.readPseukim).toBe(0);
  });

  it('counts maftir in committedAliyot; overlapping committedPseukim deduplicated', () => {
    const s = computeStats([aliyah7Read(), maftirRead()], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.committedAliyot).toBe(2);
    expect(s.committedPseukim).toBe(30);
  });

  it('counts maftir in byYear aliyot; chart pseukim use raw row values (not deduplicated)', () => {
    const s = computeStats([aliyah7Read(), maftirRead()], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.byYear[2024]?.aliyot).toBe(2);
    expect(s.byYear[2024]?.pseukim).toBe(40);  // 30 + 10 raw, chart is an activity metric
  });

  it('includes maftir in filteredRows', () => {
    const s = computeStats([aliyah7Read(), maftirRead()], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.filteredRows).toHaveLength(2);
  });

  it('includes maftir rereadCount in totals', () => {
    const a7 = aliyah7Read();
    const m  = { ...maftirRead(), rereadCount: 3 };
    const s = computeStats([a7, m], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.rereadCount).toBe(3);
  });
});

// ── special/occasion pseukim ──────────────────────────────────────────────────

function makeOA(overrides: Partial<MappedOccasionAliyah> = {}): MappedOccasionAliyah {
  return {
    id: 1, occasionId: 1, occasion: 'פסח', occasionEn: 'Pesach Day 1',
    category: 'yom_tov', aliyahKey: '1', isShabbatVariant: false,
    parshaId: 1, parsha: 'בא', parshaEn: 'Bo',
    sefer: 'Genesis', seferEn: 'Genesis', seferColor: '#000',
    pseukim: 10, chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10,
    coversAliyahId: null, orig: '', allDates: [], readCount: 0,
    isRead: false, isReadPast: false, isReadFuture: false, hasFuture: false, partialOrig: '', futurePartialOrig: '', isCoveredPast: false,
    ...overrides,
  };
}

describe('computeStats — special/occasion pseukim', () => {
  it('skips oa when coversAliyahId is set, even if read', () => {
    const oa = makeOA({ coversAliyahId: 5, isReadPast: true, isRead: true });
    const s = computeStats([], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(0);
  });

  it('skips oa from specialTotal but credits read pseukim when std contains oa and std is unread (direction 1)', () => {
    // std: ch1:1–1:10 (unread); oa: ch1:3–1:7 (read, fully inside std)
    // oa pseukim are already in the standard total, so specialTotal stays 0
    // but std wasn't fully read — partial credit flows into specialRead
    const std = makeRow({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10 });
    const oa  = makeOA({ chapterStart: 1, verseStart: 3, chapterEnd: 1, verseEnd: 7, isReadPast: true, isRead: true });
    const s = computeStats([std], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(5); // only the exact unread overlapping pseukim
  });

  it('skips oa from both total and read when oa fully contains std and std is already read (direction 2)', () => {
    // std: ch1:3–1:7, isRead=true (SQL marks it read when oa fully contains it)
    // oa: ch1:1–1:10; std readPseukim already captured — skip specialRead too
    const std = makeRow({ chapterStart: 1, verseStart: 3, chapterEnd: 1, verseEnd: 7, isRead: true, isReadPast: true, orig: '2024-01-01' });
    const oa  = makeOA({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, isReadPast: true, isRead: true });
    const s = computeStats([std], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(0);
  });

  it('does NOT double-count oa that straddles left boundary of standard aliyah', () => {
    // std: ch1:5–1:10 (unread, 10 pseukim); oa: ch1:3–1:8 (6 pseukim, read)
    // oa starts before std and ends inside it — partial overlap.
    // Old code missed this (used full-containment check) and counted oa in specialTotal.
    const std = makeRow({ chapterStart: 1, verseStart: 5, chapterEnd: 1, verseEnd: 10 });
    const oa  = makeOA({ chapterStart: 1, verseStart: 3, chapterEnd: 1, verseEnd: 8, pseukim: 6, isReadPast: true, isRead: true });
    const s = computeStats([std], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialTotalPseukim).toBe(0);  // overlap detected — excluded from special total
    expect(s.specialReadPseukim).toBe(4);   // only 1:5-1:8 overlap the unread standard range
  });

  it('does NOT double-count oa that straddles right boundary of standard aliyah', () => {
    // std: ch1:1–1:5 (unread, 10 pseukim); oa: ch1:3–1:8 (6 pseukim, read)
    // oa starts inside std and extends past it — partial overlap.
    const std = makeRow({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 5 });
    const oa  = makeOA({ chapterStart: 1, verseStart: 3, chapterEnd: 1, verseEnd: 8, pseukim: 6, isReadPast: true, isRead: true });
    const s = computeStats([std], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(3);
  });

  it('adds to specialTotal but not specialRead when oa is unread', () => {
    const oa = makeOA({ pseukim: 15 }); // isReadPast defaults to false
    const s = computeStats([], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialTotalPseukim).toBe(15);
    expect(s.specialReadPseukim).toBe(0);
  });

  it('adds to both specialTotal and specialRead when oa is read and not contained', () => {
    const oa = makeOA({ pseukim: 15, isReadPast: true, isRead: true });
    const s = computeStats([], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialTotalPseukim).toBe(15);
    expect(s.specialReadPseukim).toBe(15);
  });

  it('skips oa when sefer filter excludes its sefer', () => {
    const oa = makeOA({ sefer: 'Exodus', pseukim: 20, isReadPast: true, isRead: true });
    const s = computeStats([], [oa], SEFER_ORDER, SEFER_MAP, { ...NO_FILTERS, sefarim: ['Genesis'] });
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(0);
  });

  it('treats maftir as standard for OA containment; credits OA pseukim that maftir left unread', () => {
    // maftir (aliyah 8, unread) covers ch1:1-10 → those keys are in standardVerseKeys but not readVerseKeys
    // OA covers ch1:1-10 (pseukim: 8, read) → overlaps standard, so not in specialTotal;
    // but the keys are unread standard pseukim → credited via creditOccasionOverlap
    const maftir = makeRow({ aliyah: 8, chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10 });
    const oa     = makeOA({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 8,  pseukim: 8, isReadPast: true, isRead: true });
    const s = computeStats([maftir], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(8);
  });

  it('credits only the unique pseukim when Chol Hamoed overlaps a read Ki Tisa aliyah', () => {
    const unreadBefore = makeRow({
      sefer: 'Exodus', parsha: 'Ki Tisa', aliyah: 5, pseukim: 6,
      chapterStart: 34, verseStart: 4, chapterEnd: 34, verseEnd: 9,
    });
    const readKiTisa = makeRow({
      sefer: 'Exodus', parsha: 'Ki Tisa', aliyah: 6, pseukim: 17,
      chapterStart: 34, verseStart: 10, chapterEnd: 34, verseEnd: 26,
      isRead: true, isReadPast: true, yearRead: 2024, allYears: [2024],
    });
    const cholHamoed = makeOA({
      sefer: 'Exodus', seferEn: 'Exodus', parsha: 'Ki Tisa',
      occasion: 'סוכות חוה"מ', occasionEn: 'Shabbat Chol Hamoed Sukkot',
      pseukim: 7, chapterStart: 34, verseStart: 4, chapterEnd: 34, verseEnd: 10,
      isRead: true, isReadPast: true,
    });
    const s = computeStats([unreadBefore, readKiTisa], [cholHamoed], SEFER_ORDER, SEFER_MAP, NO_FILTERS);

    expect(s.readPseukim).toBe(17);
    expect(s.specialReadPseukim).toBe(6);
    expect(s.specialTotalPseukim).toBe(0);
  });

  it('dedupes occasion pseukim inside a long standard aliyah spanning three chapters', () => {
    const vayera = makeRow({
      sefer: 'Genesis', parsha: 'Vayera', aliyah: 4, pseukim: 40,
      chapterStart: 19, verseStart: 21, chapterEnd: 21, verseEnd: 4,
    });
    const pesach = makeOA({
      sefer: 'Genesis', parsha: 'Vayera', pseukim: 4,
      chapterStart: 21, verseStart: 1, chapterEnd: 21, verseEnd: 4,
      isRead: true, isReadPast: true,
    });
    const s = computeStats([vayera], [pesach], SEFER_ORDER, SEFER_MAP, NO_FILTERS);

    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(4);
  });

  it('specialReadPseukim is passed through to estimateCompletion and reduces remaining', () => {
    // r1 (ch1) and r2 (ch2) are read; OA is in ch3 (no overlap with standard) so it contributes
    // specialTotalPseukim=50 and specialReadPseukim=50.
    // remaining = (totalStd + specialTotal) - (readStd + specialRead) = (200+50) - (200+50) = 0
    const r1 = makeRow({ isRead: true, orig: '2023-01-01', pseukim: 100 });
    const r2 = makeRow({ aliyah: 2, isRead: true, orig: '2024-01-01', pseukim: 100 });
    const oa = makeOA({ chapterStart: 3, verseStart: 1, chapterEnd: 3, verseEnd: 10, pseukim: 50, isReadPast: true, isRead: true });
    const stats = computeStats([r1, r2], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    const result = estimateCompletion([r1, r2], { lookbackYears: null, paceOverride: 200 }, stats);
    expect(result).not.toBeNull();
    expect(result!.remaining).toBe(0);

    // Same special pseukim must also feed the pace (no paceOverride, which would bypass
    // computeReadingRate): 200 standard + 50 special verses read, vs 200 standard alone.
    const oaRead = { ...oa, orig: '2024-06-01' };
    const config = { lookbackYears: null, paceOverride: null };
    const paceWithout = estimateCompletion([r1, r2], config, undefined, SEFER_MAP, []);
    const paceWith    = estimateCompletion([r1, r2], config, undefined, SEFER_MAP, datedSpecialReads({ occasionAliyot: [oaRead], weekdayAliyot: [], hosafotReadings: [] }));
    expect(paceWith!.ratePerYear).toBeGreaterThan(paceWithout!.ratePerYear);
  });
});

// ── hosafot pseukim ───────────────────────────────────────────────────────────

function makeHR(overrides: Partial<MappedHosafah> = {}): MappedHosafah {
  return {
    id: 1, sefer: 'Genesis',
    parshaId1: null, parshaId2: null, occasionId: null,
    isDoubleParsha: false,
    chapterStart: 2, verseStart: 1, chapterEnd: 2, verseEnd: 10,
    pseukim: 10, dateRead: '2024-03-01',
    note: '', location: '',
    parsha1: '', parsha1En: '', parsha2: null, parsha2En: null,
    occasion: null, occasionEn: null,
    isReadPast: true, partialOrig: '', futurePartialOrig: '', isCoveredPast: false,
    ...overrides,
    isReadFuture: overrides.isReadFuture ?? false,
  };
}

describe('computeStats — hosafot pseukim', () => {
  it('credits full pseukim when hosafah does not overlap any standard aliyah', () => {
    // hosafah in ch3, standard aliyot in ch1 — no overlap
    const hr = makeHR({ chapterStart: 3, verseStart: 1, chapterEnd: 3, verseEnd: 8, pseukim: 8 });
    const s = computeStats([], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS, [], [hr]);
    expect(s.specialTotalPseukim).toBe(8);
    expect(s.specialReadPseukim).toBe(8);
  });

  it('adds to specialTotal but not specialRead when hosafah is unread and outside standard', () => {
    const hr = makeHR({ chapterStart: 3, verseStart: 1, chapterEnd: 3, verseEnd: 8, pseukim: 8, isReadPast: false, dateRead: '2099-01-01' });
    const s = computeStats([], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS, [], [hr]);
    expect(s.specialTotalPseukim).toBe(8);
    expect(s.specialReadPseukim).toBe(0);
  });

  it('does not double-count hosafah that fully overlaps a read standard aliyah', () => {
    const std = makeRow({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, isRead: true, isReadPast: true, orig: '2024-01-01' });
    const hr  = makeHR({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, pseukim: 10 });
    const s = computeStats([std], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS, [], [hr]);
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(0); // already counted in standard readPseukim
  });

  it('credits only unique pseukim when hosafah partially overlaps an unread standard aliyah', () => {
    // std: ch1:5–1:10 (unread); hosafah: ch1:1–1:7 (read, 7 pseukim)
    // overlap is ch1:5–1:7 (3 pseukim) — those get credited; ch1:1–1:4 (4 pseukim) outside standard
    // Since hosafah overlaps standard, it goes through creditHosafahOverlap — no specialTotal credit
    const std = makeRow({ chapterStart: 1, verseStart: 5, chapterEnd: 1, verseEnd: 10 });
    const hr  = makeHR({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 7, pseukim: 7 });
    const s = computeStats([std], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS, [], [hr]);
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(3); // only ch1:5–1:7 (3 pseukim) credited
  });

  it('does not double-count hosafah when same verses already credited via standard Shabbat', () => {
    // std ch1:1–1:10 is read; hosafah also covers ch1:1–1:10
    const std = makeRow({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, isRead: true, isReadPast: true, orig: '2024-01-01' });
    const hr  = makeHR({ chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10, pseukim: 10 });
    const s = computeStats([std], [], SEFER_ORDER, SEFER_MAP, NO_FILTERS, [], [hr]);
    expect(s.specialReadPseukim).toBe(0);
  });

  it('skips hosafah when sefer filter excludes its sefer', () => {
    const hr = makeHR({ sefer: 'Exodus', chapterStart: 3, verseStart: 1, chapterEnd: 3, verseEnd: 5, pseukim: 5 });
    const s = computeStats([], [], SEFER_ORDER, SEFER_MAP, { ...NO_FILTERS, sefarim: ['Genesis'] }, [], [hr]);
    expect(s.specialTotalPseukim).toBe(0);
    expect(s.specialReadPseukim).toBe(0);
  });
});

// ── countPseukim ──────────────────────────────────────────────────────────────

// Small fixture: ch1=10 verses, ch2=8 verses, ch3=15 verses
const CV = [10, 8, 15];

describe('countPseukim — single chapter', () => {
  it('returns ve - vs + 1 when cs === ce', () => {
    expect(countPseukim(CV, 1, 3, 1, 7)).toBe(5); // ch1 v3–v7
  });

  it('returns 1 for a single verse', () => {
    expect(countPseukim(CV, 2, 4, 2, 4)).toBe(1);
  });

  it('returns the full chapter when vs=1 and ve=max', () => {
    expect(countPseukim(CV, 2, 1, 2, 8)).toBe(8);
  });
});

describe('countPseukim — multi-chapter', () => {
  it('sums partial first chapter + full middle + partial last', () => {
    // ch1: v6–v10 = 5; ch2: v1–v8 = 8; ch3: v1–v5 = 5 → total 18
    expect(countPseukim(CV, 1, 6, 3, 5)).toBe(18);
  });

  it('handles two adjacent chapters', () => {
    // ch1: v8–v10 = 3; ch2: v1–v3 = 3 → total 6
    expect(countPseukim(CV, 1, 8, 2, 3)).toBe(6);
  });
});

describe('countPseukim — missing chapter data', () => {
  it('returns null when chapterVerses is empty', () => {
    expect(countPseukim([], 1, 1, 2, 5)).toBeNull();
  });

  it('returns null when a mid-range chapter is not in the array', () => {
    // CV only has 3 chapters; requesting ch4 should return null
    expect(countPseukim(CV, 3, 1, 4, 5)).toBeNull();
  });
});

// ── computeRing ───────────────────────────────────────────────────────────────

function makeRingItem(overrides: Partial<{ sefer: string; isReadPast: boolean; isCoveredPast: boolean; isReadFuture: boolean }> = {}) {
  return { sefer: 'Genesis', isReadPast: false, isCoveredPast: false, isReadFuture: false, ...overrides };
}

describe('computeRing — no sefer filter', () => {
  it('returns zeros for empty items', () => {
    const r = computeRing([], []);
    expect(r).toEqual({ total: 0, read: 0, commit: 0, pct: 0, cPct: 0 });
  });

  it('counts isReadPast as read', () => {
    const items = [makeRingItem({ isReadPast: true }), makeRingItem()];
    const r = computeRing(items, []);
    expect(r.total).toBe(2);
    expect(r.read).toBe(1);
    expect(r.pct).toBeCloseTo(50);
  });

  it('counts isCoveredPast as read', () => {
    const items = [makeRingItem({ isCoveredPast: true }), makeRingItem()];
    const r = computeRing(items, []);
    expect(r.read).toBe(1);
  });

  it('counts isReadFuture (not already read/covered) as committed but not read', () => {
    const items = [
      makeRingItem({ isReadPast: true }),
      makeRingItem({ isReadFuture: true }),
      makeRingItem(),
    ];
    const r = computeRing(items, []);
    expect(r.read).toBe(1);
    expect(r.commit).toBe(2);
    expect(r.cPct).toBeCloseTo(200 / 3);
  });

  it('does not double-count future that is also past', () => {
    const items = [makeRingItem({ isReadPast: true, isReadFuture: true })];
    const r = computeRing(items, []);
    expect(r.read).toBe(1);
    expect(r.commit).toBe(1);
  });

  it('does not double-count future that is also coveredPast', () => {
    const items = [makeRingItem({ isCoveredPast: true, isReadFuture: true })];
    const r = computeRing(items, []);
    expect(r.read).toBe(1);
    expect(r.commit).toBe(1);
  });
});

describe('computeRing — with sefer filter', () => {
  it('filters out items not in the seferFilter', () => {
    const items = [
      makeRingItem({ sefer: 'Genesis', isReadPast: true }),
      makeRingItem({ sefer: 'Exodus',  isReadPast: true }),
    ];
    const r = computeRing(items, ['Genesis']);
    expect(r.total).toBe(1);
    expect(r.read).toBe(1);
  });

  it('returns zeros when filter matches nothing', () => {
    const items = [makeRingItem({ sefer: 'Genesis', isReadPast: true })];
    const r = computeRing(items, ['Exodus']);
    expect(r).toEqual({ total: 0, read: 0, commit: 0, pct: 0, cPct: 0 });
  });
});

// ── double-parsha pair aggregation (DoubleParshaGrid.tsx) ──────────────────────

const DP_ALIYOT = [1, 2, 3, 4, 5, 6, 7];

describe('combined aliyah made of several regular aliyot', () => {
  // AB aliyah 2 = A aliyot 3, 4 and 5.
  const aliyah = (n: number, directOrig: string, over = {}) => makeRow({ aliyah: n, directOrig, isReadPast: directOrig !== '' && directOrig < '2099', ...over });

  it.each([
    ['all three read individually',                ['2024-01-06', '2024-01-06', '2024-01-06'], '2024-01-06'],
    ['read individually on different days',        ['2024-01-06', '2025-03-01', '2024-05-04'], '2025-03-01'],
    ['one read individually, two in the double',   ['2024-01-06', '2025-04-05', '2025-04-05'], '2025-04-05'],
  ])('is read: %s, dated when the last part was', (_label, dates, completed) => {
    const rows = dates.map((d, i) => aliyah(i + 3, d));
    expect(pairAliyahState(rows)).toEqual({ date: completed, isReadPast: true, isReadFuture: false });
  });

  // Read type is irrelevant: standalone reads count even though no counted row is a double.
  it('does not depend on the parts having been counted as a double', () => {
    const rows = [3, 4, 5].map(n => aliyah(n, '2024-01-06', { doubleDates: [] }));
    expect(isAliyahRead(rows)).toBe(true);
  });

  it('is only partial while one part is unread', () => {
    const rows = [aliyah(3, '2025-04-05', { doubleDates: ['2025-04-05'] }), aliyah(4, ''), aliyah(5, '')];
    expect(isAliyahRead(rows)).toBe(false);
    expect(isAliyahPartial(rows)).toBe(true);
  });

  it('is scheduled when the last part is still ahead', () => {
    const rows = [aliyah(3, '2024-01-06'), aliyah(4, '2099-01-01'), aliyah(5, '2099-01-01')];
    expect(pairAliyahState(rows)).toEqual({ date: '2099-01-01', isReadPast: false, isReadFuture: true });
  });
});

describe('isAliyahRead / isAliyahPartial', () => {
  it('is read when every regular aliyah in it has been read', () => {
    const rows = [makeRow({ directOrig: '2024-01-01', isReadPast: true })];
    expect(isAliyahRead(rows)).toBe(true);
    expect(isAliyahPartial(rows)).toBe(false);
  });

  it('an aliyah that is only scheduled (future) does not count as read', () => {
    const rows = [makeRow({ directOrig: '2099-01-01', isReadFuture: true })];
    expect(isAliyahRead(rows)).toBe(false);
  });

  it('is partial when unread but has a past reading or partialOrig, and not fully read', () => {
    expect(isAliyahPartial([makeRow({ isReadPast: true })])).toBe(true);
    expect(isAliyahPartial([makeRow({ partialOrig: '2024-01-01' })])).toBe(true);
    expect(isAliyahPartial([makeRow()])).toBe(false);
  });

  it('fully read takes precedence over partial', () => {
    const rows = [makeRow({ directOrig: '2024-01-01', isReadPast: true, partialOrig: '2024-01-01' })];
    expect(isAliyahRead(rows)).toBe(true);
    expect(isAliyahPartial(rows)).toBe(false);
  });
});

describe('countReadAliyot / computePairTotalPseukim / computePairReadPseukim', () => {
  it('counts only combined aliyot marked read, and sums pseukim across all rows in the pair', () => {
    const pairRows: Record<number, ReturnType<typeof makeRow>[]> = {
      1: [makeRow({ combinedAliyah: 1, pseukim: 10, directOrig: '2024-01-01', isReadPast: true })],
      2: [makeRow({ combinedAliyah: 2, pseukim: 20 })],
    };
    expect(countReadAliyot(pairRows, DP_ALIYOT)).toBe(1);
    expect(computePairTotalPseukim(pairRows, DP_ALIYOT)).toBe(30);
    expect(computePairReadPseukim(pairRows, DP_ALIYOT)).toBe(10);
  });

  it('sums pseukim across multiple rows sharing one combined aliyah (e.g. split verse ranges)', () => {
    const pairRows: Record<number, ReturnType<typeof makeRow>[]> = {
      1: [
        makeRow({ combinedAliyah: 1, pseukim: 4, directOrig: '2024-01-01', isReadPast: true }),
        makeRow({ combinedAliyah: 1, pseukim: 6, directOrig: '2024-01-01', isReadPast: true }),
      ],
    };
    expect(computePairTotalPseukim(pairRows, DP_ALIYOT)).toBe(10);
    expect(computePairReadPseukim(pairRows, DP_ALIYOT)).toBe(10);
  });

  it('missing combined aliyot (no rows for that slot) contribute zero, not an error', () => {
    expect(countReadAliyot({}, DP_ALIYOT)).toBe(0);
    expect(computePairTotalPseukim({}, DP_ALIYOT)).toBe(0);
    expect(computePairReadPseukim({}, DP_ALIYOT)).toBe(0);
  });

  it('a read maftir (combined aliyah 8) never adds to the counted aliyot or pseukim', () => {
    const seventh = { 7: [makeRow({ combinedAliyah: 7, pseukim: 11, directOrig: '2024-01-01', isReadPast: true })] };
    const withMaftir = { ...seventh, [MAFTIR_ALIYAH]: [makeRow({ combinedAliyah: MAFTIR_ALIYAH, pseukim: 5, directOrig: '2024-01-01', isReadPast: true })] };
    expect(countReadAliyot(withMaftir, DP_ALIYOT)).toBe(countReadAliyot(seventh, DP_ALIYOT));
    expect(computePairTotalPseukim(withMaftir, DP_ALIYOT)).toBe(11);
    expect(computePairReadPseukim(withMaftir, DP_ALIYOT)).toBe(11);
  });
});

describe('pairCoveringRows', () => {
  it('gives the maftir combined aliyah 7\'s rows, and every other aliyah none', () => {
    const pairRows = { 6: [makeRow({ combinedAliyah: 6 })], 7: [makeRow({ combinedAliyah: 7 })], [MAFTIR_ALIYAH]: [makeRow({ combinedAliyah: MAFTIR_ALIYAH })] };
    expect(pairCoveringRows(pairRows, MAFTIR_ALIYAH)).toBe(pairRows[7]);
    expect(pairCoveringRows(pairRows, 7)).toEqual([]);
    expect(pairCoveringRows({}, MAFTIR_ALIYAH)).toEqual([]);
  });
});

// ── effectivePseukimOf / committedPseukimOf ───────────────────────────────────
// Regression coverage: SeferCards.tsx once computed its own "committed" total inline as
// `committedPseukim + specialFuturePseukim`, omitting specialReadPseukim. Since a partial
// holiday reading never marks its underlying standard aliyah as committed (see the
// specialReadPseukim tests above), that left already-read pseukim missing from the
// "committed" bucket — an aliyah's true remaining pseukim gap read as smaller than it
// actually was. All call sites now share these two helpers instead of re-deriving the sum.

describe('committedPseukimOf', () => {
  it('includes specialReadPseukim so committed never falls below effective', () => {
    // std A: ch1:1-10, unread. oa reads ch1:3-1:7 (5 pseukim) => specialReadPseukim=5,
    // but std A's own row is never marked committed (shouldCountCommitted is false).
    // std B: ch2:1-37 (a separate, unrelated future-scheduled aliyah).
    const stdA = makeRow({ aliyah: 1, chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10 });
    const oa   = makeOA({ chapterStart: 1, verseStart: 3, chapterEnd: 1, verseEnd: 7, isReadPast: true, isRead: true });
    const stdB = makeRow({ aliyah: 2, chapterStart: 2, verseStart: 1, chapterEnd: 2, verseEnd: 37, pseukim: 37, isRead: true, isReadFuture: true, orig: '2999-01-01' });

    const s = computeStats([stdA, stdB], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    expect(s.specialReadPseukim).toBe(5);
    expect(s.committedPseukim).toBe(37); // only stdB's future range — the OA credit isn't in here

    const effective = effectivePseukimOf(s);
    const committed = committedPseukimOf(s);
    expect(effective).toBe(5); // 0 read + 5 special-read
    expect(committed).toBe(42); // 37 committed + 5 special-read that a naive sum would drop
    expect(committed).toBeGreaterThanOrEqual(effective);
    expect(committed - effective).toBe(37); // the true remaining gap: stdB's full 37 pseukim
  });

  it('per-sefer bySefer entries need the same fix as the top-level stats', () => {
    const stdA = makeRow({ aliyah: 1, chapterStart: 1, verseStart: 1, chapterEnd: 1, verseEnd: 10 });
    const oa   = makeOA({ chapterStart: 1, verseStart: 3, chapterEnd: 1, verseEnd: 7, isReadPast: true, isRead: true });
    const stdB = makeRow({ aliyah: 2, chapterStart: 2, verseStart: 1, chapterEnd: 2, verseEnd: 37, pseukim: 37, isRead: true, isReadFuture: true, orig: '2999-01-01' });

    const s = computeStats([stdA, stdB], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS);
    const bs = s.bySefer.Genesis!;
    expect(committedPseukimOf(bs) - effectivePseukimOf(bs)).toBe(37);
  });
});

describe('computeStats — yearly pseukim cover every kind of reading', () => {
  // One 100-pasuk aliyah (Genesis 1:1–100), read as a standard aliyah in 2024.
  const standard = makeRow({ isRead: true, isReadPast: true, yearRead: 2024, allYears: [2024] });
  const verses = (from: number, to: number) => ({ chapterStart: 1, verseStart: from, chapterEnd: 1, verseEnd: to, pseukim: to - from + 1 });
  const weekday = (dates: string[], from = 1, to = 10) => makeWA({ ...verses(from, to), dateRead: dates[0]!, allDates: dates });
  const stats = (rows: MappedRow[], weekdays: ReturnType<typeof weekday>[], filters = NO_FILTERS) =>
    computeStats(rows, [], SEFER_ORDER, SEFER_MAP, filters, weekdays);

  it('credits a pasuk to the first year any reading covered it', () => {
    const s = stats([standard], [weekday(['2014-01-13'])]);
    expect(s.byYear[2014]?.newPseukim).toBe(10);
    expect(s.byYear[2024]?.newPseukim).toBe(90);
    expect(s.byYear[2014]?.newAliyot).toBe(0);
    expect(s.byYear[2024]?.newAliyot).toBe(1);
  });

  it('running total of newPseukim matches the overall pseukim read', () => {
    const unread = makeRow();
    const s = stats([unread], [weekday(['2014-01-13', '2025-01-06'])]);
    const total = Object.values(s.byYear).reduce((sum, y) => sum + y.newPseukim, 0);
    expect(total).toBe(effectivePseukimOf(s));
    expect(total).toBe(10);
  });

  it('counts each pasuk once per year, and again in a later year', () => {
    const s = stats([standard], [weekday(['2024-01-15', '2024-03-04', '2025-01-06'])]);
    expect(s.byYear[2024]?.uniquePseukim).toBe(100);
    expect(s.byYear[2024]?.bySef['Genesis']?.uniquePseukim).toBe(100);
    expect(s.byYear[2025]?.uniquePseukim).toBe(10);
    expect(s.byYear[2025]?.aliyot).toBe(0); // aliyot stay standard aliyot only
  });

  it('includes holiday and hosafah readings, on every date', () => {
    const oa: MappedOccasionAliyah = makeOA({ ...verses(1, 10), allDates: ['2023-04-06', '2025-04-13'] });
    const hr = makeHosafah({ ...verses(11, 15), dateRead: '2023-05-06' });
    const s = computeStats([makeRow()], [oa], SEFER_ORDER, SEFER_MAP, NO_FILTERS, [], [hr]);
    expect(s.byYear[2023]?.uniquePseukim).toBe(15);
    expect(s.byYear[2025]?.uniquePseukim).toBe(10);
  });

  it('keeps scheduled readings apart, adding only what the past ones have not covered that year', () => {
    const nextYear = new Date().getFullYear() + 1;
    const done = stats([standard], [weekday([`${nextYear}-01-04`])]);
    expect(done.byYearFuture[nextYear]?.uniquePseukim).toBe(10);
    expect(done.byYear[nextYear]).toBeUndefined();

    const rereadThisYear = makeRow({ isRead: true, isReadPast: true, yearRead: 2024, hasFuture: true, futDates: [`${nextYear}-01-01`] });
    const both = stats([rereadThisYear], [weekday([`${nextYear}-01-04`])], { ...NO_FILTERS, includeFutureDates: true });
    expect(both.byYearFuture[nextYear]?.uniquePseukim ?? 0).toBe(0);
    expect(both.byYear[nextYear]?.uniquePseukim).toBe(100);
  });

  it('applies the year filter to past special readings', () => {
    const s = stats([makeRow()], [weekday(['2014-01-13', '2025-01-06'])], { ...NO_FILTERS, years: [2025] });
    expect(s.byYear[2014]).toBeUndefined();
    expect(s.byYear[2025]?.newPseukim).toBe(10);
  });

  it('leaves out verses outside the standard aliyot', () => {
    const s = stats([makeRow()], [weekday(['2025-01-06'], 101, 110)]);
    expect(s.byYear[2025]?.uniquePseukim).toBe(0);
  });
});
