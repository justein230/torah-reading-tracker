/**
 * A Date's calendar day in LOCAL time, as YYYY-MM-DD. Reading dates are entered as local calendar
 * days, so comparisons against "today" must use this, not toISOString() (UTC), which lands on the
 * wrong day in the evening west of UTC and just after midnight east of it.
 */
export function localDateStr(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The year of a YYYY-MM-DD string. new Date(str) reads it as UTC midnight, so Jan 1 would land in the previous year west of UTC. */
export function yearOf(dateStr: string): number {
  return Number(dateStr.slice(0, 4));
}

/** Whether `value` is a real calendar day written as YYYY-MM-DD. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  // Date.UTC rolls an impossible day over (Feb 30 → Mar 2), so a real one survives the round trip.
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === value;
}

/** Milliseconds from `now` until the next local midnight. */
export function msUntilNextDay(now: Date = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}
