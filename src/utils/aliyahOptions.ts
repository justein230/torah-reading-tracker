import { MAFTIR_ALIYAH } from '../constants.js';
import type { MappedRow, MappedOccasionAliyah, MappedWeekdayAliyah, ParshaPair } from '../types/index.js';

// Aliyah picker options and labels, shared by the add/edit forms and the session editor so every
// picker describes an aliyah the same way: its name, then the verses it spans and how many.

export interface AliyahOption { value: string; label: string; disabled?: boolean }

interface VerseSpan { chapterStart: number; verseStart: number; chapterEnd: number; verseEnd: number }

export const verses = (r: VerseSpan): string => `${r.chapterStart}:${r.verseStart}–${r.chapterEnd}:${r.verseEnd}`;

/** An aliyah's name in a picker: aliyah 8 is the maftir. */
const aliyahOptionName = (n: number): string => (n === MAFTIR_ALIYAH ? 'Maftir (M)' : `Aliyah ${n}`);

/** A parsha's aliyot, 1–7 plus Maftir, as picker options. */
export function standardAliyahOptions(allRows: MappedRow[], parsha: string): AliyahOption[] {
  return allRows.filter(r => r.parsha === parsha)
    .sort((a, b) => Number(a.aliyah) - Number(b.aliyah))
    .map(r => {
      const n = Number(r.aliyah);
      return { value: String(n), label: `${aliyahOptionName(n)}  —  ${verses(r)} (${r.pseukim} v.)` };
    });
}

/** The aliyot (parsha + number) that make up one combined aliyah of a double parsha, in verse order. */
export function doubleParshaComponents(allRows: MappedRow[], pair: ParshaPair, combinedAliyah: number): MappedRow[] {
  return allRows.filter(r => r.pairNameEn === pair.name_en && r.combinedAliyah === combinedAliyah)
    .sort((a, b) => a.chapterStart - b.chapterStart || a.verseStart - b.verseStart);
}

/** A double parsha's combined aliyot as picker options, each labelled with the verses it spans. */
export function doubleParshaOptions(allRows: MappedRow[], pair: ParshaPair): AliyahOption[] {
  const combined = [...new Set(allRows.filter(r => r.pairNameEn === pair.name_en && r.combinedAliyah != null).map(r => r.combinedAliyah as number))]
    .sort((a, b) => a - b);
  return combined.map(n => {
    const parts = doubleParshaComponents(allRows, pair, n);
    const first = parts[0], last = parts.at(-1);
    const pseukim = parts.reduce((s, r) => s + r.pseukim, 0);
    const span = first && last ? `  —  ${first.chapterStart}:${first.verseStart}–${last.chapterEnd}:${last.verseEnd} (${pseukim} v.)` : '';
    return { value: String(n), label: `${aliyahOptionName(n)}${span}` };
  });
}

export const weekdayAliyahLabel = (wa: MappedWeekdayAliyah): string =>
  `Aliyah ${wa.aliyahNum}  —  ${verses(wa)} (${wa.pseukim} v.)`;

export const occasionAliyahLabel = (oa: MappedOccasionAliyah): string =>
  `Aliyah ${oa.aliyahKey}  —  ${oa.parshaEn} ${verses(oa)} (${oa.pseukim} v.)`;
