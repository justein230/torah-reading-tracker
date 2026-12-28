import { useState, useMemo } from 'react';
import { Text } from '@mantine/core';
import { useApp } from '../context/AppContext.js';
import { putSession, deleteSession } from '../api.js';
import { fmtLongDate, toDateStr } from '../utils/format.js';
import {
  collectSessionRecords, buildSessionSections, sessionDetails, initialPicks, diffSession, editKeepsAnAliyah, sessionIds, sessionAliyahCount,
  type SessionRecords, type SessionEdit,
} from '../utils/readingSession.js';
import { confirmDeleteReading, reportError } from './readingForm.js';
import type { Service } from '../utils/logEntries.js';
import type { ReadingRecord } from '../types/index.js';

/**
 * Edits or deletes a whole session (every aliyah of one service, across all four reading tables) at
 * once. `readings` are the standard-reading records; the other tables come from the app context.
 */
export function useSessionEdit(readings: ReadingRecord[], loadReadings: () => Promise<void>) {
  const { allRows, pairs, occasionAliyot, weekdayAliyot, specialReadings, weekdayReadings, hosafotReadings, TLIT,
          refreshAll } = useApp();

  const [records, setRecords] = useState<SessionRecords | null>(null);
  const [edit,    setEdit]    = useState<SessionEdit | null>(null);
  const [msg,     setMsg]     = useState('');

  const lookups = useMemo(
    () => ({ allRows, pairs, occasionAliyot, weekdayAliyot, TLIT }),
    [allRows, pairs, occasionAliyot, weekdayAliyot, TLIT],
  );
  const sources = useMemo(
    () => ({ readings, special: specialReadings, weekday: weekdayReadings, hosafot: hosafotReadings }),
    [readings, specialReadings, weekdayReadings, hosafotReadings],
  );
  const sections = useMemo(() => (records ? buildSessionSections(records, lookups) : []), [records, lookups]);
  const details  = useMemo(() => (records ? sessionDetails(records) : null), [records]);

  /** The recorded rows of one session. Projected future re-reads aren't records, so they never count. */
  const sessionFor = (date: string, service: Service) => collectSessionRecords(date, service, sources);

  async function reload() {
    await Promise.all([refreshAll(), loadReadings()]);
  }

  /** Aliyot as a reader counts them: a double parsha's combined aliyah is one, however many rows it spans. */
  const aliyahCount = (s: SessionRecords) => sessionAliyahCount(buildSessionSections(s, lookups), s);

  /** Opens the editor on a whole session, or on part of one such as a single combined aliyah. */
  function open(s: SessionRecords) {
    const d = sessionDetails(s);
    setRecords(s);
    setEdit({ date: s.date, occasion: d.occasion.value, location: d.location.value, picked: initialPicks(buildSessionSections(s, lookups)) });
    setMsg('');
  }

  function close() {
    setRecords(null);
    setEdit(null);
    setMsg('');
  }

  async function submit() {
    if (!records || !edit) return;
    if (!edit.date) { setMsg('A date is required.'); return; }
    if (!editKeepsAnAliyah(records, edit)) { setMsg('Pick at least one aliyah, or delete the whole session instead.'); return; }
    try {
      await putSession(diffSession(records, sections, edit, allRows));
      close();
      await reload();
    } catch (e: unknown) {
      reportError(e);
    }
  }

  /** Deletes every row of `s` at once. `what` names it in the confirmation, e.g. "all 7 aliyot". */
  function confirmDeleteSession(s: SessionRecords, what: string) {
    confirmDeleteReading({
      title: 'Delete reading',
      body: (
        <Text size="sm" c="dimmed">
          Delete {what} of {fmtLongDate(s.date)}{s.service === 'mincha' ? ' (Mincha)' : ''}?
        </Text>
      ),
      onDelete: async () => {
        await deleteSession(sessionIds(s));
        await reload();
      },
      errorFallback: 'Failed to delete session.',
    });
  }

  const update = (patch: Partial<SessionEdit>) => setEdit(e => e && { ...e, ...patch });

  return {
    open: records !== null,
    records, sections, details, edit, msg,
    setDate:     (date: Date | null) => update({ date: toDateStr(date) }),
    setOccasion: (occasion: string) => update({ occasion }),
    setLocation: (location: string) => update({ location }),
    setPicked:   (key: string, values: string[]) => setEdit(e => e && { ...e, picked: { ...e.picked, [key]: values } }),
    sessionFor, aliyahCount, startEdit: open, close, submit, confirmDeleteSession,
  };
}

export type SessionEditState = ReturnType<typeof useSessionEdit>;
