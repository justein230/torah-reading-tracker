// @vitest-environment node

import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { migrateDatabase, readMigrationSteps } from '../../src/utils/migrationSteps';
import { MIGRATIONS_DIR } from '../helpers/migrations';

// 0009 adds unique indexes, so it must first repair any existing rows that would break them.
describe('0009_one_counted_reading', () => {
  const steps = readMigrationSteps(MIGRATIONS_DIR);

  function databaseBefore0009() {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = OFF');
    migrateDatabase(db, steps.slice(0, 9));
    return db;
  }

  it('leaves each aliyah’s earliest read as the only counted one', () => {
    const db = databaseBefore0009();
    const insert = db.prepare('INSERT INTO readings (id, aliyah_id, date_read, reading_type, pair_id) VALUES (?, ?, ?, ?, ?)');
    insert.run(1, 1, '2025-02-01', 'standard',   null); // counted, but not the earliest
    insert.run(2, 1, '2024-02-01', 'additional', null);
    insert.run(3, 2, '2024-01-01', 'standard',   null); // two counted rows
    insert.run(4, 2, '2025-01-01', 'standard',   null);
    insert.run(5, 3, '2024-01-01', 'additional', 1);    // nothing counted, read as a double
    migrateDatabase(db, steps);
    expect(db.prepare('SELECT id, reading_type FROM readings ORDER BY id').all()).toEqual([
      { id: 1, reading_type: 'additional' },
      { id: 2, reading_type: 'standard' },
      { id: 3, reading_type: 'standard' },
      { id: 4, reading_type: 'additional' },
      { id: 5, reading_type: 'double_parsha' },
    ]);
  });

  it('keeps the first of two identical hosafot', () => {
    const db = databaseBefore0009();
    const insert = db.prepare("INSERT INTO hosafot_readings (id, sefer, chapter_start, verse_start, chapter_end, verse_end, pseukim, date_read) VALUES (?, 'x', 1, 1, 1, 3, 3, ?)");
    insert.run(1, '2025-01-01');
    insert.run(2, '2025-01-01');
    insert.run(3, '2025-02-01');
    migrateDatabase(db, steps);
    expect(db.prepare('SELECT id FROM hosafot_readings ORDER BY id').all()).toEqual([{ id: 1 }, { id: 3 }]);
  });
});
