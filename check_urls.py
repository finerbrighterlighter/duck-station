#!/usr/bin/env python3
"""Check that a built site keeps every public URL of htunteza.com.

Usage: python3 check_urls.py <build-dir> [inventory] [redirects]

The script reads url-inventory.txt (one path per line) and the _redirects
file. A path passes when the build has the file, or <path>/index.html, or a
_redirects rule (exact or splat) matches it. The script exits 1 if a path
fails.

A language switched off: when _redirects has the line "# lang off: <id>", a path under that language's prefix (/<id>/; the
prefix equals the id) passes only when its first matching rule is a 302 to a page
outside the prefix (the language comes back, so never 301). Other paths are checked
as always. Rules match as on the Cloudflare Worker: exact rules before splats.
"""
import re
import os
import sys

here = os.path.dirname(os.path.abspath(__file__))
build = sys.argv[1]
inventory = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "url-inventory.txt")
redirects = sys.argv[3] if len(sys.argv) > 3 else os.path.join(build, "_redirects")

LANG_OFF = re.compile(r"^# lang off: ([a-z][a-z0-9-]*)$")

rules = []
off = set()  # ids (= prefixes) of the languages that are off
if os.path.exists(redirects):
    for line in open(redirects, encoding="utf-8"):
        mark = line.strip()
        m = LANG_OFF.match(mark)
        if m:
            off.add(m.group(1))
        parts = line.split()
        if len(parts) >= 2 and not parts[0].startswith("#"):
            rules.append(parts)


def _pattern(src):
    """A dynamic source as a regex (ops/serve_static.js parseRedirects): a splat (`*`, greedy)
    or a `:placeholder` segment (anything but "/"); None for a static source."""
    if "*" not in src and not re.search(r"(^|/):[A-Za-z]", src):
        return None
    segs = []
    for seg in src.split("/"):
        if seg.endswith("*"):
            segs.append(re.escape(seg[:-1]) + "(.*)")
        elif seg.startswith(":"):
            segs.append("([^/]+)")
        else:
            segs.append(re.escape(seg))
    return re.compile("^" + "/".join(segs) + "$")


def first_rule(path):
    """The rule Cloudflare applies (docs: workers/static-assets/redirects): static sources
    before dynamic ones, each in file order, first match wins; a static source matches the
    exact path only (the trailing slash counts: "/trailing /trailing/ 301" is a valid rule).
    ops/serve_static.js matchRedirect follows the same rule."""
    for parts in rules:
        if _pattern(parts[0]) is None and parts[0] == path:
            return parts
    for parts in rules:
        pat = _pattern(parts[0])
        if pat is not None and pat.match(path):
            return parts
    return None


def redirected(path):
    return first_rule(path) is not None


def off_prefix(path):
    """The prefix ("/mm") of the off language this path belongs to, or None."""
    for lang in off:
        if path == f"/{lang}" or path.startswith(f"/{lang}/"):
            return f"/{lang}"
    return None


def off_302(path, prefix):
    """Language off: the first rule for the path is a 302 to a page outside its prefix."""
    r = first_rule(path)
    return bool(r) and len(r) >= 3 and r[2] == "302" and not (r[1] == prefix or r[1].startswith(prefix + "/"))


def built(path):
    p = os.path.join(build, path.lstrip("/"))
    return os.path.isfile(p) or os.path.isfile(os.path.join(p, "index.html"))


missing = []
for line in open(inventory, encoding="utf-8"):
    path = line.strip()
    if not path or path.startswith("#"):
        continue
    prefix = off_prefix(path)
    if prefix:
        ok = off_302(path, prefix)
    else:
        ok = built(path) or redirected(path)
    if not ok:
        missing.append(path)

for path in missing:
    print("MISSING", path)
print(f"{len(missing)} missing")
sys.exit(1 if missing else 0)
