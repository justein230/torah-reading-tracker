// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { pickAutofillDate, shiftDate, weekdayReadingDateFor, pickWeekdayAutofillDate,
         weekdaySlotsFor, weekdaySlotsNear } from '../../src/utils/autofillDate.ts';

describe('shiftDate', () => {
  it('moves forward and backward across month and year boundaries', () => {
    expect(shiftDate('2026-01-02', -5)).toBe('2025-12-28');
    expect(shiftDate('2026-02-27', 3)).toBe('2026-03-02');
  });

  it('handles a leap day', () => {
    expect(shiftDate('2024-02-28', 1)).toBe('2024-02-29');
  });

  it('is unaffected by a DST change', () => {
    expect(shiftDate('2026-03-08', 1)).toBe('2026-03-09');
    expect(shiftDate('2026-11-01', -1)).toBe('2026-10-31');
  });
});

describe('pickAutofillDate', () => {
  it('picks the latest date on or before today', () => {
    expect(pickAutofillDate(['2024-03-03', '2025-03-14', '2026-03-03'], '2025-12-01')).toBe('2025-03-14');
  });

  it('treats today itself as past', () => {
    expect(pickAutofillDate(['2025-01-01', '2025-06-01', '2025-09-01'], '2025-06-01')).toBe('2025-06-01');
  });

  it('falls back to the earliest upcoming date when none has happened', () => {
    expect(pickAutofillDate(['2027-03-03', '2026-03-03'], '2025-01-01')).toBe('2026-03-03');
  });

  it('does not depend on input order', () => {
    expect(pickAutofillDate(['2026-01-01', '2024-01-01', '2025-01-01'], '2026-06-01')).toBe('2026-01-01');
  });

  it('returns undefined for no dates', () => {
    expect(pickAutofillDate([], '2026-01-01')).toBeUndefined();
    expect(pickAutofillDate(undefined, '2026-01-01')).toBeUndefined();
  });

  describe('upcoming direction', () => {
    const dates = ['2024-03-03', '2025-03-14', '2026-03-03', '2027-03-23'];

    it('picks the earliest date on or after today', () => {
      expect(pickAutofillDate(dates, '2025-12-01', 'upcoming')).toBe('2026-03-03');
    });

    it('treats today itself as upcoming', () => {
      expect(pickAutofillDate(dates, '2026-03-03', 'upcoming')).toBe('2026-03-03');
    });

    it('falls back to the latest past date when nothing is left', () => {
      expect(pickAutofillDate(dates, '2030-01-01', 'upcoming')).toBe('2027-03-23');
    });

    it('does not depend on input order', () => {
      expect(pickAutofillDate([...dates].reverse(), '2025-12-01', 'upcoming')).toBe('2026-03-03');
    });
  });
});

describe('weekdayReadingDateFor', () => {
  // Shabbat 2026-10-10 → Monday 10-05, Thursday 10-08, previous Shabbat 10-03.
  const none = { morningReadingDates: new Set<string>(), noMinchaDates: new Set<string>() };

  it('uses the Monday before Shabbat in an ordinary week', () => {
    expect(weekdayReadingDateFor('2026-10-10', none)).toBe('2026-10-05');
  });

  it('crosses a month boundary', () => {
    expect(weekdayReadingDateFor('2026-11-07', none)).toBe('2026-11-02');
    expect(weekdayReadingDateFor('2026-10-03', none)).toBe('2026-09-28');
  });

  it('falls to Thursday when Monday morning has its own reading (e.g. Rosh Chodesh)', () => {
    const blockers = { ...none, morningReadingDates: new Set(['2026-10-05']) };
    expect(weekdayReadingDateFor('2026-10-10', blockers)).toBe('2026-10-08');
  });

  it('falls to Shabbat Mincha when Monday and Thursday are both taken', () => {
    const blockers = { ...none, morningReadingDates: new Set(['2026-10-05', '2026-10-08']) };
    expect(weekdayReadingDateFor('2026-10-10', blockers)).toBe('2026-10-03');
  });

  it('is not displaced by a reading that is not a morning Torah reading (erev, Mincha)', () => {
    // Such days are simply absent from morningReadingDates.
    expect(weekdayReadingDateFor('2026-10-10', none)).toBe('2026-10-05');
  });

  it('returns undefined when the Shabbat Mincha fallback is Yom Kippur', () => {
    const blockers = {
      morningReadingDates: new Set(['2024-10-14', '2024-10-17']),
      noMinchaDates:       new Set(['2024-10-12']),
    };
    expect(weekdayReadingDateFor('2024-10-19', blockers)).toBeUndefined();
  });
});

