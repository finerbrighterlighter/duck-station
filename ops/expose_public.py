#!/usr/bin/env python3
"""Expose the duck_station beta on the internet, owner only, through the oslo tunnel.

    PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH python3 ~/Sandbox/duck_station/ops/expose_public.py

Run on fibrilinux (the `cf` CLI is signed in there). Idempotent: safe to re-run.

| Host                      | Origin (fib, over the tailnet)                 | Gate                                   |
|---------------------------|------------------------------------------------|----------------------------------------|
| web-admin.htunteza.com    | tailscale serve :8443 -> PocketBase :8090      | Access app `web-admin` + tunnel JWT check |
| web-admin, superuser path | `^/(_(/|$)|api/collections/_superusers(/|$))`  | tunnel answers 404 (rule before host)   |

Access policy: owner email OR Pocket ID group `duck_station` (Pocket ID + Email PIN, 730h).
The group must exist first: the Pocket ID bootstrap on the VPS creates it.

beta.htunteza.com left this script on 2026-12-03: it is the Worker `htunteza-beta` now
(custom domain, ops/attach_beta_domain.py), still behind the Access app `beta`.

Order (nothing is reachable before the login exists):
  1. Access apps (reuses ensure_app from ~/Sandbox/cloudflare/add_service.py)
  2. tunnel ingress: every existing rule kept, the duck_station rules replaced, final 404 last
  3. proxied CNAMEs -> oslo-vps tunnel
The ingress update REPLACES the whole list. A backup is written first to
~/Sandbox/cloudflare/backup/manual/ingress-before-duck-station-<date>.json (kept if it exists).
"""
import datetime
import json
import pathlib
import sys

CF_DIR = pathlib.Path.home() / "Sandbox/cloudflare"
sys.path.insert(0, str(CF_DIR))
import add_service as svc  # noqa: E402  (cf(), ensure_app(), ensure_dns(), TUNNEL, TEAM)
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import infra  # noqa: E402  (owner values not in git: ~/.config/duck_station/infra.env)

GROUP = "duck_station"
FIB = infra.get("HTB_TAILNET_IP")        # the build machine's tailnet IP
FIB_TLS = infra.get("HTB_TAILNET_HOST")  # its tailscale serve certificate name
HOSTS = {  # sub -> tailscale-serve HTTPS port on fib
    "web-admin": 8443,
}
SUPERUSER_PATH = r"^/(_(/|$)|api/collections/_superusers(/|$))"


def origin(port, aud):
    return {
        "service": f"https://{FIB}:{port}",
        "originRequest": {
            "originServerName": FIB_TLS,
            "access": {"required": True, "teamName": svc.TEAM, "audTag": [aud]},
        },
    }


def main():
    svc.TUNNEL = svc.TUNNELS["oslo-vps"]
    names = {f"{sub}.{svc.ZONE}" for sub in HOSTS}

    auds = {}
    for sub in HOSTS:
        host = f"{sub}.{svc.ZONE}"
        app = svc.ensure_app(host, GROUP)
        auds[sub] = app["aud"]
        print(f"access app: {host} aud={app['aud'][:12]}… rule: owner or group {GROUP}")

    cfg = svc.cf("tunnels", "config", "get", svc.TUNNEL)["config"]
    backup = CF_DIR / f"backup/manual/ingress-before-duck-station-{datetime.date.today()}.json"
    if not backup.exists():
        backup.write_text(json.dumps({"config": cfg}, indent=2) + "\n")
        print(f"backup: {backup}")

    rules = [r for r in cfg["ingress"] if r.get("hostname") and r["hostname"] not in names]
    rules.append({"hostname": "web-admin.htunteza.com", "path": SUPERUSER_PATH, "service": "http_status:404"})
    for sub, port in HOSTS.items():
        rules.append({"hostname": f"{sub}.{svc.ZONE}", **origin(port, auds[sub])})
    rules.append({"service": "http_status:404"})
    svc.cf("tunnels", "config", "update", svc.TUNNEL, "--body", json.dumps({"config": {"ingress": rules}}))
    print(f"tunnel: {len(rules)} rules (superuser paths on web-admin -> 404)")

    for sub in HOSTS:
        svc.ensure_dns(sub, f"{sub}.{svc.ZONE}")
        print(f"dns: {sub}.{svc.ZONE} proxied CNAME")


if __name__ == "__main__":
    main()
