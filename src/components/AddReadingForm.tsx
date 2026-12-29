import { useState, useMemo, useEffect } from 'react';
import { Text, Select, MultiSelect, Button, TextInput, Group, Switch, Radio, Card, SegmentedControl, Pill,
         type ComboboxRenderPillInput } from '@mantine/core';
import { DateField } from './shared/DateField.js';
import { useApp } from '../context/AppContext.js';
import { countPseukim } from '../compute.js';
import { fmtDate, fmtMonthDay, toDateStr } from '../utils/format.js';
import { getTodayStr } from '../api.js';
import { pickAutofillDate, pickWeekdayAutofillDate, weekdaySlotsNear,
         type AutofillDirection, type WeekdayReadingBlockers, type WeekdaySlot } from '../utils/autofillDate.js';
import { buildGroupedOptions } from '../utils/form-options.js';
import { weekdayAliyahLabel, occasionAliyahLabel } from '../utils/aliyahOptions.js';
import { CATEGORY_LABELS_FORM } from '../constants.js';
import { ParshaField } from './shared/ParshaField.js';
import { LocationField } from './shared/LocationField.js';
import { useParshaForDate, type ParshaForDate } from '../hooks/useParshaForDate.js';
import type { ManageForm, MappedRow } from '../types/index.js';

function getDoubleParshaMismatch(
  form: ManageForm,
  allRows: MappedRow[],
  datesByParsha: Record<string, string[]>,
  TLIT: Record<string, string>,
): string | null {
  if (form.readingType !== 'standard' || !form.parsha || !form.date) return null;
  const pairNameEn = allRows.find(r => r.parsha === form.parsha)?.pairNameEn ?? '';
  if (!pairNameEn) return null;
  // Every date the pair was read together, not just the next one, so historic entries are caught too.
  if (!datesByParsha[pairNameEn]?.includes(toDateStr(form.date))) return null;
  return `${TLIT[form.parsha] ?? form.parsha} is typically read as part of ${pairNameEn} on this date. Consider using Double-Parsha Shabbat instead.`;
}

function getScheduleWarning(
  form: ManageForm,
  schedule: Record<string, string>,
  resolved: ParshaForDate,
  TLIT: Record<string, string>,
  locked: boolean,
): string | null {
  if (!form.parsha || !form.date || locked) return null;
  const entered = toDateStr(form.date);
  const key = TLIT[form.parsha] ?? form.parsha;

  if (resolved.status === 'in-range') {
    if (resolved.parshiot.includes(key)) return null;
    const expected = schedule[key];
    if (!expected || entered === expected) return null;
    return `This parsha is typically read on ${fmtDate(expected)}. This may be a special or non-standard reading.`;
  }
  if (resolved.status === 'live-disabled')
    return `${fmtDate(entered)} is outside the built-in schedule. Enable live Hebcal.com lookups in Settings to verify this date.`;
  if (resolved.status === 'live-pending') return null; // don't flash a wrong message mid-lookup
  // status === 'live'
  if (resolved.parshiot.length === 0 || resolved.parshiot.includes(key)) return null;
  return `Hebcal.com shows ${resolved.parshiot.join(' / ')} was read on ${fmtDate(entered)}, not ${key}. This may be a special or non-standard reading.`;
}

interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

function buildOccasionSelectOptions(
  occasions: { id: number; category: string; nameEn: string }[],
  categoryLabels: Record<string, string>,
): SelectOption[] {
  const categories = [...new Set(occasions.map(o => o.category))];
  return buildGroupedOptions(
    categories,
    cat => categoryLabels[cat] ?? cat,
    cat => occasions.filter(o => o.category === cat),
    occ => ({ value: String(occ.id), label: occ.nameEn }),
  );
}

function getAliyahPlaceholder(isDouble: boolean, pairId: number | null, parsha: string): string {
  if (isDouble) return pairId ? 'Select aliyah…' : '— Select Double Parsha first —';
  return parsha ? 'Select aliyah…' : '— Select Parsha first —';
}

const SELECT_ALL = '__select_all__';

/**
 * MultiSelect props that put a "Select all" toggle at the top of the menu. It shows as checked (and is kept in the
 * MultiSelect's value, with no pill) while all of allValues are picked; checking it adds them, unchecking removes them.
 */
