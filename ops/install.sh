#!/usr/bin/env bash
# Install the htunteza.com beta user units (PocketBase, timers) and expose PocketBase on
# the tailnet. The site itself is the Cloudflare Worker htunteza-beta: publish uploads
# each release (py/htb/publish/deploy.py, token in ~/.config/duck_station/cloudflare.env,
# made once by ops/cf_deploy_token.py).
# Idempotent: safe to run again.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UNIT="htb-pocketbase.service"
PB="$ROOT/pb/pocketbase"
PB_DATA="$ROOT/pb/pb_data"
CONF_DIR="$HOME/.config/duck_station"
SU_ENV="$CONF_DIR/superuser.env"
SU_EMAIL="owner@htunteza.com"
TS_PORT=8443
PB_PORT=8090

export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"

[ -x "$PB" ] || { echo "missing $PB: download PocketBase linux_amd64 first" >&2; exit 1; }
mkdir -p "$PB_DATA" "$ROOT/pb/pb_migrations" "$ROOT/pb/pb_hooks"

# 1. systemd user units (linked, so edits in ops/ take effect after daemon-reload):
#    PocketBase and four timers: scheduled publish
#    (every 5 minutes, py/htb/publish/schedule.py), nightly backup, now.json mirror from oslo,
#    nightly resync of the duck kit, saver and house style (ops/resync.sh, 00:53).
#    A publish or rollback runs as a transient unit htb-publish-<id> (pb/pb_hooks/jobs_lib.js).
SERVICES="$UNIT"
TIMERS="htb-schedule.timer htb-backup.timer htb-now-mirror.timer htb-resync.timer"
for u in $SERVICES $TIMERS ${TIMERS//.timer/.service}; do systemctl --user link "$ROOT/ops/$u"; done
# The local beta server (htb-site.service, wrangler dev on :8788, tailnet :8444) was retired
# on 2026-12-03, when the Worker took over: remove it where an older install left it.
if systemctl --user cat htb-site.service >/dev/null 2>&1; then
  systemctl --user disable --now htb-site.service || true
fi
tailscale serve --https=8444 off 2>/dev/null || true
systemctl --user daemon-reload
systemctl --user enable $SERVICES $TIMERS
systemctl --user restart "$UNIT"

for _ in $(seq 1 30); do
  curl -fs "http://127.0.0.1:$PB_PORT/api/health" >/dev/null && break
  sleep 0.5
done
curl -fs "http://127.0.0.1:$PB_PORT/api/health" >/dev/null || { echo "PocketBase did not start" >&2; exit 1; }
systemctl --user start $TIMERS

# 2. tailnet access (HTTPS, tailnet only)
tailscale serve --bg --https="$TS_PORT" "http://127.0.0.1:$PB_PORT"

# 3. superuser: create once, keep the password in a 600 file
if [ ! -s "$SU_ENV" ]; then
  umask 077
  mkdir -p "$CONF_DIR"
  chmod 700 "$CONF_DIR"
  PASS="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
  "$PB" superuser upsert "$SU_EMAIL" "$PASS" --dir="$PB_DATA" >/dev/null
  printf 'PB_URL=http://127.0.0.1:%s\nPB_SUPERUSER_EMAIL=%s\nPB_SUPERUSER_PASSWORD=%s\n' \
    "$PB_PORT" "$SU_EMAIL" "$PASS" > "$SU_ENV"
  chmod 600 "$SU_ENV"
  echo "Superuser created: $SU_EMAIL"
  echo "Password stored in $SU_ENV (mode 600). Read it once with: cat $SU_ENV"
else
  echo "Superuser file exists: $SU_ENV (unchanged)"
fi

echo "Admin: https://$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))'):$TS_PORT/_/"
