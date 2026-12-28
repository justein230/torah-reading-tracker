/** Adds `days` (may be negative) to a YYYY-MM-DD date. Computed in UTC so DST never shifts the result. */
export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y as number, (m as number) - 1, (d as number) + days)).toISOString().slice(0, 10);
}

export type AutofillDirection = 'recent' | 'upcoming';

/**
 * Picks the date the autofill should suggest from every date a reading occurs on.
 * `recent` is the latest one on or before `today` (logging something just read); `upcoming` is
 * the earliest one on or after `today` (logging ahead of time). Either falls back to the other
 * side when its own has no date, e.g. a reading that has not happened yet.
 *
 * @param dates YYYY-MM-DD strings, in any order
 * @param today YYYY-MM-DD
 */
export function pickAutofillDate(
  dates: readonly string[] | undefined,
  today: string,
  direction: AutofillDirection = 'recent',
): string | undefined {
  let past: string | undefined;
  let upcoming: string | undefined;
  for (const date of dates ?? []) {
    if (date < today) { if (!past || date > past) past = date; }
    else if (date > today) { if (!upcoming || date < upcoming) upcoming = date; }
    else { past = upcoming = date; }
  }
  return direction === 'recent' ? past ?? upcoming : upcoming ?? past;
}

/** The services a parsha's weekday reading (aliyot 1–3) is read at. */
export type WeekdaySlot = 'monday' | 'thursday' | 'mincha';

/**
 * Days before a Shabbat on which its parsha is read on a weekday, in order of preference.
 * Shabbat Mincha reads the *next* Shabbat's parsha, so it sits one week earlier.
 */
const SLOT_OFFSETS: readonly (readonly [WeekdaySlot, number])[] = [['monday', 5], ['thursday', 2], ['mincha', 7]];

export interface WeekdaySlotDate {
  slot: WeekdaySlot;
  date: string;
  /** Another Torah reading takes this service's place. */
  displaced: boolean;
}

export interface WeekdayReadingBlockers {
  /** Dates whose morning service has its own Torah reading (Chol HaMoed, Rosh Chodesh, fasts…); it replaces Mon/Thu's. */
  morningReadingDates: ReadonlySet<string>;
  /** Shabbatot whose Mincha has a different Torah reading (Yom Kippur). */
  noMinchaDates: ReadonlySet<string>;
}

/**
 * The three services a parsha's weekday reading belongs to for one Shabbat: the Monday and Thursday
 * before, and Shabbat Mincha of the week before. Only morning readings displace Mon/Thu; a fast-day
 * Mincha or an erev reading does not.
 */
export function weekdaySlotsFor(shabbat: string, blockers: WeekdayReadingBlockers): WeekdaySlotDate[] {
  return SLOT_OFFSETS.map(([slot, offset]) => {
    const date = shiftDate(shabbat, -offset);
    const taken = slot === 'mincha' ? blockers.noMinchaDates : blockers.morningReadingDates;
    return { slot, date, displaced: taken.has(date) };
  });
}

/** The first of one Shabbat's services that isn't displaced, or undefined when every one is. */
export function weekdayReadingDateFor(shabbat: string, blockers: WeekdayReadingBlockers): string | undefined {
  return weekdaySlotsFor(shabbat, blockers).find(s => !s.displaced)?.date;
}

/**
 * The autofill date for a parsha's weekday reading: picks the week in the chosen direction, then gives
 * that week's Monday (or the next service in order of preference when Monday is displaced).
 * `upcoming` stays on a week until its Thursday has passed, so it can give a Monday before `today`.
 */
export function pickWeekdayAutofillDate(
  shabbatDates: readonly string[] | undefined,
  blockers: WeekdayReadingBlockers,
  today: string,
  direction: AutofillDirection,
): string | undefined {
  const weeks = (shabbatDates ?? []).flatMap(shabbat => {
    const open = weekdaySlotsFor(shabbat, blockers).filter(s => !s.displaced).map(s => s.date);
    const [preferred] = open;
    if (!preferred) return [];
    // The date that places this week before or after today.
    const marker = direction === 'upcoming' ? open.reduce((a, b) => (a > b ? a : b)) : preferred;
    return [{ marker, preferred }];
  });
  const picked = pickAutofillDate(weeks.map(w => w.marker), today, direction);
  return weeks.find(w => w.marker === picked)?.preferred;
}

/**
 * The week of services to offer: the one holding `selectedDate`, otherwise the one holding the date
 * autofill would pick. Undefined when the parsha has no available date.
 */
export function weekdaySlotsNear(
  shabbatDates: readonly string[] | undefined,
  blockers: WeekdayReadingBlockers,
  selectedDate: string,
  today: string,
  direction: AutofillDirection,
): WeekdaySlotDate[] | undefined {
  const weeks = (shabbatDates ?? []).map(s => weekdaySlotsFor(s, blockers));
  const holding = (date: string | undefined) => weeks.find(week => week.some(s => !s.displaced && s.date === date));
  return holding(selectedDate) ?? holding(pickWeekdayAutofillDate(shabbatDates, blockers, today, direction));
}
