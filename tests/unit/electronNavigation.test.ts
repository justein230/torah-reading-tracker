import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const { isAppUrl, isWebUrl } = createRequire(import.meta.url)('../../electron/navigation.cjs') as {
  isAppUrl: (url: string, appUrl: string) => boolean;
  isWebUrl: (url: string) => boolean;
};

const APP = 'http://127.0.0.1:51234';

describe('isAppUrl', () => {
  it('accepts pages on the app origin', () => {
    expect(isAppUrl(`${APP}/`, APP)).toBe(true);
    expect(isAppUrl(`${APP}/some/path?q=1`, APP)).toBe(true);
  });

  it.each(['https://www.hebcal.com', 'http://127.0.0.1:9999/', 'http://127.0.0.1:51234.evil.example/', 'file:///etc/passwd', 'not a url'])('refuses %s', url => {
    expect(isAppUrl(url, APP)).toBe(false);
  });
});

describe('isWebUrl', () => {
  it.each(['https://www.hebcal.com', 'http://example.com/page'])('passes %s to the system browser', url => {
    expect(isWebUrl(url)).toBe(true);
  });

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'not a url'])('drops %s', url => {
    expect(isWebUrl(url)).toBe(false);
  });
});
