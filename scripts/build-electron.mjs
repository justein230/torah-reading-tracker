// Builds the frontend and compiles server.ts -> dist-server/server.js for Electron packaging.
// A plain Node script (not a shell script) so it runs the same way on Windows, macOS and Linux.
//
// Native modules are never rebuilt for Electron: better-sqlite3 13+ ships N-API prebuilds for
// every platform, and a host-platform compile in build/Release would take priority over them.
//
// --skip-licenses (`npm run electron`, a local run) leaves out the slow license collection that
// `npm run build` does afterwards. Never pass it for anything that gets packaged.
import { execSync } from 'node:child_process';

const frontendBuild = process.argv.includes('--skip-licenses')
  ? 'npm run prebuild && npx vite build' // calling vite directly skips npm's pre/post hooks
  : 'npm run build';

execSync(frontendBuild, { stdio: 'inherit' }); // NOSONAR (S4036) - local-only build script, PATH is meant to be dynamic here
execSync('npx tsc -p tsconfig.server.json', { stdio: 'inherit' }); // NOSONAR (S4036) - local-only build script, PATH is meant to be dynamic here
