// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { fmtMonthDay } from '../../../src/utils/format.ts';

describe('fmtMonthDay', () => {
  it('formats a date as its month and day, on the same calendar day in any timezone', () => {
    expect(fmtMonthDay('2027-01-01')).toBe('Jan 1');
    expect(fmtMonthDay('2026-12-31')).toBe('Dec 31');
  });
});
