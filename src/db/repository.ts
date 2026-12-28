import { and, eq, inArray } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import * as schema from './schema.js';
import { sefarim, parshiot, parshaPairs, aliyot, readings, occasionAliyot, specialReadings, weekdayAliyot, weekdayReadings, hosafotReadings, torahChapters, occasions } from './schema.js';
import { ALIYOT_SQL, READINGS_SQL, LOCATION_STATS_SQL, OCCASIONS_SQL, OCCASION_ALIYOT_SQL, SPECIAL_READINGS_SQL, WEEKDAY_ALIYOT_SQL, WEEKDAY_READINGS_SQL, HOSAFOT_READINGS_SQL } from './queries.js';
import { localDateStr, isIsoDate } from '../utils/dates.js';
import type { MetaResult, RawRow, ReadingRecord, LocationStat, PostReadingBody, PutReadingBody, OccasionRecord, RawOccasionAliyahRow, RawSpecialReadingRow, PostSpecialReadingBody, RawWeekdayAliyahRow, RawWeekdayReadingRow, PostWeekdayReadingBody,RawHosafahRow, PostHosafahBody, PutSessionBody, SessionIds } from '../types/index.js';

// The one implementation of every read and write, shared by the Express server (better-sqlite3,
// synchronous) and the Capacitor app (sqlite-proxy, asynchronous). Drizzle's query builders can be
// awaited on both, so each body is written once with `await`.

// Either Drizzle driver: the server's sync one or the native async one.
// oxlint-disable-next-line no-explicit-any -- the run-result type differs per driver and is never read here
export type RepoDb = BaseSQLiteDatabase<'sync' | 'async', any, typeof schema>;

// Runs a raw SELECT and returns rows as column-name objects. Injected because the two platforms
// reach SQLite differently, and Drizzle's proxy driver returns raw-SQL rows without column names.
export type QueryRows = (sql: string, params?: Array<string | number | null>) => Promise<unknown[]>;

// Runs `work` as one database transaction: committed if it resolves, rolled back if it throws.
// Injected because each platform starts a transaction differently (raw BEGIN on better-sqlite3,
// the Capacitor plugin's beginTransaction on native).
export type Transact = <T>(work: () => Promise<T>) => Promise<T>;

export interface TransactionControl {
  begin:    () => unknown;
  commit:   () => unknown;
  rollback: () => unknown;
}

// Builds a Transact from one platform's begin/commit/rollback. Transactions are queued so two
// never interleave on the single shared connection.
export function createTransact(control: TransactionControl): Transact {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(async () => {
      await control.begin();
      try {
        const result = await work();
        await control.commit();
        return result;
      } catch (e: unknown) {
        // A failed commit may already have ended the transaction; the original error is what matters.
        try { await control.rollback(); } catch { /* nothing left to roll back */ }
        throw e;
      }
    });
    queue = run.catch(() => {});
    return run;
  };
}

// A failure the caller caused (bad input, missing row, duplicate). `status` is the HTTP code the
// server answers with; `detail` is the message both platforms show the user.
export class RepoError extends Error {
  constructor(readonly status: number, readonly detail: string) {
    super(detail);
    this.name = 'RepoError';
  }
}

// ── helpers ───────────────────────────────────────────────────────────────────

// Strips control characters from user-supplied free text (occasion/location/note)
// before it's stored and later echoed into the public ICS calendar feed.
export function cleanText(s: string): string {
  // oxlint-disable-next-line no-control-regex -- intentional: stripping control chars is the point
  return s.replace(/[\x00-\x1F\x7F]/g, '').trim();
}

// Cleans whichever free-text details were given, leaving absent ones absent.
function cleanedDetails(details: Record<string, string>): Record<string, string | null> {
  return Object.fromEntries(Object.entries(details).map(([k, v]) => [k, cleanOrNull(v)]));
}

// Cleans an optional free-text field, collapsing missing/empty/control-only input to null
// so it stores as NULL rather than ''.
export function cleanOrNull(s: string | undefined | null): string | null {
  return s ? cleanText(s) || null : null;
}

