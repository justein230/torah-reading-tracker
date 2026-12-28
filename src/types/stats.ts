import type { MappedRow } from './db.js';

// ── Filter state ──────────────────────────────────────────────────────────────

export interface Filters {
  sefarim: string[];
  years: number[];
  includeFutureDates: boolean;
  pctMode: string;
  showHolidayRing: boolean;
  showWeekdayRing: boolean;
}

// ── Forecast configuration ────────────────────────────────────────────────────

export interface ForecastConfig {
  lookbackYears: number | null;
  paceOverride: number | null;
}

// ── Per-sefer stats sub-object ────────────────────────────────────────────────

export interface SeferStats {
  totalAliyot: number;
  readAliyot: number;
  totalPseukim: number;
  readPseukim: number;
  readPct: number;
  rereadCount: number;
  committedAliyot: number;
  committedPseukim: number;
  specialReadPseukim: number;
  specialFuturePseukim: number;
}

// ── Per-year chart entry ──────────────────────────────────────────────────────

interface YearBySef {
  aliyot: number;        /* standard aliyot */
  pseukim: number;       /* raw total of those aliyot */
  uniquePseukim: number; /* within-year, within-sefer deduplicated: mirrors YearEntry.uniquePseukim */
}

export interface YearEntry {
  aliyot: number;       /* standard aliyot */
  pseukim: number;      /* raw total of those aliyot */
  newAliyot: number;    /* standard aliyot read for the first time this year (no re-reads) */
  newPseukim: number;   /* pseukim first covered this year across all years, by any kind of reading */
  uniquePseukim: number;/* pseukim covered this year by any kind of reading, each once; later years count re-reads again */
  occasions: string[];
  bySef: Record<string, YearBySef>;
}

// ── Aggregated stats (returned by computeStats) ───────────────────────────────

export interface Stats {
  totalAliyot: number;
  totalPseukim: number;
  readAliyot: number;
  readPseukim: number;
  readPct: number;
  rereadCount: number;
  committedAliyot: number;
  committedPseukim: number;
  committedPct: number;
  bySefer: Record<string, SeferStats>;
  byYear: Record<number, YearEntry>;
  byYearFuture: Record<number, YearEntry>;
  filteredRows: MappedRow[];
  specialReadPseukim: number;
  specialFuturePseukim: number;
  specialTotalPseukim: number;
}

// ── Forecast result ───────────────────────────────────────────────────────────

export interface ForecastResult {
  completion: Date;
  ratePerYear: number;
  remaining: number;
}
