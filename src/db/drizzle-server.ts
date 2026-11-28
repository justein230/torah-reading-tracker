import { drizzle } from 'drizzle-orm/better-sqlite3';
import type Database from 'better-sqlite3';
import * as schema from './schema.js';
import { createTransact, type Transact } from './repository.js';

export function createDb(sqlite: InstanceType<typeof Database>) {
  return drizzle(sqlite, { schema });
}

export type AppDb = ReturnType<typeof createDb>;

// Drizzle's better-sqlite3 transaction() needs a synchronous callback, but the repository awaits
// every query (so the same code runs on the async native driver), hence raw BEGIN/COMMIT instead.
// `sqlite` is a getter so the server's handle swap after a DB import is followed.
export function createServerTransact(sqlite: () => InstanceType<typeof Database>): Transact {
  return createTransact({
    begin:    () => sqlite().exec('BEGIN IMMEDIATE'),
    commit:   () => sqlite().exec('COMMIT'),
    rollback: () => sqlite().exec('ROLLBACK'),
  });
}
