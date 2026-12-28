#!/usr/bin/env python3
"""Export the public copy of this repo: one clean tree, one commit, no history.

    python3 ops/export_public.py [--out DIR] [--ref REF] [--force] [--max-mb N]

Steps:
1. Export the commit REF (default HEAD) with `git archive`. Only committed files go out.
2. Delete every path that matches EXCLUDE (private docs and assets without a public licence).
3. Scan every file. The export stops (exit 1, the folder is deleted) when a file:
   - holds a string from the deny list (case-insensitive, also in binary files),
   - matches a PATTERNS rule (phone numbers, home paths, tailnet names, account ids),
   - is larger than --max-mb (default 2 MB),
   - matches EXCLUDE after step 2 (a self-check).
4. Run `git init` in the folder and make ONE commit, "Initial public release", with the
   author from HTB_PUBLIC_AUTHOR ("Name <noreply address>"). Nothing is pushed.

The deny list holds the private values themselves (an email, a tailnet name, an account id,
private phone numbers, private paths), so it is not in git: one string per line in
$HTB_EXPORT_DENY, default ~/.config/duck_station/export-deny.txt (# comments). The export
refuses to run without it. HTB_PUBLIC_AUTHOR comes from the environment or
~/.config/duck_station/infra.env (ops/infra.py).

Default output: ~/Sandbox/duck-station-public-export. --force replaces an existing folder.
"""
from __future__ import annotations

import argparse
import fnmatch
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ops"))
import infra  # noqa: E402

DEFAULT_OUT = Path.home() / "Sandbox" / "duck-station-public-export"
DENY_FILE = Path(os.environ.get("HTB_EXPORT_DENY") or Path.home() / ".config" / "duck_station" / "export-deny.txt")
MESSAGE = "Initial public release"

# Paths that stay private (fnmatch patterns on the repo-relative path; "dir/" = the whole folder;
# a pattern that starts with "*" also matches a file name in any folder).
EXCLUDE = [
    # private notes: plans, decision log, restore runbook, drafts (owner decision D8)
    "docs/plans/", "decisions.md", "docs/decisions-archive.md", "docs/admin-glossary.md",
    "docs/restore.md", "facts-draft.md",
    "CLAUDE.md", "AGENTS.md", "*/CLAUDE.md", "*/AGENTS.md",
    # own mockups (size; two of their fonts have no redistribution licence) and the finished spike
    "mockups/", "admin/spike/",
    # third-party site screenshots (D3): only inspiration/README.md goes out
    "inspiration/*.png", "inspiration/*.jpg", "inspiration/*.webp", "inspiration/burmese-fonts/",
    # copied in at build time (D2, D4, D5): portraits, a font and a sound without a public licence
    "web/public/portraits/", "admin/public/portraits/", "web/src/lib/portraits.json",
    "*ThitSarShweSi*", "*Thit_Sar_Shwe_Si*", "*Umoe*", "*/duck_quack.mp3",
    "private-assets/",
    # local state that git should not carry anyway
    "ops/backup-history.log", "*.env", ".cloudflare/", "*/.cloudflare/", ".wrangler/", "*/.wrangler/",
]

# Generic rules (no private value in them, so they can live in git).
PATTERNS = {
    "Thai mobile number": re.compile(rb"(?<![\w.])(?:\+66[ -]?|0)[689]\d[ -]?\d{3}[ -]?\d{4}(?![\w.])"),
    # text rule (str): Myanmar digits ၀-၉, a mobile is 0 + 9 digits such as "၀၉၁ ၂၃၄ ၅၆၇၈"
    "Myanmar-digit phone number": re.compile("(?<![\u1040-\u1049])\u1040\u1049[\u1040-\u1049]\\s?[\u1040-\u1049]{3}\\s?[\u1040-\u1049]{4}(?![\u1040-\u1049])"),
    "home path": re.compile(rb"(?<![#\w])/home/[a-z_][a-z0-9_-]{1,31}/"),
    "tailnet host name": re.compile(rb"\b[a-z0-9-]+\.[a-z]+-[a-z]+\.ts\.net\b"),
    "Cloudflare account id": re.compile(rb"(?i)account[_ -]?id[\"']?\s*[:=]\s*[\"']?[0-9a-f]{32}\b"),
    "private key": re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
}
# Files where a PATTERNS rule fires on data that is not personal (path -> rule names).
ALLOW = {
    "ops/export_public.py": set(PATTERNS),  # this file names the rules
    "web/test/fixtures/posts.json": {"tailnet host name"},  # a published post names an example host
}


def excluded(rel: str) -> bool:
    for pat in EXCLUDE:
        if pat.endswith("/"):
            if rel.startswith(pat) or fnmatch.fnmatch(rel, pat + "*"):
                return True
        # "name.md": that path only; "*part*": also the file name anywhere in the tree
        elif fnmatch.fnmatch(rel, pat) or (pat.startswith("*") and fnmatch.fnmatch(Path(rel).name, pat)):
            return True
    return False


