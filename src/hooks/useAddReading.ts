import { useApp } from '../context/AppContext.js';
import { postWeekdayReading, postHosafah } from '../api.js';
import { submitReading } from '../utils/manage-utils.js';
import { toDateStr } from '../utils/format.js';
import { reportError, useReadingFormBase, useReadingFormOptions } from './readingForm.js';

/**
 * The add-reading form's state, submit and select options. Kept apart from useReadingCrud so the
 * form's state lives in the component that shows it: typing in the form then re-renders only the
 * form, not the whole Reading Log. `loadReadings` is useReadingCrud's, so a saved reading reaches
 * the log's record lookup (and gets its edit/delete controls).
 */
export function useAddReading(loadReadings: () => Promise<void>) {
  const { allRows, pairs, weekdayAliyot, refresh, refreshSpecial, refreshWeekday, refreshHosafot } = useApp();
  const { form, msg, setMsg, setField, resetFormAndMsg: reset, validateOrSetMsg } = useReadingFormBase();

  async function submitWeekday() {
    const dateStr = toDateStr(form.date) || null;
    if (!form.parsha || !form.aliyah.length || !dateStr) {
      setMsg({ text: 'Select parsha, at least one aliyah, and a date.', error: true });
      return;
    }
    try {
      const targets = weekdayAliyot.filter(wa => wa.parsha === form.parsha && form.aliyah.includes(String(wa.aliyahNum)));
      for (const wa of targets)
        await postWeekdayReading({ weekday_aliyah_id: wa.id, date_read: dateStr, note: form.occasion || undefined, location: form.location || undefined });
      setMsg({ text: `Weekday reading${targets.length > 1 ? 's' : ''} added.`, error: false });
      reset();
      await refreshWeekday();
    } catch (e: unknown) {
      reportError(e);
    }
  }

  async function submitHosafah() {
    const dateStr = toDateStr(form.date) || null;
    const cs = Number(form.hosafahChapterStart), vs = Number(form.hosafahVerseStart);
    const ce = Number(form.hosafahChapterEnd),   ve = Number(form.hosafahVerseEnd);
    const ps = Number(form.hosafahPseukim);
    if (!form.hosafahSefer || !dateStr || !cs || !vs || !ce || !ve || !ps) {
      setMsg({ text: 'Select a sefer, fill in all verse fields, and pick a date.', error: true });
      return;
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
      reportError(e);
    }
  }

  async function submit() {
    if (form.readingType === 'weekday') return submitWeekday();
    if (form.readingType === 'hosafah') return submitHosafah();
    if (!validateOrSetMsg()) return;
    try {
      const result = await submitReading(form, null, false, allRows, pairs, refresh, refreshSpecial);
      setMsg({ text: result, error: false });
      reset();
      await loadReadings();
    } catch (e: unknown) {
      reportError(e);
    }
  }

  const options = useReadingFormOptions(form);

  return { add: { form, setField, msg, reset, submit }, options };
}
