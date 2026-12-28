#!/usr/bin/env bash
# Nightly backup of the htunteza.com beta PocketBase (database + uploaded files).
#
# 1. Ask PocketBase for a backup zip (POST /api/backups, superuser).
# 2. Download it, copy it with rclone to $HTB_BACKUP_REMOTE, delete the server copy.
# 3. Retention on the remote: keep the 30 newest zips, plus the oldest zip of
#    each of the 12 newest months. Other files on the remote are not touched.
# 4. Append one line to the history log (timestamp, name, bytes, result);
#    drop log lines older than 6 months; copy the log to the remote.
#
# Settings (environment):
#   HTB_BACKUP_REMOTE  rclone target (a local path also works); not in git: from the environment or
#                      ~/.config/duck_station/infra.env
#   HTB_SU_ENV         superuser env file, default ~/.config/duck_station/superuser.env
#   PB_URL, PB_SUPERUSER_EMAIL, PB_SUPERUSER_PASSWORD   override the env file
#   HTB_BACKUP_LOG     default <repo>/ops/backup-history.log
#   HTB_BACKUP_WORK    scratch dir, default a new temp dir
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
INFRA="$HOME/.config/duck_station/infra.env"
[ -z "${HTB_BACKUP_REMOTE:-}" ] && [ -r "$INFRA" ] && HTB_BACKUP_REMOTE="$(sed -n 's/^HTB_BACKUP_REMOTE=//p' "$INFRA" | tail -1)"
REMOTE="${HTB_BACKUP_REMOTE:?set HTB_BACKUP_REMOTE in ~/.config/duck_station/infra.env}"
SU_ENV="${HTB_SU_ENV:-$HOME/.config/duck_station/superuser.env}"
LOG="${HTB_BACKUP_LOG:-$ROOT/ops/backup-history.log}"
KEEP_DAILY=30
KEEP_MONTHLY=12
export TZ=Asia/Bangkok

# env file first, explicit environment wins
_url="${PB_URL:-}"; _email="${PB_SUPERUSER_EMAIL:-}"; _pass="${PB_SUPERUSER_PASSWORD:-}"
if [ -r "$SU_ENV" ]; then
  # shellcheck disable=SC1090
  set -a; . "$SU_ENV"; set +a
fi
PB_URL="${_url:-${PB_URL:-http://127.0.0.1:8090}}"
PB_SUPERUSER_EMAIL="${_email:-${PB_SUPERUSER_EMAIL:-}}"
PB_SUPERUSER_PASSWORD="${_pass:-${PB_SUPERUSER_PASSWORD:-}}"

NAME="htb-$(date +%F-%H%M%S).zip"
WORK="${HTB_BACKUP_WORK:-}"
if [ -z "$WORK" ]; then WORK="$(mktemp -d)"; CLEAN_WORK=1; else mkdir -p "$WORK"; CLEAN_WORK=0; fi
SIZE=0
STEP="start"

log_line() { # result
  mkdir -p "$(dirname "$LOG")"
  (
    flock -x 9
    printf '%s\t%s\t%s\t%s\n' "$(date --iso-8601=seconds)" "$NAME" "$SIZE" "$1" >> "$LOG"
    local cutoff
    cutoff="$(date -d '6 months ago' +%F)"
    awk -v c="$cutoff" 'substr($0,1,10) >= c' "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
  ) 9>"$LOG.lock"
}

on_exit() {
  local rc=$?
  if [ "$rc" -ne 0 ]; then
    log_line "fail:$STEP"
    echo "backup failed at step: $STEP" >&2
  fi
  [ "$CLEAN_WORK" = 1 ] && rm -rf "$WORK"
  exit "$rc"
}
trap on_exit EXIT

api() { # method path [curl args...]
  local m="$1" p="$2"; shift 2
  curl -fsS -X "$m" -H "Authorization: $TOKEN" "$PB_URL$p" "$@"
}

STEP="auth"
[ -n "$PB_SUPERUSER_EMAIL" ] && [ -n "$PB_SUPERUSER_PASSWORD" ] || { echo "no superuser credentials" >&2; exit 1; }
TOKEN="$(jq -n --arg i "$PB_SUPERUSER_EMAIL" --arg p "$PB_SUPERUSER_PASSWORD" '{identity:$i,password:$p}' \
  | curl -fsS -X POST -H 'Content-Type: application/json' --data-binary @- \
      "$PB_URL/api/collections/_superusers/auth-with-password" | jq -r .token)"
[ -n "$TOKEN" ] && [ "$TOKEN" != null ]

STEP="create"
api POST /api/backups -H 'Content-Type: application/json' --data "{\"name\":\"$NAME\"}" >/dev/null

STEP="download"
FILE_TOKEN="$(api POST /api/files/token | jq -r .token)"
curl -fsS -o "$WORK/$NAME" "$PB_URL/api/backups/$NAME?token=$FILE_TOKEN"
SIZE="$(stat -c %s "$WORK/$NAME")"
[ "$SIZE" -gt 0 ]
python3 -c 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None' "$WORK/$NAME"

STEP="upload"
rclone copy "$WORK/$NAME" "$REMOTE/"
api DELETE "/api/backups/$NAME" >/dev/null || echo "warning: could not delete server copy $NAME" >&2

STEP="retention"
mapfile -t ZIPS < <(rclone lsf --files-only "$REMOTE/" | grep -E '^htb-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}\.zip$' | sort)
declare -A KEEP=()
n=${#ZIPS[@]}
for ((i = n - 1; i >= 0 && i >= n - KEEP_DAILY; i--)); do KEEP["${ZIPS[$i]}"]=1; done
# oldest zip per month, for the newest KEEP_MONTHLY months
declare -A FIRST=()
for z in "${ZIPS[@]}"; do m="${z:4:7}"; [ -n "${FIRST[$m]:-}" ] || FIRST[$m]="$z"; done
mapfile -t MONTHS < <(printf '%s\n' "${!FIRST[@]}" | sort -r | head -n "$KEEP_MONTHLY")
for m in "${MONTHS[@]}"; do [ -n "$m" ] && KEEP["${FIRST[$m]}"]=1; done
# one rclone call for all old zips (one call per zip was slow on Drive, and in the tests).
# Accepted change: `rclone delete --files-from-raw` exits 0 when a listed zip is already gone
# (for example, a second run deleted it first). The old per-file `rclone deletefile` failed
# there and stopped the backup. A missing old zip is the wanted end state, so this is fine.
: > "$WORK/delete.txt"
for z in "${ZIPS[@]}"; do
  [ -n "${KEEP[$z]:-}" ] || printf '%s\n' "$z" >> "$WORK/delete.txt"
done
if [ -s "$WORK/delete.txt" ]; then rclone delete "$REMOTE/" --files-from-raw "$WORK/delete.txt"; fi

STEP="log"
log_line ok
rclone copy "$LOG" "$REMOTE/" || echo "warning: could not copy the log to $REMOTE" >&2
echo "backup ok: $NAME ($SIZE bytes) -> $REMOTE"