def deny_list() -> list[bytes]:
    if not DENY_FILE.is_file():
        sys.exit(f"no deny list at {DENY_FILE}: the scan needs it (one private string per line)")
    words = [ln.strip() for ln in DENY_FILE.read_text().splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    if not words:
        sys.exit(f"the deny list {DENY_FILE} is empty")
    return [w.lower().encode() for w in words]


def files(tree: Path) -> list[Path]:
    return sorted(p for p in tree.rglob("*") if p.is_file() and ".git" not in p.relative_to(tree).parts)


def scan(tree: Path, deny: list[bytes], max_bytes: int) -> list[str]:
    """Every problem in the tree, one line each (the line never prints a denied string)."""
    problems = []
    for p in files(tree):
        rel = p.relative_to(tree).as_posix()
        if excluded(rel):
            problems.append(f"{rel}: excluded path is still there")
        # owner 2026-12-06: the private agent rules file stays out, and no ignore file may name it
        if rel.split("/")[-1] == "CLAUDE.md":
            problems.append(f"{rel}: private agent rules file")
        if rel.split("/")[-1] == ".gitignore" and b"claude.md" in p.read_bytes().lower():
            problems.append(f"{rel}: names the private agent rules file (ignore it in .git/info/exclude)")
        size = p.stat().st_size
        if size > max_bytes:
            problems.append(f"{rel}: {size / 1e6:.1f} MB is over the size limit")
        data = p.read_bytes()
        low = data.lower()
        for i, word in enumerate(deny):
            if word in low:
                line = low[: low.index(word)].count(b"\n") + 1
                problems.append(f"{rel}:{line}: deny-list entry #{i + 1}")
        for name, rx in PATTERNS.items():
            if name in ALLOW.get(rel, ()):
                continue
            hay = data if isinstance(rx.pattern, bytes) else data.decode("utf-8", "ignore")
            m = rx.search(hay)
            if m:
                line = hay[: m.start()].count(b"\n" if isinstance(hay, bytes) else "\n") + 1
                problems.append(f"{rel}:{line}: {name}")
    return problems


def git(cwd: Path, *args: str, env: dict | None = None) -> str:
    p = subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True, env=env)
    if p.returncode != 0:
        sys.exit(f"git {' '.join(args)}: {p.stderr.strip()}")
    return p.stdout


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--ref", default="HEAD")
    ap.add_argument("--force", action="store_true", help="replace an existing output folder")
    ap.add_argument("--max-mb", type=float, default=2.0)
    a = ap.parse_args()

    deny = deny_list()
    author = infra.get("HTB_PUBLIC_AUTHOR")
    m = re.fullmatch(r"\s*(.+?)\s*<([^<>@\s]+@users\.noreply\.github\.com)>\s*", author)
    if not m:
        sys.exit("HTB_PUBLIC_AUTHOR must be 'Name <id+user@users.noreply.github.com>'")
    name, email = m[1], m[2]
    out = a.out.expanduser().resolve()
    if out.exists() and not a.force:
        sys.exit(f"{out} exists: use --force to replace it")
    sha = git(ROOT, "rev-parse", "--verify", a.ref + "^{commit}").strip()

    tmp = Path(tempfile.mkdtemp(prefix=".export-", dir=out.parent))
    try:
        arch = subprocess.run(["git", "-C", str(ROOT), "archive", "--format=tar", sha], capture_output=True, check=True)
        subprocess.run(["tar", "-x", "-C", str(tmp)], input=arch.stdout, check=True)
        dropped = 0
        for p in files(tmp):
            if excluded(p.relative_to(tmp).as_posix()):
                p.unlink()
                dropped += 1
        for d in sorted((d for d in tmp.rglob("*") if d.is_dir()), key=lambda d: len(d.parts), reverse=True):
            if not any(d.iterdir()):
                d.rmdir()
        problems = scan(tmp, deny, int(a.max_mb * 1e6))
        if problems:
            print(f"export refused: {len(problems)} problem(s)", file=sys.stderr)
            for line in problems:
                print("  " + line, file=sys.stderr)
            return 1
        if out.exists():  # --force: the old export goes only after the new one passed the scan
            shutil.rmtree(out)
        os.replace(tmp, out)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")} | {
        "GIT_AUTHOR_NAME": name, "GIT_AUTHOR_EMAIL": email,
        "GIT_COMMITTER_NAME": name, "GIT_COMMITTER_EMAIL": email,
        "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
    }
    git(out, "init", "-q", "-b", "main", env=env)
    git(out, "add", "-A", env=env)
    git(out, "commit", "-q", "--no-verify", "--no-gpg-sign", "-m", MESSAGE, env=env)
    n = len(files(out))
    size = sum(p.stat().st_size for p in files(out))
    print(f"exported {sha[:12]} -> {out}: {n} files, {size / 1e6:.1f} MB, {dropped} excluded; "
          f"one commit by {name} <{email}>")
    return 0


if __name__ == "__main__":
    sys.exit(main())
