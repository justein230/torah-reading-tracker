// @vitest-environment node
/**
 * Session expiry. Its own file so its logins don't spend auth.test.ts's rate-limit budget.
 */

import { afterEach, afterAll, describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import Database from 'better-sqlite3';
import request from 'supertest';

const TEMP_DB = path.join(os.tmpdir(), `torah-auth-expiry-test-${process.pid}.db`);

process.env.TORAH_DB_PATH         = TEMP_DB;
process.env.TORAH_REQUIRE_PROXY_HEADER = 'true';
process.env.TORAH_ADMIN_PASSWORD  = 'correct horse battery staple';
process.env.TORAH_AUTH_HEADER     = 'x-test-user';

const { app } = await import('../../server.ts');
// Own connection to the same file server.ts opened, used only for direct SQL cleanup
// between tests — server.ts no longer exports its internal db handle (see server.ts).
const db = new Database(TEMP_DB);

afterEach(() => {
  db.prepare('DELETE FROM auth_sessions').run();
});

afterAll(() => {
  try { fs.unlinkSync(TEMP_DB); } catch {}
});

function sessionCookie(res: request.Response) {
  const setCookie = res.headers['set-cookie'];
  return setCookie?.[0]?.split(';')[0] as string;
}

describe('session expiry', () => {
  const login = () => request(app).post('/api/auth/login').send({ password: 'correct horse battery staple' });
  // Same ISO shape the server stores. A plain string comparison with SQLite's 'YYYY-MM-DD HH:MM:SS'
  // would keep a session that expired earlier today alive until midnight.
  const expireAllSessions = () => db.prepare('UPDATE auth_sessions SET expires_at = ?').run(new Date(Date.now() - 60_000).toISOString());

  it('refuses a session that expired a minute ago', async () => {
    const cookie = sessionCookie(await login());
    expireAllSessions();
    const res = await request(app).get('/api/can-write').set('Cookie', cookie);
    expect(res.body.canWrite).toBe(false);
  });

  it('deletes expired sessions on the next login', async () => {
    await login();
    expireAllSessions();
    await login();
    expect(db.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get()).toEqual({ n: 1 });
  });
});
