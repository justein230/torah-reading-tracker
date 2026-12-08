import { useState } from 'react';
import { useApp } from '../context/AppContext.js';
import { putWeekdayReading, putHosafah } from '../api.js';
import { submitReading } from '../utils/manage-utils.js';
import { toDateStr } from '../utils/format.js';
import { EMPTY_FORM, reportError, useReadingFormBase } from './readingForm.js';
import type { ManageForm, ReadingRecord, SpecialReadingRecord, MappedWeekdayAliyah, MappedHosafah } from '../types/index.js';

function buildEditForm(r: ReadingRecord): ManageForm {
  return {
    ...EMPTY_FORM,
    parsha:      r.parsha,
    aliyah:      [String(r.aliyah)],
    date:        r.date_read ? new Date(r.date_read + 'T00:00:00') : null,
    occasion:    r.occasion || '',
    location:    r.location || '',
    readingType: r.reading_type === 'double_parsha' ? 'double_parsha' : 'standard',
  };
}

/** The four reading kinds that can be edited via the modal — mirrors ManageForm.readingType minus 'double_parsha'. */
type ReadingKind = 'standard' | 'holiday' | 'weekday' | 'hosafah';

/** The modal that edits one reading. `loadReadings` reloads the log's record lookup after a save. */
export function useEditModal(loadReadings: () => Promise<void>) {
  const { allRows, pairs, refresh, refreshSpecial, refreshWeekday, refreshHosafot } = useApp();
  const { form, setForm, msg, setMsg, setField, resetFormAndMsg, validateOrSetMsg } = useReadingFormBase();

  const [editing,  setEditing]  = useState<{ kind: ReadingKind; id: number } | null>(null);
  const [recreate, setRecreate] = useState(false);
  const [locked,   setLocked]   = useState(false);
  const [open,     setOpen]     = useState(false);

  // Public surface kept identical to the old four separate states — consumers/tests read these.
  const editId        = editing?.kind === 'standard' ? editing.id : null;
  const editSpecialId = editing?.kind === 'holiday'  ? editing.id : null;
  const editWeekdayId = editing?.kind === 'weekday'  ? editing.id : null;
  const editHosafahId = editing?.kind === 'hosafah'  ? editing.id : null;

  // Simple put(id, body) -> refresh() pairs for the two kinds whose submit is just a date/note/location update.
  const EDIT_KINDS = {
    weekday: { title: 'Edit Weekday Reading', put: putWeekdayReading, refresh: refreshWeekday },
    hosafah: { title: 'Edit Hosafah',         put: putHosafah,        refresh: refreshHosafot },
  } as const;

  function close() {
    resetFormAndMsg();
    setEditing(null);
    setRecreate(false);
    setLocked(false);
    setOpen(false);
  }

  function beginEdit(kind: ReadingKind, id: number, editForm: ManageForm, message: string, isLocked = false) {
    setEditing({ kind, id });
    setRecreate(false);
    setLocked(isLocked);
    setForm(editForm);
    setMsg({ text: message, error: false });
    setOpen(true);
  }

  function startEdit(r: ReadingRecord) {
    beginEdit('standard', r.id, buildEditForm(r), 'Parsha, aliyah, and date are locked. Use Re-create to change them.', true);
  }

  function startEditSpecial(sr: SpecialReadingRecord) {
    beginEdit('holiday', sr.id, {
      ...EMPTY_FORM,
      readingType:       'holiday',
      occasionId:        sr.occasionId,
      occasionAliyahIds: [sr.occasionAliyahId],
      isShabbatVariant:  sr.isShabbatVariant,
      date:              sr.dateRead ? new Date(sr.dateRead + 'T00:00:00') : null,
      occasion:          sr.note,
      location:          sr.location,
    }, 'Editing holiday reading — change any fields and save, or cancel.');
  }

  function startEditWeekday(wa: MappedWeekdayAliyah) {
    beginEdit('weekday', wa.readingId, {
      ...EMPTY_FORM,
      readingType: 'weekday',
      date:        wa.dateRead ? new Date(wa.dateRead + 'T00:00:00') : null,
      location:    wa.location,
      occasion:    wa.note,
    }, 'Editing weekday reading — change date, note, or location and save.');
  }

  function startEditHosafah(hr: MappedHosafah) {
    beginEdit('hosafah', hr.id, {
      ...EMPTY_FORM,
      readingType: 'hosafah',
      date:        hr.dateRead ? new Date(hr.dateRead + 'T00:00:00') : null,
      location:    hr.location,
      occasion:    hr.note,
    }, 'Editing hosafah — change date, note, or location and save.');
  }

  function doRecreate() {
    setRecreate(true);
    setLocked(false);
    setMsg({ text: 'All fields unlocked. This will delete the old reading and create a new one.', error: false });
  }

  async function submit() {
    if (editing && (editing.kind === 'weekday' || editing.kind === 'hosafah')) {
      if (!form.date) { setMsg({ text: 'A date is required.', error: true }); return; }
      const dateStr = toDateStr(form.date);
      const { put, refresh: refreshKind } = EDIT_KINDS[editing.kind];
      try {
        await put(editing.id, { date_read: dateStr, note: form.occasion || undefined, location: form.location || undefined });
        close();
        await refreshKind();
      } catch (e: unknown) {
        reportError(e);
      }
      return;
    }
    if (!validateOrSetMsg()) return;
    try {
      await submitReading(form, editSpecialId ?? editId, recreate, allRows, pairs, refresh, refreshSpecial);
      close();
      await loadReadings();
    } catch (e: unknown) {
      reportError(e);
    }
  }

  let formTitle: string;
  let submitLabel: string;
  if (editing && (editing.kind === 'weekday' || editing.kind === 'hosafah')) {
    formTitle   = EDIT_KINDS[editing.kind].title;
    submitLabel = 'Save Changes';
  } else if (editSpecialId !== null) { formTitle = 'Edit Holiday Reading'; submitLabel = 'Save Changes'; }
  else if (recreate)                 { formTitle = 'Re-create Reading';    submitLabel = 'Re-create'; }
  else                                { formTitle = 'Edit Reading';         submitLabel = 'Save Changes'; }

  return { open, form, setField, editId, editSpecialId, editWeekdayId, editHosafahId, recreate, locked, msg, startEdit, startEditSpecial, startEditWeekday, startEditHosafah, doRecreate, close, submit, formTitle, submitLabel };
}
