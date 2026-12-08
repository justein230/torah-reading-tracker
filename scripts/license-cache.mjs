// Reuses a slow-to-generate file for as long as nothing it was generated from has changed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// The path itself if it is a file, every file below it if it is a folder, nothing if it is missing.
function filesIn(path) {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path)
    .sort((a, b) => a.localeCompare(b, 'en'))
    .flatMap(name => filesIn(join(path, name)));
}

// Changes when any input file is edited, added, removed or renamed.
export function hashInputs(paths) {
  const hash = createHash('sha256');
  for (const file of paths.flatMap(filesIn)) {
    hash.update(file).update('\0').update(readFileSync(file)).update('\0');
  }
  return hash.digest('hex');
}

// The cache file's first line is the hash of the inputs; the rest is the content. If `generate`
// throws or exits, nothing is cached.
export function cached(cacheFile, inputs, generate) {
  const key = hashInputs(inputs);
  if (existsSync(cacheFile)) {
    const stored = readFileSync(cacheFile, 'utf-8');
    if (stored.startsWith(`${key}\n`)) return { content: stored.slice(key.length + 1), reused: true };
  }
  const content = generate();
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, `${key}\n${content}`);
  return { content, reused: false };
}
