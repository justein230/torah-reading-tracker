// @vitest-environment node
import { afterAll, describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import request from 'supertest';

const TEMP_DB = path.join(os.tmpdir(), `torah-headers-test-${process.pid}.db`);
process.env.TORAH_DB_PATH = TEMP_DB;

const { app } = await import('../../server.ts');

afterAll(() => {
  try { fs.unlinkSync(TEMP_DB); } catch {}
});

describe('security headers', () => {
  // A normal response and a refusal. No static file: dist/ only exists after a build, and tests run
  // without one. (The headers middleware is registered ahead of express.static.)
  it.each(['/api/can-write', '/api/export/db'])('are sent with %s', async url => {
    const res = await request(app).get(url);
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('does not restrict the Host header outside the desktop app', async () => {
    const res = await request(app).get('/api/can-write').set('Host', 'torah.example.com');
    expect(res.status).toBe(200);
  });
});
