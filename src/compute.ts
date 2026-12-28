import type { MappedRow, MappedOccasionAliyah, MappedWeekdayAliyah, MappedHosafah, Filters, ForecastConfig, ForecastResult, Stats, SeferStats, SeferMeta, YearEntry } from './types/index.js';
import { daysBetween } from './utils/format.js';
import { localDateStr, yearOf } from './utils/dates.js';
import { partiallyOverlaps, fullyContains, versesOverlap, type VerseRange } from './utils/verseRange.js';
import { MAFTIR_ALIYAH } from './constants.js';

function earliestDate(dates: string[]): string {
  return [...dates].sort((a, b) => a.localeCompare(b))[0] as string;
}

/**
 * One cross-referenced source of overlap dates for a single subject: the source items
 * already filtered down to "same parsha/sefer as the subject and read in the past", plus
 * the overlap predicate this particular (subject kind, source kind) pair uses. The predicate
 * varies deliberately — see the table in each enrich*PartialOrig function below: kinds whose
 * full containment is already captured elsewhere (via ALIYOT_SQL's `orig` COALESCE) use
 * partiallyOverlaps so they don't double up with `orig`; weekday, which has no such SQL
 * branch, uses the looser versesOverlap so a fully-covered aliyah isn't missed entirely.
 */
interface OverlapSource {
  dates: () => string[];
  coversFully: () => boolean;
}

function overlapSource<T extends VerseRange>(
  items: T[],
  matches: (item: T) => boolean,
  overlap: (source: VerseRange, subject: VerseRange) => boolean,
  subject: VerseRange,
  dateOf: (item: T) => string,
): OverlapSource {
  const relevant = items.filter(matches);
  return {
    dates: () => relevant.filter(item => overlap(item, subject)).map(dateOf),
    coversFully: () => relevant.some(item => fullyContains(item, subject)),
  };
}

/** Which readings a pass of enrichOverlapDates treats as its overlap sources: done ('past') or scheduled ('future'). */
type ReadState = { isReadPast: boolean; isReadFuture: boolean };
type IsSourceRead = (item: ReadState) => boolean;

const isReadInPast: IsSourceRead   = item => item.isReadPast;
const isReadInFuture: IsSourceRead = item => item.isReadFuture && !item.isReadPast;

/**
 * Shared assembly for the four enrich*PartialOrig functions: for each subject not already
 * fully read, gathers overlap dates and full-containment coverage from its cross-referenced
 * sources, then stamps partialOrig (earliest past overlap date), isCoveredPast (fully covered
 * by some past reading) and futurePartialOrig (earliest overlap date among scheduled,
 * not-yet-read readings) onto it. Skips (returns unchanged) subjects the skip guard flags —
 * already read, or without a real verse range.
 */
function enrichOverlapDates<S extends VerseRange & { partialOrig: string; futurePartialOrig: string; isCoveredPast: boolean }>(
  subjects: S[],
  skip: (s: S) => boolean,
  sourcesOf: (s: S, isSourceRead: IsSourceRead) => OverlapSource[],
): S[] {
  return subjects.map(s => {
    if (skip(s)) return s;
    const pastSources   = sourcesOf(s, isReadInPast);
    const isCoveredPast = pastSources.some(src => src.coversFully());
    const pastDates     = pastSources.flatMap(src => src.dates());
    const futureDates   = sourcesOf(s, isReadInFuture).flatMap(src => src.dates());
    if (!pastDates.length && !futureDates.length && !isCoveredPast) return s;
    return {
      ...s,
      partialOrig:       pastDates.length   ? earliestDate(pastDates)   : '',
      futurePartialOrig: futureDates.length ? earliestDate(futureDates) : '',
      isCoveredPast,
    };
  });
}

/**
 * Computes partialOrig/futurePartialOrig/isCoveredPast for each Shabbat aliyah: the earliest
 * date a holiday or weekday reading covered part (but not all) of the aliyah's verse range
 * (past, and separately scheduled-future), and whether some past reading covers it in full.
 * Runs in TypeScript after all data is fetched so the overlap logic is testable without a
 * database.
 */
export function enrichPartialOrig(
  rows: MappedRow[],
  occasionAliyot: MappedOccasionAliyah[],
  weekdayAliyot: MappedWeekdayAliyah[],
  hosafotReadings: MappedHosafah[] = [],
): MappedRow[] {
  return enrichOverlapDates(rows, r => r.chapterStart < 0, (r, isRead) => [
    overlapSource(occasionAliyot, oa => isRead(oa) && oa.coversAliyahId == null && oa.parsha === r.parsha, partiallyOverlaps, r, oa => oa.orig),
    overlapSource(weekdayAliyot, wa => isRead(wa) && wa.parsha === r.parsha, versesOverlap, r, wa => wa.dateRead),
    overlapSource(hosafotReadings, hr => isRead(hr) && hr.sefer === r.sefer, partiallyOverlaps, r, hr => hr.dateRead),
  ]);
}

