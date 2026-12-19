#!/usr/bin/env python3
"""Download weight of pages in a built release (owner rule 2026-12-04: every byte the visitor
downloads counts).

    python3 ops/page_weight.py <release> [/ /posts/x/ ...]   (default: / and the newest post)

Per page: gzip -9 size of the HTML, of each stylesheet (<link rel=stylesheet>) and each
same-origin script (<script src>, also `import` of /js/ modules one level deep), summed as
"HTML+CSS+JS"; fonts (preloads and the @font-face files the CSS names) and images
(<img src>) are listed separately with their raw size (they are compressed formats).
"""

from __future__ import annotations

import gzip
import re
import sys
from pathlib import Path

LINK_CSS = re.compile(r'<link[^>]+rel="?stylesheet"?[^>]*href="([^"]+)"|<link[^>]+href="([^"]+)"[^>]*rel="?stylesheet"?')
SCRIPT = re.compile(r'<script[^>]+src="([^"]+)"')
IMPORT = re.compile(r'(?:import|from)\s*\(?\s*["\']((?:/|\./|\.\./)[^"\']+\.m?js)["\']')
PRELOAD = re.compile(r'<link[^>]+rel="preload"[^>]+href="([^"]+)"')
FONT_URL = re.compile(r'url\(["\']?(/[^"\')]+\.woff2?)["\']?\)')
IMG = re.compile(r'<img[^>]+src="(/[^"]+)"')


def _join(base: str, rel: str) -> str:
    """'/js/' + './x.js' -> '/js/x.js'; '../a/b.js' climbs one folder."""
    parts = [p for p in base.split("/") if p]
    for seg in rel.split("/"):
        if seg in ("", "."):
            continue
        if seg == "..":
            parts = parts[:-1]
        else:
            parts.append(seg)
    return "/" + "/".join(parts)


def gz(b: bytes) -> int:
    return len(gzip.compress(b, 9))


def local(root: Path, href: str) -> Path | None:
    if not href.startswith("/") or href.startswith("//"):
        return None
    p = root / href.split("?")[0].split("#")[0].lstrip("/")
    return p if p.is_file() else None


def page(root: Path, url: str) -> dict:
    f = root / url.lstrip("/") / "index.html" if url.endswith("/") else root / url.lstrip("/")
    html = f.read_bytes()
    text = html.decode("utf-8", "replace")
    # a relative href (animation/assets.js) resolves against the page's folder
    folder = url if url.endswith("/") else url.rsplit("/", 1)[0] + "/"
    rel = lambda h: h if h.startswith("/") or "://" in h or h.startswith("data:") else _join(folder, h)  # noqa: E731
    css = [rel(m.group(1) or m.group(2)) for m in LINK_CSS.finditer(text)]
    js = [rel(h) for h in SCRIPT.findall(text)]
    for s in list(js):
        p = local(root, s)
        if p:
            # relative imports (./x.js) resolve against the importing script's folder
            base = s.rsplit("/", 1)[0] + "/"
            for i in IMPORT.findall(p.read_text(errors="replace")):
                u = i if i.startswith("/") else _join(base, i)
                if u not in js:
                    js.append(u)
    fonts = set(PRELOAD.findall(text))
    for c in css:
        p = local(root, c)
        if p:
            fonts |= set(FONT_URL.findall(p.read_text(errors="replace")))
    out = {"url": url, "html": gz(html), "css": 0, "js": 0, "fonts": {}, "images": {}}
    for kind, hrefs in (("css", css), ("js", js)):
        for h in hrefs:
            p = local(root, h)
            if p:
                out[kind] += gz(p.read_bytes())
    for h in sorted(fonts):
        p = local(root, h)
        if p:
            out["fonts"][h] = p.stat().st_size
    for h in sorted(set(IMG.findall(text))):
        p = local(root, h)
        if p:
            out["images"][h] = p.stat().st_size
    out["total"] = out["html"] + out["css"] + out["js"]
    return out


def newest_post(root: Path) -> str:
    posts = sorted((p for p in (root / "posts").iterdir() if (p / "index.html").is_file()), key=lambda p: p.name)
    return f"/posts/{posts[0].name}/" if posts else "/"


def main(argv: list[str]) -> int:
    root = Path(argv[0])
    urls = argv[1:] or ["/", newest_post(root)]
    for u in urls:
        try:
            r = page(root, u)
        except FileNotFoundError:
            print(f"{u}: not built")
            continue
        print(f"{u}: HTML+CSS+JS {r['total'] / 1024:.1f} KB gz (html {r['html']}, css {r['css']}, js {r['js']} B)")
        print("  fonts (declared by its CSS or preloaded; a browser loads only those it uses): "
              + (", ".join(f"{k} {v / 1024:.0f} KB" for k, v in r["fonts"].items()) or "none"))
        print(f"  images: {len(r['images'])}, {sum(r['images'].values()) / 1024:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
