#!/usr/bin/env bash
set -e

# better-sqlite3 13+ ships N-API prebuilt binaries for every target platform inside the
# package (node_modules/better-sqlite3/prebuilds/), so no per-platform compiling or
# collecting is needed. A binary compiled into build/Release takes priority over those
# prebuilds, though, so remove any before packaging: otherwise a host-platform (or stale)
# build would end up inside another platform's installer.
COMPILED_BINARY="node_modules/better-sqlite3/build/Release/better_sqlite3.node"

usage() {
  echo "Usage: $0 [--build-all | --build-win | --build-mac | --build-linux]"
  echo ""
  echo "  --build-win     Build Windows installer."
  echo "  --build-mac     Build macOS DMG."
  echo "  --build-linux   Build Linux AppImage/deb/rpm."
  echo "  --build-all     Build all three platforms."
  exit 1
}

use_shipped_prebuilds() {
  rm -f "$COMPILED_BINARY"
}

build_win() {
  echo "==> Building for Windows (via Podman + electronuserland/builder:wine)..."
  use_shipped_prebuilds
  node scripts/build-electron.mjs
  podman run --rm \
    --userns=keep-id \
    -v "$(pwd):/project:z" \
    -w /project \
    electronuserland/builder:wine \
    npx electron-builder --win --config.npmRebuild=false
  echo "==> Windows build complete."
}

build_mac() {
  echo "==> Building for macOS..."
  use_shipped_prebuilds
  node scripts/build-electron.mjs
  npx electron-builder --mac --config.npmRebuild=false
  echo "==> macOS build complete."
}

build_linux() {
  echo "==> Building for Linux..."
  use_shipped_prebuilds
  node scripts/build-electron.mjs
  npx electron-builder --linux --config.npmRebuild=false
  echo "==> Linux build complete."
}

case "$1" in
  --build-win)   build_win ;;
  --build-mac)   build_mac ;;
  --build-linux) build_linux ;;
  --build-all)
    build_win
    build_mac
    build_linux
    ;;
  *) usage ;;
esac