function withSelectAll(data: SelectOption[], allValues: string[], value: string[], onChange: (values: string[]) => void) {
  const allPicked = allValues.length > 0 && allValues.every(v => value.includes(v));
  return {
    data: allValues.length ? [{ value: SELECT_ALL, label: 'Select all' }, ...data] : data,
    value: allPicked ? [SELECT_ALL, ...value] : value,
    onChange: (next: string[]) => {
      const picked = next.filter(v => v !== SELECT_ALL);
      if (next.includes(SELECT_ALL) === allPicked) onChange(picked);  // an aliyah was toggled, not Select all
      else onChange(allPicked ? picked.filter(v => !allValues.includes(v)) : [...new Set([...allValues, ...picked])]);
    },
    renderPill: ({ option, value: v, onRemove, disabled }: ComboboxRenderPillInput) =>
      v === SELECT_ALL ? null : <Pill withRemoveButton onRemove={onRemove} disabled={disabled}>{option?.label ?? v}</Pill>,
  };
}

const WEEKDAY_SLOT_LABELS: Record<WeekdaySlot, { button: string; name: string }> = {
  monday:   { button: 'Mon',            name: 'Monday' },
  thursday: { button: 'Thu',            name: 'Thursday' },
  mincha:   { button: 'Mincha',   name: 'Shabbat Mincha' },
};

