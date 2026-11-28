import { weekdayService, occasionService, type Service } from './logEntries.js';
import type {
  ReadingRecord, SpecialReadingRecord, MappedWeekdayAliyah, MappedHosafah, MappedRow, MappedOccasionAliyah,
  ParshaPair, PutSessionBody, SessionIds,
} from '../types/index.js';

// A session is every aliyah read in one service (one date's morning reading, or its Mincha), across
// the four reading tables. Nothing stores it: it is rebuilt here from the records, edited as a whole,
// and turned back into per-table keep/remove/add lists for the repository's putSession.

/** Every record of one session, per table. */
export interface SessionRecords {
  date:     string;
  service:  Service;
  readings: ReadingRecord[];
  special:  SpecialReadingRecord[];
  weekday:  MappedWeekdayAliyah[];
  hosafot:  MappedHosafah[];
}

export interface SessionSources {
  readings: ReadingRecord[];
  special:  SpecialReadingRecord[];
  weekday:  MappedWeekdayAliyah[];
  hosafot:  MappedHosafah[];
}

/** Picks one session's records out of everything recorded. Standard readings are always the morning's. */
export function collectSessionRecords(date: string, service: Service, src: SessionSources): SessionRecords {
  return {
    date, service,
    readings: service === 'morning' ? src.readings.filter(r => r.date_read === date) : [],
    special:  src.special.filter(sr => sr.dateRead === date && occasionService(sr.occasionEn) === service),
    weekday:  src.weekday.filter(wa => wa.dateRead === date && weekdayService(wa.dateRead) === service),
    hosafot:  src.hosafot.filter(hr => hr.dateRead === date && occasionService(hr.occasionEn) === service),
  };
}

/** Part of a morning session made of standard-reading rows only, e.g. the rows of one combined aliyah. */
export function readingsOnly(date: string, readings: ReadingRecord[]): SessionRecords {
  return { date, service: 'morning', readings, special: [], weekday: [], hosafot: [] };
}

export function sessionSize(s: SessionRecords): number {
  return s.readings.length + s.special.length + s.weekday.length + s.hosafot.length;
}

export function sessionIds(s: SessionRecords): SessionIds {
  return {
    readings: s.readings.map(r => r.id),
    special:  s.special.map(sr => sr.id),
    weekday:  s.weekday.map(wa => wa.readingId),
    hosafot:  s.hosafot.map(hr => hr.id),
  };
}

// ── aliyah sections ───────────────────────────────────────────────────────────

export interface SectionOption { value: string; label: string; disabled?: boolean }

/**
 * One aliyah picker in the session form. Each parsha, double-parsha pair, holiday (with its Shabbat
 * variant) and weekday parsha gets its own, so a picker never has to mix aliyot of different kinds.
 * `current` maps each picked value to the record ids it stands for (a double-parsha combined aliyah
 * can span two rows).
 */
export type SessionSection =
  | { kind: 'standard'; key: string; title: string; options: SectionOption[]; current: Record<string, number[]>; parsha: string }
  | { kind: 'double';   key: string; title: string; options: SectionOption[]; current: Record<string, number[]>; pair: ParshaPair }
  | { kind: 'holiday';  key: string; title: string; options: SectionOption[]; current: Record<string, number[]> }
  | { kind: 'weekday';  key: string; title: string; options: SectionOption[]; current: Record<string, number[]> };

export interface SectionLookups {
  allRows:        MappedRow[];
  pairs:          ParshaPair[];
  occasionAliyot: MappedOccasionAliyah[];
  weekdayAliyot:  MappedWeekdayAliyah[];
  TLIT:           Record<string, string>;
}

const verses = (r: { chapterStart: number; verseStart: number; chapterEnd: number; verseEnd: number }) =>
  `${r.chapterStart}:${r.verseStart}–${r.chapterEnd}:${r.verseEnd}`;

function pushTo(map: Record<string, number[]>, key: string, id: number): void {
  const ids = map[key] ?? [];
  ids.push(id);
  map[key] = ids;
}

/** A parsha's aliyot, 1–7 plus Maftir, as picker options. */
export function standardAliyahOptions(allRows: MappedRow[], parsha: string): SectionOption[] {
  return allRows.filter(r => r.parsha === parsha)
    .sort((a, b) => Number(a.aliyah) - Number(b.aliyah))
    .map(r => {
      const n = Number(r.aliyah);
      const name = n === 8 ? 'Maftir (M)' : `Aliyah ${n}`;
      return { value: String(n), label: `${name}  —  ${verses(r)} (${r.pseukim} v.)` };
    });
}

/** The aliyot (parsha + number) that make up each combined aliyah of a double parsha. */
export function doubleParshaComponents(allRows: MappedRow[], pair: ParshaPair, combinedAliyah: number): MappedRow[] {
  return allRows.filter(r => r.pairNameEn === pair.name_en && r.combinedAliyah === combinedAliyah)
    .sort((a, b) => a.chapterStart - b.chapterStart || a.verseStart - b.verseStart);
}

