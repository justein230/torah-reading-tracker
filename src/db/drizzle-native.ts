import { drizzle } from 'drizzle-orm/sqlite-proxy';
import * as schema from './schema.js';
import { createTransact, type Transact } from './repository.js';

type CapacitorConn = Awaited<ReturnType<import('@capacitor-community/sqlite').SQLiteConnection['createConnection']>>;

export function createNativeDb(getConn: () => Promise<CapacitorConn>): { db: ReturnType<typeof drizzle<typeof schema>>; transact: Transact } {
  // The plugin's run() wraps each statement in its own transaction unless told not to, and Android
  // throws "Already in transaction" if one is open. While transact() holds one, runs join it instead.
  let inTransaction = false;

  const db = drizzle(async (sql, params, method) => {
    const conn = await getConn();
    if (method === 'run') {
      await conn.run(sql, params as (string | number | null)[], !inTransaction);
      return { rows: [] };
    }
    const result = await conn.query(sql, params as (string | number | null)[]);
    const rows = (result.values ?? []).map(row =>
      Object.values(row as Record<string, unknown>)
    );
    // .get() wants the matched row itself (or undefined), not a one-element array of rows.
    return { rows: (method === 'get' ? rows[0] : rows) as unknown[] };
  }, { schema });

  const transact = createTransact({
    begin: async () => {
      await (await getConn()).beginTransaction();
      inTransaction = true;
    },
    commit: async () => {
      inTransaction = false;
      await (await getConn()).commitTransaction();
    },
    rollback: async () => {
      inTransaction = false;
      await (await getConn()).rollbackTransaction();
    },
  });

  return { db, transact };
}
