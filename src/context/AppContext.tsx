import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { fetchMeta, fetchAliyot, fetchHebcal, mapRow, enrichRows, mapOccasionAliyahRow, mapSpecialReadingRow,
         mapWeekdayAliyahRow, mapHosafahRow, fetchOccasions, fetchOccasionAliyot, fetchSpecialReadings,
         mapWeekdayReadingRow, fetchWeekdayAliyot, fetchWeekdayReadings, fetchHosafotReadings, fetchAuthStatus } from '../api.js';
import { computeStats, enrichPartialOrig, enrichOccasionPartialOrig, enrichWeekdayPartialOrig, enrichHosafotPartialOrig } from '../compute.js';
import { TABS } from '../constants.js';
import { useToday } from '../hooks/useToday.js';
import { logEvent } from '../utils/logger-client/index.js';
import { errText } from '../utils/errText.js';
import { NO_HOLIDAY_DATES } from '../utils/occasionDates.js';
import { buildMetaLookups, EMPTY_LOOKUPS, type MetaLookups } from '../utils/metaLookups.js';
import type { AppContextValue, HebcalData, MappedRow, MappedOccasionAliyah, MappedHosafah, OccasionRecord, SpecialReadingRecord, WeekdayReadingRecord,
              Filters, ForecastConfig, AppSettings } from '../types/index.js';

const SETTINGS_KEY = 'torah-tracker:settings';
const DEFAULT_SETTINGS: AppSettings = { liveHebcalLookups: false, debugLogging: false };

// Persisted across reloads (unlike filters/sortMode/etc., which are plain in-memory
// state) since it's an opt-in "make a live third-party call" preference — resetting it
// on every reload would defeat the point of it being a toggle at all.
function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) as Partial<AppSettings> };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

