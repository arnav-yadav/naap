#!/bin/sh
# Hosts often mount the persistent disk owned by root. Fix ownership once, then run as the unprivileged "node" user.
set -e
DATA_DIR="$(dirname "${DB_PATH:-/data/dabbadesk.db}")"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown -R node:node "$DATA_DIR"
  exec su node -s /bin/sh -c 'exec node --disable-warning=ExperimentalWarning server/index.js'
fi
exec node --disable-warning=ExperimentalWarning server/index.js
