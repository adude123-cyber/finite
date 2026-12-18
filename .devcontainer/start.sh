#!/bin/sh
# Starts Finite in this Codespace unless it's already running ("restart" picks up new code). Safe to run any number of times.
cd "$(dirname "$0")/.." || exit 1
if [ "$1" = "restart" ]; then pkill -f "^node server.js" && sleep 1; fi
if ps -eo args | grep -q "^node server.js"; then echo "Finite is already running."; exit 0; fi
export DATA_DIR="${DATA_DIR:-/workspaces/finite-data}" PORT="${PORT:-8787}"
# Optional settings kept with the data, e.g. FINITE_NO_DELIVERIES=1 (scripts/codespace-up.sh test).
[ -f "$DATA_DIR/finite.env" ] && set -a && . "$DATA_DIR/finite.env" && set +a
setsid nohup node server.js > /tmp/finite.log 2>&1 < /dev/null &
sleep 2
cat /tmp/finite.log
