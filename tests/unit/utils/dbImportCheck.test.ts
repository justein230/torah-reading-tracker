import { describe, it, expect } from 'vitest';
import { hasSqliteHeader, schemaError } from '../../../src/utils/dbImportCheck.js';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('hasSqliteHeader', () => {
  it('accepts a file that starts with the SQLite header', () => {
    expect(hasSqliteHeader(bytes('SQLite format 3\0and the rest of the file'))).toBe(true);
  });

  it.each(['', 'SQLite format 3', 'SQLite format 2\0', 'not a database at all'])('rejects %j', text => {
    expect(hasSqliteHeader(bytes(text))).toBe(false);
  });
});

const tables = (...names: string[]) => names.map(name => ({ type: 'table', name }));
const APP_TABLES = tables('sefarim', 'parshiot', 'aliyot', 'readings');

describe('schemaError', () => {
  it("accepts the app's tables, views and indexes", () => {
    expect(schemaError([
      ...APP_TABLES,
      ...tables('occasions'),
      { type: 'view', name: 'v_aliyot' },
      { type: 'view', name: 'v_readings' },
      { type: 'index', name: 'idx_readings_one_counted' },
    ])).toBeNull();
  });

  it.each([
    ['trigger', 'sneaky'],
    ['view',    'v_other'],
  ])('rejects an unexpected %s', (type, name) => {
    expect(schemaError([...APP_TABLES, { type, name }])).toBe(`Database contains an unexpected ${type}: ${name}.`);
  });

  it('names a single missing table', () => {
    expect(schemaError(tables('sefarim', 'parshiot', 'aliyot')))
      .toBe("Doesn't look like a Torah Tracker database (missing table: readings).");
  });

  it('names several missing tables', () => {
    expect(schemaError(tables('sefarim', 'parshiot')))
      .toBe("Doesn't look like a Torah Tracker database (missing tables: aliyot, readings).");
  });
});
