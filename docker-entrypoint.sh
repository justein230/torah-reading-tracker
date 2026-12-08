#!/bin/sh
set -e

# The app runs as the unprivileged "node" user. Volumes created by earlier versions (and new bind
# mounts) belong to root, so while still root: hand the data directory over, then restart this
# script as node. Skipped when the container is already started as another user (`--user`).
if [ "$(id -u)" = 0 ]; then
  chown -R node:node "$(dirname "$TORAH_DB_PATH")"
  exec setpriv --reuid=node --regid=node --init-groups "$0" "$@"
fi

if [ ! -f "$TORAH_DB_PATH" ]; then
  echo "No database found at $TORAH_DB_PATH — it will be created and seeded by migrations."
fi
exec node dist-server/server.js
