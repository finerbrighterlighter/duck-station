#!/usr/bin/env bash
# Mirror the public files of now.htunteza.com (oslo) into fib var/, every 5 minutes (htb-now-mirror.timer):
#   now.json       live tile data (py/htb/now.py on oslo)
#   openalex.json  citation counts (feeds collector openalex_cache.py, every 6 h; 2026-12-05)
#   github.json    public GitHub repos and pushes (feeds collector github_cache.py, every 6 h; 2026-12-05)
# Readers on fib: the admin hooks (pb/pb_hooks/now.pb.js, unsplash.pb.js), the build (HTB_NOW_FILE,
# HTB_OPENALEX_FILE, HTB_GITHUB_FILE) and the beta's /now.json fallback symlink. No API key is used here.
# A file counts as valid with a whole version of 1 or more (now.json is version 2 since 2026-12-06) and updated_at.
# Each write is atomic (tmp + rename); a failed or invalid download keeps the old copy of that file and
# does not stop the others. The exit code is that of now.json (the 5-minute data).
set -uo pipefail
BASE="${HTB_NOW_URL:-https://now.htunteza.com/now.json}"
BASE="${BASE%/now.json}"
VAR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)/var"
mirror() {  # name, destination
  local url="$BASE/$1" dest="$2" tmp
  tmp="$(mktemp "$(dirname "$dest")/.mirror.XXXXXX")" || return 1
  if curl -fsS --max-time 20 -o "$tmp" "$url" \
    && python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); v=d.get("version"); assert type(v) is int and v>=1 and d.get("updated_at")' "$tmp"; then
    chmod 644 "$tmp"; mv -f "$tmp" "$dest"
    echo "mirrored $url -> $dest ($(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["updated_at"])' "$dest"))"
  else
    rm -f "$tmp"; echo "kept the old $dest ($url failed)" >&2; return 1
  fi
}
rc=0
mirror now.json "${HTB_NOW_FILE:-$VAR/now.json}" || rc=1
mirror openalex.json "${HTB_OPENALEX_FILE:-$VAR/openalex.json}" || rc=1
mirror github.json "${HTB_GITHUB_FILE:-$VAR/github.json}" || rc=1
exit $rc
