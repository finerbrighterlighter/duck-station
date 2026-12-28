#!/usr/bin/env bash
# Install the git pre-push hook of duck_station: every `git push` runs `ops/test.sh fast` first
# (owner-efficiency plan B8) and stops the push when a suite fails. `git push --no-verify` skips it.
#   ops/install-hooks.sh           install (again) into this repository's hooks folder
#   ops/install-hooks.sh --remove  remove it
# One hooks folder serves the repository and all its worktrees; the hook runs the ops/test.sh of
# the worktree that pushes. A pre-push hook that this script did not write is never replaced.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOOKS="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir)/hooks"
HOOK="$HOOKS/pre-push"
MARK="# duck_station pre-push (ops/install-hooks.sh)"

if [ -e "$HOOK" ] && ! grep -qF "$MARK" "$HOOK"; then
  echo "refused: $HOOK exists and is not ours; merge it by hand" >&2
  exit 1
fi
if [ "${1:-}" = "--remove" ]; then
  rm -f "$HOOK"
  echo "removed $HOOK"
  exit 0
fi
mkdir -p "$HOOKS"
cat > "$HOOK" <<HOOK
#!/usr/bin/env bash
$MARK
# The fast test tier before each push; \`git push --no-verify\` skips it.
top="\$(git rev-parse --show-toplevel)"
[ -x "\$top/ops/test.sh" ] || { echo "pre-push: no ops/test.sh in this checkout, tests skipped" >&2; exit 0; }
exec "\$top/ops/test.sh" fast
HOOK
chmod +x "$HOOK"
echo "installed $HOOK (runs ops/test.sh fast before each push)"
