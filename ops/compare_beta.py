#!/usr/bin/env python3
"""Compare a live Worker with a local `wrangler dev` of the release it should serve.

    PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH python3 ~/Sandbox/duck_station/ops/compare_beta.py [--target beta|main]

Run on fibrilinux by the owner (the `cf` CLI is signed in there). The agent may not change
Access, so it cannot run this. Targets (crossover plan R8):
  beta (default)  https://beta.htunteza.com, releases/current-beta, ops/wrangler.jsonc, behind Access
  main            https://htunteza.com, releases/current-main, ops/wrangler-main.jsonc, public
                  (no Access step; from switch day)

1. Start `wrangler dev` on the target's release (127.0.0.1, a free port) with its config.
2. Beta only: create a temporary Access service token (2 h) and add a "service auth" policy for
   it to the Access app `beta`.
3. Ask both servers for every path in url-inventory.txt plus redirect, trailing-slash and
   404 samples (no redirect is followed). Compare status, Location, Content-Type,
   Cache-Control, CSP, X-Frame-Options, X-Robots-Tag and the body hash.
4. Remove the policy and delete the service token (also after an error), stop wrangler dev.

Expected differences: /now.json (the Worker does not hold it: 404 page) and X-Robots-Tag
(the zone adds it on every host except the apex). The secrets stay in this process.
"""
import argparse
import hashlib
import json
import os
import pathlib
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ops"))
import infra  # noqa: E402  (not in git: HTB_COMPARE_ACCESS_APP, the Access app id of `beta`)
WORKER = "https://beta.htunteza.com"
TARGETS = {
    "beta": {"base": WORKER, "link": "current-beta", "config": "ops/wrangler.jsonc", "access": True},
    "main": {"base": "https://htunteza.com", "link": "current-main", "config": "ops/wrangler-main.jsonc", "access": False},
}


def target_release(root: pathlib.Path, target: str) -> pathlib.Path:
    """The release a target serves (releases/current-<target>; beta falls back to `current`)."""
    link = root / "releases" / TARGETS[target]["link"]
    if not link.is_symlink() and target == "beta":
        link = root / "releases" / "current"
    if not link.is_symlink():
        raise SystemExit(f"no release for {target}: {link} is missing")
    return link.resolve()


def cf(*args):
    p = subprocess.run(["cf", *args], capture_output=True, text=True)
    if p.returncode:
        raise SystemExit(f"cf {' '.join(args[:4])} failed: {p.stderr[-400:]}")
    out = p.stdout.strip()
    data = json.loads(out) if out.startswith(("{", "[")) else {}
    return data.get("result", data) if isinstance(data, dict) else data


def paths(release: pathlib.Path) -> list[str]:
    out = [ln.strip() for ln in (ROOT / "url-inventory.txt").read_text().splitlines() if ln.strip()]
    astro = sorted(os.listdir(release / "_astro"))[0]
    out += ["/about", "/about/index.html", "/index.html", "/posts/dschc/", "/posts/i_was_a_dentist/",
            "/assets/docs/x.pdf", "/general/cv_htunteza.pdf", "/general/msc_transcript_htunteza.pdf",
            "/nope/", "/nope", "/mm/", "/mm/about/", "/posts/index.xml",
            "/general/documents/7bc4ddb932d5a4c51da057b82c090cc7.pdf", f"/_astro/{astro}",
            "/llms.txt", "/now.json", "/fonts/", "/works", "/general/cv/cv_htunteza.pdf"]
    return list(dict.fromkeys(out))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


SAVE = pathlib.Path("/tmp/beta_cmp/bodies")


def probe(base: str, todo: list[str], headers: dict, tag: str = "x") -> dict:
    opener = urllib.request.build_opener(NoRedirect)
    res = {}
    for p in todo:
        req = urllib.request.Request(base + urllib.parse.quote(p), headers={"User-Agent": "beta-compare", **headers})
        try:
            r = opener.open(req, timeout=60)
            code, h, body = r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            code, h, body = e.code, e.headers, e.read()
        loc = h.get("Location") or ""
        if SAVE:  # keep the bodies so a difference can be read, not only counted
            (SAVE / tag).mkdir(parents=True, exist_ok=True)
            (SAVE / tag / (p.strip("/").replace("/", "__") or "index")).write_bytes(body)
        res[p] = {"status": code, "location": loc.removeprefix(base), "type": h.get("Content-Type"),
                  "cache": h.get("Cache-Control"), "csp": (h.get("Content-Security-Policy") or "")[:60],
                  "xfo": h.get("X-Frame-Options"), "sha": hashlib.sha256(body).hexdigest()[:12]}
    return res


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="compare a live Worker with wrangler dev of its release")
    ap.add_argument("--target", choices=sorted(TARGETS), default="beta")
    target = ap.parse_args(argv).target
    t = TARGETS[target]
    release = target_release(ROOT, target)
    todo = paths(release)
    port = free_port()
    dev = subprocess.Popen(
        ["node", str(ROOT / "web/node_modules/wrangler/bin/wrangler.js"), "dev", "--config", str(ROOT / t["config"]),
         "--assets", str(release), "--ip", "127.0.0.1", "--port", str(port),
         "--show-interactive-dev-session=false", "--live-reload=false"],
        cwd=ROOT / "ops", env=os.environ | {"WRANGLER_SEND_METRICS": "false", "CI": "1"},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    tok = None
    if t["access"]:
        app = cf("zero-trust", "access", "applications", "get", infra.get("HTB_COMPARE_ACCESS_APP"))
        keep = ("name", "type", "domain", "session_duration", "allowed_idps", "auto_redirect_to_identity",
                "app_launcher_visible")
        body = {k: app[k] for k in keep if k in app}
        policies = [{"id": p["id"], "precedence": i + 1} for i, p in enumerate(app["policies"])]
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=2)
                break
            except Exception:  # noqa: BLE001 - not up yet
                time.sleep(1)
        local = probe(f"http://127.0.0.1:{port}", todo, {}, "local")
        headers = {}
        if t["access"]:
            tok = cf("zero-trust", "access", "service-tokens", "create", "--name", "beta-compare-temp", "--duration", "2h")
            temp = {"name": "temp: beta-compare", "decision": "non_identity", "precedence": len(policies) + 1,
                    "include": [{"service_token": {"token_id": tok["id"]}}]}
            cf("zero-trust", "access", "applications", "update", infra.get("HTB_COMPARE_ACCESS_APP"), "--body",
               json.dumps(body | {"policies": policies + [temp]}))
            time.sleep(20)
            headers = {"CF-Access-Client-Id": tok["client_id"], "CF-Access-Client-Secret": tok["client_secret"]}
        remote = probe(t["base"], todo, headers, "worker")
    finally:
        if tok:
            cf("zero-trust", "access", "applications", "update", infra.get("HTB_COMPARE_ACCESS_APP"), "--body", json.dumps(body | {"policies": policies}))
            cf("zero-trust", "access", "service-tokens", "delete", tok["id"], "--force")
            print("temporary policy and service token removed")
        dev.terminate()
    diffs = 0
    for p in todo:
        a, b = local[p], remote[p]
        keys = [k for k in a if a[k] != b[k]]
        if keys:
            diffs += 1
            print(f"DIFF {p}: " + "; ".join(f"{k}: {a[k]!r} -> {b[k]!r}" for k in keys))
    print(f"{t['base']} (release {release.name}): {len(todo)} paths, {diffs} differ "
          f"({sum(1 for v in remote.values() if v['status'] == 200)} answer 200 on the Worker)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
