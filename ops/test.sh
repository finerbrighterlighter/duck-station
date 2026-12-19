#!/usr/bin/env bash
# All the test suites of duck_station at the same time, with one summary (owner-efficiency plan B8).
#
#   ops/test.sh fast   py (not slow), admin vitest + tsc, web astro check + unit files   (the pre-push hook)
#   ops/test.sh full   every test of py, admin (vitest + tsc) and web (astro check + all) (the nightly timer)
#   ops/test.sh full --log var/tests-nightly.log    also append the summary to that log
#
# The suites run in parallel, each under `nice -n 19` and idle I/O. Each suite shares what it can
# inside itself: web one Chromium and one plain fixtures build (web/test/global-setup.ts), admin
# one throwaway PocketBase (admin/test/setup-pb.ts), py one throwaway PocketBase (py/tests/conftest.py).
# The full logs are in a temp folder; the summary names it. Exit 0 only when every suite passes.
# Peak memory (cgroup, 2026-12-05): `fast` 2.4 GB, `full` 5.3 GB (web Chromium pages and 4 Astro builds at once).
# Memory caps: `fast` under MemoryMax=6G, `full` under MemoryMax=8G (the same cap as ops/htb-tests.service).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# git exports GIT_DIR and friends to hooks (the pre-push hook runs this script); tests that run
# `git -C <tmp>` would then act on the real repository, so drop them before any suite starts
unset $(git rev-parse --local-env-vars 2>/dev/null) GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_OBJECT_DIRECTORY 2>/dev/null
TIER="${1:-}"
case "$TIER" in fast | full) ;; *) echo "usage: ops/test.sh fast|full [--log FILE]" >&2; exit 2 ;; esac
LOG=""
if [ "$#" -gt 1 ]; then
  [ "${2:-}" = "--log" ] && [ "$#" -eq 3 ] || { echo "usage: ops/test.sh fast|full [--log FILE]" >&2; exit 2; }
  LOG="$3"
  case "$LOG" in /*) ;; *) LOG="$ROOT/$LOG" ;; esac
fi

NODE_BIN="$(ls -d "$HOME"/.config/nvm/versions/node/*/bin 2>/dev/null | sort -V | tail -1)"
[ -n "$NODE_BIN" ] && export PATH="$NODE_BIN:$PATH"
PY="$ROOT/py/.venv/bin/python"
OUT="$(mktemp -d "${TMPDIR:-/tmp}/htb-tests-XXXXXX")"
# keep two weeks of log folders (the nightly timer makes one per night)
find "${TMPDIR:-/tmp}" -maxdepth 1 -name 'htb-tests-*' -type d -mtime +14 -exec rm -rf {} + 2>/dev/null
NICE=(nice -n 19 ionice -c3)

# name, folder, command (one suite each; a suite's own steps run one after the other)
declare -A DIR CMD
DIR[py]="$ROOT/py"
DIR[admin]="$ROOT/admin"
DIR[web]="$ROOT/web"
if [ "$TIER" = fast ]; then
  CMD[py]="HTB_TEST_TIER=fast PYTHONPATH=. '$PY' -m pytest -q -m 'not slow'"
  CMD[web]="HTB_TEST_TIER=fast node node_modules/vitest/vitest.mjs run"
else
  CMD[py]="PYTHONPATH=. '$PY' -m pytest -q"
  CMD[web]="node node_modules/vitest/vitest.mjs run"
fi
# the web type check (src, tests and the .astro components) runs before its tests
CMD[web]="node node_modules/astro/bin/astro.mjs check --minimumSeverity error && ${CMD[web]}"
CMD[admin]="node node_modules/vitest/vitest.mjs run && node node_modules/typescript/bin/tsc --noEmit"
SUITES=(py admin web)

# the assets git does not carry (portraits, a font, a sound): copy them in first, so the tests
# that need them run (they skip only in a tree without a source, such as a public clone)
python3 "$ROOT/ops/sync_private_assets.py" > "$OUT/assets.log" 2>&1

declare -A PID START
t0=$(date +%s)
for s in "${SUITES[@]}"; do
  START[$s]=$(date +%s)
  (cd "${DIR[$s]}" && "${NICE[@]}" bash -c "${CMD[$s]}" > "$OUT/$s.log" 2>&1; echo $? > "$OUT/$s.rc"; date +%s > "$OUT/$s.end") &
  PID[$s]=$!
done
for s in "${SUITES[@]}"; do wait "${PID[$s]}"; done
total=$(( $(date +%s) - t0 ))

# one line per suite: result, seconds, and the runner's own count line
counts() {
  local f="$OUT/$1.log"
  sed 's/\x1b\[[0-9;]*m//g' "$f" | grep -E '^[0-9]+ (passed|failed)|[0-9]+ (passed|failed).* in [0-9.]+s|^ +Tests +' | tail -1 | sed 's/^ *//; s/=//g'
}
FAILED=0
SUMMARY="$(date --iso-8601=seconds) ops/test.sh $TIER: "
printf '\n%-6s %-5s %6s  %s\n' suite result time tests
for s in "${SUITES[@]}"; do
  rc=$(cat "$OUT/$s.rc"); secs=$(( $(cat "$OUT/$s.end") - START[$s] ))
  res=ok; [ "$rc" = 0 ] || { res=FAIL; FAILED=1; }
  printf '%-6s %-5s %5ss  %s\n' "$s" "$res" "$secs" "$(counts "$s")"
  SUMMARY+="$s $res ${secs}s; "
done
printf '%-6s %-5s %5ss  logs: %s\n' all "$([ $FAILED = 0 ] && echo ok || echo FAIL)" "$total" "$OUT"
SUMMARY+="all $([ $FAILED = 0 ] && echo ok || echo FAIL) ${total}s; logs $OUT"

for s in "${SUITES[@]}"; do
  if [ "$(cat "$OUT/$s.rc")" != 0 ]; then
    echo; echo "---- $s (last 40 lines of $OUT/$s.log)"
    sed 's/\x1b\[[0-9;]*m//g' "$OUT/$s.log" | tail -40
  fi
done

if [ -n "$LOG" ]; then
  mkdir -p "$(dirname "$LOG")"
  echo "$SUMMARY" >> "$LOG"
  # keep 6 months of lines (each line starts with its ISO date)
  cutoff="$(date -d '6 months ago' +%F)"
  awk -v c="$cutoff" 'substr($0, 1, 10) >= c' "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
exit $FAILED