// [0, 9999] cache years until the initial /api/hebcal load resolves (or if it fails), so no date is
// misreported as "outside the cache" before we actually know its real coverage.
const HEBCAL_PENDING: HebcalData = { schedule: {}, datesByParsha: {}, cacheYears: [0, 9999], holidayDates: NO_HOLIDAY_DATES };

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [lookups,     setLookups]     = useState<MetaLookups>(EMPTY_LOOKUPS);
  const [rawRows,     setRawRows]     = useState<MappedRow[]>([]);
  const [hebcal,      setHebcal]      = useState<HebcalData>(HEBCAL_PENDING);
  const { SEFER_ORDER, SEFER_MAP, TLIT, pairs, parshaById, parshaIndex, allYears } = lookups;
  const { schedule, datesByParsha, cacheYears, holidayDates } = hebcal;
  const [settings,   setSettings]    = useState<AppSettings>(loadSettings);
  const [ready,       setReady]       = useState(false);
  const [loadError,   setLoadError]   = useState<string | null>(null);
  const [canWrite,       setCanWrite]       = useState(false);
  const [insecureConfig, setInsecureConfig] = useState(false);

  const [occasions,       setOccasions]       = useState<OccasionRecord[]>([]);
  const [occasionAliyot,  setOccasionAliyot]  = useState<MappedOccasionAliyah[]>([]);
  const [specialReadings, setSpecialReadings] = useState<SpecialReadingRecord[]>([]);
  const [weekdayAliyot,   setWeekdayAliyot]   = useState<ReturnType<typeof mapWeekdayAliyahRow>[]>([]);
  const [weekdayReadings, setWeekdayReadings] = useState<WeekdayReadingRecord[]>([]);
  const [hosafotReadings, setHosafotReadings] = useState<MappedHosafah[]>([]);

  const [filters, setFilters] = useState<Filters>({
    sefarim: [], years: [],
    includeFutureDates: false, pctMode: 'pseukim',
    showHolidayRing: false, showWeekdayRing: false,
  });
  const [sortMode,       setSortMode]       = useState('order');
  const [activeTab,      setActiveTab]      = useState(() => {
    const p = new URLSearchParams(globalThis.location.search);
    const t = p.get('tab') || 'overview';
    return TABS.includes(t) ? t : 'overview';
  });
  const [whatIfOpen,     setWhatIfOpen]     = useState(false);
  const [forecastConfig, setForecastConfig] = useState<ForecastConfig>({ lookbackYears: 1, paceOverride: null });

  const applyHebcal = useCallback((data: HebcalData) => {
    setHebcal({ ...data, holidayDates: data.holidayDates ?? NO_HOLIDAY_DATES });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // private browsing / storage full — the toggle just won't survive a reload
    }
  }, [settings]);

  // A silent JS exception (e.g. in a click handler) would otherwise look like "the
  // delete button just didn't do anything" with no trace of why — catch it here.
  useEffect(() => {
    function onError(e: ErrorEvent) {
      logEvent('error', 'client', e.message, { filename: e.filename, lineno: e.lineno });
    }
    function onRejection(e: PromiseRejectionEvent) {
      logEvent('error', 'client', 'Unhandled promise rejection', { reason: String(e.reason) });
    }
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    const status = await fetchAuthStatus();
    setCanWrite(status.canWrite);
    setInsecureConfig(status.insecureConfig);
  }, []);

  useEffect(() => {
    async function load() {
      const [meta, raw, hebcal, occ, oa, sr, wa, wr, hr] = await Promise.all([
        fetchMeta(),
        fetchAliyot(),
        fetchHebcal().catch(() => HEBCAL_PENDING),
        // No fallback for these: stats built without them would be silently wrong.
        fetchOccasions(),
        fetchOccasionAliyot(),
        fetchSpecialReadings(),
        fetchWeekdayAliyot(),
        fetchWeekdayReadings(),
        fetchHosafotReadings(),
      ]);

      const rows = enrichRows(raw.map(mapRow));
      setLookups(buildMetaLookups(meta, rows));
      setRawRows(rows);
      applyHebcal(hebcal);
      setOccasions(occ);
      setOccasionAliyot(oa.map(mapOccasionAliyahRow));
      setSpecialReadings(sr.map(mapSpecialReadingRow));
      setWeekdayAliyot(wa.map(mapWeekdayAliyahRow));
      setWeekdayReadings(wr.map(mapWeekdayReadingRow));
      setHosafotReadings(hr.map(mapHosafahRow));
      setReady(true);
    }
    load().catch((e: unknown) => {
      logEvent('error', 'client', 'Initial data load failed', { detail: errText(e) });
      setLoadError(errText(e));
    });
    void refreshAuthStatus();
  }, [applyHebcal, refreshAuthStatus]);

  const allRows = useMemo(
    () => enrichPartialOrig(rawRows, occasionAliyot, weekdayAliyot, hosafotReadings),
    [rawRows, occasionAliyot, weekdayAliyot, hosafotReadings],
  );

  const enrichedOccasionAliyot = useMemo(
    () => enrichOccasionPartialOrig(occasionAliyot, rawRows, weekdayAliyot, hosafotReadings),
    [occasionAliyot, rawRows, weekdayAliyot, hosafotReadings],
  );

  const enrichedWeekdayAliyot = useMemo(
    () => enrichWeekdayPartialOrig(weekdayAliyot, rawRows, occasionAliyot, hosafotReadings),
    [weekdayAliyot, rawRows, occasionAliyot, hosafotReadings],
  );

  const enrichedHosafotReadings = useMemo(
    () => enrichHosafotPartialOrig(hosafotReadings, rawRows, occasionAliyot, weekdayAliyot),
    [hosafotReadings, rawRows, occasionAliyot, weekdayAliyot],
  );

  const refresh = useCallback(async () => {
    const raw = await fetchAliyot();
    setRawRows(enrichRows(raw.map(mapRow)));
  }, []);

  const refreshSpecial = useCallback(async () => {
    const [oa, sr] = await Promise.all([fetchOccasionAliyot(), fetchSpecialReadings()]);
    setOccasionAliyot(oa.map(mapOccasionAliyahRow));
    setSpecialReadings(sr.map(mapSpecialReadingRow));
  }, []);

  const refreshWeekday = useCallback(async () => {
    const [wa, wr] = await Promise.all([fetchWeekdayAliyot(), fetchWeekdayReadings()]);
    setWeekdayAliyot(wa.map(mapWeekdayAliyahRow));
    setWeekdayReadings(wr.map(mapWeekdayReadingRow));
  }, []);

  const refreshHosafot = useCallback(async () => {
    const hr = await fetchHosafotReadings();
    setHosafotReadings(hr.map(mapHosafahRow));
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([refresh(), refreshSpecial(), refreshWeekday(), refreshHosafot()]);
  }, [refresh, refreshSpecial, refreshWeekday, refreshHosafot]);

  // The mapped rows (read vs. scheduled) and the upcoming-parsha schedule depend on today's date,
  // so reload them when the day changes under an app that was left open or resumed.
  const today = useToday();
  const loadedDay = useRef(today);
  useEffect(() => {
    if (loadedDay.current === today) return;
    loadedDay.current = today;
    Promise.all([refreshAll(), fetchHebcal().then(applyHebcal)])
      .catch((e: unknown) => logEvent('error', 'client', 'Reload for the new day failed', { detail: errText(e) }));
  }, [today, refreshAll, applyHebcal]);

  const stats = useMemo(
    () => ready ? computeStats(allRows, enrichedOccasionAliyot, SEFER_ORDER, SEFER_MAP, filters, enrichedWeekdayAliyot, enrichedHosafotReadings) : null,
    [allRows, enrichedOccasionAliyot, SEFER_ORDER, SEFER_MAP, filters, enrichedWeekdayAliyot, enrichedHosafotReadings, ready]
  );

  const value = useMemo<AppContextValue>(() => ({
    SEFER_ORDER, SEFER_MAP, TLIT, pairs, parshaById,
    allRows, parshaIndex, allYears, schedule, datesByParsha, cacheYears, holidayDates,
    settings, setSettings,
    filters, setFilters,
    sortMode, setSortMode,
    activeTab, setActiveTab,
    whatIfOpen, setWhatIfOpen,
    forecastConfig, setForecastConfig,
    stats, refresh, refreshAll, ready, loadError,
    canWrite, insecureConfig, refreshAuthStatus,
    occasions, occasionAliyot: enrichedOccasionAliyot, specialReadings, refreshSpecial,
    weekdayAliyot: enrichedWeekdayAliyot, weekdayReadings, refreshWeekday,
    hosafotReadings: enrichedHosafotReadings, refreshHosafot,
  }), [SEFER_ORDER, SEFER_MAP, TLIT, pairs, parshaById, allRows, parshaIndex, allYears, schedule,
       datesByParsha, cacheYears, holidayDates, settings,
       filters, sortMode, activeTab, whatIfOpen, forecastConfig, stats, refresh, refreshAll, ready, loadError,
       canWrite, insecureConfig, refreshAuthStatus,
       occasions, enrichedOccasionAliyot, specialReadings, refreshSpecial,
       enrichedWeekdayAliyot, weekdayReadings, refreshWeekday,
       enrichedHosafotReadings, refreshHosafot]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
