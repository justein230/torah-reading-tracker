import { describe, it, expect } from 'vitest';
import {
  collectSessionRecords, sessionIds, buildSessionSections, sessionDetails, initialPicks,
  diffSession, editKeepsAnAliyah, type SessionRecords, type SectionLookups, type SessionEdit,
} from '../../../src/utils/readingSession.js';
import { makeRow, makeOA, makeWA, makeWR, makeSpecial, makeHosafah, makeReading } from '../../helpers/fixtures.js';
import type { ParshaPair } from '../../../src/types/index.js';

const SHABBAT = '2025-01-04';
const MONDAY  = '2025-01-06';

const PAIR: ParshaPair = { id: 5, name: 'תזריע-מצורע', name_en: 'Tazria-Metzora', parsha1_id: 1, parsha2_id: 2 };

// Bereishit aliyot 1–3 and 8, plus a double parsha whose combined aliyah 7 spans both parshiot.
const ALL_ROWS = [
  makeRow({ parsha: 'Bereishit', aliyah: 1 }),
  makeRow({ parsha: 'Bereishit', aliyah: 2, chapterStart: 2 }),
  makeRow({ parsha: 'Bereishit', aliyah: 3, chapterStart: 3 }),
  makeRow({ parsha: 'Bereishit', aliyah: 8, chapterStart: 6 }),
  makeRow({ parsha: 'Tazria',  aliyah: 1, pairNameEn: PAIR.name_en, combinedAliyah: 1, chapterStart: 12 }),
  makeRow({ parsha: 'Tazria',  aliyah: 7, pairNameEn: PAIR.name_en, combinedAliyah: 7, chapterStart: 13 }),
  makeRow({ parsha: 'Metzora', aliyah: 1, pairNameEn: PAIR.name_en, combinedAliyah: 7, chapterStart: 14 }),
];

const LOOKUPS: SectionLookups = {
  allRows: ALL_ROWS,
  pairs:   [PAIR],
  occasionAliyot: [
    makeOA({ id: 11, occasionId: 3, aliyahKey: '1' }),
    makeOA({ id: 12, occasionId: 3, aliyahKey: '2' }),
    makeOA({ id: 13, occasionId: 3, aliyahKey: 'M', isShabbatVariant: true }),
  ],
  weekdayAliyot: [
    makeWA({ id: 21, parsha: 'Noach', aliyahNum: 1, dateRead: SHABBAT }),
    makeWA({ id: 22, parsha: 'Noach', aliyahNum: 2, dateRead: '' }),
    makeWA({ id: 23, parsha: 'Noach', aliyahNum: 3, dateRead: '2024-10-01' }),
  ],
  TLIT: { Bereishit: 'Bereishit' },
};

const MINCHA_READING = makeWR({ id: 201, weekdayAliyahId: 21, parsha: 'Noach', dateRead: SHABBAT });

function session(over: Partial<SessionRecords> = {}): SessionRecords {
  return { date: SHABBAT, service: 'morning', readings: [], special: [], weekday: [], hosafot: [], ...over };
}

const edit = (s: SessionRecords, picked: Record<string, string[]>, over: Partial<SessionEdit> = {}): SessionEdit =>
  ({ date: s.date, occasion: '', location: '', picked, ...over });

describe('collectSessionRecords', () => {
  const sources = {
    readings: [makeReading({ id: 1 }), makeReading({ id: 2, date_read: MONDAY })],
    special:  [makeSpecial({ id: 3, dateRead: SHABBAT, occasionEn: 'Rosh Chodesh (Shabbat)' }), makeSpecial({ id: 4, dateRead: SHABBAT, occasionEn: 'Yom Kippur (Mincha)' })],
    // the same weekday aliyah, read at Shabbat Mincha and again on Monday
    weekday:  [makeWR({ id: 201, weekdayAliyahId: 21, dateRead: SHABBAT }), makeWR({ id: 202, weekdayAliyahId: 21, dateRead: MONDAY })],
    hosafot:  [makeHosafah({ id: 6, dateRead: SHABBAT })],
  };

  it('gathers a Shabbat morning: the parsha, its holiday maftir and hosafot, but not Mincha', () => {
    const s = collectSessionRecords(SHABBAT, 'morning', sources);
    expect(sessionIds(s)).toEqual({ readings: [1], special: [3], weekday: [], hosafot: [6] });
  });

  it('gathers a Shabbat Mincha: weekday aliyot and a "(Mincha)" holiday reading, never the parsha', () => {
    expect(sessionIds(collectSessionRecords(SHABBAT, 'mincha', sources))).toEqual({ readings: [], special: [4], weekday: [201], hosafot: [] });
  });

  it('gathers a Monday’s weekday aliyot as its morning session', () => {
    expect(sessionIds(collectSessionRecords(MONDAY, 'morning', sources))).toEqual({ readings: [2], special: [], weekday: [202], hosafot: [] });
  });
});

