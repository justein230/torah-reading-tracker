// @vitest-environment node
import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { migrateDatabase } from '../../src/utils/migrationSteps';
import { STEPS } from '../helpers/migrations';

// Migration 0008 maps each pair's maftir (the second parsha's aliyah 8) into the pair as combined
// aliyah 8, and turns a standalone maftir reading on a date its pair was read as a double into
// part of that double reading.

const STEP = STEPS.findIndex(s => s.name === '0008_double_parsha_maftir');

function dbBeforeStep(): InstanceType<typeof Database> {
  const rawDb = new Database(':memory:');
  rawDb.pragma('foreign_keys = OFF');
  migrateDatabase(rawDb, STEPS.slice(0, STEP));
  return rawDb;
}

const aliyahId = (rawDb: InstanceType<typeof Database>, parshaId: number, aliyah: number): number =>
  (rawDb.prepare('SELECT id FROM aliyot WHERE parsha_id = ? AND aliyah = ?').get(parshaId, aliyah) as { id: number }).id;

describe('0008 double-parsha maftir', () => {
  it('exists in the journal', () => {
    expect(STEP).toBeGreaterThan(0);
  });

  it('maps each pair\'s second-parsha maftir as combined aliyah 8 and leaves the first parsha\'s unmapped', () => {
    const rawDb = dbBeforeStep();
    migrateDatabase(rawDb, STEPS);
    const pairs = rawDb.prepare('SELECT id, parsha1_id, parsha2_id FROM parsha_pairs').all() as { id: number; parsha1_id: number; parsha2_id: number }[];
    expect(pairs).toHaveLength(7);
    const maftirOf = rawDb.prepare('SELECT pair_id, combined_aliyah FROM aliyot WHERE parsha_id = ? AND aliyah = 8');
    for (const p of pairs) {
      expect(maftirOf.get(p.parsha2_id)).toEqual({ pair_id: p.id, combined_aliyah: 8 });
      expect(maftirOf.get(p.parsha1_id)).toEqual({ pair_id: null, combined_aliyah: null });
    }
    // Only those seven maftirs changed.
    expect(rawDb.prepare('SELECT COUNT(*) AS n FROM aliyot WHERE aliyah = 8 AND pair_id IS NOT NULL').get()).toEqual({ n: 7 });
  });

  it('the mapped maftir lies inside combined aliyah 7 for every pair', () => {
    const rawDb = dbBeforeStep();
    migrateDatabase(rawDb, STEPS);
    const notContained = rawDb.prepare(`
      SELECT m.pair_id FROM aliyot m
      WHERE m.combined_aliyah = 8
        AND (   (SELECT MIN(s.chapter_start * 1000 + s.verse_start) FROM aliyot s WHERE s.pair_id = m.pair_id AND s.combined_aliyah = 7) > m.chapter_start * 1000 + m.verse_start
             OR (SELECT MAX(s.chapter_end   * 1000 + s.verse_end)   FROM aliyot s WHERE s.pair_id = m.pair_id AND s.combined_aliyah = 7) < m.chapter_end   * 1000 + m.verse_end)
    `).all();
    expect(notContained).toEqual([]);
  });

  it('turns a standalone maftir read on a double date into part of that double, and leaves others alone', () => {
    const rawDb = dbBeforeStep();
    // Vayakhel-Pekudei (pair 1: parshiot 22, 23) read as a double on 2025-03-22.
    const insert = rawDb.prepare('INSERT INTO readings (aliyah_id, date_read, reading_type, pair_id) VALUES (?, ?, ?, ?)');
    insert.run(aliyahId(rawDb, 22, 1), '2025-03-22', 'double_parsha', 1);
    insert.run(aliyahId(rawDb, 23, 7), '2025-03-22', 'double_parsha', 1);
    const onDouble   = insert.run(aliyahId(rawDb, 23, 8), '2025-03-22', 'standard', null).lastInsertRowid;
    // Pekudei's maftir on a date with no double reading: Pekudei read on its own.
    const standalone = insert.run(aliyahId(rawDb, 23, 8), '2024-03-16', 'standard', null).lastInsertRowid;
    // Metzora's maftir on a date when only Vayakhel-Pekudei was read as a double.
    const otherPair  = insert.run(aliyahId(rawDb, 28, 8), '2025-03-22', 'standard', null).lastInsertRowid;

    migrateDatabase(rawDb, STEPS);
    const typeOf = rawDb.prepare('SELECT reading_type, pair_id FROM readings WHERE id = ?');
    expect(typeOf.get(onDouble)).toEqual({ reading_type: 'double_parsha', pair_id: 1 });
    expect(typeOf.get(standalone)).toEqual({ reading_type: 'standard', pair_id: null });
    expect(typeOf.get(otherPair)).toEqual({ reading_type: 'standard', pair_id: null });
  });
});
