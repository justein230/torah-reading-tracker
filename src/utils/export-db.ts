import Database from 'better-sqlite3';

// The database as a downloadable file, without this deployment's password hash or sessions: an export
// gets copied around, and import keeps the importing server's own login anyway. Works on an in-memory
// copy. VACUUM rewrites it, so the deleted rows don't linger in the file's free pages.
export function buildDbExport(rawDb: InstanceType<typeof Database>): Buffer {
  const copy = new Database(rawDb.serialize());
  try {
    copy.exec('DELETE FROM admin_password; DELETE FROM auth_sessions; VACUUM;');
    return copy.serialize();
  } finally {
    copy.close();
  }
}