describe('buildSessionSections', () => {
  it('makes one section per parsha, with each read aliyah picked', () => {
    const s = session({ readings: [makeReading({ id: 1, aliyah: 1 }), makeReading({ id: 2, aliyah: 2 })] });
    const [sec] = buildSessionSections(s, LOOKUPS);
    expect(sec).toMatchObject({ kind: 'standard', key: 'standard|Bereishit', current: { 1: [1], 2: [2] } });
    expect(sec?.options.map(o => o.value)).toEqual(['1', '2', '3', '8']);
  });

  it('gives a session spanning two parshiot a section for each, rather than locking it', () => {
    const s = session({ readings: [makeReading({ id: 1 }), makeReading({ id: 2, parsha: 'Noach' })] });
    expect(buildSessionSections(s, LOOKUPS).map(sec => sec.key)).toEqual(['standard|Bereishit', 'standard|Noach']);
  });

  it('picks a double parsha by combined aliyah, one value covering both rows of a split aliyah', () => {
    const s = session({ readings: [
      makeReading({ id: 7, parsha: 'Tazria',  aliyah: 7, reading_type: 'double_parsha', pair_id: PAIR.id }),
      makeReading({ id: 8, parsha: 'Metzora', aliyah: 1, reading_type: 'double_parsha', pair_id: PAIR.id }),
    ] });
    const [sec] = buildSessionSections(s, LOOKUPS);
    expect(sec).toMatchObject({ kind: 'double', key: `double|${PAIR.id}`, current: { 7: [7, 8] } });
    expect(sec?.options.map(o => o.value)).toEqual(['1', '7']);
  });

  it('offers a holiday’s aliyot of the same Shabbat variant only', () => {
    const s = session({ special: [makeSpecial({ id: 31, occasionId: 3, occasionAliyahId: 11 })] });
    const [sec] = buildSessionSections(s, LOOKUPS);
    expect(sec).toMatchObject({ kind: 'holiday', current: { 11: [31] } });
    expect(sec?.options.map(o => o.value)).toEqual(['11', '12']);
  });

  it('offers every weekday aliyah, including one already read on another date', () => {
    const s = session({ service: 'mincha', weekday: [MINCHA_READING] });
    const [sec] = buildSessionSections(s, LOOKUPS);
    expect(sec).toMatchObject({ kind: 'weekday', current: { 21: [201] } });
    expect(sec?.options.map(o => [o.value, Boolean(o.disabled)])).toEqual([['21', false], ['22', false], ['23', false]]);
  });
});

describe('sessionDetails', () => {
  it('shares a value every row agrees on, across the occasion and note columns', () => {
    const s = session({ readings: [makeReading({ occasion: 'Chanukah', location: 'Shul' })], special: [makeSpecial({ note: 'Chanukah', location: 'Shul' })] });
    expect(sessionDetails(s)).toEqual({ occasion: { value: 'Chanukah', mixed: false }, location: { value: 'Shul', mixed: false } });
  });

  it('is mixed, and blank, when rows disagree', () => {
    const s = session({ readings: [makeReading({ location: 'Shul' }), makeReading({ id: 2, location: 'Home' })] });
    expect(sessionDetails(s).location).toEqual({ value: '', mixed: true });
  });
});

describe('diffSession', () => {
  const morning = session({
    readings: [makeReading({ id: 1, aliyah: 1, location: 'Shul' }), makeReading({ id: 2, aliyah: 2, location: 'Home' })],
    hosafot:  [makeHosafah({ id: 6 })],
  });
  const sections = buildSessionSections(morning, LOOKUPS);

  it('keeps every row and sends only the date when nothing else changed and details are mixed', () => {
    const body = diffSession(morning, sections, edit(morning, initialPicks(sections), { date: '2025-01-11' }), ALL_ROWS);
    expect(body).toMatchObject({ date_read: '2025-01-11', occasion: '', location: undefined, hosafot: { keep: [6], remove: [] } });
    expect(body.readings).toEqual({ keep: [1, 2], remove: [], add: [] });
  });

  it('applies a location typed over mixed values to every row', () => {
    expect(diffSession(morning, sections, edit(morning, initialPicks(sections), { location: 'Shul' }), ALL_ROWS).location).toBe('Shul');
  });

  it('removes unpicked aliyot and adds newly picked ones', () => {
    const body = diffSession(morning, sections, edit(morning, { 'standard|Bereishit': ['1', '3'] }), ALL_ROWS);
    expect(body.readings).toEqual({ keep: [1], remove: [2], add: [{ parsha: 'Bereishit', aliyah: 3 }] });
  });

  it('adds every component of a newly picked combined aliyah, and removes all of a dropped one', () => {
    const dbl = session({ readings: [makeReading({ id: 9, parsha: 'Tazria', aliyah: 1, reading_type: 'double_parsha', pair_id: PAIR.id })] });
    const secs = buildSessionSections(dbl, LOOKUPS);
    expect(diffSession(dbl, secs, edit(dbl, { [`double|${PAIR.id}`]: ['7'] }), ALL_ROWS).readings).toEqual({
      keep: [], remove: [9],
      add: [
        { parsha: 'Tazria',  aliyah: 7, reading_type: 'double_parsha', pair_id: PAIR.id },
        { parsha: 'Metzora', aliyah: 1, reading_type: 'double_parsha', pair_id: PAIR.id },
      ],
    });
  });

  it('routes holiday and weekday picks to their own tables', () => {
    const mincha = session({ service: 'mincha', weekday: [MINCHA_READING], special: [makeSpecial({ id: 31, occasionId: 3, occasionAliyahId: 11 })] });
    const secs = buildSessionSections(mincha, LOOKUPS);
    const body = diffSession(mincha, secs, edit(mincha, { 'holiday|3|0': ['12'], 'weekday|Noach': ['21', '22'] }), ALL_ROWS);
    expect(body.special).toEqual({ keep: [], remove: [31], add: [{ occasion_aliyah_id: 12 }] });
    expect(body.weekday).toEqual({ keep: [201], remove: [], add: [{ weekday_aliyah_id: 22 }] });
  });
});

describe('editKeepsAnAliyah', () => {
  it('is false once every picker is emptied, unless hosafot remain', () => {
    const s = session({ readings: [makeReading()] });
    expect(editKeepsAnAliyah(s, edit(s, { 'standard|Bereishit': [] }))).toBe(false);
    expect(editKeepsAnAliyah(session({ hosafot: [makeHosafah()] }), edit(s, {}))).toBe(true);
  });
});
