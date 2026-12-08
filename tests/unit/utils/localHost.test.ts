import { describe, it, expect } from 'vitest';
import { isLocalHost } from '../../../src/utils/localHost.js';

describe('isLocalHost', () => {
  it.each(['127.0.0.1:51234', 'localhost:3000', 'LocalHost', '127.0.0.1'])('accepts %s', host => {
    expect(isLocalHost(host)).toBe(true);
  });

  it.each([undefined, '', 'evil.example:3000', '127.0.0.1.evil.example', 'localhost.evil.example:80', 'evil.example/localhost', '192.168.0.5:3000'])('refuses %s', host => {
    expect(isLocalHost(host)).toBe(false);
  });
});
