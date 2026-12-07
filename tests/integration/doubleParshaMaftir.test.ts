// @vitest-environment node
import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { migrateDatabase } from '../../src/utils/migrationSteps';
import { STEPS } from '../helpers/migrations';

// Migration 0008 maps each pair's maftir (the second parsha's aliyah 8) into the pair as combined
// aliyah 8, and turns a standalone maftir reading on a date its pair was read as a double into
// part of that double reading.

// Stops at 0008, so later migrations don't act on these rows.
const THROUGH_STEP = STEPS.slice(0, STEPS.findIndex(s => s.name === '0008_double_parsha_maftir') + 1);

function dbBeforeStep(): InstanceType<typeof Database> {
  const rawDb = new Database(':memory:');
  rawDb.pragma('foreign_keys = OFF');
  migrateDatabase(rawDb, STEPS.slice(0, STEPS.findIndex(s => s.name === '0008_double_parsha_maftir')));
  return rawDb;
}

describe('0008 double-parsha maftir', () => {
  it('maps only each pair\'s second-parsha maftir, which lies inside combined aliyah 7', () => {
    const rawDb = dbBeforeStep();
    migrateDatabase(rawDb, THROUGH_STEP);
    expect(rawDb.prepare(`
      SELECT m.parsha_id, m.pair_id, m.combined_aliyah FROM aliyot m WHERE m.aliyah = 8 AND m.pair_id IS NOT NULL ORDER BY m.parsha_id
    `).all()).toEqual(
      rawDb.prepare('SELECT parsha2_id AS parsha_id, id AS pair_id, 8 AS combined_aliyah FROM parsha_pairs ORDER BY parsha2_id').all());
    // The grid and the Select all button take combined aliyah 7 to cover the maftir.
    expect(rawDb.prepare(`
      SELECT m.pair_id FROM aliyot m
      WHERE m.combined_aliyah = 8
        AND (   (SELECT MIN(s.chapter_start * 1000 + s.verse_start) FROM aliyot s WHERE s.pair_id = m.pair_id AND s.combined_aliyah = 7) > m.chapter_start * 1000 + m.verse_start
             OR (SELECT MAX(s.chapter_end   * 1000 + s.verse_end)   FROM aliyot s WHERE s.pair_id = m.pair_id AND s.combined_aliyah = 7) < m.chapter_end   * 1000 + m.verse_end)
    `).all()).toEqual([]);
  });

  it('turns a standalone maftir read on a double date into part of that double, and leaves others alone', () => {
    const rawDb = dbBeforeStep();
    const aliyahId = (parshaId: number, aliyah: number): number =>
      (rawDb.prepare('SELECT id FROM aliyot WHERE parsha_id = ? AND aliyah = ?').get(parshaId, aliyah) as { id: number }).id;
    const insert = rawDb.prepare('INSERT INTO readings (aliyah_id, date_read, reading_type, pair_id) VALUES (?, ?, ?, ?)');
    // Vayakhel-Pekudei (pair 1: parshiot 22, 23) read as a double on 2025-03-22.
    insert.run(aliyahId(22, 1), '2025-03-22', 'double_parsha', 1);
    const onDouble   = insert.run(aliyahId(23, 8), '2025-03-22', 'standard', null).lastInsertRowid;
    const standalone = insert.run(aliyahId(23, 8), '2024-03-16', 'standard', null).lastInsertRowid;  // no double that day
    const otherPair  = insert.run(aliyahId(28, 8), '2025-03-22', 'standard', null).lastInsertRowid;  // Metzora, not that pair

    migrateDatabase(rawDb, THROUGH_STEP);
    const typeOf = rawDb.prepare('SELECT reading_type, pair_id FROM readings WHERE id = ?');
    expect(typeOf.get(onDouble)).toEqual({ reading_type: 'double_parsha', pair_id: 1 });
    expect(typeOf.get(standalone)).toEqual({ reading_type: 'standard', pair_id: null });
    expect(typeOf.get(otherPair)).toEqual({ reading_type: 'standard', pair_id: null });
  });
});