export function enrichOccasionPartialOrig(
  occasionAliyot: MappedOccasionAliyah[],
  shabbatRows: MappedRow[],
  weekdayAliyot: MappedWeekdayAliyah[],
  hosafotReadings: MappedHosafah[] = [],
): MappedOccasionAliyah[] {
  return enrichOverlapDates(occasionAliyot, oa => oa.isReadPast || oa.chapterStart < 0, (oa, isRead) => [
    overlapSource(shabbatRows, r => isRead(r) && r.parsha === oa.parsha, partiallyOverlaps, oa, r => r.orig),
    overlapSource(weekdayAliyot, wa => isRead(wa) && wa.parsha === oa.parsha, versesOverlap, oa, wa => wa.dateRead),
    overlapSource(hosafotReadings, hr => isRead(hr) && hr.sefer === oa.sefer, versesOverlap, oa, hr => hr.dateRead),
  ]);
}

export function enrichWeekdayPartialOrig(
  weekdayAliyot: MappedWeekdayAliyah[],
  shabbatRows: MappedRow[],
  occasionAliyot: MappedOccasionAliyah[],
  hosafotReadings: MappedHosafah[] = [],
): MappedWeekdayAliyah[] {
  return enrichOverlapDates(weekdayAliyot, wa => wa.isReadPast || wa.chapterStart < 0, (wa, isRead) => [
    overlapSource(shabbatRows, r => isRead(r) && r.parsha === wa.parsha, partiallyOverlaps, wa, r => r.orig),
    overlapSource(occasionAliyot, oa => isRead(oa) && oa.parsha === wa.parsha, partiallyOverlaps, wa, oa => oa.orig),
    overlapSource(hosafotReadings, hr => isRead(hr) && hr.sefer === wa.sefer, versesOverlap, wa, hr => hr.dateRead),
  ]);
}

export function enrichHosafotPartialOrig(
  hosafotReadings: MappedHosafah[],
  shabbatRows: MappedRow[],
  occasionAliyot: MappedOccasionAliyah[],
  weekdayAliyot: MappedWeekdayAliyah[],
): MappedHosafah[] {
  return enrichOverlapDates(hosafotReadings, hr => hr.isReadPast || hr.chapterStart < 0, (hr, isRead) => [
    overlapSource(shabbatRows, r => isRead(r) && r.sefer === hr.sefer, partiallyOverlaps, hr, r => r.orig),
    overlapSource(occasionAliyot, oa => isRead(oa) && oa.sefer === hr.sefer, partiallyOverlaps, hr, oa => oa.orig),
    overlapSource(weekdayAliyot, wa => isRead(wa) && wa.sefer === hr.sefer, partiallyOverlaps, hr, wa => wa.dateRead),
  ]);
}

function buildVerseKeySets(allRows: MappedRow[], seferMap: Record<string, SeferMeta>): { allKeys: Set<string>; readKeys: Set<string> } {
  const allKeys  = new Set<string>();
  const readKeys = new Set<string>();
  for (const r of allRows) {
    for (const k of verseKeysForRange(r, seferMap)) {
      allKeys.add(k);
      if (r.isRead) readKeys.add(k);
    }
  }
  return { allKeys, readKeys };
}

// A reading of any kind reduced to what the pace calculation needs: its verse range and its date
// (done or scheduled). Standard aliyot carry their date as `orig`; special readings carry it under other names.
export type DatedReading = ReadableRange & { date: string };

export interface SpecialReadings {
  occasionAliyot: MappedOccasionAliyah[];
  weekdayAliyot: MappedWeekdayAliyah[];
  hosafotReadings: MappedHosafah[];
}

export function datedStandardReads(allRows: MappedRow[]): DatedReading[] {
  return allRows.filter(r => r.isRead && r.orig).map(r => ({ ...r, date: r.orig }));
}

// Dated (done or scheduled) special readings, mirroring processSpecialStats: coversAliyahId occasion
// items are skipped because the standard aliyah they sit inside already carries the date.
export function datedSpecialReads({ occasionAliyot, weekdayAliyot, hosafotReadings }: SpecialReadings): DatedReading[] {
  return [
    ...occasionAliyot.filter(oa => oa.coversAliyahId == null && oa.orig).map(oa => ({ ...oa, date: oa.orig })),
    ...weekdayAliyot.filter(wa => wa.dateRead).map(wa => ({ ...wa, date: wa.dateRead })),
    ...hosafotReadings.filter(hr => hr.dateRead).map(hr => ({ ...hr, date: hr.dateRead })),
  ];
}

/**
 * Pseukim/year over the lookback window, counting every kind of reading the same way, done or
 * scheduled. The span always runs from the first reading in the window to today: scheduled readings
 * add their pseukim without adding days, which smooths over gaps and errs toward an earlier completion.
 */