// better-sqlite3 sets `code`; the Capacitor plugin only reports the message. Drizzle may wrap either in `cause`.
export function isUniqueConstraint(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const { code, message, cause } = e as { code?: unknown; message?: unknown; cause?: unknown };
  return code === 'SQLITE_CONSTRAINT_UNIQUE'
    || (typeof message === 'string' && message.includes('UNIQUE constraint failed'))
    || isUniqueConstraint(cause);
}

function requireFields(body: object, fields: string[]): void {
  const missing = fields.filter(f => !(body as Record<string, unknown>)[f]);
  if (missing.length) throw new RepoError(400, `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} required`);
}

function requireDate(date: unknown): void {
  if (!isIsoDate(date)) throw new RepoError(400, 'date_read must be a date written as YYYY-MM-DD');
}

// Coerces the given fields to positive integers. Prevents non-numeric input from reaching the
// chapter/verse columns that drive the chapter*1000+verse overlap arithmetic in queries.ts and compute.ts.
function requireInts<F extends string>(body: object, fields: F[]): Record<F, number> {
  const out = {} as Record<F, number>;
  for (const f of fields) {
    const raw = (body as Record<string, unknown>)[f];
    const n = typeof raw === 'string' || typeof raw === 'number' ? Number.parseInt(String(raw), 10) : Number.NaN;
    if (!Number.isFinite(n) || n < 1) throw new RepoError(400, `${f} must be a positive integer`);
    out[f] = n;
  }
  return out;
}

async function assertFound(row: unknown, label: string): Promise<void> {
  if (!(await row)) throw new RepoError(404, `${label} not found`);
}

// Runs an insert that returns the new row's id, turning a duplicate-key failure into a 409. The insert
// is passed as a function because the sync driver throws as soon as the query is built, not when awaited.
async function insertId(insert: () => PromiseLike<Array<{ id: number }>> | Array<{ id: number }>, duplicateDetail: string): Promise<number> {
  try {
    const [row] = await insert();
    if (!row) throw new Error('Insert returned no row');
    return row.id;
  } catch (e: unknown) {
    throw isUniqueConstraint(e) ? new RepoError(409, duplicateDetail) : e;
  }
}

// The tables whose rows are edited or removed by id from the UI, each with an `id` primary key.
type ReadingTable = typeof readings | typeof specialReadings | typeof weekdayReadings | typeof hosafotReadings;
type DatedNoteTable = typeof weekdayReadings | typeof hosafotReadings;

// The four tables a session spans, keyed as in SessionIds and PutSessionBody.
const SESSION_TABLES: ReadonlyArray<{ key: keyof SessionIds; table: ReadingTable; label: string }> = [
  { key: 'readings', table: readings,        label: 'Reading' },
  { key: 'special',  table: specialReadings, label: 'Special reading' },
  { key: 'weekday',  table: weekdayReadings, label: 'Weekday reading' },
  { key: 'hosafot',  table: hosafotReadings, label: 'Hosafah reading' },
];

const sessionIdsBy = (ids: (key: keyof SessionIds) => number[]): SessionIds =>
  ({ readings: ids('readings'), special: ids('special'), weekday: ids('weekday'), hosafot: ids('hosafot') });

