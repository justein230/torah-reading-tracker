import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToday } from '../../../src/hooks/useToday.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 8, 13, 23, 59, 0));
});
afterEach(() => { vi.useRealTimers(); });

describe('useToday', () => {
  it('moves to the next day at midnight, and again the night after', () => {
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe('2026-09-13');
    act(() => { vi.advanceTimersByTime(2 * 60_000); });
    expect(result.current).toBe('2026-09-14');
    act(() => { vi.advanceTimersByTime(24 * 60 * 60_000); });
    expect(result.current).toBe('2026-09-15');
  });

  it('re-reads the date when the app becomes visible again, without waiting for the timer', () => {
    const { result } = renderHook(() => useToday());
    act(() => {
      vi.setSystemTime(new Date(2026, 8, 20, 9, 0));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current).toBe('2026-09-20');
  });
});