function computeReadingRate(readings: DatedReading[], forecastConfig: ForecastConfig, today: Date, seferMap: Record<string, SeferMeta>): number | null {
  const { lookbackYears, paceOverride } = forecastConfig;
  if (paceOverride && paceOverride > 0) return paceOverride;

  const todayStr = localDateStr(today);
  const cutoffStr = lookbackYears
    ? `${today.getFullYear() - lookbackYears}-${todayStr.slice(5)}`
    : null;
  // string comparison works here: 'YYYY-MM-DD' sorts lexically in calendar order
  const windowReadings = readings.filter(r => !cutoffStr || r.date >= cutoffStr);
  if (windowReadings.length < 2) return null;
  const firstDate      = windowReadings.map(r => r.date).sort((a, b) => a.localeCompare(b))[0] as string;
  const daysSinceFirst = daysBetween(firstDate, todayStr);
  if (daysSinceFirst <= 0) return null;
  const rate = (countUniquePseukim(windowReadings, seferMap) / daysSinceFirst) * 365.25;
  return rate > 0 ? rate : null;
}

export type SpecialPseukim = Pick<Stats, 'specialTotalPseukim' | 'specialReadPseukim' | 'specialFuturePseukim'>;

const NO_SPECIAL_PSEUKIM: SpecialPseukim = { specialTotalPseukim: 0, specialReadPseukim: 0, specialFuturePseukim: 0 };

// Pseukim neither read nor scheduled. The one definition behind both the completion estimate and
// Forecast.tsx's target-year calculator. specialTotalPseukim is the special readings that overlap no
// standard aliyah, so they add to the total as well as to what has been read or scheduled.
export function remainingPseukim(allRows: MappedRow[], special: SpecialPseukim, seferMap: Record<string, SeferMeta> = {}): number {
  const { allKeys, readKeys } = buildVerseKeySets(allRows, seferMap);
  const totalPseukim     = allKeys.size  + special.specialTotalPseukim;
  const committedPseukim = readKeys.size + special.specialReadPseukim + special.specialFuturePseukim;
  return totalPseukim - committedPseukim;
}

/**
 * Projects a completion date for the full Torah based on historical reading pace.
 * Uses a rolling lookback window (or a manual pace override) to derive pseukim/year,
 * then extrapolates from remaining pseukim. Returns { completion, ratePerYear, remaining }
 * or null if there isn't enough data to project.
 */
export function estimateCompletion(allRows: MappedRow[], forecastConfig: ForecastConfig, special: SpecialPseukim = NO_SPECIAL_PSEUKIM, seferMap: Record<string, SeferMeta> = {}, specialReads: DatedReading[] = []): ForecastResult | null {
  const today            = new Date();
  const remaining        = remainingPseukim(allRows, special, seferMap);
  const ratePerYear      = computeReadingRate([...datedStandardReads(allRows), ...specialReads], forecastConfig, today, seferMap);
  if (ratePerYear === null) return null;
  const daysLeft   = (remaining / ratePerYear) * 365.25;
  const completion = new Date(today.getTime() + daysLeft * 86400000);
  return { completion, ratePerYear: Math.round(ratePerYear), remaining };
}

export function estimateCompletionFromStats(
  allRows: MappedRow[],
  forecastConfig: ForecastConfig,
  stats: SpecialPseukim,
  seferMap: Record<string, SeferMeta> = {},
  specialReadings?: SpecialReadings,
): ForecastResult | null {
  const specialReads = specialReadings ? datedSpecialReads(specialReadings) : [];
  return estimateCompletion(allRows, forecastConfig, stats, seferMap, specialReads);
}

/** A year's chart entry and its share for one sefer, created on first use. */
function yearEntryFor(byYear: Record<number, YearEntry>, SEFER_MAP: Record<string, SeferMeta>, yr: number, sefer: string) {
  const en = SEFER_MAP[sefer]?.en ?? sefer;
  const yearEntry = (byYear[yr] ??= { aliyot: 0, pseukim: 0, newAliyot: 0, newPseukim: 0, uniquePseukim: 0, occasions: [], bySef: {} });
  const sefEntry  = (yearEntry.bySef[en] ??= { aliyot: 0, pseukim: 0, uniquePseukim: 0 });
  return { yearEntry, sefEntry };
}

function addToYear(
  byYear: Record<number, YearEntry>,
  SEFER_MAP: Record<string, SeferMeta>,
  yr: number,
  sefer: string,
  pseukim: number,
  occasion: string | null,
): void {
  const { yearEntry, sefEntry } = yearEntryFor(byYear, SEFER_MAP, yr, sefer);
  yearEntry.aliyot++;
  yearEntry.pseukim += pseukim;
  sefEntry.aliyot++;
  sefEntry.pseukim += pseukim;
  if (occasion && !yearEntry.occasions.includes(occasion))
    yearEntry.occasions.push(occasion);
}

