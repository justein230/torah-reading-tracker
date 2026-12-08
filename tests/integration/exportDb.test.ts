// @vitest-environment node
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import Database from 'better-sqlite3';
import request from 'supertest';

const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'torah-export-test-'));
const TEMP_DB  = path.join(TEMP_DIR, 'torah.db');
const TEST_PASSWORD = 'correct horse battery staple';

process.env.TORAH_DB_PATH        = TEMP_DB;
process.env.TORAH_ADMIN_PASSWORD = TEST_PASSWORD;

const { app } = await import('../../server.ts');
const agent = request.agent(app);
let exported: Buffer;

const count = (db: InstanceType<typeof Database>, table: string) =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

beforeAll(async () => {
  await agent.post('/api/auth/login').send({ password: TEST_PASSWORD });
  const res = await agent.get('/api/export/db').buffer(true).parse((response, done) => {
    const chunks: Buffer[] = [];
    response.on('data', (chunk: Buffer) => chunks.push(chunk));
    response.on('end', () => done(null, Buffer.concat(chunks)));
  });
  expect(res.status).toBe(200);
  exported = res.body as Buffer;
});

afterAll(() => {
  fs.rmSync(TEMP_DIR, { recursive: true, force: true });
});

describe('GET /api/export/db', () => {
  it('leaves out the password and sessions', () => {
    const copy = new Database(exported);
    expect(count(copy, 'admin_password')).toBe(0);
    expect(count(copy, 'auth_sessions')).toBe(0);
    expect(count(copy, 'aliyot')).toBeGreaterThan(0);
    copy.close();
  });

  it('leaves no trace of the hashes in the file bytes', () => {
    const live = new Database(TEMP_DB, { readonly: true });
    const { password_hash } = live.prepare('SELECT password_hash FROM admin_password').get() as { password_hash: string };
    const { token_hash }    = live.prepare('SELECT token_hash FROM auth_sessions').get() as { token_hash: string };
    live.close();
    expect(exported.includes(password_hash)).toBe(false);
    expect(exported.includes(token_hash)).toBe(false);
  });

  it('does not touch the live database, so the login still works', async () => {
    const res = await agent.get('/api/can-write');
    expect(res.body.canWrite).toBe(true);
  });

  it('produces a file that can be imported again, keeping the current login', async () => {
    const res = await agent.post('/api/import/db').type('application/vnd.sqlite3').send(exported);
    expect(res.status).toBe(200);
    expect((await agent.get('/api/can-write')).body.canWrite).toBe(true);
    expect((await agent.post('/api/auth/login').send({ password: TEST_PASSWORD })).status).toBe(200);
  });
});
