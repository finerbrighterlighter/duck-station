#!/usr/bin/env bash
# End-to-end acceptance for the htunteza.com beta (Task 13).
# Runs against the REAL instance: PocketBase on :8443 (tailnet). The Worker sits behind
# Access, so the site checks use a local `wrangler dev` of releases/current (same config,
# same _headers and _redirects), started again after each publish.
# It edits one post title, publishes (and uploads to the Worker), checks, then reverts and
# publishes again.
# Exit 0 = all checks pass.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# HTB_TAILNET_HOST (not in git) comes from the environment or ~/.config/duck_station/infra.env
[ -z "${HTB_TAILNET_HOST:-}" ] && [ -f "$HOME/.config/duck_station/infra.env" ] && \
  HTB_TAILNET_HOST="$(sed -n 's/^HTB_TAILNET_HOST=//p' "$HOME/.config/duck_station/infra.env" | tail -1)"
HOST="${HTB_HOST:-https://${HTB_TAILNET_HOST:?set HTB_TAILNET_HOST or HTB_HOST}}"
SITE_PORT="${HTB_SITE_PORT:-8788}"
SITE="http://127.0.0.1:$SITE_PORT"
PBURL="$HOST:8443"
POST="/posts/learning_html/"
SITE_CLI="${SITE_CLI:-$ROOT/py/.venv/bin/site}"
PY="$ROOT/py/.venv/bin/python"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"

FAILS=0
pass() { printf 'PASS  %s\n' "$*"; }
fail() { printf 'FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }

DEV_PID=""
start_site() {  # wrangler dev on the release releases/current names now
  [ -n "$DEV_PID" ] && { kill "$DEV_PID" 2>/dev/null; wait "$DEV_PID" 2>/dev/null; }
  WRANGLER_SEND_METRICS=false CI=1 node "$ROOT/web/node_modules/wrangler/bin/wrangler.js" dev \
    --config "$ROOT/ops/wrangler.jsonc" --assets "$(readlink -f "$ROOT/releases/current")" \
    --ip 127.0.0.1 --port "$SITE_PORT" --show-interactive-dev-session=false --live-reload=false >/dev/null 2>&1 &
  DEV_PID=$!
}
trap '[ -n "$DEV_PID" ] && kill "$DEV_PID" 2>/dev/null' EXIT

wait_site() {  # a fresh local server after each publish
  start_site
  for _ in $(seq 1 60); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' "$SITE/")" = 200 ] && return 0
    sleep 1
  done
  return 1
}

title_on_site() {  # <title> of $POST as the beta site serves it now
  curl -s "$SITE$POST" | "$PY" -c 'import re,sys,html; m=re.search(r"<title>([^<]*)",sys.stdin.read()); print(html.unescape(m.group(1)) if m else "")'
}

pending_count() {  # same query the Publish page runs, as the editor, through :8443
  PBURL="$PBURL" "$PY" - <<'EOF'
import os, httpx
from pathlib import Path
from htb.pbclient import read_env
from htb.publish.run import CONTENT
env = read_env(Path.home() / ".config/duck_station/editor.env")
base = os.environ["PBURL"]
with httpx.Client(base_url=base, timeout=30) as c:
    tok = c.post("/api/collections/editors/auth-with-password",
                 json={"identity": env["PB_EDITOR_EMAIL"], "password": env["PB_EDITOR_PASSWORD"]}).json()["token"]
    n = 0
    for coll in CONTENT:
        r = c.get(f"/api/collections/{coll}/records", headers={"Authorization": tok},
                  params={"perPage": 500, "skipTotal": 1, "filter": "(pending = true || unpublish = true)"})
        r.raise_for_status()
        n += len(r.json()["items"])
print(n)
EOF
}

echo "== htunteza beta acceptance $(date -Is)"
echo "   site $SITE   admin $PBURL/_/   publish $PBURL/publish"

# 1. URL inventory
out="$(python3 "$ROOT/check_urls.py" "$ROOT/releases/current" 2>&1 | tail -1)"
case "$out" in *"0 missing"*) pass "check_urls: $out" ;; *) fail "check_urls: $out" ;; esac

