import type { LocationStat } from '../types/index.js';

/** How many suggestions the location dropdown shows at most. */
export const LOCATION_SUGGESTION_LIMIT = 8;

/**
 * Turns the location stats rows into the list of places to suggest, most-used first.
 * Names are trimmed, blanks are dropped, and spellings that differ only in case ("Shul" /
 * "shul") collapse into one entry: their counts are summed and the most-used spelling wins.
 */
export function knownLocations(stats: LocationStat[]): string[] {
  const byKey = new Map<string, { name: string; nameCount: number; total: number }>();
  for (const { location, count } of stats) {
    const name = location.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const entry = byKey.get(key);
    if (!entry) {
      byKey.set(key, { name, nameCount: count, total: count });
      continue;
    }
    entry.total += count;
    if (count > entry.nameCount) {
      entry.name      = name;
      entry.nameCount = count;
    }
  }
  return [...byKey.values()]
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .map(e => e.name);
}

/**
 * Picks which known locations to suggest for what has been typed so far. Nothing is
 * suggested until at least one character is typed, or once the value exactly matches a
 * known place. Places starting with the search come before ones that merely contain it;
 * both groups keep the most-used-first order of `all`.
 */
export function filterLocations(all: string[], search: string, limit = LOCATION_SUGGESTION_LIMIT): string[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return [];
  const prefix:   string[] = [];
  const contains: string[] = [];
  for (const name of all) {
    const lower = name.toLowerCase();
    if (lower === needle) continue;
    if (lower.startsWith(needle))  prefix.push(name);
    else if (lower.includes(needle)) contains.push(name);
  }
  return [...prefix, ...contains].slice(0, limit);
}
