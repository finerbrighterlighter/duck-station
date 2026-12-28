#!/usr/bin/env python3
"""Move beta.htunteza.com from the oslo tunnel (fib wrangler dev) to the Worker `htunteza-beta`.

    PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH python3 ~/Sandbox/duck_station/ops/attach_beta_domain.py

Run on fibrilinux (the `cf` CLI is signed in there), once, after the first deploy
(the Worker must exist). Idempotent: a re-run skips the steps that are done.

1. Back up the tunnel ingress to
   ~/Sandbox/cloudflare/backup/manual/ingress-before-beta-worker-<date>.json (kept if it exists).
2. Delete the proxied CNAME beta -> <tunnel>.cfargotunnel.com.
3. Attach beta.htunteza.com to the Worker as a custom domain (PUT /accounts/<id>/workers/domains,
   with the deploy token from ~/.config/duck_station/cloudflare.env; Cloudflare makes the DNS
   record and the certificate).
4. Send the whole ingress back without the beta.htunteza.com rule (final 404 kept).

The Access app `beta` matches the hostname, so it keeps guarding the site on the Worker.
Steps 2 and 3 leave the host without an answer for a few seconds.
"""
import datetime
import json
import os
import pathlib
import sys
import urllib.request

CF_DIR = pathlib.Path.home() / "Sandbox/cloudflare"
sys.path.insert(0, str(CF_DIR))
import add_service as svc  # noqa: E402  (cf(), ZONE, ZONE_ID, TUNNELS)

HOST = "beta.htunteza.com"
WORKER = "htunteza-beta"
CF_ENV = pathlib.Path.home() / ".config/duck_station/cloudflare.env"


def deploy_env() -> dict:
    out = {}
    for line in CF_ENV.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, _, v = line.partition("=")
            out[k.strip()] = v.strip()
    return out


def api(method: str, path: str, body=None) -> dict:
    env = deploy_env()
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{env['CLOUDFLARE_ACCOUNT_ID']}{path}",
        method=method, data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {env['CLOUDFLARE_API_TOKEN']}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def main() -> int:
    tunnel = svc.TUNNELS["oslo-vps"]
    cfg = svc.cf("tunnels", "config", "get", tunnel)["config"]
    backup = CF_DIR / f"backup/manual/ingress-before-beta-worker-{datetime.date.today()}.json"
    if not backup.exists():
        backup.write_text(json.dumps({"config": cfg}, indent=2) + "\n")
        print(f"backup: {backup}")

    domains = api("GET", f"/workers/domains?hostname={HOST}")["result"]
    attached = any(d["hostname"] == HOST and d["service"] == WORKER for d in domains)
    if not attached:
        for r in svc.cf("dns", "records", "list", "-z", svc.ZONE_ID):
            if r["name"] == HOST and r["type"] == "CNAME" and r["content"].endswith(".cfargotunnel.com"):
                svc.cf("dns", "records", "delete", r["id"], "-z", svc.ZONE_ID, "--force")
                print(f"dns: deleted CNAME {HOST} -> {r['content']}")
        res = api("PUT", "/workers/domains", {"hostname": HOST, "service": WORKER, "zone_id": svc.ZONE_ID})
        print(f"worker domain: {HOST} -> {WORKER} (id {res['result']['id']})")
    else:
        print(f"worker domain: {HOST} already on {WORKER}")

    rules = [r for r in cfg["ingress"] if r.get("hostname") and r["hostname"] != HOST]
    if len(rules) + 1 != len(cfg["ingress"]):
        rules.append({"service": "http_status:404"})
        svc.cf("tunnels", "config", "update", tunnel, "--body", json.dumps({"config": {"ingress": rules}}))
        print(f"tunnel: {HOST} rule removed ({len(rules)} rules, 404 last)")
    else:
        print("tunnel: no beta rule left")
    return 0


if __name__ == "__main__":
    sys.exit(main())
