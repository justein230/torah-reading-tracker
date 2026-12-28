// @vitest-environment node

import { beforeEach, describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { createDb, createServerTransact } from '../../src/db/drizzle-server';
import { initDb } from '../../src/db/init';
import { createRepository, createTransact, RepoError, cleanText, cleanOrNull, isUniqueConstraint, type Repository } from '../../src/db/repository';
import { localDateStr } from '../../src/utils/dates';
import { MIGRATIONS_DIR } from '../helpers/migrations';

// The repository is what both the server and the native app run, so this suite exercises the
// shared logic (validation, 404/409 mapping, reading-type rules, cleaning) against a real,
// migrated and seeded in-memory database.

let raw: InstanceType<typeof Database>;
let repo: Repository;

beforeEach(() => {
  raw = new Database(':memory:');
  raw.pragma('foreign_keys = OFF');
  initDb(raw, MIGRATIONS_DIR);
  raw.pragma('foreign_keys = ON');
  repo = createRepository(createDb(raw), async (sql, params = []) => raw.prepare(sql).all(...params), createServerTransact(() => raw));
});

const one = <T = Record<string, unknown>>(sql: string, ...params: unknown[]) => raw.prepare(sql).get(...params) as T;
const aliyah = () => one<{ parsha: string; aliyah: number }>('SELECT p.name AS parsha, a.aliyah FROM aliyot a JOIN parshiot p ON p.id = a.parsha_id ORDER BY a.id LIMIT 1');
const rejection = async (work: Promise<unknown>) => work.then(() => null, (e: unknown) => e as RepoError);

const hosafah = (over: Record<string, unknown> = {}) => ({
  sefer: one<{ name: string }>('SELECT name FROM sefarim LIMIT 1').name,
  chapter_start: 1, verse_start: 1, chapter_end: 1, verse_end: 3, pseukim: 3, date_read: '2025-01-01', ...over,
});

describe('text cleaning', () => {
  it('strips control characters and trims', () => {
    expect(cleanText('  a\u0000b\nc\u007F ')).toBe('abc');
  });

  it.each([
    [undefined, null], [null, null], ['', null], ['\u0001\u0002', null], [' Shul ', 'Shul'],
  ])('cleanOrNull(%j) → %j', (input, expected) => {
    expect(cleanOrNull(input)).toBe(expected);
  });
});

describe('isUniqueConstraint', () => {
  it.each([
    [{ code: 'SQLITE_CONSTRAINT_UNIQUE' }, true],                                  // better-sqlite3
    [new Error('UNIQUE constraint failed: readings.aliyah_id'), true],             // Capacitor plugin
    [{ cause: { code: 'SQLITE_CONSTRAINT_UNIQUE' } }, true],                       // wrapped by Drizzle
    [new Error('something else'), false],
    [null, false],
    ['UNIQUE constraint failed', false],
  ])('%j → %s', (e, expected) => {
    expect(isUniqueConstraint(e)).toBe(expected);
  });
});

describe('fetchMeta', () => {
  it('returns every sefer with its per-chapter verse counts, plus parshiot and pairs', async () => {
    const meta = await repo.fetchMeta();
    expect(meta.sefarim.length).toBeGreaterThan(0);
    expect(meta.sefarim.every(s => s.chapter_verses.length > 0)).toBe(true);
    expect(meta.parshiot).toHaveLength(54);
    expect(meta.pairs.length).toBeGreaterThan(0);
  });
});

describe('fetchAliyot', () => {
  const firstRow = async () => (await repo.fetchAliyot()).find(r => r.aliyah === 1)!;

  it('returns every standard aliyah, unread at first', async () => {
    const rows = await repo.fetchAliyot();
    expect(rows.length).toBeGreaterThanOrEqual(378);
    expect(rows[0]).toEqual(expect.objectContaining({ orig: '', direct_orig: '', reread_count: 0 }));
  });

  it('reflects a reading in orig and direct_orig', async () => {
    await repo.postReading({ ...aliyah(), date_read: '2024-01-01' });
    expect(await firstRow()).toMatchObject({ orig: '2024-01-01', direct_orig: '2024-01-01' });
  });

  it('reflects a re-read in fut and reread_count', async () => {
    await repo.postReading({ ...aliyah(), date_read: '2024-01-01' });
    await repo.postReading({ ...aliyah(), date_read: '2025-06-01' });
    const row = await firstRow();
    expect(row.reread_count).toBe(1);
    expect(row.fut).toContain('2025-06-01');
  });

  it('puts a deleted reading back to unread', async () => {
    const { id } = await repo.postReading({ ...aliyah(), date_read: '2024-01-01' });
    await repo.deleteReading(id);
    expect((await firstRow()).orig).toBe('');
  });

  // Regression: a hosafah whose verse range exactly matches a standard aliyah (the reported
  // Bamidbar 4:21-4:37 case) must set that aliyah's `orig`; ALIYOT_SQL once had no hosafot_readings
  // branch in its `orig` COALESCE, so a fully-covering hosafah never marked the aliyah as read.
  it('sets orig when a hosafah fully covers the aliyah’s verse range', async () => {
    await repo.postHosafah(hosafah({ sefer: 'בראשית', chapter_end: 2, verse_end: 3, pseukim: 34, date_read: '2024-01-01' }));
    expect((await firstRow()).orig).toBe('2024-01-01');
  });
});

describe('standard readings', () => {
  it('records the first reading of an aliyah as standard, then later ones as additional', async () => {
    const a = aliyah();
    const first  = await repo.postReading({ ...a, date_read: '2025-01-01' });
    const second = await repo.postReading({ ...a, date_read: '2025-02-01' });
    expect(first.reading_type).toBe('standard');
    expect(second.reading_type).toBe('additional');
  });

  it('honours a requested double_parsha only for the first reading', async () => {
    const a = aliyah();
    expect((await repo.postReading({ ...a, date_read: '2025-01-01', reading_type: 'double_parsha' })).reading_type).toBe('double_parsha');
    expect((await repo.postReading({ ...a, date_read: '2025-02-01', reading_type: 'double_parsha' })).reading_type).toBe('additional');
  });

  it.each([
    ['parsha', { parsha: '' }, 'parsha is required'],
    ['several fields', { parsha: '', aliyah: 0 }, 'parsha, aliyah are required'],
  ])('400s when %s missing', async (_label, over, detail) => {
    const err = await rejection(repo.postReading({ ...aliyah(), date_read: '2025-01-01', ...over }));
    expect(err).toMatchObject({ status: 400, detail });
  });

  it('404s on an unknown aliyah', async () => {
    const err = await rejection(repo.postReading({ parsha: 'Nope', aliyah: 1, date_read: '2025-01-01' }));
    expect(err).toMatchObject({ status: 404, detail: 'Aliyah not found' });
  });

  it('409s on the same aliyah and date twice', async () => {
    const body = { ...aliyah(), date_read: '2025-01-01' };
    await repo.postReading(body);
    const err = await rejection(repo.postReading(body));
    expect(err).toBeInstanceOf(RepoError);
    expect(err).toMatchObject({ status: 409, detail: 'This aliyah was already recorded on that date.' });
  });

  it('cleans occasion and location, storing empty ones as NULL', async () => {
    const { id } = await repo.postReading({ ...aliyah(), date_read: '2025-01-01', occasion: 'Pesach\u0000', location: '\u0001' });
    expect(one('SELECT occasion, location FROM readings WHERE id = ?', id)).toEqual({ occasion: 'Pesach', location: null });
  });

  it('updates occasion and location, and 404s for a missing id', async () => {
    const { id } = await repo.postReading({ ...aliyah(), date_read: '2025-01-01' });
    await repo.putReading(id, { occasion: ' Shabbat ', location: '' });
    expect(one('SELECT occasion, location FROM readings WHERE id = ?', id)).toEqual({ occasion: 'Shabbat', location: null });
    expect(await rejection(repo.putReading(999999, {}))).toMatchObject({ status: 404, detail: 'Reading not found' });
  });

  it('deletes a reading, and 404s a second time', async () => {
    const { id } = await repo.postReading({ ...aliyah(), date_read: '2025-01-01' });
    await repo.deleteReading(id);
    expect(one('SELECT COUNT(*) AS n FROM readings').n).toBe(0);
    expect(await rejection(repo.deleteReading(id))).toMatchObject({ status: 404 });
  });

  // Only a standard/double_parsha row counts an aliyah as read, so deleting that row while re-reads
  // remain must hand the count to the earliest of them.
  it('hands the counted reading to the earliest re-read when it is deleted', async () => {
    const a = aliyah();
    const { id } = await repo.postReading({ ...a, date_read: '2025-01-01' });
    await repo.postReading({ ...a, date_read: '2025-03-01' });
    await repo.postReading({ ...a, date_read: '2025-02-01' });
    await repo.deleteReading(id);
    expect(raw.prepare('SELECT date_read, reading_type FROM readings ORDER BY date_read').all()).toEqual([
      { date_read: '2025-02-01', reading_type: 'standard' },
      { date_read: '2025-03-01', reading_type: 'additional' },
    ]);
    expect((await repo.fetchAliyot())[0]).toMatchObject({ orig: '2025-02-01' });
  });

  // The counted row is always the aliyah's earliest read. Back-filling an older read must take the
  // count from the later one, or that later date would show as the aliyah's first read and the
  // older one as a "re-read" (in `fut`), which reads as scheduled even though it is in the past.
  it('makes a back-filled earlier reading the counted one', async () => {
    const a = aliyah();
    await repo.postReading({ ...a, date_read: '2025-02-01' });
    const backfill = await repo.postReading({ ...a, date_read: '2024-02-01' });
    expect(backfill.reading_type).toBe('standard');
    expect(raw.prepare('SELECT date_read, reading_type FROM readings ORDER BY date_read').all()).toEqual([
      { date_read: '2024-02-01', reading_type: 'standard' },
      { date_read: '2025-02-01', reading_type: 'additional' },
    ]);
    expect((await repo.fetchAliyot())[0]).toMatchObject({ orig: '2024-02-01', fut: '2025-02-01' });
  });

  it('leaves the counted reading alone when a re-read is deleted', async () => {
    const a = aliyah();
    await repo.postReading({ ...a, date_read: '2025-01-01' });
    const { id } = await repo.postReading({ ...a, date_read: '2025-02-01' });
    await repo.deleteReading(id);
    expect(raw.prepare('SELECT date_read, reading_type FROM readings').all()).toEqual([{ date_read: '2025-01-01', reading_type: 'standard' }]);
  });
});

describe('special readings', () => {
  const occasionAliyah = () => one<{ id: number }>('SELECT id FROM occasion_aliyot LIMIT 1').id;

  it('creates, rejects duplicates, and deletes', async () => {
    const body = { occasion_aliyah_id: occasionAliyah(), date_read: '2025-01-01', note: 'n' };
    const { id } = await repo.postSpecialReading(body);
    expect(await rejection(repo.postSpecialReading(body))).toMatchObject({ status: 409 });
    await repo.deleteSpecialReading(id);
    expect(await rejection(repo.deleteSpecialReading(id))).toMatchObject({ status: 404, detail: 'Special reading not found' });
  });

  it('400s without date_read and 404s for an unknown occasion aliyah', async () => {
    expect(await rejection(repo.postSpecialReading({ occasion_aliyah_id: occasionAliyah(), date_read: '' }))).toMatchObject({ status: 400 });
    expect(await rejection(repo.postSpecialReading({ occasion_aliyah_id: 999999, date_read: '2025-01-01' }))).toMatchObject({ status: 404, detail: 'Occasion aliyah not found' });
  });
});

describe('weekday readings', () => {
  const weekdayAliyah = () => one<{ id: number }>('SELECT id FROM weekday_aliyot LIMIT 1').id;

  it('creates, edits (empty note/location become NULL) and deletes', async () => {
    const { id } = await repo.postWeekdayReading({ weekday_aliyah_id: weekdayAliyah(), date_read: '2025-01-01', note: 'x', location: 'y' });
    await repo.putWeekdayReading(id, { date_read: '2025-01-02', note: '', location: undefined });
    expect(one('SELECT date_read, note, location FROM weekday_readings WHERE id = ?', id)).toEqual({ date_read: '2025-01-02', note: null, location: null });
    await repo.deleteWeekdayReading(id);
    expect(one('SELECT COUNT(*) AS n FROM weekday_readings').n).toBe(0);
  });

  it('records the same aliyah at Shabbat Mincha and again on Monday, each with its own details', async () => {
    const weekday_aliyah_id = weekdayAliyah();
    await repo.postWeekdayReading({ weekday_aliyah_id, date_read: '2024-12-28', location: 'Shul' });
    await repo.postWeekdayReading({ weekday_aliyah_id, date_read: '2024-12-30', note: 'monday' });
    expect((await repo.fetchWeekdayReadings()).map(r => [r.date_read, r.location, r.note])).toEqual([
      ['2024-12-30', '', 'monday'],
      ['2024-12-28', 'Shul', ''],
    ]);
    expect((await repo.fetchWeekdayAliyot()).find(wa => wa.id === weekday_aliyah_id)?.all_dates).toBe('2024-12-28,2024-12-30');
  });

  it('409s moving a reading onto a date the aliyah was already read', async () => {
    const weekday_aliyah_id = weekdayAliyah();
    await repo.postWeekdayReading({ weekday_aliyah_id, date_read: '2024-12-28' });
    const { id } = await repo.postWeekdayReading({ weekday_aliyah_id, date_read: '2024-12-30' });
    expect(await rejection(repo.putWeekdayReading(id, { date_read: '2024-12-28' }))).toMatchObject({ status: 409 });
  });

  it('400s without weekday_aliyah_id, 404s an unknown one, and 409s a second reading on the same date', async () => {
    expect(await rejection(repo.postWeekdayReading({ weekday_aliyah_id: 0, date_read: '2024-01-01' }))).toMatchObject({ status: 400 });
    expect(await rejection(repo.postWeekdayReading({ weekday_aliyah_id: 999999, date_read: '2024-01-01' }))).toMatchObject({ status: 404 });
    await repo.postWeekdayReading({ weekday_aliyah_id: weekdayAliyah(), date_read: '2024-01-01' });
    const err = await rejection(repo.postWeekdayReading({ weekday_aliyah_id: weekdayAliyah(), date_read: '2024-01-01' }));
    expect(err).toMatchObject({ status: 409, detail: 'This weekday reading was already recorded on that date.' });
  });

  it('400s an edit without date_read and 404s a missing id', async () => {
    expect(await rejection(repo.putWeekdayReading(1, { date_read: '' }))).toMatchObject({ status: 400 });
    expect(await rejection(repo.putWeekdayReading(999999, { date_read: '2025-01-01' }))).toMatchObject({ status: 404, detail: 'Weekday reading not found' });
  });
});

describe('hosafot readings', () => {
  it('creates, edits and deletes', async () => {
    const { id } = await repo.postHosafah(hosafah({ chapter_start: '2' }));
    expect(one('SELECT chapter_start FROM hosafot_readings WHERE id = ?', id)).toEqual({ chapter_start: 2 });
    await repo.putHosafah(id, { date_read: '2025-03-03', note: ' n ' });
    expect(one('SELECT date_read, note, location FROM hosafot_readings WHERE id = ?', id)).toEqual({ date_read: '2025-03-03', note: 'n', location: null });
    await repo.deleteHosafah(id);
    expect(await rejection(repo.deleteHosafah(id))).toMatchObject({ status: 404, detail: 'Hosafah reading not found' });
  });

  it('stores is_double_parsha as 1/0', async () => {
    const { id } = await repo.postHosafah(hosafah({ is_double_parsha: true }));
    expect(one('SELECT is_double_parsha FROM hosafot_readings WHERE id = ?', id)).toEqual({ is_double_parsha: 1 });
  });

  it.each(['chapter_start', 'verse_start', 'chapter_end', 'verse_end', 'pseukim'])('400s when %s is not a positive integer', async field => {
    expect(await rejection(repo.postHosafah(hosafah({ [field]: 'abc' })))).toMatchObject({ status: 400, detail: `${field} must be a positive integer` });
    expect(await rejection(repo.postHosafah(hosafah({ [field]: -1 })))).toMatchObject({ status: 400 });
  });

  it('400s when required fields are missing', async () => {
    expect(await rejection(repo.postHosafah(hosafah({ sefer: '', date_read: '' })))).toMatchObject({ status: 400, detail: 'sefer, date_read are required' });
  });
});

describe('double_dates', () => {
  const pair = () => one<{ id: number; parsha: string }>('SELECT pp.id, p.name AS parsha FROM parsha_pairs pp JOIN parshiot p ON p.id = pp.parsha1_id LIMIT 1');
  const rowOf = async (parsha: string) => (await repo.fetchAliyot()).find(r => r.parsha === parsha && r.aliyah === 1)!;

  it('lists a double reading that is only a re-read, and no individual one', async () => {
    const { id, parsha } = pair();
    await repo.postReading({ parsha, aliyah: 1, date_read: '2024-01-06' });
    await repo.postReading({ parsha, aliyah: 1, date_read: '2025-04-05', reading_type: 'double_parsha', pair_id: id });
    expect((await rowOf(parsha)).double_dates).toBe('2025-04-05');
  });

  it('keeps the double date when a back-filled individual read takes over the count', async () => {
    const { id, parsha } = pair();
    await repo.postReading({ parsha, aliyah: 1, date_read: '2025-04-05', reading_type: 'double_parsha', pair_id: id });
    await repo.postReading({ parsha, aliyah: 1, date_read: '2024-01-06' });
    expect((await rowOf(parsha)).double_dates).toBe('2025-04-05');
  });
});

describe('input validation', () => {
  const BAD_DATE = { status: 400, detail: 'date_read must be a date written as YYYY-MM-DD' };
  const badDate = 'next week';

  it('400s a date that is not a real YYYY-MM-DD day, on every write that takes one', async () => {
    const a = aliyah();
    const { id: hosafahId } = await repo.postHosafah(hosafah());
    const writes = [
      () => repo.postReading({ ...a, date_read: '2025-02-30' }),
      () => repo.postSpecialReading({ occasion_aliyah_id: 1, date_read: badDate }),
      () => repo.postWeekdayReading({ weekday_aliyah_id: 1, date_read: badDate }),
      () => repo.postHosafah(hosafah({ date_read: badDate })),
      () => repo.putHosafah(hosafahId, { date_read: badDate }),
      () => repo.putWeekdayReading(1, { date_read: badDate }),
      () => repo.putSession({ date_read: badDate, hosafot: { keep: [hosafahId], remove: [] } }),
    ];
    for (const write of writes) expect(await rejection(write())).toMatchObject(BAD_DATE);
    expect(one('SELECT COUNT(*) AS n FROM readings')).toEqual({ n: 0 });
  });

  it.each([
    ['sefer',       { sefer: 'Nope' }],
    ['parsha_id_1', { parsha_id_1: 9999 }],
    ['parsha_id_2', { parsha_id_2: 9999 }],
    ['occasion_id', { occasion_id: 9999 }],
  ])('400s a hosafah with an unknown %s', async (field, over) => {
    expect(await rejection(repo.postHosafah(hosafah(over)))).toMatchObject({ status: 400, detail: `Unknown ${field}` });
  });

  it('400s a reading with an unknown pair_id', async () => {
    const err = await rejection(repo.postReading({ ...aliyah(), date_read: '2025-01-01', pair_id: 9999 }));
    expect(err).toMatchObject({ status: 400, detail: 'Unknown pair_id' });
  });
});

describe('duplicate guards', () => {
  it('409s recording or moving a hosafah onto an identical range and date', async () => {
    await repo.postHosafah(hosafah());
    expect(await rejection(repo.postHosafah(hosafah()))).toMatchObject({ status: 409, detail: 'This hosafah reading was already recorded on that date.' });
    const { id } = await repo.postHosafah(hosafah({ date_read: '2025-02-01' }));
    expect(await rejection(repo.putHosafah(id, { date_read: '2025-01-01' }))).toMatchObject({ status: 409 });
  });

  it('the database itself refuses a second counted reading of an aliyah', async () => {
    await repo.postReading({ ...aliyah(), date_read: '2025-01-01' });
    const insert = () => raw.prepare("INSERT INTO readings (aliyah_id, date_read, reading_type) SELECT aliyah_id, '2025-02-01', 'standard' FROM readings").run();
    expect(insert).toThrow(/UNIQUE constraint failed/);
  });
});

describe('fetchLocationStats', () => {
  it('splits readings into past and upcoming around today (local)', async () => {
    const a = aliyah();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    await repo.postReading({ ...a, date_read: localDateStr(), location: 'Shul' });
    await repo.postReading({ ...a, date_read: localDateStr(tomorrow), location: 'Shul' });
    expect(await repo.fetchLocationStats()).toEqual([{ location: 'Shul', count: 2, past_count: 1, upcoming_count: 1 }]);
  });
});

describe('fetchLocationStats across reading types', () => {
  it('counts standard, weekday and hosafot readings together and buckets them by date', async () => {
    const weekdayAliyahId = one<{ id: number }>('SELECT id FROM weekday_aliyot LIMIT 1').id;
    await repo.postReading({ ...aliyah(), date_read: '2024-01-01', location: 'Shul' });
    await repo.postWeekdayReading({ weekday_aliyah_id: weekdayAliyahId, date_read: '2024-01-02', location: 'Shul' });
    await repo.postHosafah(hosafah({ date_read: '2099-01-03', location: 'Shul' }));
    expect(await repo.fetchLocationStats()).toEqual([{ location: 'Shul', count: 3, past_count: 2, upcoming_count: 1 }]);
  });
});

describe('fetchOccasions', () => {
  it('maps snake_case columns to the camelCase OccasionRecord', async () => {
    const [first] = await repo.fetchOccasions();
    expect(Object.keys(first ?? {}).sort()).toEqual(['category', 'id', 'name', 'nameEn', 'sortOrder']);
  });
});

describe('createTransact', () => {
  const control = () => {
    const calls: string[] = [];
    return { calls, begin: () => calls.push('begin'), commit: () => calls.push('commit'), rollback: () => calls.push('rollback') };
  };

  it('commits work that resolves and rolls back work that throws', async () => {
    const c = control();
    const transact = createTransact(c);
    expect(await transact(async () => 'ok')).toBe('ok');
    expect(await rejection(transact(async () => { throw new Error('boom'); }))).toMatchObject({ message: 'boom' });
    expect(c.calls).toEqual(['begin', 'commit', 'begin', 'rollback']);
  });

  it('keeps the original error when the rollback fails too', async () => {
    const transact = createTransact({ begin: () => {}, commit: () => {}, rollback: () => { throw new Error('no transaction'); } });
    expect(await rejection(transact(async () => { throw new Error('boom'); }))).toMatchObject({ message: 'boom' });
  });

  it('runs one transaction at a time', async () => {
    const c = control();
    const transact = createTransact(c);
    let release!: () => void;
    const first  = transact(() => new Promise<void>(resolve => { release = resolve; }));
    const second = transact(async () => { c.calls.push('second work'); });
    await new Promise(resolve => setTimeout(resolve, 0)); // let both queue up; only the first may start
    expect(c.calls).toEqual(['begin']);
    release();
    await Promise.all([first, second]);
    expect(c.calls).toEqual(['begin', 'commit', 'begin', 'second work', 'commit']);
  });
});

describe('sessions', () => {
  const PARSHA = () => aliyah().parsha;
  const count  = (table: string) => one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`).n;
  const occasionAliyahIds = () => (raw.prepare('SELECT id FROM occasion_aliyot WHERE occasion_id = (SELECT MIN(occasion_id) FROM occasion_aliyot) ORDER BY id LIMIT 2').all() as Array<{ id: number }>).map(r => r.id);
  const weekdayAliyahIds  = () => (raw.prepare('SELECT id FROM weekday_aliyot ORDER BY id LIMIT 3').all() as Array<{ id: number }>).map(r => r.id);

  // A Shabbat morning of aliyot 1–2 plus a holiday aliyah and a hosafah, all on 2025-01-04.
  async function morning() {
    const date_read = '2025-01-04';
    const r1 = (await repo.postReading({ parsha: PARSHA(), aliyah: 1, date_read, occasion: 'one', location: 'Shul' })).id;
    const r2 = (await repo.postReading({ parsha: PARSHA(), aliyah: 2, date_read, occasion: 'two', location: 'Shul' })).id;
    const [oa1] = occasionAliyahIds();
    const s1 = (await repo.postSpecialReading({ occasion_aliyah_id: oa1!, date_read, note: 'h', location: 'Shul' })).id;
    const h1 = (await repo.postHosafah(hosafah({ date_read, location: 'Shul' }))).id;
    return { r1, r2, s1, h1 };
  }

  it('moves every table’s rows to the new date, keeping ids, and keeps each row’s own note when none is given', async () => {
    const { r1, r2, s1, h1 } = await morning();
    await repo.putSession({
      date_read: '2025-01-11', location: 'Home',
      readings: { keep: [r1, r2], remove: [], add: [] },
      special:  { keep: [s1], remove: [], add: [] },
      hosafot:  { keep: [h1], remove: [] },
    });
    expect(raw.prepare('SELECT id, date_read, occasion, location FROM readings ORDER BY id').all()).toEqual([
      { id: r1, date_read: '2025-01-11', occasion: 'one', location: 'Home' },
      { id: r2, date_read: '2025-01-11', occasion: 'two', location: 'Home' },
    ]);
    expect(one('SELECT date_read, note, location FROM special_readings WHERE id = ?', s1)).toEqual({ date_read: '2025-01-11', note: 'h', location: 'Home' });
    expect(one('SELECT date_read, location FROM hosafot_readings WHERE id = ?', h1)).toEqual({ date_read: '2025-01-11', location: 'Home' });
  });

  it('writes a given occasion to readings.occasion and to the other tables’ note, cleaned', async () => {
    const { r1, s1 } = await morning();
    await repo.putSession({ date_read: '2025-01-04', occasion: ' Chanukah\u0000 ', readings: { keep: [r1], remove: [], add: [] }, special: { keep: [s1], remove: [], add: [] } });
    expect(one('SELECT occasion FROM readings WHERE id = ?', r1)).toEqual({ occasion: 'Chanukah' });
    expect(one('SELECT note FROM special_readings WHERE id = ?', s1)).toEqual({ note: 'Chanukah' });
  });

  it('adds and removes aliyot, new rows taking the session’s date and details', async () => {
    const { r1, r2, s1 } = await morning();
    const [, oa2] = occasionAliyahIds();
    await repo.putSession({
      date_read: '2025-01-04', occasion: 'Shabbat', location: 'Shul',
      readings: { keep: [r1], remove: [r2], add: [{ parsha: PARSHA(), aliyah: 3 }] },
      special:  { keep: [], remove: [s1], add: [{ occasion_aliyah_id: oa2! }] },
    });
    expect(raw.prepare('SELECT a.aliyah, r.date_read, r.occasion, r.location FROM readings r JOIN aliyot a ON a.id = r.aliyah_id ORDER BY a.aliyah').all()).toEqual([
      { aliyah: 1, date_read: '2025-01-04', occasion: 'Shabbat', location: 'Shul' },
      { aliyah: 3, date_read: '2025-01-04', occasion: 'Shabbat', location: 'Shul' },
    ]);
    expect(raw.prepare('SELECT occasion_aliyah_id, note FROM special_readings').all()).toEqual([{ occasion_aliyah_id: oa2, note: 'Shabbat' }]);
  });

  it('adds weekday aliyot to a weekday session', async () => {
    const [w1, w2] = weekdayAliyahIds();
    const id = (await repo.postWeekdayReading({ weekday_aliyah_id: w1!, date_read: '2025-01-06' })).id;
    await repo.putSession({ date_read: '2025-01-09', weekday: { keep: [id], remove: [], add: [{ weekday_aliyah_id: w2! }] } });
    expect(raw.prepare('SELECT weekday_aliyah_id, date_read FROM weekday_readings ORDER BY weekday_aliyah_id').all()).toEqual([
      { weekday_aliyah_id: w1, date_read: '2025-01-09' },
      { weekday_aliyah_id: w2, date_read: '2025-01-09' },
    ]);
  });

  it('409s a move onto a date the aliyah was already read, and changes nothing', async () => {
    const { r1, r2, s1 } = await morning();
    await repo.postReading({ parsha: PARSHA(), aliyah: 2, date_read: '2025-01-11' });
    const before = raw.prepare('SELECT * FROM readings ORDER BY id').all();
    const err = await rejection(repo.putSession({
      date_read: '2025-01-11',
      readings: { keep: [r1, r2], remove: [], add: [] },
      special:  { keep: [], remove: [s1], add: [] },
    }));
    expect(err).toMatchObject({ status: 409 });
    expect(raw.prepare('SELECT * FROM readings ORDER BY id').all()).toEqual(before);
    expect(count('special_readings')).toBe(1); // the removal was rolled back too
  });

  it('409s moving a weekday session onto a date one of its aliyot was already read, and changes nothing', async () => {
    const [w1, w2] = weekdayAliyahIds();
    const id = (await repo.postWeekdayReading({ weekday_aliyah_id: w1!, date_read: '2025-01-06' })).id;
    await repo.postWeekdayReading({ weekday_aliyah_id: w2!, date_read: '2024-06-06' });
    const err = await rejection(repo.putSession({ date_read: '2024-06-06', weekday: { keep: [id], remove: [], add: [{ weekday_aliyah_id: w2! }] } }));
    expect(err).toMatchObject({ status: 409 });
    expect(one('SELECT date_read FROM weekday_readings WHERE id = ?', id)).toEqual({ date_read: '2025-01-06' });
  });

  it('404s an unknown id before changing anything', async () => {
    const { r1 } = await morning();
    const err = await rejection(repo.putSession({ date_read: '2025-02-01', readings: { keep: [r1, 999999], remove: [], add: [] } }));
    expect(err).toMatchObject({ status: 404, detail: 'Reading not found' });
    expect(one('SELECT date_read FROM readings WHERE id = ?', r1)).toEqual({ date_read: '2025-01-04' });
  });

  it.each([
    ['no date', { date_read: '' }, 'date_read is required'],
    ['a row both kept and removed', { date_read: '2025-01-04', readings: { keep: [1], remove: [1], add: [] } }, 'A reading cannot be both kept and removed'],
    ['nothing left in the session', { date_read: '2025-01-04', readings: { keep: [], remove: [1], add: [] } }, 'A session needs at least one aliyah; delete it instead'],
  ])('400s %s', async (_label, body, detail) => {
    expect(await rejection(repo.putSession(body))).toMatchObject({ status: 400, detail });
  });

  // Each aliyah's readings hold exactly one counted (standard/double_parsha) row. Removing it while a
  // re-read remains must hand the count to the re-read, or the aliyah would show as unread.
  it('hands the counted reading to the earliest remaining re-read when it is removed', async () => {
    const { r1, r2 } = await morning();
    await repo.postReading({ parsha: PARSHA(), aliyah: 1, date_read: '2025-03-01' });
    await repo.postReading({ parsha: PARSHA(), aliyah: 1, date_read: '2025-02-01' });
    await repo.putSession({ date_read: '2025-01-04', readings: { keep: [r2], remove: [r1], add: [] } });
    expect(raw.prepare(`SELECT r.date_read, r.reading_type FROM readings r JOIN aliyot a ON a.id = r.aliyah_id WHERE a.aliyah = 1 ORDER BY r.date_read`).all()).toEqual([
      { date_read: '2025-02-01', reading_type: 'standard' },
      { date_read: '2025-03-01', reading_type: 'additional' },
    ]);
    expect((await repo.fetchAliyot())[0]).toMatchObject({ orig: '2025-02-01' });
  });

  // Moving the counted read past a re-read must hand the count to the now-earlier re-read. Otherwise
  // the 2025 read lands in `fut` and the aliyah shows as scheduled for 2026, not read in 2025.
  it('hands the count to an earlier re-read when the counted reading is moved after it', async () => {
    const { r1 } = await morning();
    await repo.postReading({ parsha: PARSHA(), aliyah: 1, date_read: '2025-06-01' });
    await repo.putSession({ date_read: '2026-01-03', readings: { keep: [r1], remove: [], add: [] } });
    expect(raw.prepare(`SELECT r.date_read, r.reading_type FROM readings r JOIN aliyot a ON a.id = r.aliyah_id WHERE a.aliyah = 1 ORDER BY r.date_read`).all()).toEqual([
      { date_read: '2025-06-01', reading_type: 'standard' },
      { date_read: '2026-01-03', reading_type: 'additional' },
    ]);
    expect((await repo.fetchAliyot())[0]).toMatchObject({ orig: '2025-06-01', fut: '2026-01-03' });
  });

  it('promotes a double-parsha re-read back to double_parsha', async () => {
    const pair = one<{ id: number; parsha: string }>('SELECT pp.id, p.name AS parsha FROM parsha_pairs pp JOIN parshiot p ON p.id = pp.parsha1_id LIMIT 1');
    const first = (await repo.postReading({ parsha: pair.parsha, aliyah: 1, date_read: '2025-01-04', reading_type: 'double_parsha', pair_id: pair.id })).id;
    const other = (await repo.postReading({ parsha: pair.parsha, aliyah: 2, date_read: '2025-01-04', reading_type: 'double_parsha', pair_id: pair.id })).id;
    await repo.postReading({ parsha: pair.parsha, aliyah: 1, date_read: '2026-01-03', reading_type: 'double_parsha', pair_id: pair.id });
    await repo.putSession({ date_read: '2025-01-04', readings: { keep: [other], remove: [first], add: [] } });
    expect(one(`SELECT r.reading_type FROM readings r JOIN aliyot a ON a.id = r.aliyah_id WHERE a.aliyah = 1`)).toEqual({ reading_type: 'double_parsha' });
  });

  it('deletes a whole session across tables', async () => {
    const { r1, r2, s1, h1 } = await morning();
    const [w1] = weekdayAliyahIds();
    const w = (await repo.postWeekdayReading({ weekday_aliyah_id: w1!, date_read: '2025-01-04' })).id;
    await repo.deleteSession({ readings: [r1, r2], special: [s1], weekday: [w], hosafot: [h1] });
    expect([count('readings'), count('special_readings'), count('weekday_readings'), count('hosafot_readings')]).toEqual([0, 0, 0, 0]);
  });

  it('deleting a session 404s on an unknown id without deleting the rest, and 400s when empty', async () => {
    const { r1, s1 } = await morning();
    expect(await rejection(repo.deleteSession({ readings: [r1], special: [s1, 999999], weekday: [], hosafot: [] }))).toMatchObject({ status: 404 });
    expect([count('readings'), count('special_readings')]).toEqual([2, 1]);
    expect(await rejection(repo.deleteSession({ readings: [], special: [], weekday: [], hosafot: [] }))).toMatchObject({ status: 400 });
  });

  it('deleting a session hands the count to a remaining re-read', async () => {
    const { r1, r2 } = await morning();
    await repo.postReading({ parsha: PARSHA(), aliyah: 1, date_read: '2025-02-01' });
    await repo.deleteSession({ readings: [r1, r2], special: [], weekday: [], hosafot: [] });
    expect(one('SELECT reading_type FROM readings')).toEqual({ reading_type: 'standard' });
  });
});