# 2. Ten sample inventory paths that are files in the release -> 200 from the local server
wait_site || fail "beta site not answering on $SITE"
mapfile -t SAMPLE < <("$PY" - "$ROOT" <<'EOF'
import sys, urllib.parse
from pathlib import Path
root = Path(sys.argv[1]); rel = root / "releases" / "current"
paths = [l.strip() for l in (root / "url-inventory.txt").read_text().splitlines() if l.strip().startswith("/")]
ok = [p for p in paths if (rel / p.lstrip("/")).is_file() or (rel / p.lstrip("/") / "index.html").is_file()]
step = max(1, len(ok) // 10)
for p in ok[::step][:10]:
    print(urllib.parse.quote(p))
EOF
)
[ "${#SAMPLE[@]}" -eq 10 ] || fail "expected 10 sample paths, got ${#SAMPLE[@]}"
for p in "${SAMPLE[@]}"; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "$SITE$p")"
  [ "$code" = 200 ] && pass "200 $p" || fail "$code $p (want 200)"
done

# 3. Case redirect
read -r code loc < <(curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$SITE/posts/dschc/")
if [ "$code" = 301 ] && [[ "$loc" == */posts/DScHc/ ]]; then pass "301 /posts/dschc/ -> $loc"
else fail "/posts/dschc/ gave $code $loc (want 301 to /posts/DScHc/)"; fi

# 4. CSP header on /
if curl -sI "$SITE/" | grep -qi '^content-security-policy:'; then pass "CSP header on /"
else fail "no Content-Security-Policy on /"; fi

# 5. Edit -> old title stays -> publish -> new title -> revert -> publish
OLD="$("$PY" - "$POST" <<'EOF'
import sys
from htb.pbclient import PB
pb = PB.from_env()
r = pb.list("posts", filter=f'url = "{sys.argv[1]}"')
print(r[0]["title"])
EOF
)"
NEW="$OLD (test)"
before="$(title_on_site)"
"$SITE_CLI" post edit "$POST" --set "title=$NEW" >/dev/null || fail "site post edit failed"
now="$(title_on_site)"
if [[ "$now" == "$before" && "$now" != *"(test)"* ]]; then pass "edited but unpublished: site still shows '$now'"
else fail "site changed before publish: '$now'"; fi

if "$SITE_CLI" publish >/tmp/htb-accept-publish1.log 2>&1; then pass "publish (edit)"; else fail "publish (edit): $(tail -5 /tmp/htb-accept-publish1.log)"; fi
wait_site
now="$(title_on_site)"
[[ "$now" == "$NEW"* ]] && pass "after publish: '$now'" || fail "after publish: '$now' (want '$NEW')"

"$SITE_CLI" post edit "$POST" --set "title=$OLD" >/dev/null || fail "site post edit (revert) failed"
if "$SITE_CLI" publish >/tmp/htb-accept-publish2.log 2>&1; then pass "publish (revert)"; else fail "publish (revert): $(tail -5 /tmp/htb-accept-publish2.log)"; fi
wait_site
now="$(title_on_site)"
[[ "$now" == "$OLD"* && "$now" != *"(test)"* ]] && pass "after revert: '$now'" || fail "after revert: '$now' (want '$OLD')"

# 6. Publish page: 0 pending
n="$(pending_count)"
[ "$n" = 0 ] && pass "Publish page: 0 pending" || fail "Publish page: $n pending"
code="$(curl -s -o /dev/null -w '%{http_code}' "$PBURL/publish")"
[ "$code" = 200 ] && pass "Publish page answers 200" || fail "Publish page $code"
code="$(curl -s -o /dev/null -w '%{http_code}' "$PBURL/_/")"
[ "$code" = 200 ] && pass "admin answers 200" || fail "admin $code"

echo "== $FAILS failure(s)"
[ "$FAILS" -eq 0 ]
