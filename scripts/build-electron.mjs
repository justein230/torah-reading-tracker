// Builds the frontend and compiles server.ts -> dist-server/server.js for Electron packaging.
// A plain Node script (not a shell script) so it runs the same way on Windows, macOS and Linux.
//
// Native modules are never rebuilt for Electron: better-sqlite3 13+ ships N-API prebuilds for
// every platform, and a host-platform compile in build/Release would take priority over them.
import { execSync } from 'node:child_process';

execSync('npm run build', { stdio: 'inherit' }); // NOSONAR (S4036) - local-only build script, PATH is meant to be dynamic here
execSync('npx tsc -p tsconfig.server.json', { stdio: 'inherit' }); // NOSONAR (S4036) - local-only build script, PATH is meant to be dynamic here
