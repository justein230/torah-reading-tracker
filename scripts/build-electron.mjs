// Builds the frontend and bundles server.ts -> dist-server/server.js for Electron packaging.
// A plain Node script (not a shell script) so it runs the same way on Windows, macOS and Linux.
//
// The server is bundled so the packaged app needs no node_modules beyond the two listed in
// electron-builder.yml.
//
// Native modules are never rebuilt for Electron: better-sqlite3 13+ ships N-API prebuilds for
// every platform, and a host-platform compile in build/Release would take priority over them.
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { build } from 'esbuild';

execSync('npm run build', { stdio: 'inherit' }); // NOSONAR (S4036) - local-only build script, PATH is meant to be dynamic here

rmSync('dist-server', { recursive: true, force: true });
await build({
  entryPoints: ['server.ts'],
  outfile: 'dist-server/server.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['better-sqlite3'],
  // Some bundled dependencies are CommonJS and call require(), which ES modules don't define.
  // Aliased: a bundled module imports createRequire itself, and declaring it twice is a SyntaxError.
  banner: { js: "import { createRequire as bannerCreateRequire } from 'node:module';\nconst require = bannerCreateRequire(import.meta.url);" },
});