function isCountRead(r: MappedRow, seferOk: boolean, isRead: boolean, filters: Filters): boolean {
  if (!isRead || !seferOk)   return false;
  if (!filters.years.length) return true;
  return r.yearRead !== null && filters.years.includes(r.yearRead);
}

function isCommittedYearOk(r: MappedRow, filters: Filters): boolean {
  if (!filters.years.length) return true;
  return filters.years.some(y => r.allYears.includes(y));
}

function processChartEntries(
  byYear: Record<number, YearEntry>,
  byYearFuture: Record<number, YearEntry>,
  SEFER_MAP: Record<string, SeferMeta>,
  r: MappedRow,
  filters: Filters,
): void {
  if (r.isReadPast)   processChartYears(byYear,       SEFER_MAP, r, filters);
  if (r.isReadFuture) processChartYears(byYearFuture, SEFER_MAP, r, filters);
}

function processChartYears(
  byYear: Record<number, YearEntry>,
  SEFER_MAP: Record<string, SeferMeta>,
  r: MappedRow,
  filters: Filters,
): void {
  if (r.yearRead === null) return;
  addToYear(byYear, SEFER_MAP, r.yearRead, r.sefer, r.pseukim, r.occasion);
  if (filters.includeFutureDates && r.hasFuture) {
    for (const dateStr of r.futDates)
      addToYear(byYear, SEFER_MAP, yearOf(dateStr), r.sefer, r.pseukim, null);
  }
}

/** The pseukim of one reading, filed under one of the years it was read in. */
type YearRead = { range: ReadableRange; year: number };

/** A standard row's read years: its first read, plus its re-reads when the filter includes them. */
function standardYearReads(rows: MappedRow[], filters: Filters): YearRead[] {
  return rows.flatMap(r => {
    if (r.yearRead === null) return [];
    const rereadYears = filters.includeFutureDates && r.hasFuture ? r.futDates.map(yearOf) : [];
    return [r.yearRead, ...rereadYears].map(year => ({ range: r, year }));
  });
}

/**
 * Every date of every holiday, weekday and hosafah reading, split into done and scheduled. The year
 * filter applies to the done ones only, as it does to standard aliyot.
 */
function specialYearReads({ occasionAliyot, weekdayAliyot, hosafotReadings }: SpecialReadings, filters: Filters): { past: YearRead[]; future: YearRead[] } {
  const today = localDateStr();
  const dated = [
    ...occasionAliyot.map(oa => ({ range: oa, dates: oa.allDates })),
    ...weekdayAliyot.map(wa => ({ range: wa, dates: wa.allDates })),
    ...hosafotReadings.map(hr => ({ range: hr, dates: hr.dateRead ? [hr.dateRead] : [] })),
  ]
    .filter(({ range }) => isSeferAllowed(range.sefer, filters))
    .flatMap(({ range, dates }) => dates.map(date => ({ range, date, year: yearOf(date) })));
  return {
    past:   dated.filter(r => r.date <= today && (!filters.years.length || filters.years.includes(r.year))),
    future: dated.filter(r => r.date > today),
  };
}

type ReadableRange = {
  sefer: string;
  chapterStart: number;
  verseStart: number;
  chapterEnd: number;
  verseEnd: number;
  pseukim: number;
};


export function countPseukim(chapterVerses: number[], cs: number, vs: number, ce: number, ve: number): number | null {
  if (cs === ce) return ve - vs + 1;
  let total = 0;
  for (let ch = cs; ch <= ce; ch++) {
    const max = chapterVerses[ch - 1];
    if (max === undefined) return null;
    total += (ch === ce ? ve : max) - (ch === cs ? vs : 1) + 1;
  }
  return total;
}

function verseKey(sefer: string, chapter: number, verse: number): string {
  return `${sefer}|${chapter}|${verse}`;
}

function addChapterKeys(keys: string[], sefer: string, chapter: number, startVerse: number, endVerse: number): void {
  for (let verse = startVerse; verse <= endVerse; verse++)
    keys.push(verseKey(sefer, chapter, verse));
}

export function verseKeysForRange(range: ReadableRange, seferMap: Record<string, SeferMeta>): string[] {
  if (range.chapterStart < 0 || range.verseStart < 0 || range.chapterEnd < 0 || range.verseEnd < 0)
    return [];

  const chapterVerses = seferMap[range.sefer]?.chapterVerses ?? [];
  const keys: string[] = [];
  if (range.chapterStart === range.chapterEnd) {
    addChapterKeys(keys, range.sefer, range.chapterStart, range.verseStart, range.verseEnd);
    return keys;
  }

  for (let chapter = range.chapterStart; chapter <= range.chapterEnd; chapter++) {
    const startVerse = chapter === range.chapterStart ? range.verseStart : 1;
    const endVerse   = chapter === range.chapterEnd ? range.verseEnd : (chapterVerses[chapter - 1] ?? null);
    if (endVerse === null || endVerse < startVerse) return [];
    addChapterKeys(keys, range.sefer, chapter, startVerse, endVerse);
  }

  return keys;
}