/** A double parsha's combined aliyot as picker options, each labelled with the verses it spans. */
export function doubleParshaOptions(allRows: MappedRow[], pair: ParshaPair): SectionOption[] {
  const combined = [...new Set(allRows.filter(r => r.pairNameEn === pair.name_en && r.combinedAliyah != null).map(r => r.combinedAliyah as number))]
    .sort((a, b) => a - b);
  return combined.map(n => {
    const parts = doubleParshaComponents(allRows, pair, n);
    const first = parts[0], last = parts.at(-1);
    const pseukim = parts.reduce((s, r) => s + r.pseukim, 0);
    const span = first && last ? `  —  ${first.chapterStart}:${first.verseStart}–${last.chapterEnd}:${last.verseEnd} (${pseukim} v.)` : '';
    return { value: String(n), label: `Aliyah ${n}${span}` };
  });
}

function readingSections(records: ReadingRecord[], lk: SectionLookups): SessionSection[] {
  const standard = new Map<string, Record<string, number[]>>();
  const double   = new Map<number, Record<string, number[]>>();
  for (const r of records) {
    const pair = r.pair_id == null ? undefined : lk.pairs.find(p => p.id === r.pair_id);
    const row  = pair && lk.allRows.find(a => a.parsha === r.parsha && Number(a.aliyah) === Number(r.aliyah));
    if (pair && row?.combinedAliyah != null) {
      if (!double.has(pair.id)) double.set(pair.id, {});
      pushTo(double.get(pair.id)!, String(row.combinedAliyah), r.id);
    } else {
      // A standalone read, or a double-parsha row whose combined aliyah can't be found: edit it by its own aliyah.
      if (!standard.has(r.parsha)) standard.set(r.parsha, {});
      pushTo(standard.get(r.parsha)!, String(Number(r.aliyah)), r.id);
    }
  }
  return [
    ...[...standard].map(([parsha, current]): SessionSection => ({
      kind: 'standard', key: `standard|${parsha}`, title: `${parsha}  —  ${lk.TLIT[parsha] ?? ''}`,
      options: standardAliyahOptions(lk.allRows, parsha), current, parsha,
    })),
    ...[...double].map(([pairId, current]): SessionSection => {
      const pair = lk.pairs.find(p => p.id === pairId)!;
      return { kind: 'double', key: `double|${pairId}`, title: `${pair.name}  —  ${pair.name_en}`, options: doubleParshaOptions(lk.allRows, pair), current, pair };
    }),
  ];
}

function holidaySections(records: SpecialReadingRecord[], lk: SectionLookups): SessionSection[] {
  const byOccasion = new Map<string, { title: string; occasionId: number; isShabbatVariant: boolean; current: Record<string, number[]> }>();
  for (const sr of records) {
    const key = `holiday|${sr.occasionId}|${Number(sr.isShabbatVariant)}`;
    if (!byOccasion.has(key)) byOccasion.set(key, { title: sr.occasionEn, occasionId: sr.occasionId, isShabbatVariant: sr.isShabbatVariant, current: {} });
    pushTo(byOccasion.get(key)!.current, String(sr.occasionAliyahId), sr.id);
  }
  return [...byOccasion].map(([key, h]) => ({
    kind: 'holiday', key, title: h.title, current: h.current,
    options: lk.occasionAliyot
      .filter(oa => oa.occasionId === h.occasionId && oa.isShabbatVariant === h.isShabbatVariant)
      .map(oa => ({ value: String(oa.id), label: `Aliyah ${oa.aliyahKey}  —  ${oa.parshaEn} ${verses(oa)} (${oa.pseukim} v.)` })),
  }));
}

// Each weekday aliyah can be recorded only once, so one already read on another date can't be added.
function weekdaySections(records: MappedWeekdayAliyah[], lk: SectionLookups): SessionSection[] {
  const inSession = new Set(records.map(wa => wa.id));
  const byParsha = new Map<string, Record<string, number[]>>();
  for (const wa of records) {
    if (!byParsha.has(wa.parsha)) byParsha.set(wa.parsha, {});
    pushTo(byParsha.get(wa.parsha)!, String(wa.id), wa.readingId);
  }
  return [...byParsha].map(([parsha, current]) => ({
    kind: 'weekday', key: `weekday|${parsha}`, title: `${parsha}  —  ${lk.TLIT[parsha] ?? ''} (weekday)`, current,
    options: lk.weekdayAliyot.filter(wa => wa.parsha === parsha).sort((a, b) => a.aliyahNum - b.aliyahNum).map(wa => {
      const readElsewhere = Boolean(wa.dateRead) && !inSession.has(wa.id);
      const readNote = readElsewhere ? '  ·  read ' + wa.dateRead : '';
      return {
        value:    String(wa.id),
        label:    `Aliyah ${wa.aliyahNum}  —  ${verses(wa)} (${wa.pseukim} v.)${readNote}`,
        disabled: readElsewhere,
      };
    }),
  }));
}

