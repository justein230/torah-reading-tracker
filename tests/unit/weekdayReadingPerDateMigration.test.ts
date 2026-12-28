// @vitest-environment node

import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { migrateDatabase, readMigrationSteps } from '../../src/utils/migrationSteps';
import { MIGRATIONS_DIR } from '../helpers/migrations';

// 0010 loosens weekday_readings' uniqueness from once per aliyah to once per aliyah per date.
describe('0010_weekday_reading_per_date', () => {
  const steps = readMigrationSteps(MIGRATIONS_DIR);

  it('keeps existing rows, then accepts a second date but not the same one', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = OFF');
    migrateDatabase(db, steps.slice(0, 10));
    const insert = db.prepare('INSERT INTO weekday_readings (weekday_aliyah_id, date_read, location) VALUES (1, ?, ?)');
    insert.run('2024-12-28', 'Shul');
    expect(() => insert.run('2024-12-30', null)).toThrow(/UNIQUE/);

    migrateDatabase(db, steps);

    insert.run('2024-12-30', null);
    expect(() => insert.run('2024-12-30', null)).toThrow(/UNIQUE/);
    expect(db.prepare('SELECT date_read, location FROM weekday_readings ORDER BY date_read').all()).toEqual([
      { date_read: '2024-12-28', location: 'Shul' },
      { date_read: '2024-12-30', location: null },
    ]);
  });
});