/**
 * Pseukim covered by any of the ranges, each counted once: across kinds too, so a pasuk read as a
 * standard aliyah and again in a holiday or weekday reading is one pasuk.
 */
export function countUniquePseukim(ranges: ReadableRange[], seferMap: Record<string, SeferMeta>): number {
  return new Set(ranges.flatMap(r => verseKeysForRange(r, seferMap))).size;
}

export function isSeferAllowed(sefer: string, filters: Filters): boolean {
  return !filters.sefarim.length || filters.sefarim.includes(sefer);
}

// ── double-parsha pair aggregation (used by DoubleParshaGrid.tsx) ─────────────
// A combined aliyah is made of one or more regular aliyot. It is read once every one of them has
// been, whether individually or as the double (which records all of them). `directOrig` is a regular
// aliyah's first such read; being covered by holiday verses alone only makes the cell partial.

/** The date by which all of these aliyot had been read (or will have been), or '' if one never was. */
function completionDate(rows: MappedRow[]): string {
  if (!rows.length || rows.some(r => !r.directOrig)) return '';
  return rows.map(r => r.directOrig).sort((a, b) => a.localeCompare(b)).at(-1) as string;
}

/**
 * Read state of one combined aliyah. `coveringRows` are aliyot that contain it (combined aliyah 7,
 * for the maftir), so completing them completes it too.
 */
export function pairAliyahState(rows: MappedRow[], coveringRows: MappedRow[] = []): { date: string; isReadPast: boolean; isReadFuture: boolean } {
  const dates = [completionDate(rows), completionDate(coveringRows)].filter(Boolean);
  const date  = dates.length ? earliestDate(dates) : '';
  const today = localDateStr();
  return { date, isReadPast: date !== '' && date <= today, isReadFuture: date > today };
}

export function isAliyahRead(rows: MappedRow[]): boolean {
  return pairAliyahState(rows).isReadPast;
}

export function isAliyahPartial(rows: MappedRow[]): boolean {
  return !isAliyahRead(rows) && rows.some(r => r.isReadPast || r.partialOrig);
}

export function isAliyahFuturePartial(rows: MappedRow[]): boolean {
  return !isAliyahRead(rows) && rows.some(r => r.isReadFuture || r.futurePartialOrig);
}

/** Rows whose double reading also reads combined aliyah `ca`: aliyah 7's, for the maftir it contains. */
export function pairCoveringRows(pairRows: Record<number, MappedRow[]>, ca: number): MappedRow[] {
  return ca === MAFTIR_ALIYAH ? pairRows[7] ?? [] : [];
}

export function countReadAliyot(pairRows: Record<number, MappedRow[]>, combinedAliyot: number[]): number {
  let count = 0;
  for (const ca of combinedAliyot) {
    if (isAliyahRead(pairRows[ca] ?? [])) count++;
  }
  return count;
}

export function computePairTotalPseukim(pairRows: Record<number, MappedRow[]>, combinedAliyot: number[]): number {
  return combinedAliyot.reduce((sum, ca) => sum + (pairRows[ca] ?? []).reduce((s, r) => s + r.pseukim, 0), 0);
}

export function computePairReadPseukim(pairRows: Record<number, MappedRow[]>, combinedAliyot: number[]): number {
  return combinedAliyot.reduce((sum, ca) => {
    const rows = pairRows[ca] ?? [];
    return sum + (isAliyahRead(rows) ? rows.reduce((s, r) => s + r.pseukim, 0) : 0);
  }, 0);
}

interface RingStats { total: number; read: number; commit: number; pct: number; cPct: number }

export function computeRing(
  items: { sefer: string; isReadPast: boolean; isCoveredPast: boolean; isReadFuture: boolean }[],
  seferFilter: string[],
): RingStats {
  const arr    = seferFilter.length ? items.filter(x => seferFilter.includes(x.sefer)) : items;
  const total  = arr.length;
  const read   = arr.filter(x => x.isReadPast || x.isCoveredPast).length;
  const commit = read + arr.filter(x => x.isReadFuture && !x.isReadPast && !x.isCoveredPast).length;
  return { total, read, commit, pct: total ? read / total * 100 : 0, cPct: total ? commit / total * 100 : 0 };
}

function shouldCountCommitted(r: MappedRow, seferOk: boolean, filters: Filters): boolean {
  return r.isRead && seferOk && isCommittedYearOk(r, filters);
}

function addNewKeysToSet(keys: string[], set: Set<string>): number {
  let count = 0;
  for (const key of keys) {
    if (!set.has(key)) { set.add(key); count++; }
  }
  return count;
}

function hasAnyKey(keys: string[], set: Set<string>): boolean {
  return keys.some(key => set.has(key));
}

function countNewReadKeys(keys: string[], readVerseKeys: Set<string>, standardVerseKeys: Set<string>): number {
  let credit = 0;
  for (const key of keys) {
    if (!standardVerseKeys.has(key) || readVerseKeys.has(key)) continue;
    readVerseKeys.add(key);
    credit++;
  }
  return credit;
}

