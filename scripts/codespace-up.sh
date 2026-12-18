#!/bin/sh
# Run on your computer: wakes Finite's Codespace (or creates one), starts Finite, makes it public,
# and prints the address to open on any device. Needs: gh auth refresh -h github.com -s codespace
#   codespace-up.sh test     no deliveries: friends' posts show right away (for trying things out)
#   codespace-up.sh normal   back to hourly deliveries
set -e
REPO="${FINITE_REPO:-adude123-cyber/finite}"
CS=$(gh codespace list -R "$REPO" --json name --jq '.[0].name')
if [ -z "$CS" ]; then
  echo "Creating a Codespace for $REPO (takes a minute or two)…"
  CS=$(gh codespace create -R "$REPO" -b main --machine basicLinux32gb --idle-timeout 240m --default-permissions)
fi
echo "Waking $CS and starting Finite…"
case "$1" in
  test) MODE='mkdir -p /workspaces/finite-data && echo FINITE_NO_DELIVERIES=1 > /workspaces/finite-data/finite.env;' ;;
  normal) MODE='rm -f /workspaces/finite-data/finite.env;' ;;
  *) MODE='' ;;
esac
gh codespace ssh -c "$CS" -- "$MODE cd /workspaces/finite && (git pull -q --ff-only || true) && sh .devcontainer/start.sh restart"
gh codespace ports visibility 8787:public -c "$CS" >/dev/null
URL="https://$CS-8787.app.github.dev"
for i in 1 2 3 4 5 6 7 8 9 10; do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$URL/api/state")" = 200 ] && break
  sleep 2
done
echo
echo "Finite is up: $URL"
echo "It sleeps after the Codespace's idle timeout; run this again to wake it."