/** One button per service of a week's weekday reading; the one matching the form's date is highlighted. */
function WeekdaySlotPicker({ shabbatDates, blockers, date, direction, onPick }: Readonly<{
  shabbatDates: readonly string[] | undefined;
  blockers: WeekdayReadingBlockers;
  date: string;
  direction: AutofillDirection;
  onPick: (date: string) => void;
}>) {
  // Shown in date order (the previous Shabbat's Mincha first), not autofill's order of preference.
  const slots = weekdaySlotsNear(shabbatDates, blockers, date, getTodayStr(), direction)
    ?.sort((a, b) => a.date.localeCompare(b.date));
  if (!slots) return null;
  const displaced = slots.filter(s => s.displaced).map(s => WEEKDAY_SLOT_LABELS[s.slot].name);
  return (
    <>
      <SegmentedControl
        fullWidth
        size="xs"
        color="cyan"
        aria-label="Weekday service"
        // Wrap rather than clip on narrow phones, and keep the other labels centered beside a wrapped one.
        styles={{ label: { whiteSpace: 'normal', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' } }}
        mb={displaced.length ? 4 : 8}
        value={slots.find(s => !s.displaced && s.date === date)?.date ?? ''}
        onChange={onPick}
        data={slots.map(s => ({
          value: s.date,
          label: <>{WEEKDAY_SLOT_LABELS[s.slot].button}, <span style={{ whiteSpace: 'nowrap' }}>{fmtMonthDay(s.date)}</span></>,
          disabled: s.displaced,
        }))}
      />
      {displaced.length > 0 && (
        <Text size="xs" c="dimmed" mb={8}>
          {displaced.join(' and ')} {displaced.length > 1 ? 'have their' : 'has its'} own holiday reading that week.
        </Text>
      )}
    </>
  );
}

interface AddReadingFormProps {
  form: ManageForm;
  setField: (key: keyof ManageForm, value: ManageForm[keyof ManageForm]) => void;
  editId: number | null;
  recreate: boolean;
  locked: boolean;
  msg: { text: string; error: boolean };
  formTitle: string;
  submitLabel: string;
  doRecreate: () => void;
  submit: () => void;
  resetForm: () => void;
  parshaOptions: SelectOption[];
  aliyahOptions: SelectOption[];
  /** Aliyah values the parsha-based picker's "Select all" button picks. */
  selectAllValues?: string[];
  inModal?: boolean;
}

function HosafahFormSection({ form, setField }: Readonly<{
  form: ManageForm;
  setField: (key: keyof ManageForm, value: ManageForm[keyof ManageForm]) => void;
}>) {
  const { SEFER_ORDER, SEFER_MAP, parshaIndex, TLIT, parshaById, occasions } = useApp();

  const computedPseukim = useMemo(() => {
    const cs = Number(form.hosafahChapterStart), vs = Number(form.hosafahVerseStart);
    const ce = Number(form.hosafahChapterEnd),   ve = Number(form.hosafahVerseEnd);
    if (cs > 0 && vs > 0 && ce > 0 && ve > 0) {
      return countPseukim(SEFER_MAP[form.hosafahSefer]?.chapterVerses ?? [], cs, vs, ce, ve);
    }
    return null;
  }, [form.hosafahChapterStart, form.hosafahVerseStart, form.hosafahChapterEnd, form.hosafahVerseEnd, form.hosafahSefer, SEFER_MAP]);

  useEffect(() => {
    setField('hosafahPseukim', computedPseukim == null ? '' : String(computedPseukim));
  // setField is a plain function (not memoized) but always calls setForm with a functional update — safe to omit
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computedPseukim]);

  const parshaNameToId = useMemo(
    () => Object.fromEntries(Object.entries(parshaById).map(([id, name]) => [name, Number(id)])),
    [parshaById],
  );

  const parshaToSefer = useMemo(() => {
    const map: Record<string, string> = {};
    for (const [sefer, names] of Object.entries(parshaIndex))
      for (const name of names) map[name] = sefer;
    return map;
  }, [parshaIndex]);

  const allParshaOptions = useMemo(
    () => SEFER_ORDER.flatMap(sefer => {
      const names = parshaIndex[sefer] ?? [];
      if (!names.length) return [];
      return [
        { value: `__group_${sefer}`, label: SEFER_MAP[sefer]?.en ?? sefer, disabled: true },
        ...names.map(name => ({ value: String(parshaNameToId[name] ?? 0), label: `${name}  —  ${TLIT[name] ?? name}` })),
      ];
    }),
    [SEFER_ORDER, parshaIndex, SEFER_MAP, parshaNameToId, TLIT],
  );

  const parsha2Options: SelectOption[] = form.hosafahSefer
    ? (parshaIndex[form.hosafahSefer] ?? []).map(name => ({
        value: String(parshaNameToId[name] ?? 0),
        label: `${name}  —  ${TLIT[name] ?? name}`,
      }))
    : [];

  const occasionOptions = buildOccasionSelectOptions(occasions, CATEGORY_LABELS_FORM);

  return (
    <>
      <Select
        label="Parsha 1"
        placeholder="Select parsha…"
        data={allParshaOptions}
        value={form.hosafahParshaId1 ? String(form.hosafahParshaId1) : null}
        onChange={v => {
          const id = v ? Number(v) : null;
          const name = id ? (parshaById[id] ?? '') : '';
          setField('hosafahParshaId1', id);
          setField('hosafahSefer', name ? (parshaToSefer[name] ?? '') : '');
          setField('hosafahParshaId2', null);
        }}
        clearable
        searchable
        mb={12}
      />
      <Select
        label="Parsha 2 (optional — for span across two parshiot)"
        placeholder={form.hosafahSefer ? 'Select parsha…' : '— Select Parsha 1 first —'}
        data={parsha2Options}
        value={form.hosafahParshaId2 ? String(form.hosafahParshaId2) : null}
        onChange={v => setField('hosafahParshaId2', v ? Number(v) : null)}
        disabled={!form.hosafahSefer}
        clearable
        mb={12}
      />
      <Select
        label="Holiday / Special Maftir (optional)"
        placeholder="Link to a holiday…"
        data={occasionOptions}
        value={form.hosafahOccasionId ? String(form.hosafahOccasionId) : null}
        onChange={v => setField('hosafahOccasionId', v ? Number(v) : null)}
        clearable
        searchable
        mb={12}
      />
      <Switch
        label="Read as part of a double-parsha"
        checked={form.hosafahIsDoubleParsha}
        onChange={e => setField('hosafahIsDoubleParsha', e.currentTarget.checked)}
        mb={12}
      />
      <Group gap={8} mb={12}>
        <TextInput label="Chapter Start" placeholder="e.g. 12" value={form.hosafahChapterStart} onChange={e => setField('hosafahChapterStart', e.target.value)} style={{ flex: 1 }} />
        <TextInput label="Verse Start"   placeholder="e.g. 1"  value={form.hosafahVerseStart}   onChange={e => setField('hosafahVerseStart',   e.target.value)} style={{ flex: 1 }} />
        <TextInput label="Chapter End"   placeholder="e.g. 12" value={form.hosafahChapterEnd}   onChange={e => setField('hosafahChapterEnd',   e.target.value)} style={{ flex: 1 }} />
        <TextInput label="Verse End"     placeholder="e.g. 16" value={form.hosafahVerseEnd}     onChange={e => setField('hosafahVerseEnd',     e.target.value)} style={{ flex: 1 }} />
      </Group>
      {computedPseukim === null
        ? <Text size="sm" c="orange" mb={12}>Enter a verse range and select Parsha 1 to compute pseukim.</Text>
        : <Text size="sm" c="dimmed" mb={12}>{computedPseukim} pseukim</Text>
      }
    </>
  );
}

export function AddReadingForm({
  form, setField, editId, recreate, locked, msg,
  formTitle, submitLabel,
  doRecreate, submit, resetForm,
  parshaOptions, aliyahOptions, selectAllValues = [],
  inModal = false,
}: Readonly<AddReadingFormProps>) {
  const { SEFER_ORDER, SEFER_MAP, parshaIndex, TLIT, schedule, datesByParsha, holidayDates, pairs, allRows,
          occasions, occasionAliyot, weekdayAliyot } = useApp();
  const [autoFillDate, setAutoFillDate] = useState(true);
  const [autoFillDirection, setAutoFillDirection] = useState<AutofillDirection>('upcoming');

  const weekdayBlockers = useMemo(() => ({
    morningReadingDates: new Set(holidayDates.morningReadingDates),
    noMinchaDates:       new Set(holidayDates.noMinchaDates),
  }), [holidayDates]);

  const isDouble  = form.readingType === 'double_parsha';
  const isHoliday = form.readingType === 'holiday';
  const isWeekday = form.readingType === 'weekday';
  const isHosafah = form.readingType === 'hosafah';
  const isStandard    = form.readingType === 'standard';
  const isParshaBased = !isHoliday && !isWeekday && !isHosafah; /* standard or double_parsha */

  /** Every date the chosen reading falls on, for the current reading type. */
  const autoFillDatesFor = (sel: Pick<ManageForm, 'parsha' | 'pairId' | 'occasionId'>): readonly string[] | undefined => {
    if (isStandard) return datesByParsha[TLIT[sel.parsha] ?? ''];
    if (isDouble)   return datesByParsha[pairs.find(p => p.id === sel.pairId)?.name_en ?? ''];
    if (isHoliday)  return holidayDates.occasionDates[occasions.find(o => o.id === sel.occasionId)?.nameEn ?? ''];
    return undefined;
  };

  const setDate = (date: string) => setField('date', new Date(date + 'T00:00:00'));

  /** The one place the form's date is autofilled, from the date nearest today in the chosen direction. */
  const autoFillDateFrom = (
    sel: Pick<ManageForm, 'parsha' | 'pairId' | 'occasionId'>,
    direction: AutofillDirection = autoFillDirection,
  ) => {
    const date = isWeekday
      ? pickWeekdayAutofillDate(datesByParsha[TLIT[sel.parsha] ?? ''], weekdayBlockers, getTodayStr(), direction)
      : pickAutofillDate(autoFillDatesFor(sel), getTodayStr(), direction);
    if (date) setDate(date);
  };

  const handleDirectionChange = (direction: AutofillDirection) => {
    setAutoFillDirection(direction);
    if (autoFillDate) autoFillDateFrom(form, direction);
  };


  // Weekday aliyah options for selected parsha (always 1, 2, 3)
  const weekdayAliyahOptions = isWeekday && form.parsha
    ? weekdayAliyot
        .filter(wa => wa.parsha === form.parsha)
        .sort((a, b) => a.aliyahNum - b.aliyahNum)
        .map(wa => ({ value: String(wa.aliyahNum), label: weekdayAliyahLabel(wa) }))
    : [];

  const pairOptions = pairs.map(p => ({ value: String(p.id), label: `${p.name}  —  ${p.name_en}` }));

  const occasionSelectOptions = buildOccasionSelectOptions(occasions, CATEGORY_LABELS_FORM);

  // Build aliyah options for selected occasion (filtered by Shabbat variant)
  const occasionAliyahOptions: SelectOption[] = form.occasionId
    ? occasionAliyot
        .filter(oa => oa.occasionId === form.occasionId && oa.isShabbatVariant === form.isShabbatVariant)
        .map(oa => ({ value: String(oa.id), label: occasionAliyahLabel(oa) }))
    : [];

  const aliyahPlaceholder = getAliyahPlaceholder(isDouble, form.pairId, form.parsha);
  const aliyahDisabled = isDouble ? !form.pairId : !form.parsha;

  const handleParshaChange = (parsha: string | null) => {
    setField('parsha', parsha ?? '');
    if (autoFillDate && parsha) autoFillDateFrom({ ...form, parsha });
  };

  const resolvedForDate = useParshaForDate(form.date);
  const scheduleWarning = getScheduleWarning(form, schedule, resolvedForDate, TLIT, locked);
  const doubleParshaMismatch = getDoubleParshaMismatch(form, allRows, datesByParsha, TLIT);

  const inner = (
    <>
      {!inModal && <Text fw={600} mb={16}>{formTitle}</Text>}

      {!locked && (
        <>
          <Radio.Group
            label="Reading Type"
            value={form.readingType}
            onChange={(v: string) => {
              setField('readingType', v);
              setField('pairId', null);
              setField('parsha', '');
              setField('occasionId', null);
              setField('occasionAliyahIds', []);
            }}
            mb={12}
          >
            <Group mt={4} gap="md">
              <Radio value="standard"      label="Standard Shabbat" />
              <Radio value="double_parsha" label="Double-Parsha Shabbat" />
              <Radio value="holiday"       label="Holiday" />
              <Radio value="weekday"       label="Weekday" />
              <Radio value="hosafah"       label="Hosafah" />
            </Group>
          </Radio.Group>
          {isDouble && (
            <Select
              label="Double Parsha"
              placeholder="Select Double Parsha…"
              data={pairOptions}
              value={form.pairId ? String(form.pairId) : null}
              onChange={v => {
                setField('pairId', v ? Number(v) : null);
                setField('parsha', '');
                if (autoFillDate && v) autoFillDateFrom({ ...form, pairId: Number(v) });
              }}
              mb={12}
            />
          )}
          {isHoliday && (
            <>
              <Select
                label="Occasion"
                placeholder="Select holiday…"
                data={occasionSelectOptions}
                value={form.occasionId ? String(form.occasionId) : null}
                onChange={v => {
                  const newOccasionId = v ? Number(v) : null;
                  setField('occasionId', newOccasionId);
                  setField('occasionAliyahIds', []);
                  // Occasions never mix Shabbat/weekday aliyot, so this is derived, not user-toggled.
                  setField('isShabbatVariant', newOccasionId
                    ? occasionAliyot.some(oa => oa.occasionId === newOccasionId && oa.isShabbatVariant)
                    : false);
                  if (autoFillDate && newOccasionId) autoFillDateFrom({ ...form, occasionId: newOccasionId });
                }}
                mb={12}
                searchable
              />
              <MultiSelect
                label="Aliyot"
                placeholder={form.occasionId ? 'Select aliyot…' : '— Select Occasion first —'}
                {...withSelectAll(occasionAliyahOptions, occasionAliyahOptions.map(o => o.value), form.occasionAliyahIds.map(String),
                                  v => setField('occasionAliyahIds', v.map(Number)))}
                disabled={!form.occasionId}
                mb={12}
              />
            </>
          )}
        </>
      )}

      {isStandard && (
        <ParshaField
          value={form.parsha}
          onSelect={handleParshaChange}
          parshaOptions={parshaOptions}
          locked={locked}
          SEFER_ORDER={SEFER_ORDER}
          SEFER_MAP={SEFER_MAP}
          parshaIndex={parshaIndex}
          TLIT={TLIT}
        />
      )}

      {isWeekday && (
        <ParshaField
          value={form.parsha}
          onSelect={handleParshaChange}
          parshaOptions={parshaOptions}
          SEFER_ORDER={SEFER_ORDER}
          SEFER_MAP={SEFER_MAP}
          parshaIndex={parshaIndex}
          TLIT={TLIT}
        />
      )}

      {isWeekday && (
        <MultiSelect
          label="Aliyah"
          placeholder={form.parsha ? 'Select aliyot…' : '— Select Parsha first —'}
          {...withSelectAll(weekdayAliyahOptions, weekdayAliyahOptions.map(o => o.value), form.aliyah, v => setField('aliyah', v))}
          disabled={!form.parsha}
          mb={12}
        />
      )}

      {isParshaBased && (
        <>
          {doubleParshaMismatch && (
            <Text size="xs" mb={12} style={{ color: 'var(--warning, #f59e0b)' }}>{doubleParshaMismatch}</Text>
          )}
          <MultiSelect
            label="Aliyah"
            placeholder={aliyahPlaceholder}
            {...withSelectAll(aliyahOptions, selectAllValues, form.aliyah, v => setField('aliyah', v))}
            disabled={locked || aliyahDisabled}
            mb={12}
          />
        </>
      )}

      {isHosafah && <HosafahFormSection form={form} setField={setField} />}

      <Group justify="space-between" align="center" mb={4}>
        <Text size="sm" fw={500}>Date</Text>
        {!isHosafah && (
          <Group gap="xs">
            {autoFillDate && (
              <SegmentedControl
                size="xs"
                color="cyan"
                aria-label="Auto-fill direction"
                value={autoFillDirection}
                onChange={v => handleDirectionChange(v as AutofillDirection)}
                data={[{ value: 'recent', label: 'Most recent' }, { value: 'upcoming', label: 'Upcoming' }]}
              />
            )}
            <Switch
              label="Auto-fill from schedule"
              size="xs"
              checked={autoFillDate}
              onChange={e => setAutoFillDate(e.currentTarget.checked)}
            />
          </Group>
        )}
      </Group>
      {isWeekday && autoFillDate && (
        <WeekdaySlotPicker
          shabbatDates={datesByParsha[TLIT[form.parsha] ?? '']}
          blockers={weekdayBlockers}
          date={toDateStr(form.date)}
          direction={autoFillDirection}
          onPick={setDate}
        />
      )}
      <DateField
        label={null}
        placeholder="Pick a date"
        value={form.date instanceof Date ? form.date : null}
        onChange={d => setField('date', d ? new Date(d + 'T00:00:00') : null)}
        disabled={locked}
        firstDayOfWeek={0}
        valueFormat="YYYY-MM-DD"
        // Beside the value rather than in it, so a date typed by hand stays plain YYYY-MM-DD.
        rightSection={form.date instanceof Date && <Text size="xs" c="dimmed">{form.date.toLocaleDateString('en-US', { weekday: 'short' })}</Text>}
        rightSectionPointerEvents="none"
        mb={12}
      />
      {scheduleWarning && !isHoliday && !isWeekday && (
        <Text size="xs" c="dimmed" mb={12}>{scheduleWarning}</Text>
      )}
      <TextInput
        label={isHoliday || isWeekday ? 'Note (optional)' : 'Occasion (optional)'}
        placeholder={isHoliday || isWeekday ? 'e.g. which shul' : 'e.g. Shabbat, Yom Tov'}
        value={form.occasion}
        onChange={e => setField('occasion', e.target.value)}
        mb={12}
      />
      <LocationField value={form.location} onChange={v => setField('location', v)} mb={16} />

      {msg.text && <Text size="sm" mb={12} style={{ color: msg.error ? 'var(--error)' : 'var(--success)' }}>{msg.text}</Text>}

      {/* Editing follows SessionEditForm: right-aligned, Cancel first and Save last. The spacing is
          tight so all three buttons fit on one line on a narrow phone. */}
      <Group gap={6} justify={editId !== null ? 'flex-end' : undefined}>
        {editId !== null && (
          <Button px="xs" variant="subtle" color="gray" onClick={resetForm}>Cancel</Button>
        )}
        {editId !== null && !recreate && !isHoliday && !isWeekday && (
          <Button px="xs" variant="outline" onClick={doRecreate}>Re-create</Button>
        )}
        <Button px="xs" onClick={submit}>{submitLabel}</Button>
      </Group>
    </>
  );

  return inModal ? inner : <Card className="card-surface" mb={24}>{inner}</Card>;
}
