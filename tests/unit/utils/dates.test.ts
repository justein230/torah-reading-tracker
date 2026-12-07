import { afterEach, describe, it, expect, vi } from 'vitest';
import { localDateStr, yearOf, isIsoDate, msUntilNextDay } from '../../../src/utils/dates.js';
import { toDateStr } from '../../../src/utils/format.js';

afterEach(() => { vi.useRealTimers(); });

describe('localDateStr', () => {
  it('formats the local calendar day, zero-padded', () => {
    expect(localDateStr(new Date(2026, 0, 5, 13, 0))).toBe('2026-01-05');
  });

  it('keeps the local day late in the evening and just after midnight (where UTC would differ)', () => {
    expect(localDateStr(new Date(2026, 5, 15, 23, 59))).toBe('2026-06-15');
    expect(localDateStr(new Date(2026, 5, 16, 0, 1))).toBe('2026-06-16');
  });

  it('defaults to now', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 13, 22, 30));
    expect(localDateStr()).toBe('2026-09-13');
  });
});

describe('toDateStr', () => {
  it('uses the local day of a Date, as the entry form creates them at local midnight', () => {
    expect(toDateStr(new Date(2026, 2, 3, 0, 0, 0))).toBe('2026-03-03');
  });

  it('passes strings through (first 10 chars) and maps null to empty', () => {
    expect(toDateStr('2026-03-03T10:00:00')).toBe('2026-03-03');
    expect(toDateStr(null)).toBe('');
  });
});

describe('yearOf', () => {
  it('takes the year from the string, so Jan 1 and Dec 31 never shift with the timezone', () => {
    expect(yearOf('2026-01-01')).toBe(2026);
    expect(yearOf('2026-12-31')).toBe(2026);
  });
});

describe('isIsoDate', () => {
  it.each(['2026-01-01', '2024-02-29', '2011-12-31'])('accepts %s', d => {
    expect(isIsoDate(d)).toBe(true);
  });

  it.each(['2026-02-29', '2026-13-01', '2026-00-10', '2026-1-1', '01/02/2026', '2026-01-01T00:00', '', 'soon', 20260101, null, undefined])('rejects %j', d => {
    expect(isIsoDate(d)).toBe(false);
  });
});

describe('msUntilNextDay', () => {
  it('counts down to local midnight', () => {
    expect(msUntilNextDay(new Date(2026, 8, 13, 23, 59, 0))).toBe(60_000);
    expect(msUntilNextDay(new Date(2026, 8, 13, 0, 0, 0))).toBe(24 * 60 * 60_000);
  });
});