// Standard-read pseukim are tracked as canonical keys like "Exodus|34|10".
// Holiday and weekday readings that touch standard Torah only receive credit
// for keys not already read, so the same pasuk cannot be counted twice.
function creditSpecialKeys(
  keys: string[], sefer: string,
  readVerseKeys: Set<string>, standardVerseKeys: Set<string>,
  bs: Record<string, SeferStats>,
): number {
  const credit = countNewReadKeys(keys, readVerseKeys, standardVerseKeys);
  if (credit <= 0) return 0;
  const seferBs = bs[sefer];
  if (seferBs) seferBs.specialReadPseukim += credit;
  return credit;
}

// Like creditSpecialKeys but for future-scheduled reads: credits verses not yet
// past-read, not already committed by a standard row (e.g. a future special reading whose
// coverage already set `orig` on the standard aliyah — see ALIYOT_SQL), and not already
// credited to another future read, without adding to readVerseKeys.
function creditFutureKeys(
  keys: string[], sefer: string,
  futureVerseKeys: Set<string>, readVerseKeys: Set<string>, committedVerseKeys: Set<string>, standardVerseKeys: Set<string>,
  bs: Record<string, SeferStats>,
): number {
  let credit = 0;
  for (const key of keys) {
    if (!standardVerseKeys.has(key) || readVerseKeys.has(key) || committedVerseKeys.has(key) || futureVerseKeys.has(key)) continue;
    futureVerseKeys.add(key);
    credit++;
  }
  if (credit > 0) {
    const seferBs = bs[sefer];
    if (seferBs) seferBs.specialFuturePseukim += credit;
  }
  return credit;
}

type SpecialItem = { sefer: string; pseukim: number; isReadPast: boolean; isReadFuture: boolean };

function creditSpecialOverlap(
  item: SpecialItem, verseKeys: string[],
  readVerseKeys: Set<string>, futureVerseKeys: Set<string>, committedVerseKeys: Set<string>, standardVerseKeys: Set<string>,
  bs: Record<string, SeferStats>,
): { read: number; future: number } {
  if (item.isReadPast)   return { read: creditSpecialKeys(verseKeys, item.sefer, readVerseKeys, standardVerseKeys, bs), future: 0 };
  if (item.isReadFuture) return { read: 0, future: creditFutureKeys(verseKeys, item.sefer, futureVerseKeys, readVerseKeys, committedVerseKeys, standardVerseKeys, bs) };
  return { read: 0, future: 0 };
}

function creditSpecialNonStandard(
  item: SpecialItem,
  bs: Record<string, SeferStats>,
): { read: number; future: number; total: number } {
  const seferBs = bs[item.sefer];
  if (item.isReadPast) {
    if (seferBs) seferBs.specialReadPseukim   += item.pseukim;
    return { read: item.pseukim, future: 0, total: item.pseukim };
  }
  if (item.isReadFuture) {
    if (seferBs) seferBs.specialFuturePseukim += item.pseukim;
    return { read: 0, future: item.pseukim, total: item.pseukim };
  }
  return { read: 0, future: 0, total: item.pseukim };
}

// With `overlapOnly`, an item outside every standard aliyah adds nothing, not even to the total.
function processSpecialItemStats(
  items: (SpecialItem & { chapterStart: number; verseStart: number; chapterEnd: number; verseEnd: number })[],
  ctx: StatsCtx,
  { overlapOnly = false } = {},
):{ specialReadPseukim: number; specialTotalPseukim: number; specialFuturePseukim: number } {
  const { filters, standardVerseKeys, readVerseKeys, committedVerseKeys, futureVerseKeys, bs, SEFER_MAP: seferMap } = ctx;
  let specialReadPseukim = 0, specialTotalPseukim = 0, specialFuturePseukim = 0;
  for (const item of items) {
    if (!isSeferAllowed(item.sefer, filters)) continue;
    const verseKeys = verseKeysForRange(item, seferMap);
    if (hasAnyKey(verseKeys, standardVerseKeys)) {
      const { read, future } = creditSpecialOverlap(item, verseKeys, readVerseKeys, futureVerseKeys, committedVerseKeys, standardVerseKeys, bs);
      specialReadPseukim += read; specialFuturePseukim += future;
    } else if (!overlapOnly) {
      const { read, future, total } = creditSpecialNonStandard(item, bs);
      specialReadPseukim += read; specialFuturePseukim += future; specialTotalPseukim += total;
    }
  }
  return { specialReadPseukim, specialTotalPseukim, specialFuturePseukim };
}

