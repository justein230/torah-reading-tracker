import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoizeByDay } from '../../src/utils/memoizeByDay.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 8, 13, 12, 0));
});
afterEach(() => { vi.useRealTimers(); });

describe('memoizeByDay', () => {
  it('builds once per day, passing that day in', async () => {
    const build = vi.fn(async (today: string) => today);
    const get = memoizeByDay(build);
    expect(await get()).toBe('2026-09-13');
    expect(await get()).toBe('2026-09-13');
    expect(build).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date(2026, 8, 14, 0, 1));
    expect(await get()).toBe('2026-09-14');
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('retries after a failed build', async () => {
    const build = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue('ok');
    const get = memoizeByDay<string>(build);
    await expect(get()).rejects.toThrow('boom');
    expect(await get()).toBe('ok');
  });
});
