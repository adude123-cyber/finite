#!/bin/sh
# Starts Finite in this Codespace unless it's already running. Safe to run any number of times.
cd "$(dirname "$0")/.." || exit 1
if ps -eo args | grep -q "^node server.js"; then echo "Finite is already running."; exit 0; fi
export DATA_DIR="${DATA_DIR:-/workspaces/finite-data}" PORT="${PORT:-8787}"
setsid nohup node server.js > /tmp/finite.log 2>&1 < /dev/null &
sleep 2
cat /tmp/finite.log
