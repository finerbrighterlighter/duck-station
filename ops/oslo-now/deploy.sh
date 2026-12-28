#!/usr/bin/env bash
# Deploy the now.json fetcher and its static origin to oslo. Run on fibrilinux. Idempotent.
#
#   ~/Sandbox/duck_station/ops/oslo-now/deploy.sh          code + units + container
#   ~/Sandbox/duck_station/ops/oslo-now/deploy.sh --keys   also copy the API keys (web.env -> oslo, mode 600)
#   ~/Sandbox/duck_station/ops/oslo-now/deploy.sh --seed   also seed public/now.json from fib var/now.json
#
# Source of truth: py/htb/now.py and this folder. Edit here, then re-run deploy.sh.
# On oslo, ~/Sandbox/duck_now/ holds:
#   now.py  now_common.py  holiday-calendars.json  owner.json  zones.json  .venv/ (httpx only)  secrets/web.env (600)  public/now.json  cache/covers.json (cover lookups)
#   private/work.json (700 folder, 600 file; written by `site publish`, never served)  cache/holidays.json (600)
#   Caddyfile  compose.yaml
# Also served (2026-12-05): public/openalex.json and public/github.json, written by the feeds collectors
# (a separate feeds repo, every 6 hours), and (2026-12-19) public/status.json, written by feeds status.py
# every minute (public feed status). This script
# only ships the Caddyfile that serves them; deploy the feeds repo with its own rsync step first.
# Timers: listening (5 min), hourly (Watching, Reading, Photos, Top artist), aurora (15 min: reads the
# feeds file ~/feeds/aurora/aurora.json, the verdict and live values for the current place; no own fetch since 2026-12-11; section
# `aurora`, only while the current city is at 55 N or more and within 50 km of the file's place).
# now.json v2 (2026-12-06, plan docs/plans/done/2026-12-06-weather-ducks.md): the feeds and aurora runs fetch the
# site's https://htunteza.com/data/place.json (Based in) and keep the last good copy in cache/place.json
# (regenerable: no backup needed); the feeds run also writes `place` and `weather` (Open-Meteo, no key).
# Publish the site with /data/place.json before this deploy (until then the runs use the seed place).
# Working hours drum (2026-12-07, plan docs/plans/done/2026-12-07-workhours-drum.md): the holidays timer (daily)
# writes `holidays` from Google's public holiday ICS for the current city's country (no key); the feeds
# run adds `light` and `light_date` to `weather`.
# Working hours day plan (2026-12-07, plan docs/plans/done/2026-12-07-work-dayplan.md): the feeds run also writes
# `work` (yesterday, today and tomorrow) from private/work.json, cache/holidays.json and Open-Meteo light;
# the holidays timer fills cache/holidays.json for every Based in country (365 days, last good copy kept).
# `site publish` copies private/work.json (htb.publish.work). The old `holidays` section and weather `light`
# stay for older site releases.
# Tiles B (2026-12-05, plan docs/plans/done/2026-12-05-tiles-b.md): feeds (10 min) reads ~/feeds files, read only
# (sections climate, air, fx, f1, mlb, research, bots); the hourly job adds photo_reach (Unsplash statistics).
# Deploy the feeds repo (branch site-feeds-2: Trondheim weather and air, NOK history, mlb_site.py, weekly
# blocked count) and run its new collectors once before this script, else those sections start ok=false.
# The fetcher also reads, read only, Koito (127.0.0.1:3004), Audiobookshelf (127.0.0.1:13378) and the
# Calibre-Web-Automated databases on the VPS (app.db, library/metadata.db).
set -euo pipefail
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$HERE/../.." && pwd)"
DEST=Sandbox/duck_now
KEYS="HTB_SIMKL_CLIENT_ID|HTB_SIMKL_TOKEN|HTB_UNSPLASH_KEY|HTB_ABS_TOKEN"

ssh oslo "mkdir -p $DEST/public $DEST/secrets $DEST/private $DEST/cache ~/.config/systemd/user && chmod 700 $DEST/secrets $DEST/private"
scp -q "$ROOT/py/htb/now.py" "$ROOT/py/htb/now_common.py" "$ROOT/web/src/lib/holiday-calendars.json" "$ROOT/web/src/lib/owner.json" "$ROOT/web/src/lib/zones.json" "$ROOT/web/src/lib/now-limits.json" "$HERE/Caddyfile" "$HERE/compose.yaml" "oslo:$DEST/"
scp -q "$HERE"/htb-now-*.service "$HERE"/htb-now-*.timer oslo:.config/systemd/user/

for arg in "$@"; do
  case "$arg" in
    --keys)
      # only the fetcher keys (Simkl, Unsplash, Audiobookshelf); never printed
      grep -E "^($KEYS)=" "${HTB_WEB_ENV:-$HOME/.config/duck_station/web.env}" \
        | ssh oslo "umask 077; cat > $DEST/secrets/web.env.tmp && mv $DEST/secrets/web.env.tmp $DEST/secrets/web.env"
      echo "keys: $(ssh oslo "grep -c = $DEST/secrets/web.env") lines copied" ;;
    --seed)
      ssh oslo "test -s $DEST/public/now.json" && echo "seed: skipped (oslo already has now.json)" || {
        scp -q "$ROOT/var/now.json" "oslo:$DEST/public/now.json"; echo "seed: copied fib var/now.json"; } ;;
    *) echo "unknown option $arg" >&2; exit 2 ;;
  esac
done

ssh oslo bash -s <<'REMOTE'
set -euo pipefail
cd ~/Sandbox/duck_now
if ! .venv/bin/python -c 'import httpx' 2>/dev/null; then
  [ -x .venv/bin/pip ] || python3 -m venv .venv
  .venv/bin/pip install -q 'httpx>=0.28'
fi
chmod 755 public; [ -f public/now.json ] && chmod 644 public/now.json
docker compose up -d --remove-orphans 2>&1 | tail -n 2
docker restart duck-now >/dev/null   # picks up a changed Caddyfile (admin API is off)
systemctl --user daemon-reload
systemctl --user enable --now htb-now-listening.timer htb-now-hourly.timer htb-now-aurora.timer htb-now-feeds.timer htb-now-holidays.timer
systemctl --user list-timers --no-pager 'htb-now-*'
REMOTE