export function buildSessionSections(s: SessionRecords, lk: SectionLookups): SessionSection[] {
  return [...readingSections(s.readings, lk), ...holidaySections(s.special, lk), ...weekdaySections(s.weekday, lk)];
}

/**
 * How many aliyot the session holds as a reader counts them: a double parsha's combined aliyah is
 * one aliyah, even when it is stored as a row in each parsha. Each hosafah counts as one.
 */
export function sessionAliyahCount(sections: SessionSection[], s: SessionRecords): number {
  return sections.reduce((n, sec) => n + Object.keys(sec.current).length, 0) + s.hosafot.length;
}

// ── shared details ────────────────────────────────────────────────────────────

/** A detail every row shares. When rows disagree it is `mixed`, and left blank it keeps each row's own. */
export interface SharedDetail { value: string; mixed: boolean }

function sharedDetail(values: string[]): SharedDetail {
  const distinct = [...new Set(values)];
  return distinct.length > 1 ? { value: '', mixed: true } : { value: distinct[0] ?? '', mixed: false };
}

/** The session's occasion/note (readings.occasion, the other tables' note) and location. */
export function sessionDetails(s: SessionRecords): { occasion: SharedDetail; location: SharedDetail } {
  return {
    occasion: sharedDetail([...s.readings.map(r => r.occasion), ...s.special.map(r => r.note), ...s.weekday.map(r => r.note), ...s.hosafot.map(r => r.note)]),
    location: sharedDetail([...s.readings.map(r => r.location), ...s.special.map(r => r.location), ...s.weekday.map(r => r.location), ...s.hosafot.map(r => r.location)]),
  };
}

// ── diff ──────────────────────────────────────────────────────────────────────

export interface SessionEdit {
  date:     string;
  occasion: string;
  location: string;
  /** The picked values of each section, by section key. */
  picked:   Record<string, string[]>;
}

export function initialPicks(sections: SessionSection[]): Record<string, string[]> {
  return Object.fromEntries(sections.map(sec => [sec.key, Object.keys(sec.current)]));
}

/** A blank field over rows that disagree means "leave each row's own"; anything else applies to all. */
const detailToSend = (value: string, detail: SharedDetail): string | undefined =>
  (detail.mixed && value.trim() === '' ? undefined : value);

type SessionChanges = Required<Pick<PutSessionBody, 'readings' | 'special' | 'weekday'>>;

/** The table a section's rows live in: holiday and weekday have their own, the rest are readings. */
function tableOf(changes: SessionChanges, sec: SessionSection) {
  if (sec.kind === 'holiday') return changes.special;
  if (sec.kind === 'weekday') return changes.weekday;
  return changes.readings;
}

/** Records a newly picked value as the row(s) to insert. A combined aliyah is a row per parsha it spans. */
function addPicked(changes: SessionChanges, sec: SessionSection, value: string, allRows: MappedRow[]): void {
  switch (sec.kind) {
    case 'standard':
      changes.readings.add.push({ parsha: sec.parsha, aliyah: Number(value) });
      break;
    case 'double':
      for (const r of doubleParshaComponents(allRows, sec.pair, Number(value))) {
        changes.readings.add.push({ parsha: r.parsha, aliyah: Number(r.aliyah), reading_type: 'double_parsha', pair_id: sec.pair.id });
      }
      break;
    case 'holiday':
      changes.special.add.push({ occasion_aliyah_id: Number(value) });
      break;
    case 'weekday':
      changes.weekday.add.push({ weekday_aliyah_id: Number(value) });
      break;
  }
}

/** Turns an edited session into the repository's per-table keep/remove/add lists. */
export function diffSession(s: SessionRecords, sections: SessionSection[], edit: SessionEdit, allRows: MappedRow[]): PutSessionBody {
  const changes: SessionChanges = {
    readings: { keep: [], remove: [], add: [] },
    special:  { keep: [], remove: [], add: [] },
    weekday:  { keep: [], remove: [], add: [] },
  };

  for (const sec of sections) {
    const picked = new Set(edit.picked[sec.key] ?? []);
    const table  = tableOf(changes, sec);
    for (const [value, ids] of Object.entries(sec.current)) (picked.has(value) ? table.keep : table.remove).push(...ids);
    for (const value of picked) if (!(value in sec.current)) addPicked(changes, sec, value, allRows);
  }

  const details = sessionDetails(s);
  const body: PutSessionBody = {
    date_read: edit.date,
    occasion:  detailToSend(edit.occasion, details.occasion),
    location:  detailToSend(edit.location, details.location),
    ...changes,
    hosafot:   { keep: s.hosafot.map(hr => hr.id), remove: [] },
  };
  return body;
}

/** Whether an edit leaves at least one aliyah in the session (the repository refuses an empty one). */
export function editKeepsAnAliyah(s: SessionRecords, edit: SessionEdit): boolean {
  return s.hosafot.length > 0 || Object.values(edit.picked).some(values => values.length > 0);
}
