import { localDateStr } from './dates.js';

/**
 * Caches an async result for the rest of the local day, so anything derived from "today" in a
 * long-running process stays current. A failed build is not cached; the next call tries again.
 */
export function memoizeByDay<T>(build: (today: string) => Promise<T>): () => Promise<T> {
  let cached: { day: string; result: Promise<T> } | null = null;
  return () => {
    const today = localDateStr();
    if (cached?.day !== today) {
      const entry = { day: today, result: build(today) };
      entry.result.catch(() => { if (cached === entry) cached = null; });
      cached = entry;
    }
    return cached.result;
  };
}
