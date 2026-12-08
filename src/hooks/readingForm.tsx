// What the add form, the edit modal and the session editor share: the form's state and select
// options, and the error and delete-confirmation dialogs.
import { useState, useMemo } from 'react';
import { Button, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { useApp } from '../context/AppContext.js';
import { validateForm, applyFieldChange, selectAllStandardAliyot } from '../utils/manage-utils.js';
import { buildGroupedOptions } from '../utils/form-options.js';
import { standardAliyahOptions, doubleParshaOptions, type AliyahOption } from '../utils/aliyahOptions.js';
import { MAFTIR_ALIYAH } from '../constants.js';
import type { ManageForm, MappedRow, ParshaPair } from '../types/index.js';

export const EMPTY_FORM: ManageForm = {
  parsha: '', aliyah: [], date: null, occasion: '', location: '',
  readingType: 'standard', pairId: null,
  occasionId: null, occasionAliyahIds: [], isShabbatVariant: false,
  hosafahSefer: '', hosafahParshaId1: null, hosafahParshaId2: null,
  hosafahOccasionId: null, hosafahIsDoubleParsha: false,
  hosafahChapterStart: '', hosafahVerseStart: '', hosafahChapterEnd: '', hosafahVerseEnd: '', hosafahPseukim: '',
};

const ERR_UNREACHABLE = 'The server could not be reached. Check your connection and try again.';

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

/** Shows why a save or delete failed: the server's own message when it sent one. */
export function reportError(e: unknown, fallback = ERR_UNREACHABLE): void {
  openErrorModal((e as { detail?: string }).detail ?? fallback);
}

export function confirmDeleteReading(opts: {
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
    onConfirm: () => void opts.onDelete().catch((e: unknown) => reportError(e, opts.errorFallback)),
  });
}

export function useReadingFormBase() {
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
    selectAllValues = aliyahOptions.map(o => o.value).filter(v => v !== String(MAFTIR_ALIYAH));
  } else if (form.parsha) {
    aliyahOptions   = standardAliyahOptions(allRows, form.parsha);
    const parshaRows = allRows.filter(r => r.parsha === form.parsha).sort((a, b) => Number(a.aliyah) - Number(b.aliyah));
    selectAllValues = selectAllStandardAliyot(parshaRows);
  }

  return { parshaOptions, aliyahOptions, selectAllValues };
}

/** The parsha and aliyah choices that go with a form's current selection. */
export function useReadingFormOptions({ parsha, readingType, pairId }: ManageForm) {
  const { allRows, pairs, SEFER_ORDER, SEFER_MAP, TLIT, parshaIndex, parshaById } = useApp();
  return useMemo(
    () => buildFormOptions({ parsha, readingType, pairId }, allRows, pairs, { SEFER_ORDER, SEFER_MAP, parshaIndex, TLIT, parshaById }),
    [parsha, readingType, pairId, allRows, pairs, SEFER_ORDER, SEFER_MAP, parshaIndex, TLIT, parshaById]);
}
