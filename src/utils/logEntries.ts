import { isSeferAllowed, countUniquePseukim } from '../compute.js';
import { isSaturday, isMinchaOccasion } from './occasionDates.js';
import type {
  MappedRow, MappedHosafah, WeekdayReadingRecord, MappedOccasionAliyah,
  SpecialReadingRecord, ReadingRecord, Filters, Stats, LogEntry, SeferMeta,
} from '../types/index.js';

/** Which underlying table a display row came from — used to route edit/delete to the right handler. */
export type ReadingKind = 'standard' | 'holiday' | 'weekday' | 'hosafah';

/**
 * A LogEntry tagged with the year it should be grouped under in the reading log, plus the source
 * table (`kind`) and DB id (`recordId`) needed to edit/delete it. Standard rows leave `recordId`
 * undefined — they come from the aliyah-centric `allRows` (no id) and are resolved at render time via
 * a `parsha|aliyah|date` lookup; holiday/weekday/hosafah rows carry their id directly.
 */
export type DisplayEntry = LogEntry & { displayYear: number | null; kind: ReadingKind; recordId?: number; service: Service };

/** The service a reading belongs to: a day can hold two sessions, the morning reading and Mincha. */
export type Service = 'morning' | 'mincha';

/**
 * Weekday aliyot are read on Monday and Thursday mornings and at Shabbat Mincha. No column records
 * which, so a weekday reading dated on a Saturday is taken to be Shabbat Mincha.
 */
export const weekdayService = (date: string): Service => (isSaturday(date) ? 'mincha' : 'morning');

/** Holiday (and hosafah) readings of a "(Mincha)" occasion are held apart from the morning reading. */
export const occasionService = (occasionEn: string | null | undefined): Service =>
  (occasionEn && isMinchaOccasion(occasionEn) ? 'mincha' : 'morning');

/** Identifies the session an entry belongs to: one date's morning reading, or its Mincha. */
export const sessionKey = (e: Pick<DisplayEntry, 'displayDate' | 'service'>): string => `${e.displayDate}|${e.service}`;

const yearOf = (dateStr: string): number => new Date(dateStr + 'T00:00:00').getFullYear();

const yearAllowed = (year: number, filters: Filters): boolean =>
  !filters.years.length || filters.years.includes(year);

const pctOf = (pseukim: number, stats: Stats | null): number =>
  stats ? (pseukim / stats.totalPseukim) * 100 : 0;

/**
 * A year heading's pseukim and share of the Torah. A pasuk listed in several of the entries (a
 * re-read, a weekday or holiday reading over the same verses, a maftir) counts once.
 */
export function uniqueTotals(entries: DisplayEntry[], stats: Stats | null, seferMap: Record<string, SeferMeta>): { pseukim: number; pct: number } {
  const ranges = entries.map(e => ({
    sefer:        e.sefer,
    pseukim:      e.pseukim,
    chapterStart: e.chapterStart ?? -1, verseStart: e.verseStart ?? -1,
    chapterEnd:   e.chapterEnd ?? -1,   verseEnd:   e.verseEnd ?? -1,
  }));
  const pseukim = countUniquePseukim(ranges, seferMap);
  return { pseukim, pct: pctOf(pseukim, stats) };
}

/** One log entry for a standard aliyah on one date, marked as double if it was read that way that day. */
function standardEntry(r: MappedRow, date: string, year: number, reread: boolean): DisplayEntry {
  return { ...r, readAsDouble: r.doubleDates.includes(date), displayDate: date, displayYear: year, reread, kind: 'standard', service: 'morning' };
}

/** The stored record of one standard aliyah on one date, for what differs from one read to the next. */
export type StandardRecordFor = (parsha: string, aliyah: string | number, date: string) => Pick<ReadingRecord, 'occasion' | 'location'> | undefined;

/**
 * Push one entry per re-read date that passes the year filter. The row's occasion and location are
 * the first read's, so each re-read takes its own from its record.
 */
function addFutureReadings(readings: DisplayEntry[], r: MappedRow, filters: Filters, recordFor: StandardRecordFor): void {
  for (const dateStr of r.futDates) {
    const rereadYear = yearOf(dateStr);
    if (yearAllowed(rereadYear, filters)) {
      const record = recordFor(r.parsha, r.aliyah, dateStr);
      readings.push({ ...standardEntry(r, dateStr, rereadYear, true), occasion: record?.occasion ?? '', location: record?.location ?? '' });
    }
  }
}

