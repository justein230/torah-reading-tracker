import { describe, it, expect } from 'vitest';
import {
  standardAliyahOptions, doubleParshaComponents, doubleParshaOptions, weekdayAliyahLabel, occasionAliyahLabel,
} from '../../../src/utils/aliyahOptions.js';
import { makeRow, makeOA, makeWA } from '../../helpers/fixtures.js';
import type { ParshaPair } from '../../../src/types/index.js';

const PAIR: ParshaPair = { id: 5, name: 'תזריע-מצורע', name_en: 'Tazria-Metzora', parsha1_id: 1, parsha2_id: 2 };

describe('standardAliyahOptions', () => {
  it('lists one parsha’s aliyot in order, naming 8 as Maftir', () => {
    const rows = [
      makeRow({ parsha: 'Bereishit', aliyah: 8, chapterStart: 6, verseStart: 5, chapterEnd: 6, verseEnd: 8, pseukim: 4 }),
      makeRow({ parsha: 'Bereishit', aliyah: 1, pseukim: 10 }),
      makeRow({ parsha: 'Noach',     aliyah: 1 }),
    ];
    expect(standardAliyahOptions(rows, 'Bereishit')).toEqual([
      { value: '1', label: 'Aliyah 1  —  1:1–1:10 (10 v.)' },
      { value: '8', label: 'Maftir (M)  —  6:5–6:8 (4 v.)' },
    ]);
  });
});

describe('double parsha options', () => {
  // Combined aliyah 7 spans the end of Tazria and the start of Metzora.
  const rows = [
    makeRow({ parsha: 'Metzora', aliyah: 1, pairNameEn: PAIR.name_en, combinedAliyah: 7, chapterStart: 14, verseStart: 1, chapterEnd: 14, verseEnd: 12, pseukim: 12 }),
    makeRow({ parsha: 'Tazria',  aliyah: 7, pairNameEn: PAIR.name_en, combinedAliyah: 7, chapterStart: 13, verseStart: 40, chapterEnd: 13, verseEnd: 59, pseukim: 20 }),
    makeRow({ parsha: 'Tazria',  aliyah: 1, pairNameEn: PAIR.name_en, combinedAliyah: 1, chapterStart: 12, verseStart: 1, chapterEnd: 12, verseEnd: 8, pseukim: 8 }),
    makeRow({ parsha: 'Noach',   aliyah: 1 }),
  ];

  it('finds a combined aliyah’s components in verse order', () => {
    expect(doubleParshaComponents(rows, PAIR, 7).map(r => r.parsha)).toEqual(['Tazria', 'Metzora']);
  });

  it('labels each combined aliyah with the whole span and its total pseukim', () => {
    expect(doubleParshaOptions(rows, PAIR)).toEqual([
      { value: '1', label: 'Aliyah 1  —  12:1–12:8 (8 v.)' },
      { value: '7', label: 'Aliyah 7  —  13:40–14:12 (32 v.)' },
    ]);
  });

  it("offers the pair's maftir (combined aliyah 8) as Maftir, made of the second parsha's maftir alone", () => {
    const maftir = makeRow({ parsha: 'Metzora', aliyah: 8, pairNameEn: PAIR.name_en, combinedAliyah: 8, chapterStart: 15, verseStart: 31, chapterEnd: 15, verseEnd: 33, pseukim: 3 });
    const withMaftir = [...rows, maftir];
    expect(doubleParshaComponents(withMaftir, PAIR, 8)).toEqual([maftir]);
    expect(doubleParshaOptions(withMaftir, PAIR).at(-1)).toEqual({ value: '8', label: 'Maftir (M)  —  15:31–15:33 (3 v.)' });
  });
});

describe('weekday and occasion labels', () => {
  it('labels a weekday aliyah', () => {
    expect(weekdayAliyahLabel(makeWA({ aliyahNum: 2 }))).toBe('Aliyah 2  —  1:1–1:5 (5 v.)');
  });

  it('labels an occasion aliyah with the parsha it is read from', () => {
    expect(occasionAliyahLabel(makeOA({ aliyahKey: 'M', parshaEn: 'Pinchas' }))).toBe('Aliyah M  —  Pinchas 1:1–1:5 (5 v.)');
  });
});
