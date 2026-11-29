import { useState, useEffect, useMemo } from 'react';
import { Button, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { useApp } from '../context/AppContext.js';
import { fetchReadings, deleteReading, deleteSpecialReading, deleteWeekdayReading, postWeekdayReading, putWeekdayReading, postHosafah, deleteHosafah, putHosafah, putSession, deleteSession } from '../api.js';
import { validateForm, submitReading, applyFieldChange, selectAllStandardAliyot } from '../utils/manage-utils.js';
import { fmtAliyah, fmtLongDate, toDateStr } from '../utils/format.js';
import { buildGroupedOptions } from '../utils/form-options.js';
import { standardAliyahOptions, doubleParshaOptions, type AliyahOption } from '../utils/aliyahOptions.js';
import type { ManageForm, MappedRow, ParshaPair, ReadingRecord, SpecialReadingRecord, MappedWeekdayAliyah, MappedHosafah } from '../types/index.js';
import {
  collectSessionRecords, buildSessionSections, sessionDetails, initialPicks, diffSession, editKeepsAnAliyah, sessionIds, sessionAliyahCount,
  type SessionRecords, type SessionEdit,
} from '../utils/readingSession.js';
import type { Service } from '../utils/logEntries.js';

const EMPTY_FORM: ManageForm = {
  parsha: '', aliyah: [], date: null, occasion: '', location: '',
  readingType: 'standard', pairId: null,
  occasionId: null, occasionAliyahIds: [], isShabbatVariant: false,
  hosafahSefer: '', hosafahParshaId1: null, hosafahParshaId2: null,
  hosafahOccasionId: null, hosafahIsDoubleParsha: false,
  hosafahChapterStart: '', hosafahVerseStart: '', hosafahChapterEnd: '', hosafahVerseEnd: '', hosafahPseukim: '',
};

const ERR_UNREACHABLE = 'The server could not be reached. Check your connection and try again.';

/** Key used to recover a standard reading's DB id from a display row: unique per (aliyah, date). */
export const readingKey = (parsha: string | number, aliyah: string | number, date: string): string =>
  `${parsha}|${aliyah}|${date}`;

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

function openErrorModal(message: string) {
  modals.open({
    title: 'Could not save reading',
    children: (
      <Stack gap={16}>
        <Text size="sm" c="dimmed">{message}</Text>
        <Button fullWidth onClick={() => modals.closeAll()}>OK</Button>
      </Stack>
    ),
  });
}

function runWithErrorModal(action: () => Promise<void>, fallback: string): void {
  void (async () => {
    try { await action(); }
    catch (e: unknown) { openErrorModal((e as { detail?: string }).detail ?? fallback); }
  })();
}

function confirmDeleteReading(opts: {
  title: string;
  body: React.ReactNode;
  onDelete: () => Promise<void>;
  errorFallback: string;
}) {
  modals.openConfirmModal({
    title: opts.title,
    children: opts.body,
    labels: { confirm: 'Delete', cancel: 'Cancel' },
    confirmProps: { color: 'red' },
    onConfirm: () => runWithErrorModal(opts.onDelete, opts.errorFallback),
  });
}

interface FormSeferMeta {
  SEFER_ORDER: string[];
  SEFER_MAP: Record<string, { en: string; color: string }>;
  parshaIndex: Record<string, string[]>;
  TLIT: Record<string, string>;
  parshaById: Record<number, string>;
}

function buildFormOptions(
  form: Pick<ManageForm, 'parsha' | 'readingType' | 'pairId'>,
  allRows: MappedRow[],
  pairs: ParshaPair[],
  seferMeta: FormSeferMeta,
) {
  const { SEFER_ORDER, SEFER_MAP, parshaIndex, TLIT, parshaById } = seferMeta;
  const activePair = form.pairId ? pairs.find(p => p.id === form.pairId) ?? null : null;
  const allowedParshas = activePair
    ? new Set([parshaById[activePair.parsha1_id], parshaById[activePair.parsha2_id]].filter(Boolean))
    : null;

  const parshaOptions = buildGroupedOptions(
    SEFER_ORDER,
    s => SEFER_MAP[s]?.en ?? s,
    s => (parshaIndex[s] ?? []).filter(p => !allowedParshas || allowedParshas.has(p)),
    p => ({ value: p, label: `${p}  —  ${TLIT[p] ?? ''}` }),
  );

  let aliyahOptions: AliyahOption[] = [];
  let selectAllValues: string[] = [];
  if (form.readingType === 'double_parsha' && activePair) {
    aliyahOptions   = doubleParshaOptions(allRows, activePair);
    // Skip the maftir: combined aliyah 7 always covers it.
    selectAllValues = aliyahOptions.map(o => o.value).filter(v => v !== '8');
  } else if (form.parsha) {
    aliyahOptions   = standardAliyahOptions(allRows, form.parsha);
    const parshaRows = allRows.filter(r => r.parsha === form.parsha).sort((a, b) => Number(a.aliyah) - Number(b.aliyah));
    selectAllValues = selectAllStandardAliyot(parshaRows);
  }

  return { parshaOptions, aliyahOptions, selectAllValues };
}

function useManageData(refresh: () => Promise<void>, refreshSpecial: () => Promise<void>, refreshWeekday: () => Promise<void>, refreshHosafot: () => Promise<void>) {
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

async function submitWeekdayReading(
  form: ManageForm,
  weekdayAliyot: ReturnType<typeof useApp>['weekdayAliyot'],
  setMsg: (m: { text: string; error: boolean }) => void,
  reset: () => void,
  refreshWeekday: () => Promise<void>,
): Promise<boolean> {
  const dateStr = toDateStr(form.date) || null;
  if (!form.parsha || !form.aliyah.length || !dateStr) {
    setMsg({ text: 'Select parsha, at least one aliyah, and a date.', error: true });
    return true;
  }
  try {
    const targets = weekdayAliyot.filter(wa => wa.parsha === form.parsha && form.aliyah.includes(String(wa.aliyahNum)));
    for (const wa of targets)
      await postWeekdayReading({ weekday_aliyah_id: wa.id, date_read: dateStr, note: form.occasion || undefined, location: form.location || undefined });
    setMsg({ text: `Weekday reading${targets.length > 1 ? 's' : ''} added.`, error: false });
    reset();
    await refreshWeekday();
  } catch (e: unknown) {
    openErrorModal((e as { detail?: string }).detail ?? ERR_UNREACHABLE);
  }
  return true;
}

async function submitHosafahReading(
  form: ManageForm,
  setMsg: (m: { text: string; error: boolean }) => void,
  reset: () => void,
  refreshHosafot: () => Promise<void>,
): Promise<boolean> {
  const dateStr = toDateStr(form.date) || null;
  const cs = Number(form.hosafahChapterStart), vs = Number(form.hosafahVerseStart);
  const ce = Number(form.hosafahChapterEnd),   ve = Number(form.hosafahVerseEnd);
  const ps = Number(form.hosafahPseukim);
  if (!form.hosafahSefer || !dateStr || !cs || !vs || !ce || !ve || !ps) {
    setMsg({ text: 'Select a sefer, fill in all verse fields, and pick a date.', error: true });
    return true;
  }
  try {
    await postHosafah({
      sefer:            form.hosafahSefer,
      parsha_id_1:      form.hosafahParshaId1,
      parsha_id_2:      form.hosafahParshaId2,
      occasion_id:      form.hosafahOccasionId,
      is_double_parsha: form.hosafahIsDoubleParsha ? 1 : 0,
      chapter_start:    cs, verse_start: vs,
      chapter_end:      ce, verse_end:   ve,
      pseukim:          ps,
      date_read:        dateStr,
      note:             form.occasion || undefined,
      location:         form.location || undefined,
    });
    setMsg({ text: 'Hosafah recorded.', error: false });
    reset();
    await refreshHosafot();
  } catch (e: unknown) {
    openErrorModal((e as { detail?: string }).detail ?? ERR_UNREACHABLE);
  }
  return true;
}

function useReadingFormBase() {
  const [form, setForm] = useState<ManageForm>(EMPTY_FORM);
  const [msg,  setMsg]  = useState({ text: '', error: false });

  function setField(key: keyof ManageForm, value: ManageForm[keyof ManageForm]) {
    setForm(f => applyFieldChange(f, key, value));
  }

  function resetFormAndMsg() {
    setForm(EMPTY_FORM);
    setMsg({ text: '', error: false });
  }

  function validateOrSetMsg(): boolean {
    if (form.readingType === 'holiday') {
      if (!form.occasionAliyahIds.length || !form.date) {
        setMsg({ text: 'Select at least one aliyah and a date.', error: true });
        return false;
      }
      return true;
    }
    const err = validateForm(form);
    if (err) { setMsg({ text: err, error: true }); return false; }
    return true;
  }

  return { form, setForm, msg, setMsg, setField, resetFormAndMsg, validateOrSetMsg };
}

type AddFormCallbacks = {
  refresh:        () => Promise<void>;
  refreshSpecial: () => Promise<void>;
  refreshWeekday: () => Promise<void>;
  refreshHosafot: () => Promise<void>;
  loadReadings:   () => Promise<void>;
};

function useAddForm(callbacks: AddFormCallbacks, allRows: MappedRow[], pairs: ParshaPair[], weekdayAliyot: ReturnType<typeof useApp>['weekdayAliyot']) {
  const { refresh, refreshSpecial, refreshWeekday, refreshHosafot, loadReadings } = callbacks;
  const { form, msg, setMsg, setField, resetFormAndMsg, validateOrSetMsg } = useReadingFormBase();

  function reset() { resetFormAndMsg(); }

  async function submit() {
    if (form.readingType === 'weekday') {
      await submitWeekdayReading(form, weekdayAliyot, setMsg, reset, refreshWeekday);
      return;
    }
    if (form.readingType === 'hosafah') {
      await submitHosafahReading(form, setMsg, reset, refreshHosafot);
      return;
    }
    if (!validateOrSetMsg()) return;
    try {
      const result = await submitReading(form, null, false, allRows, pairs, refresh, refreshSpecial);
      setMsg({ text: result, error: false });
      reset();
      await loadReadings();
    } catch (e: unknown) {
      openErrorModal((e as { detail?: string }).detail ?? ERR_UNREACHABLE);
    }
  }

  return { form, setField, msg, reset, submit };
}

/** The four reading kinds that can be edited via the modal — mirrors ManageForm.readingType minus 'double_parsha'. */
type ReadingKind = 'standard' | 'holiday' | 'weekday' | 'hosafah';

function useEditModal(refresh: () => Promise<void>, refreshSpecial: () => Promise<void>, refreshWeekday: () => Promise<void>, refreshHosafot: () => Promise<void>, loadReadings: () => Promise<void>, allRows: MappedRow[], pairs: ParshaPair[]) {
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
        openErrorModal((e as { detail?: string }).detail ?? ERR_UNREACHABLE);
      }
      return;
    }
    if (!validateOrSetMsg()) return;
    try {
      await submitReading(form, editSpecialId ?? editId, recreate, allRows, pairs, refresh, refreshSpecial);
      close();
      await loadReadings();
    } catch (e: unknown) {
      openErrorModal((e as { detail?: string }).detail ?? ERR_UNREACHABLE);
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

/**
 * Edits or deletes a whole session (every aliyah of one service, across all four reading tables) at
 * once. `readings` are the standard-reading records; the other tables come from the app context.
 */
function useSessionEdit(readings: ReadingRecord[], loadReadings: () => Promise<void>) {
  const { allRows, pairs, occasionAliyot, weekdayAliyot, specialReadings, hosafotReadings, TLIT,
          refresh, refreshSpecial, refreshWeekday, refreshHosafot } = useApp();

  const [records, setRecords] = useState<SessionRecords | null>(null);
  const [edit,    setEdit]    = useState<SessionEdit | null>(null);
  const [msg,     setMsg]     = useState('');

  const lookups = useMemo(
    () => ({ allRows, pairs, occasionAliyot, weekdayAliyot, TLIT }),
    [allRows, pairs, occasionAliyot, weekdayAliyot, TLIT],
  );
  const sources = useMemo(
    () => ({ readings, special: specialReadings, weekday: weekdayAliyot, hosafot: hosafotReadings }),
    [readings, specialReadings, weekdayAliyot, hosafotReadings],
  );
  const sections = useMemo(() => (records ? buildSessionSections(records, lookups) : []), [records, lookups]);
  const details  = useMemo(() => (records ? sessionDetails(records) : null), [records]);

  /** The recorded rows of one session. Projected future re-reads aren't records, so they never count. */
  const sessionFor = (date: string, service: Service) => collectSessionRecords(date, service, sources);

  async function refreshAll() {
    await Promise.all([refresh(), refreshSpecial(), refreshWeekday(), refreshHosafot(), loadReadings()]);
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
      await refreshAll();
    } catch (e: unknown) {
      openErrorModal((e as { detail?: string }).detail ?? ERR_UNREACHABLE);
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
        await refreshAll();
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

/** The sefer/parsha lookups buildFormOptions needs, as one memoized object. */
function useFormSeferMeta(): FormSeferMeta {
  const { SEFER_ORDER, SEFER_MAP, TLIT, parshaIndex, parshaById } = useApp();
  return useMemo(
    () => ({ SEFER_ORDER, SEFER_MAP, parshaIndex, TLIT, parshaById }),
    [SEFER_ORDER, SEFER_MAP, parshaIndex, TLIT, parshaById],
  );
}

/**
 * The add-reading form's state, submit and select options. Kept apart from useReadingCrud so the
 * form's state lives in the component that shows it: typing in the form then re-renders only the
 * form, not the whole Reading Log. `loadReadings` is useReadingCrud's, so a saved reading reaches
 * the log's record lookup (and gets its edit/delete controls).
 */
export function useAddReading(loadReadings: () => Promise<void>) {
  const { allRows, pairs, refresh, refreshSpecial, weekdayAliyot, refreshWeekday, refreshHosafot } = useApp();
  const add = useAddForm({ refresh, refreshSpecial, refreshWeekday, refreshHosafot, loadReadings }, allRows, pairs, weekdayAliyot);

  const seferMeta = useFormSeferMeta();
  const { parsha, readingType, pairId } = add.form;
  const options = useMemo(
    () => buildFormOptions({ parsha, readingType, pairId }, allRows, pairs, seferMeta),
    [parsha, readingType, pairId, allRows, pairs, seferMeta]);

  return { add, options };
}

/**
 * Bundles the Reading Log's readings CRUD surface (edit modal, session edit, delete confirmations,
 * write access, and the standard-reading id lookup). The add form is separate: see useAddReading.
 */
export function useReadingCrud() {
  const { allRows, pairs, refresh, refreshSpecial, refreshWeekday, refreshHosafot, canWrite } = useApp();

  const { readings, loadReadings, confirmDelete, confirmDeleteSpecial, confirmDeleteWeekday, confirmDeleteHosafah }
    = useManageData(refresh, refreshSpecial, refreshWeekday, refreshHosafot);

  const edit = useEditModal(refresh, refreshSpecial, refreshWeekday, refreshHosafot, loadReadings, allRows, pairs);
  const session = useSessionEdit(readings, loadReadings);

  const seferMeta = useFormSeferMeta();
  const { parsha: editParsha, readingType: editType, pairId: editPairId } = edit.form;
  const editOptions = useMemo(
    () => buildFormOptions({ parsha: editParsha, readingType: editType, pairId: editPairId }, allRows, pairs, seferMeta),
    [editParsha, editType, editPairId, allRows, pairs, seferMeta]);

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