/**
 * Standard (Shabbat) aliyot. Gated on `directOrig` rather than `orig`: an aliyah whose only
 * read date came from holiday-coverage (its verses read divided across a holiday, never in
 * their standard division) has an empty `directOrig` and is suppressed here — the holiday
 * readings that produced it surface separately via collectSpecialEntries.
 */
export function collectReadings(allRows: MappedRow[], filters: Filters, recordFor: StandardRecordFor = () => undefined): DisplayEntry[] {
  const readings: DisplayEntry[] = [];
  for (const r of allRows) {
    if (!isSeferAllowed(r.sefer, filters)) continue;
    if (r.directOrig !== '') {
      const year = yearOf(r.directOrig);
      if (yearAllowed(year, filters)) {
        readings.push(standardEntry(r, r.directOrig, year, false));
      }
    }
    if (filters.includeFutureDates && r.hasFuture) addFutureReadings(readings, r, filters, recordFor);
  }
  return readings;
}

/** Holiday (special) readings. */
export function collectSpecialEntries(
  specialReadings: SpecialReadingRecord[],
  occasionAliyot: MappedOccasionAliyah[],
  stats: Stats | null,
  filters: Filters,
): DisplayEntry[] {
  const entries: DisplayEntry[] = [];
  for (const sr of specialReadings) {
    if (!sr.dateRead) continue;
    const oa    = occasionAliyot.find(o => o.id === sr.occasionAliyahId);
    const sefer = oa?.sefer ?? '';
    if (!isSeferAllowed(sefer, filters)) continue;
    const year = yearOf(sr.dateRead);
    if (!yearAllowed(year, filters)) continue;
    entries.push({
      sefer,
      parsha:      oa?.parsha ?? sr.parsha,
      aliyah:      sr.aliyahKey,
      pseukim:     sr.pseukim,
      pct:         pctOf(sr.pseukim, stats),
      occasion:    sr.occasionEn,
      note:        sr.note,
      location:    sr.location,
      reread:      false,
      displayDate: sr.dateRead,
      displayYear: year,
      kind:        'holiday',
      service:     occasionService(sr.occasionEn),
      recordId:    sr.id,
      chapterStart: oa?.chapterStart, verseStart: oa?.verseStart,
      chapterEnd:   oa?.chapterEnd,   verseEnd:   oa?.verseEnd,
    });
  }
  return entries;
}

/** Weekday readings. */
export function collectWeekdayEntries(
  weekdayReadings: WeekdayReadingRecord[],
  stats: Stats | null,
  filters: Filters,
): DisplayEntry[] {
  const entries: DisplayEntry[] = [];
  for (const wa of weekdayReadings) {
    if (!isSeferAllowed(wa.sefer, filters)) continue;
    const year = yearOf(wa.dateRead);
    if (!yearAllowed(year, filters)) continue;
    entries.push({
      sefer:       wa.sefer,
      parsha:      wa.parsha,
      aliyah:      wa.aliyahNum,
      pseukim:     wa.pseukim,
      pct:         pctOf(wa.pseukim, stats),
      occasion:    '',
      note:        wa.note,
      location:    wa.location,
      reread:      false,
      displayDate: wa.dateRead,
      displayYear: year,
      kind:        'weekday',
      service:     weekdayService(wa.dateRead),
      recordId:    wa.id,
      chapterStart: wa.chapterStart, verseStart: wa.verseStart,
      chapterEnd:   wa.chapterEnd,   verseEnd:   wa.verseEnd,
    });
  }
  return entries;
}