function processSpecialStats(
  occasionAliyot: MappedOccasionAliyah[],
  weekdayAliyot: MappedWeekdayAliyah[],
  hosafotReadings: MappedHosafah[],
  ctx: StatsCtx,
): { specialReadPseukim: number; specialTotalPseukim: number; specialFuturePseukim: number } {
  // The order matters: each kind only credits verses the ones before it haven't.
  const parts = [
    // coversAliyahId items are sub-aliyot that live inside a standard aliyah; skip them here.
    processSpecialItemStats(occasionAliyot.filter(oa => oa.coversAliyahId == null), ctx),
    processSpecialItemStats(weekdayAliyot, ctx, { overlapOnly: true }),
    processSpecialItemStats(hosafotReadings, ctx),
  ];
  const sum = (key: keyof (typeof parts)[number]) => parts.reduce((total, part) => total + part[key], 0);

  return {
    specialReadPseukim:   sum('specialReadPseukim'),
    specialTotalPseukim:  sum('specialTotalPseukim'),
    specialFuturePseukim: sum('specialFuturePseukim'),
  };
}

interface RowAccum {
  totalAliyot: number; totalPseukim: number;
  readAliyot: number; readPseukim: number; readPct: number; rereadCount: number;
  committedAliyot: number; committedPseukim: number; committedPct: number;
  filteredRows: MappedRow[];
}

interface StatsCtx {
  filters: Filters;
  SEFER_MAP: Record<string, SeferMeta>;
  bs: Record<string, SeferStats>;
  standardVerseKeys: Set<string>;
  readVerseKeys: Set<string>;
  committedVerseKeys: Set<string>;
  futureVerseKeys: Set<string>;
  byYear: Record<number, YearEntry>;
  byYearFuture: Record<number, YearEntry>;
}

function processStandardRow(r: MappedRow, ctx: StatsCtx, acc: RowAccum): void {
  const seferOk = isSeferAllowed(r.sefer, ctx.filters);
  const seferStats = ctx.bs[r.sefer];
  const verseKeys = seferOk ? verseKeysForRange(r, ctx.SEFER_MAP) : [];

  if (seferOk && seferStats) {
    acc.totalAliyot++;
    const newTotal = addNewKeysToSet(verseKeys, ctx.standardVerseKeys);
    acc.totalPseukim += newTotal;
    seferStats.totalAliyot++;
    seferStats.totalPseukim += newTotal;
  }

  const countRead = isCountRead(r, seferOk, r.isReadPast, ctx.filters);

  if (countRead && seferStats) {
    acc.filteredRows.push(r);
    acc.readAliyot++;
    const newRead = addNewKeysToSet(verseKeys, ctx.readVerseKeys);
    acc.readPseukim += newRead;
    acc.readPct += r.pct;
    acc.rereadCount += r.rereadCount;
    seferStats.readAliyot++;
    seferStats.readPseukim += newRead;
    seferStats.readPct += r.pct;
    seferStats.rereadCount += r.rereadCount;
  }

  if (shouldCountCommitted(r, seferOk, ctx.filters) && seferStats) {
    acc.committedAliyot++;
    const newCommitted = addNewKeysToSet(verseKeys, ctx.committedVerseKeys);
    acc.committedPseukim += newCommitted;
    acc.committedPct += r.pct;
    seferStats.committedAliyot++;
    seferStats.committedPseukim += newCommitted;
  }

  if (seferOk) processChartEntries(ctx.byYear, ctx.byYearFuture, ctx.SEFER_MAP, r, ctx.filters);
}

/** The verse keys of a reading that fall in the standard aliyot, which is what the totals are measured against. */
function standardKeysOf(range: ReadableRange, ctx: StatsCtx): string[] {
  return verseKeysForRange(range, ctx.SEFER_MAP).filter(key => ctx.standardVerseKeys.has(key));
}

/**
 * newPseukim credits each pasuk to the first year any kind of reading covered it, so the running
 * total over the years matches the overall pseukim read. newAliyot counts standard aliyot only.
 */
function applyNewCounts(filteredRows: MappedRow[], reads: YearRead[], ctx: StatsCtx): void {
  for (const r of filteredRows) {
    if (r.yearRead !== null) yearEntryFor(ctx.byYear, ctx.SEFER_MAP, r.yearRead, r.sefer).yearEntry.newAliyot++;
  }
  const seen = new Set<string>();
  for (const { range, year } of [...reads].sort((a, b) => a.year - b.year)) {
    yearEntryFor(ctx.byYear, ctx.SEFER_MAP, year, range.sefer).yearEntry.newPseukim += addNewKeysToSet(standardKeysOf(range, ctx), seen);
  }
}

/**
 * uniquePseukim counts each pasuk once per year (overall and per sefer), however many readings of
 * any kind covered it. Keys already in `seen` aren't counted again, so passing the past reads' map
 * on to the scheduled ones leaves only what they add to that year.
 */
