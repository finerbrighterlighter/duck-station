#!/usr/bin/env bash
# Nightly resync (owner, 2026-12-08). Brings the synced copies of the duck kit (~/Sandbox/duck_mascot),
# the saver (~/Sandbox/duck_screens), the house style (~/Sandbox/house_style) and the exhibition
# (~/Sandbox/duck_exhibition dist/, from 2026-12-09; built and checked in duck_exhibition) into duck_station,
# tests them and commits on main. It only reads house_style and its stamp (owner, 2026-12-08): it never
# rebuilds, commits or pushes there. It never publishes and never pushes: the next publish takes the commit.
# Ducks that must go live at once: run this script by hand, then publish.
#
# Run by htb-resync.timer at 00:53 Bangkok time, before the nightly tests (htb-tests.timer, 01:23).
#   1. tools/stamp.py check stamps/: no lock "behind" -> nothing to do. A "stale" source (built from an
#      older input, for example house_style from an older kit) must rebuild in its own repo first: the
#      journal shows it, the history log does not.
#   2. In a worktree on a new branch from main: the three syncs (sync_screens --build rebuilds the saver
#      when it is stale; its output is gitignored), the stamp check, then ops/test.sh fast.
#   3. Tests pass: commit and fast-forward main. Tests fail: the branch is deleted. main not checked out
#      or it refuses the fast-forward: the branch stays for the owner.
# Each run that does something appends one line to ~/Sandbox/logs/duck-resync-history.log (lines older
# than 183 days are pruned; the Drive backup copies *-history.log).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG="${HTB_RESYNC_LOG:-$HOME/Sandbox/logs/duck-resync-history.log}"
BR="resync-$(date +%Y%m%d-%H%M)"
WT="$(dirname "$ROOT")/duck_station-$BR"
KEEP_BR=0
WT_MADE=0
SYNC_OUT=""
TEST_OUT=""
mkdir -p "$(dirname "$LOG")" "$ROOT/var"
exec 9>"$ROOT/var/resync.lock"
flock -n 9 || { echo "resync already running"; exit 0; }

log() { printf '%s\t%s\n' "$(date -Is)" "$*" >>"$LOG"; echo "$*"; }
prune() {
  local cut; cut="$(date -d '183 days ago' +%F)"
  awk -F'\t' -v c="$cut" 'substr($1, 1, 10) >= c' "$LOG" >"$LOG.tmp" && mv "$LOG.tmp" "$LOG"
}
cleanup() {
  rm -f "$SYNC_OUT" "$TEST_OUT"
  if [ "$WT_MADE" = 1 ]; then
    git -C "$ROOT" worktree remove --force "$WT" 2>/dev/null || rm -rf "$WT"
    [ "$KEEP_BR" = 1 ] || git -C "$ROOT" branch -q -D "$BR" 2>/dev/null || true
    WT_MADE=0
  fi
  [ -f "$LOG" ] && prune
}
trap cleanup EXIT
stamps() { python3 "$ROOT/tools/stamp.py" check "$1"; }
hash_of() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["hash"])' "$1"; }

# 1. anything to do?
if out="$(stamps "$ROOT/stamps" 2>&1)"; then echo "in sync"; exit 0; fi
echo "$out"
grep -q ": behind" <<<"$out" || { echo "nothing to sync: only stale sources (they rebuild in their own repos)"; exit 0; }

# 2. sync in a worktree from main
git -C "$ROOT" worktree add -q "$WT" -b "$BR" main || { log "worktree $WT: could not be made"; exit 1; }
WT_MADE=1
for l in web/node_modules admin/node_modules var py/.venv pb/pocketbase; do ln -s "$ROOT/$l" "$WT/$l"; done

SYNC_OUT="$(mktemp)"
if ! (cd "$WT" && python3 ops/sync_ducks.py && python3 ops/sync_screens.py --build && python3 ops/sync_house_style.py && python3 ops/sync_exhibition.py) >"$SYNC_OUT" 2>&1; then
  log "sync failed: $(tail -1 "$SYNC_OUT")"; exit 1
fi
stamps "$WT/stamps" >/dev/null 2>&1 || echo "after the sync: $(stamps "$WT/stamps" 2>&1 | grep -v ': in sync')"
if [ -z "$(git -C "$WT" status --porcelain)" ]; then log "nothing changed after the sync"; exit 0; fi

TEST_OUT="$(mktemp)"
if ! (cd "$WT" && ops/test.sh fast) >"$TEST_OUT" 2>&1; then
  log "fast tests failed after the sync: $(tail -n 3 "$TEST_OUT" | tr '\n' ' ')"; exit 1
fi

# 3. commit and fast-forward main
n="$(git -C "$WT" status --porcelain | wc -l)"
msg="Resync (nightly): duck-mascot $(hash_of "$WT/stamps/duck-mascot.json"), saver $(hash_of "$WT/stamps/duck-screens-saver.json"), house-style $(hash_of "$WT/stamps/house-style.json"), exhibition $(hash_of "$WT/stamps/duck-exhibition.json")"
git -C "$WT" add -A && git -C "$WT" commit -q -m "$msg"
sha="$(git -C "$WT" rev-parse --short HEAD)"
if [ "$(git -C "$ROOT" symbolic-ref --short HEAD 2>/dev/null)" = main ] && git -C "$ROOT" merge -q --ff-only "$BR" 2>/dev/null; then
  log "committed $sha on main ($n files): $msg"
else
  KEEP_BR=1
  log "committed $sha on branch $BR ($n files), main refused the fast-forward: merge by hand"
fi