/** Hosafot (added/split aliyot). */
export function collectHosafotEntries(
  hosafotReadings: MappedHosafah[],
  stats: Stats | null,
  filters: Filters,
): DisplayEntry[] {
  const entries: DisplayEntry[] = [];
  for (const hr of hosafotReadings) {
    if (!hr.dateRead) continue;
    if (!isSeferAllowed(hr.sefer, filters)) continue;
    const year = yearOf(hr.dateRead);
    if (!yearAllowed(year, filters)) continue;
    const verseRange = `${hr.chapterStart}:${hr.verseStart}–${hr.chapterEnd}:${hr.verseEnd}`;
    entries.push({
      sefer:       hr.sefer,
      parsha:      hr.parsha1,
      aliyah:      'hosafah',
      pseukim:     hr.pseukim,
      pct:         pctOf(hr.pseukim, stats),
      occasion:    hr.note,
      note:        hr.occasionEn ? `${verseRange} · ${hr.occasionEn}` : verseRange,
      location:    hr.location,
      reread:      false,
      displayDate: hr.dateRead,
      displayYear: year,
      kind:        'hosafah',
      service:     occasionService(hr.occasionEn),
      recordId:    hr.id,
      chapterStart: hr.chapterStart, verseStart: hr.verseStart,
      chapterEnd:   hr.chapterEnd,   verseEnd:   hr.verseEnd,
    });
  }
  return entries;
}

/** A double-parsha combined aliyah: one summary row plus the component weekend aliyot it spans. */
export interface CombinedAliyah {
  summary: DisplayEntry;
  components: DisplayEntry[];
}

/**
 * Splits a single day's entries into double-parsha combined-aliyah groups and loose singles.
 * Only aliyot actually read as part of a double parsha (readAsDouble) are grouped — pair
 * membership alone is not enough, since a pairable parsha's aliyot carry pair metadata even when
 * read standalone. Each group's summary aggregates the pseukim/pct of the components actually
 * read (so partial reads stay honest), and is marked re-read only when every component is.
 */
export function groupDoubleParsha(day: DisplayEntry[]): { combined: CombinedAliyah[]; singles: DisplayEntry[] } {
  const singles: DisplayEntry[] = [];
  const groups = new Map<string, DisplayEntry[]>();
  const order: string[] = [];

  for (const e of day) {
    if (e.readAsDouble && e.pairNameEn && e.combinedAliyah != null) {
      const key = `${e.pairNameEn}|${e.combinedAliyah}`;
      let arr = groups.get(key);
      if (!arr) { arr = []; groups.set(key, arr); order.push(key); }
      arr.push(e);
    } else {
      singles.push(e);
    }
  }

  const combined: CombinedAliyah[] = order.map(key => {
    const components = groups.get(key)!;
    const first      = components[0]!;
    const summary: DisplayEntry = {
      sefer:          first.sefer,
      parsha:         first.parsha,
      pairName:       first.pairName,
      pairNameEn:     first.pairNameEn,
      combinedAliyah: first.combinedAliyah,
      isDoubleParsha: true,
      aliyah:         first.combinedAliyah ?? '',
      pseukim:        components.reduce((s, c) => s + c.pseukim, 0),
      pct:            components.reduce((s, c) => s + c.pct, 0),
      occasion:       '',
      location:       '',
      reread:         components.every(c => c.reread),
      displayDate:    first.displayDate,
      displayYear:    first.displayYear,
      // Aggregate summary — no recordId; edit/delete happen on the component rows, not here.
      kind:           first.kind,
      service:        first.service,
    };
    return { summary, components };
  });

  return { combined, singles };
}

/** One session's entries as the log shows them: double-parsha groups plus loose singles. */
export interface SessionGroup {
  key:      string;
  dateStr:  string;
  service:  Service;
  combined: CombinedAliyah[];
  singles:  DisplayEntry[];
}

/**
 * Groups entries into sessions, so a Shabbat's Mincha shows apart from its morning reading, ordered
 * by date in the list's direction. Mincha is later in the day than the morning, so it comes first in
 * a newest-first list and second in an oldest-first one.
 */
export function groupBySession(entries: DisplayEntry[], newestFirst: boolean): SessionGroup[] {
  const sessions = new Map<string, DisplayEntry[]>();
  for (const e of entries) {
    const key = sessionKey(e);
    const arr = sessions.get(key);
    if (arr) arr.push(e);
    else sessions.set(key, [e]);
  }
  // Chronological order: by date, then morning before Mincha; reversed for a newest-first list.
  const chronological = (a: SessionGroup, b: SessionGroup) =>
    a.dateStr.localeCompare(b.dateStr) || Number(a.service === 'mincha') - Number(b.service === 'mincha');
  const direction = newestFirst ? -1 : 1;
  return [...sessions.entries()]
    .map(([key, day]) => ({ key, dateStr: day[0]!.displayDate, service: day[0]!.service, ...groupDoubleParsha(day) }))
    .sort((a, b) => direction * chronological(a, b));
}
