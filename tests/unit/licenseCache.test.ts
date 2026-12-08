import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cached } from '../../scripts/license-cache.mjs';

let dir: string, lockfile: string, overrides: string, cacheFile: string;

beforeEach(() => {
  dir       = fs.mkdtempSync(path.join(os.tmpdir(), 'torah-license-cache-'));
  lockfile  = path.join(dir, 'lock.json');
  overrides = path.join(dir, 'overrides');
  cacheFile = path.join(dir, 'cache', 'third-party.md');
  fs.writeFileSync(lockfile, 'v1');
  fs.mkdirSync(path.join(overrides, 'pako'), { recursive: true });
  fs.writeFileSync(path.join(overrides, 'pako', 'Zlib.txt'), 'zlib text');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const run = (generate: () => string) => cached(cacheFile, [lockfile, overrides], generate);

describe('cached', () => {
  it('generates the first time, then reuses the result', () => {
    const generate = vi.fn(() => 'list\nsecond line\n');
    expect(run(generate)).toEqual({ content: 'list\nsecond line\n', reused: false });
    expect(run(generate)).toEqual({ content: 'list\nsecond line\n', reused: true });
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an input file is edited',          () => fs.writeFileSync(lockfile, 'v2')],
    ['a nested override is edited',      () => fs.writeFileSync(path.join(overrides, 'pako', 'Zlib.txt'), 'new text')],
    ['an override is added',             () => fs.writeFileSync(path.join(overrides, 'other.txt'), 'text')],
    ['an override is renamed',           () => fs.renameSync(path.join(overrides, 'pako'), path.join(overrides, 'pako2'))],
    ['an input file is removed',         () => fs.rmSync(lockfile)],
    ['the cache file is deleted',        () => fs.rmSync(cacheFile)],
  ])('regenerates when %s', (_what, change) => {
    run(() => 'old');
    change();
    expect(run(() => 'new')).toEqual({ content: 'new', reused: false });
  });

  it('caches nothing when generation fails', () => {
    expect(() => run(() => { throw new Error('missing license text'); })).toThrow('missing license text');
    expect(fs.existsSync(cacheFile)).toBe(false);
  });
});
