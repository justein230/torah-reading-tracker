import { useState, useEffect, useMemo } from 'react';
import { Stack, Text } from '@mantine/core';
import { useApp } from '../context/AppContext.js';
import { fetchReadings, deleteReading, deleteSpecialReading, deleteWeekdayReading, deleteHosafah } from '../api.js';
import { fmtAliyah, fmtLongDate } from '../utils/format.js';
import { confirmDeleteReading, useReadingFormOptions } from './readingForm.js';
import { useEditModal } from './useEditModal.js';
import { useSessionEdit } from './useSessionEdit.js';
import type { ReadingRecord, SpecialReadingRecord } from '../types/index.js';

/** Key used to recover a standard reading's DB id from a display row: unique per (aliyah, date). */
export const readingKey = (parsha: string | number, aliyah: string | number, date: string): string =>
  `${parsha}|${aliyah}|${date}`;

/** The standard-reading records, and the delete confirmation for each kind of reading. */
function useManageData() {
  const { refresh, refreshSpecial, refreshWeekday, refreshHosafot } = useApp();
  const [readings, setReadings] = useState<ReadingRecord[]>([]);

  useEffect(() => {
    void loadReadings();
  }, []);

  async function loadReadings() {
    setReadings(await fetchReadings());
  }

  function confirmDelete(r: ReadingRecord, color: string) {
    confirmDeleteReading({
      title: 'Delete reading',
      body: (
        <Stack gap={12}>
          <Text size="sm" c="dimmed">Are you sure you want to delete this reading?</Text>
          <div className="confirm-preview">
            <Text size="sm">
              <span className="hebrew" style={{ color }}>{r.parsha}</span>
              <span style={{ color: 'var(--muted)', fontSize: '0.75rem' }}> — {r.parsha_en} · {fmtAliyah(r.aliyah)}</span>
            </Text>
            <Text size="xs" c="dimmed">
              {fmtLongDate(r.date_read)}
              {r.occasion ? ` · ${r.occasion}` : ''}
              {r.location ? ` · ${r.location}` : ''}
            </Text>
          </div>
        </Stack>
      ),
      onDelete: async () => {
        await deleteReading(r.id);
        await refresh();
        await loadReadings();
      },
      errorFallback: 'Failed to delete reading.',
    });
  }

  function confirmDeleteSpecial(sr: SpecialReadingRecord) {
    confirmDeleteReading({
      title: 'Delete holiday reading',
      body: (
        <Stack gap={12}>
          <Text size="sm" c="dimmed">Are you sure you want to delete this holiday reading?</Text>
          <div className="confirm-preview">
            <Text size="sm">{sr.occasionEn} · {sr.aliyahKey}</Text>
            <Text size="xs" c="dimmed">
              {fmtLongDate(sr.dateRead)}
              {sr.location ? ` · ${sr.location}` : ''}
            </Text>
          </div>
        </Stack>
      ),
      onDelete: async () => {
        await deleteSpecialReading(sr.id);
        await refreshSpecial();
        await refresh();
      },
      errorFallback: 'Failed to delete holiday reading.',
    });
  }

  function confirmDeleteWeekday(readingId: number, label: string) {
    confirmDeleteReading({
      title: 'Delete weekday reading',
      body: <Text size="sm" c="dimmed">Delete weekday reading: {label}?</Text>,
      onDelete: async () => {
        await deleteWeekdayReading(readingId);
        await refreshWeekday();
        await refresh();
      },
      errorFallback: 'Failed to delete weekday reading.',
    });
  }

  function confirmDeleteHosafah(id: number, label: string) {
    confirmDeleteReading({
      title: 'Delete hosafah',
      body: <Text size="sm" c="dimmed">Delete hosafah: {label}?</Text>,
      onDelete: async () => {
        await deleteHosafah(id);
        await refreshHosafot();
        await refresh();
      },
      errorFallback: 'Failed to delete hosafah.',
    });
  }

  return { readings, loadReadings, confirmDelete, confirmDeleteSpecial, confirmDeleteWeekday, confirmDeleteHosafah };
}

/**
 * Bundles the Reading Log's readings CRUD surface (edit modal, session edit, delete confirmations,
 * write access, and the standard-reading id lookup). The add form is separate: see useAddReading.
 */
export function useReadingCrud() {
  const { canWrite } = useApp();

  const { readings, loadReadings, confirmDelete, confirmDeleteSpecial, confirmDeleteWeekday, confirmDeleteHosafah } = useManageData();

  const edit = useEditModal(loadReadings);
  const session = useSessionEdit(readings, loadReadings);
  const editOptions = useReadingFormOptions(edit.form);

  // Lookup from a standard display row (parsha|aliyah|date) back to its DB ReadingRecord.
  const readingsById = useMemo(() => {
    const m = new Map<string, ReadingRecord>();
    for (const r of readings) m.set(readingKey(r.parsha, r.aliyah, r.date_read), r);
    return m;
  }, [readings]);

  return {
    canWrite,
    readingsById,
    loadReadings,
    edit, editOptions,
    session,
    confirmDelete, confirmDeleteSpecial, confirmDeleteWeekday, confirmDeleteHosafah,
  };
}