function applyUniquePseukim(reads: YearRead[], byYear: Record<number, YearEntry>, seen: Map<string, Set<string>>, ctx: StatsCtx): void {
  const seenIn = (key: string): Set<string> => {
    let keys = seen.get(key);
    if (!keys) { keys = new Set(); seen.set(key, keys); }
    return keys;
  };
  for (const { range, year } of reads) {
    const { yearEntry, sefEntry } = yearEntryFor(byYear, ctx.SEFER_MAP, year, range.sefer);
    const keys = standardKeysOf(range, ctx);
    yearEntry.uniquePseukim += addNewKeysToSet(keys, seenIn(`${year}`));
    sefEntry.uniquePseukim  += addNewKeysToSet(keys, seenIn(`${year}|${range.sefer}`));
  }
}

/** Fills the yearly pseukim figures from every kind of reading. Runs after the standard rows. */
function applyYearPseukim(allRows: MappedRow[], filteredRows: MappedRow[], special: SpecialReadings, ctx: StatsCtx): void {
  const specialReads = specialYearReads(special, ctx.filters);
  const past   = [...standardYearReads(filteredRows, ctx.filters), ...specialReads.past];
  const future = [
    ...standardYearReads(allRows.filter(r => r.isReadFuture && isSeferAllowed(r.sefer, ctx.filters)), ctx.filters),
    ...specialReads.future,
  ];
  applyNewCounts(filteredRows, past, ctx);
  const seen = new Map<string, Set<string>>();
  applyUniquePseukim(past,   ctx.byYear,       seen, ctx);
  applyUniquePseukim(future, ctx.byYearFuture, seen, ctx);
}

/**
 * Aggregates reading statistics across all aliyot, respecting active filters.
 * Returns totals (aliyot, pseukim, pct), per-sefer breakdowns (bySefer),
 * per-year chart data (byYear for past readings, byYearFuture for scheduled ones; aliyot there are
 * standard aliyot, pseukim cover every kind of reading),
 * and the filtered row array used for downstream display.
 */
export function computeStats(allRows: MappedRow[], occasionAliyot: MappedOccasionAliyah[], SEFER_ORDER: string[], SEFER_MAP: Record<string, SeferMeta>, filters: Filters, weekdayAliyot: MappedWeekdayAliyah[] = [], hosafotReadings: MappedHosafah[] = []): Stats {
  const bs: Record<string, SeferStats> = {};
  for (const s of SEFER_ORDER) {
    bs[s] = { totalAliyot: 0, readAliyot: 0, totalPseukim: 0, readPseukim: 0, readPct: 0, rereadCount: 0, committedAliyot: 0, committedPseukim: 0, specialReadPseukim: 0, specialFuturePseukim: 0 };
  }
  const ctx: StatsCtx = {
    filters, SEFER_MAP, bs,
    standardVerseKeys:  new Set<string>(),
    readVerseKeys:      new Set<string>(),
    committedVerseKeys: new Set<string>(),
    futureVerseKeys:    new Set<string>(),
    byYear: {},
    byYearFuture: {},
  };
  const acc: RowAccum = {
    totalAliyot: 0, totalPseukim: 0,
    readAliyot: 0, readPseukim: 0, readPct: 0, rereadCount: 0,
    committedAliyot: 0, committedPseukim: 0, committedPct: 0,
    filteredRows: [],
  };

  for (const r of allRows) {
    processStandardRow(r, ctx, acc);
  }

  applyYearPseukim(allRows, acc.filteredRows, { occasionAliyot, weekdayAliyot, hosafotReadings }, ctx);

  const { specialReadPseukim, specialTotalPseukim, specialFuturePseukim } =
    processSpecialStats(occasionAliyot, weekdayAliyot, hosafotReadings, ctx);

  const { totalAliyot, totalPseukim, readAliyot, readPseukim, readPct, rereadCount,
          committedAliyot, committedPseukim, committedPct, filteredRows } = acc;
  return { totalAliyot, totalPseukim, readAliyot, readPseukim, readPct, rereadCount, committedAliyot, committedPseukim, committedPct, bySefer: bs, byYear: ctx.byYear, byYearFuture: ctx.byYearFuture, filteredRows, specialReadPseukim, specialFuturePseukim, specialTotalPseukim };
}

interface PseukimTally {
  readPseukim: number;
  committedPseukim: number;
  specialReadPseukim: number;
  specialFuturePseukim: number;
}

// specialReadPseukim credits pseukim read via a holiday/weekday reading that only partially
// covers a standard aliyah — the standard aliyah itself is never marked read/committed in that
// case, so those pseukim never enter readPseukim/committedPseukim. Both totals below must add
// it back in, or "committed" can undercount pseukim that are already read. Shared by every
// component (Hero, SeferCards, WhatIfPreview) so the formula can't drift between them again.
export function effectivePseukimOf(s: Pick<PseukimTally, 'readPseukim' | 'specialReadPseukim'>): number {
  return s.readPseukim + s.specialReadPseukim;
}

export function committedPseukimOf(s: PseukimTally): number {
  return s.committedPseukim + s.specialReadPseukim + s.specialFuturePseukim;
}
