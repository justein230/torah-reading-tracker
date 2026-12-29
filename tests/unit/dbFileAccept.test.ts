import { describe, it, expect } from 'vitest';
import { dbFileAccept, DB_FILE_ACCEPT } from '../../src/utils/dbFileAccept.js';

const IPHONE  = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',     maxTouchPoints: 5 };
const IPAD    = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',            maxTouchPoints: 5 };
const MAC     = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',            maxTouchPoints: 0 };
const ANDROID = { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari/537', maxTouchPoints: 5 };

describe('dbFileAccept', () => {
  it('offers every file in the iOS app, where .db has no system file type', () => {
    expect(dbFileAccept('ios', IPHONE)).toBeUndefined();
  });

  it.each([['iPhone', IPHONE], ['iPad', IPAD]])('offers every file in a browser on %s', (_name, browser) => {
    expect(dbFileAccept('web', browser)).toBeUndefined();
  });

  it.each([['web', MAC], ['web', ANDROID], ['android', ANDROID]])('filters to SQLite files on %s (%o)', (platform, browser) => {
    expect(dbFileAccept(platform, browser)).toBe(DB_FILE_ACCEPT);
  });
});
