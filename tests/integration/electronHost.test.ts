// @vitest-environment node
/** The desktop app's server has no login, so it only answers requests addressed to this machine. */
import { afterAll, describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import request from 'supertest';

const TEMP_DB = path.join(os.tmpdir(), `torah-electron-host-test-${process.pid}.db`);
process.env.TORAH_DB_PATH = TEMP_DB;
process.env.ELECTRON_DEV  = 'true';

const { app } = await import('../../server.ts');

afterAll(() => {
  delete process.env.ELECTRON_DEV;
  try { fs.unlinkSync(TEMP_DB); } catch {}
});

describe('desktop Host check', () => {
  it('answers a loopback Host', async () => {
    const res = await request(app).get('/api/can-write').set('Host', '127.0.0.1:51234');
    expect(res.status).toBe(200);
    expect(res.body.canWrite).toBe(true);
  });

  it.each(['/api/readings', '/api/export/db', '/'])('refuses a rebound domain on %s', async url => {
    const res = await request(app).get(url).set('Host', 'evil.example:51234');
    expect(res.status).toBe(403);
  });

  it('refuses a write from a rebound domain', async () => {
    const res = await request(app).post('/api/readings').set('Host', 'evil.example').send({});
    expect(res.status).toBe(403);
  });
});
