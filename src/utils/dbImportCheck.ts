// The checks both database imports (server and native) run on an uploaded file.

// Presence of these confirms the upload is a Torah Tracker database, not just any SQLite
// file. Doesn't need to be exhaustive — just enough to reject obviously-wrong uploads.
const REQUIRED_TABLES = ['sefarim', 'parshiot', 'aliyot', 'readings'];
// The only views this app creates. It creates no triggers, so any other of either is SQL someone
// added to the file, which would run once the file was adopted.
const KNOWN_VIEWS = new Set(['v_aliyot', 'v_readings']);
const SQLITE_MAGIC = 'SQLite format 3\0';

export const NOT_SQLITE_ERROR = 'Not a valid SQLite database file.';

/** Whether the file starts with SQLite's 16-byte header string. */
export function hasSqliteHeader(bytes: Uint8Array): boolean {
  return new TextDecoder('latin1').decode(bytes.subarray(0, SQLITE_MAGIC.length)) === SQLITE_MAGIC;
}

/** A row of sqlite_master. */
export interface SchemaObject { type: string; name: string }

/** The error to show for a file whose schema isn't this app's, or null when it's acceptable. */
export function schemaError(objects: readonly SchemaObject[]): string | null {
  const unexpected = objects.find(o => o.type === 'trigger' || (o.type === 'view' && !KNOWN_VIEWS.has(o.name)));
  if (unexpected) return `Database contains an unexpected ${unexpected.type}: ${unexpected.name}.`;

  const tableNames = new Set(objects.filter(o => o.type === 'table').map(o => o.name));
  const missing = REQUIRED_TABLES.filter(t => !tableNames.has(t));
  if (!missing.length) return null;
  return `Doesn't look like a Torah Tracker database (missing table${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}).`;
}