export function createRepository(db: RepoDb, queryRows: QueryRows, transact: Transact) {
  // 404s unless every id is a row of `table`.
  async function assertAllFound(table: ReadingTable, ids: number[], label: string): Promise<void> {
    if (!ids.length) return;
    const found = await db.select({ id: table.id }).from(table).where(inArray(table.id, ids)).all();
    if (found.length !== new Set(ids).size) throw new RepoError(404, `${label} not found`);
  }

  async function removeAll(table: ReadingTable, ids: number[]): Promise<void> {
    if (ids.length) await db.delete(table).where(inArray(table.id, ids)).run();
  }

  async function assertSessionRowsFound(ids: SessionIds): Promise<void> {
    for (const { key, table, label } of SESSION_TABLES) await assertAllFound(table, ids[key], label);
  }

  async function removeSessionRows(ids: SessionIds): Promise<void> {
    for (const { key, table } of SESSION_TABLES) await removeAll(table, ids[key]);
  }

  async function aliyahIdsOf(readingIds: number[]): Promise<number[]> {
    if (!readingIds.length) return [];
    const found = await db.select({ aliyahId: readings.aliyahId }).from(readings).where(inArray(readings.id, readingIds)).all();
    return [...new Set(found.map(r => r.aliyahId))];
  }

  // Each aliyah's readings hold exactly one counted (standard/double_parsha) row: its earliest read.
  // Every other read is 'additional'. ALIYOT_SQL takes the counted row's date as `orig` and the
  // additional dates as `fut`, so if a later read were counted, an earlier past read would land in
  // `fut` and the aliyah would show as scheduled rather than read. Run after any write that adds,
  // removes or re-dates readings. Demotes before promoting, so at most one row is ever counted.
  async function normalizeCountedReading(aliyahIds: number[]): Promise<void> {
    for (const aliyahId of aliyahIds) {
      const [earliest, ...later] = await db.select({ id: readings.id, readingType: readings.readingType, pairId: readings.pairId })
        .from(readings).where(eq(readings.aliyahId, aliyahId)).orderBy(readings.dateRead, readings.id).all();
      if (!earliest) continue;
      const wronglyCounted = later.filter(r => r.readingType !== 'additional').map(r => r.id);
      if (wronglyCounted.length) await db.update(readings).set({ readingType: 'additional' }).where(inArray(readings.id, wronglyCounted)).run();
      if (earliest.readingType !== 'additional') continue;
      await db.update(readings)
        .set({ readingType: earliest.pairId == null ? 'standard' : 'double_parsha' })
        .where(eq(readings.id, earliest.id))
        .run();
    }
  }

  // Records one standard reading, then re-picks the aliyah's counted row (an earlier back-filled date
  // takes the count). Not a transaction of its own, so putSession can call it inside its own.
  async function insertReading(body: PostReadingBody): Promise<{ id: number; reading_type: string }> {
    requireFields(body, ['parsha', 'aliyah', 'date_read']);
    const { parsha, aliyah, date_read, occasion = '', location = '', pair_id, reading_type: requested } = body;
    requireDate(date_read);
    await assertKnown(parshaPairs, pair_id, 'pair_id');

    const aliyahRow = await db.select({ id: aliyot.id })
      .from(aliyot)
      .innerJoin(parshiot, eq(parshiot.id, aliyot.parshaId))
      .where(and(eq(parshiot.name, parsha), eq(aliyot.aliyah, aliyah)))
      .get();
    if (!aliyahRow) throw new RepoError(404, 'Aliyah not found');

    // Inserted as 'additional' when the aliyah is already counted; normalizeCountedReading below then
    // swaps the count over if this read is the earlier one.
    const existing = await db.select({ id: readings.id })
      .from(readings)
      .where(and(eq(readings.aliyahId, aliyahRow.id), inArray(readings.readingType, ['standard', 'double_parsha'])))
      .get();
    let insertedType = 'additional';
    if (!existing) insertedType = requested === 'double_parsha' ? 'double_parsha' : 'standard';

    const id = await insertId(() => db.insert(readings).values({
      aliyahId:    aliyahRow.id,
      dateRead:    date_read,
      occasion:    cleanOrNull(occasion),
      location:    cleanOrNull(location),
      readingType: insertedType,
      pairId:      pair_id ?? null,
    }).returning({ id: readings.id }).all(), 'This aliyah was already recorded on that date.');

    await normalizeCountedReading([aliyahRow.id]);
    const saved = await db.select({ readingType: readings.readingType }).from(readings).where(eq(readings.id, id)).get();
    return { id, reading_type: saved?.readingType ?? insertedType };
  }

  // Moves rows to a new date and details, turning a clash with another row on that date into a 409.
  async function updateRows(table: ReadingTable, ids: number[], values: Record<string, unknown>): Promise<void> {
    if (!ids.length) return;
    try {
      await db.update(table).set(values).where(inArray(table.id, ids)).run();
    } catch (e: unknown) {
      throw isUniqueConstraint(e) ? new RepoError(409, 'One of these aliyot is already recorded on that date.') : e;
    }
  }

  async function removeById(table: ReadingTable, id: number, label: string): Promise<void> {
    await assertFound(db.select({ id: table.id }).from(table).where(eq(table.id, id)).get(), label);
    await db.delete(table).where(eq(table.id, id)).run();
  }

  // Weekday and hosafot readings are edited the same way: a new date plus optional note/location.
  async function updateDatedNote(table: DatedNoteTable, id: number, body: { date_read: string; note?: string; location?: string }, label: string): Promise<void> {
    requireFields(body, ['date_read']);
    requireDate(body.date_read);
    await assertFound(db.select({ id: table.id }).from(table).where(eq(table.id, id)).get(), label);
    await updateRows(table, [id], { dateRead: body.date_read, note: cleanOrNull(body.note), location: cleanOrNull(body.location) });
  }

  // 400s a reference to a row that doesn't exist, which SQLite would otherwise report as a 500.
  // An absent (null/undefined) optional reference is fine.
  async function assertKnown(table: typeof parshiot | typeof parshaPairs | typeof occasions, id: number | null | undefined, field: string): Promise<void> {
    if (id == null) return;
    const found = await db.select({ id: table.id }).from(table).where(eq(table.id, id)).get();
    if (!found) throw new RepoError(400, `Unknown ${field}`);
  }

  const rows = <T>(sql: string, params: Array<string | number | null> = []) => queryRows(sql, params) as Promise<T[]>;

  const repo = {
    // ── reads ───────────────────────────────────────────────────────────────

    async fetchMeta(): Promise<MetaResult> {
      const [seferRows, parshaRows, pairRows, chapterRows] = await Promise.all([
        db.select({ id: sefarim.id, name: sefarim.name, name_en: sefarim.nameEn, color: sefarim.color }).from(sefarim).orderBy(sefarim.sortOrder).all(),
        db.select({ id: parshiot.id, name: parshiot.name, name_en: parshiot.nameEn }).from(parshiot).orderBy(parshiot.sortOrder).all(),
        db.select({ id: parshaPairs.id, name: parshaPairs.name, name_en: parshaPairs.nameEn, parsha1_id: parshaPairs.parsha1Id, parsha2_id: parshaPairs.parsha2Id }).from(parshaPairs).all(),
        db.select({ seferId: torahChapters.seferId, verseCount: torahChapters.verseCount }).from(torahChapters).orderBy(torahChapters.seferId, torahChapters.chapter).all(),
      ]);
      const cvMap: Record<number, number[]> = {};
      for (const r of chapterRows) {
        const arr = cvMap[r.seferId] ?? [];
        cvMap[r.seferId] = arr;
        arr.push(r.verseCount);
      }
      return {
        sefarim:  seferRows.map(s => ({ name: s.name, name_en: s.name_en, color: s.color, chapter_verses: cvMap[s.id] ?? [] })),
        parshiot: parshaRows,
        pairs:    pairRows,
      };
    },

    fetchAliyot:           () => rows<RawRow>(ALIYOT_SQL),
    fetchReadings:         () => rows<ReadingRecord>(READINGS_SQL),
    fetchOccasionAliyot:   () => rows<RawOccasionAliyahRow>(OCCASION_ALIYOT_SQL),
    fetchSpecialReadings:  () => rows<RawSpecialReadingRow>(SPECIAL_READINGS_SQL),
    fetchWeekdayAliyot:    () => rows<RawWeekdayAliyahRow>(WEEKDAY_ALIYOT_SQL),
    fetchWeekdayReadings:  () => rows<RawWeekdayReadingRow>(WEEKDAY_READINGS_SQL),
    fetchHosafotReadings:  () => rows<RawHosafahRow>(HOSAFOT_READINGS_SQL),

    fetchLocationStats(): Promise<LocationStat[]> {
      const today = localDateStr();
      return rows<LocationStat>(LOCATION_STATS_SQL, [today, today]);
    },

    async fetchOccasions(): Promise<OccasionRecord[]> {
      const found = await rows<{ id: number; name: string; name_en: string; category: string; sort_order: number }>(OCCASIONS_SQL);
      return found.map(r => ({ id: r.id, name: r.name, nameEn: r.name_en, category: r.category, sortOrder: r.sort_order }));
    },

    // ── standard readings ───────────────────────────────────────────────────

    // Each aliyah is counted once toward completion: its earliest read is standard/double_parsha and
    // every other read is 'additional' (see normalizeCountedReading).
    postReading: (body: PostReadingBody) => transact(() => insertReading(body)),

    async putReading(id: number, { occasion = '', location = '' }: PutReadingBody): Promise<{ id: number }> {
      await assertFound(db.select({ id: readings.id }).from(readings).where(eq(readings.id, id)).get(), 'Reading');
      await db.update(readings)
        .set({ occasion: cleanOrNull(occasion), location: cleanOrNull(location) })
        .where(eq(readings.id, id))
        .run();
      return { id };
    },

    // Deleting an aliyah's counted read hands its place to the earliest re-read (see normalizeCountedReading).
    deleteReading: (id: number) => transact(async () => {
      const aliyahIds = await aliyahIdsOf([id]);
      await removeById(readings, id, 'Reading');
      await normalizeCountedReading(aliyahIds);
    }),

    // ── special (occasion) readings ─────────────────────────────────────────

    async postSpecialReading(body: PostSpecialReadingBody): Promise<{ id: number }> {
      requireFields(body, ['occasion_aliyah_id', 'date_read']);
      const { occasion_aliyah_id, date_read, note = '', location = '' } = body;
      requireDate(date_read);
      await assertFound(db.select({ id: occasionAliyot.id }).from(occasionAliyot).where(eq(occasionAliyot.id, occasion_aliyah_id)).get(), 'Occasion aliyah');

      const id = await insertId(() => db.insert(specialReadings).values({
        occasionAliyahId: occasion_aliyah_id,
        dateRead:         date_read,
        note:             cleanOrNull(note),
        location:         cleanOrNull(location),
      }).returning({ id: specialReadings.id }).all(), 'This occasion aliyah was already recorded on that date.');
      return { id };
    },

    deleteSpecialReading: (id: number) => removeById(specialReadings, id, 'Special reading'),

    // ── weekday readings ────────────────────────────────────────────────────

    async postWeekdayReading(body: PostWeekdayReadingBody): Promise<{ id: number }> {
      requireFields(body, ['weekday_aliyah_id', 'date_read']);
      const { weekday_aliyah_id, date_read, note = '', location = '' } = body;
      requireDate(date_read);
      await assertFound(db.select({ id: weekdayAliyot.id }).from(weekdayAliyot).where(eq(weekdayAliyot.id, weekday_aliyah_id)).get(), 'Weekday aliyah');

      const id = await insertId(() => db.insert(weekdayReadings).values({
        weekdayAliyahId: weekday_aliyah_id,
        dateRead:        date_read,
        note:            cleanOrNull(note),
        location:        cleanOrNull(location),
      }).returning({ id: weekdayReadings.id }).all(), 'This weekday reading was already recorded on that date.');
      return { id };
    },

    putWeekdayReading: (id: number, body: { date_read: string; note?: string; location?: string }) =>
      updateDatedNote(weekdayReadings, id, body, 'Weekday reading'),

    deleteWeekdayReading: (id: number) => removeById(weekdayReadings, id, 'Weekday reading'),

    // ── hosafot readings ────────────────────────────────────────────────────

    async postHosafah(body: PostHosafahBody): Promise<{ id: number }> {
      requireFields(body, ['sefer', 'chapter_start', 'verse_start', 'chapter_end', 'verse_end', 'pseukim', 'date_read']);
      const ints = requireInts(body, ['chapter_start', 'verse_start', 'chapter_end', 'verse_end', 'pseukim']);
      const {
        sefer, parsha_id_1 = null, parsha_id_2 = null, occasion_id = null,
        is_double_parsha = 0, date_read, note = '', location = '',
      } = body;
      requireDate(date_read);
      const knownSefer = await db.select({ id: sefarim.id }).from(sefarim).where(eq(sefarim.name, sefer)).get();
      if (!knownSefer) throw new RepoError(400, 'Unknown sefer');
      await assertKnown(parshiot,  parsha_id_1, 'parsha_id_1');
      await assertKnown(parshiot,  parsha_id_2, 'parsha_id_2');
      await assertKnown(occasions, occasion_id, 'occasion_id');

      const id = await insertId(() => db.insert(hosafotReadings).values({
        sefer,
        parshaId1:      parsha_id_1,
        parshaId2:      parsha_id_2,
        occasionId:     occasion_id,
        isDoubleParsha: is_double_parsha ? 1 : 0,
        chapterStart:   ints.chapter_start,
        verseStart:     ints.verse_start,
        chapterEnd:     ints.chapter_end,
        verseEnd:       ints.verse_end,
        pseukim:        ints.pseukim,
        dateRead:       date_read,
        note:           cleanOrNull(note),
        location:       cleanOrNull(location),
      }).returning({ id: hosafotReadings.id }).all(), 'This hosafah reading was already recorded on that date.');
      return { id };
    },

    putHosafah: (id: number, body: { date_read: string; note?: string; location?: string }) =>
      updateDatedNote(hosafotReadings, id, body, 'Hosafah reading'),

    deleteHosafah: (id: number) => removeById(hosafotReadings, id, 'Hosafah reading'),

    // ── sessions ────────────────────────────────────────────────────────────
    // A session is every aliyah read in one service, across all four reading tables. It has no
    // row of its own: the client sends the ids it groups together. Both operations are all-or-nothing.

    async putSession(body: PutSessionBody): Promise<void> {
      requireFields(body, ['date_read']);
      const { date_read, occasion, location } = body;
      requireDate(date_read);
      const adds = { readings: body.readings?.add ?? [], special: body.special?.add ?? [], weekday: body.weekday?.add ?? [], hosafot: [] };
      const keep   = sessionIdsBy(k => body[k]?.keep   ?? []);
      const remove = sessionIdsBy(k => body[k]?.remove ?? []);

      if (SESSION_TABLES.some(({ key }) => keep[key].some(id => remove[key].includes(id)))) throw new RepoError(400, 'A reading cannot be both kept and removed');
      if (SESSION_TABLES.every(({ key }) => keep[key].length + adds[key].length === 0)) throw new RepoError(400, 'A session needs at least one aliyah; delete it instead');

      // Omitted occasion/location: each row keeps its own. readings stores the occasion text as
      // `occasion`; the other tables call the same text `note`.
      const given  = { ...(occasion === undefined ? {} : { occasion }),       ...(location === undefined ? {} : { location }) };
      const asNote = { ...(occasion === undefined ? {} : { note: occasion }), ...(location === undefined ? {} : { location }) };
      const readingCols = { dateRead: date_read, ...cleanedDetails(given) };
      const noteCols    = { dateRead: date_read, ...cleanedDetails(asNote) };

      await transact(async () => {
        await assertSessionRowsFound(sessionIdsBy(k => [...keep[k], ...remove[k]]));
        const touchedAliyot = await aliyahIdsOf([...keep.readings, ...remove.readings]);

        // Remove first, so a kept or added row may take the date a removed one held.
        await removeSessionRows(remove);
        for (const { key, table } of SESSION_TABLES) await updateRows(table, keep[key], key === 'readings' ? readingCols : noteCols);
        // Kept rows may have moved past (or before) another read of the same aliyah.
        await normalizeCountedReading(touchedAliyot);

        for (const a of adds.readings) await insertReading({ ...a, date_read, ...given });
        for (const a of adds.special)  await repo.postSpecialReading({ ...a, date_read, ...asNote });
        for (const a of adds.weekday)  await repo.postWeekdayReading({ ...a, date_read, ...asNote });
      });
    },

    async deleteSession(ids: SessionIds): Promise<void> {
      // Bodies arrive over HTTP, so a table may be missing altogether.
      const all = sessionIdsBy(k => ids[k] ?? []);
      if (SESSION_TABLES.every(({ key }) => !all[key].length)) throw new RepoError(400, 'No readings to delete');
      await transact(async () => {
        await assertSessionRowsFound(all);
        const touchedAliyot = await aliyahIdsOf(all.readings);
        await removeSessionRows(all);
        await normalizeCountedReading(touchedAliyot);
      });
    },
  };
  return repo;
}

export type Repository = ReturnType<typeof createRepository>;