describe('pickWeekdayAutofillDate', () => {
  // Shabbat 2026-10-10 → Monday 10-05, Thursday 10-08, previous Shabbat 10-03.
  const none = { morningReadingDates: new Set<string>(), noMinchaDates: new Set<string>() };
  const shabbatot = ['2025-10-18', '2026-10-17', '2026-10-10'];
  const pick = (today: string, direction: 'recent' | 'upcoming', blockers = none) =>
    pickWeekdayAutofillDate(shabbatot, blockers, today, direction);

  it('gives Monday even when Mincha is the nearest service', () => {
    expect(pick('2026-10-01', 'upcoming')).toBe('2026-10-05');
  });

  it('stays on a week until its Thursday has passed', () => {
    expect(pick('2026-10-08', 'upcoming')).toBe('2026-10-05');
    expect(pick('2026-10-09', 'upcoming')).toBe('2026-10-12');
  });

  it('gives the latest Monday on or before today in the recent direction', () => {
    expect(pick('2026-10-07', 'recent')).toBe('2026-10-05');
    expect(pick('2026-10-04', 'recent')).toBe('2025-10-13');
  });

  it('uses Thursday, then Mincha, when the earlier services are taken', () => {
    const monday = { ...none, morningReadingDates: new Set(['2026-10-05']) };
    expect(pick('2026-10-01', 'upcoming', monday)).toBe('2026-10-08');
    const both = { ...none, morningReadingDates: new Set(['2026-10-05', '2026-10-08']) };
    expect(pick('2026-10-01', 'upcoming', both)).toBe('2026-10-03');
  });

  it('skips a week with every service taken', () => {
    const blockers = { morningReadingDates: new Set(['2026-10-05', '2026-10-08']), noMinchaDates: new Set(['2026-10-03']) };
    expect(pick('2026-10-01', 'upcoming', blockers)).toBe('2026-10-12');
  });

  it('returns undefined for an unknown parsha', () => {
    expect(pickWeekdayAutofillDate(undefined, none, '2026-10-01', 'upcoming')).toBeUndefined();
  });
});

describe('weekdaySlotsFor', () => {
  it('gives Monday, Thursday and the previous Shabbat Mincha, in that order', () => {
    const none = { morningReadingDates: new Set<string>(), noMinchaDates: new Set<string>() };
    expect(weekdaySlotsFor('2026-10-10', none)).toEqual([
      { slot: 'monday',   date: '2026-10-05', displaced: false },
      { slot: 'thursday', date: '2026-10-08', displaced: false },
      { slot: 'mincha',   date: '2026-10-03', displaced: false },
    ]);
  });

  it('marks each displaced service by its own blocker set', () => {
    // A morning reading on the Mincha date doesn't displace Mincha, and vice versa.
    const blockers = {
      morningReadingDates: new Set(['2026-10-08', '2026-10-03']),
      noMinchaDates:       new Set(['2026-10-05']),
    };
    expect(weekdaySlotsFor('2026-10-10', blockers).map(s => s.displaced)).toEqual([false, true, false]);
    expect(weekdaySlotsFor('2026-10-10', { ...blockers, noMinchaDates: new Set(['2026-10-03']) })[2]?.displaced).toBe(true);
  });
});

describe('weekdaySlotsNear', () => {
  const none = { morningReadingDates: new Set<string>(), noMinchaDates: new Set<string>() };
  const shabbatot = ['2025-10-18', '2026-10-17'];
  const mondayOf = (week: ReturnType<typeof weekdaySlotsNear>) => week?.[0]?.date;

  it('returns the week holding the selected date, whatever today is', () => {
    expect(mondayOf(weekdaySlotsNear(shabbatot, none, '2025-10-16', '2026-10-01', 'upcoming'))).toBe('2025-10-13');
  });

  it('otherwise returns the week of the nearest date in the chosen direction', () => {
    expect(mondayOf(weekdaySlotsNear(shabbatot, none, '', '2026-01-01', 'upcoming'))).toBe('2026-10-12');
    expect(mondayOf(weekdaySlotsNear(shabbatot, none, '', '2026-01-01', 'recent'))).toBe('2025-10-13');
  });

  it('ignores a selected date that is only a displaced service', () => {
    const blockers = { ...none, morningReadingDates: new Set(['2025-10-13']) };
    expect(mondayOf(weekdaySlotsNear(shabbatot, blockers, '2025-10-13', '2026-01-01', 'upcoming'))).toBe('2026-10-12');
  });

  it('returns undefined when the parsha has no dates', () => {
    expect(weekdaySlotsNear(undefined, none, '', '2026-01-01', 'upcoming')).toBeUndefined();
  });
});
