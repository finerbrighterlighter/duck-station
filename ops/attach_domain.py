#!/usr/bin/env python3
"""Attach a hostname of htunteza.com to a Worker as a custom domain (crossover plan R2, step 5).

    PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH python3 ~/Sandbox/duck_station/ops/attach_domain.py <hostname> <worker> [--apply] [--delete-first]
    ... attach_domain.py <hostname> <worker> --remove [--apply]     detach it from <worker> (test host, archive end)

The general form of ops/attach_beta_domain.py (which also moved the tunnel route; that part is done).
Run on fibrilinux by the owner. ops/switch.md has the exact commands for the switch, the archive
and the rollback, and the throwaway-hostname test that comes first.

Without --apply it only reads: it prints where the hostname points now and the request it would send.
With --apply:
  1. GET  /accounts/<id>/workers/domains?hostname=<hostname>: the current attachment.
  2. Already on <worker>: nothing to do (idempotent).
  3. PUT  /accounts/<id>/workers/domains {hostname, service: <worker>, zone_id, environment: "production"}.
     The account-level endpoint. It never sends `override_scope`: on the script-scoped endpoint that
     flag replaces the Worker's whole set of domains.
     With --delete-first (the fallback when the PUT refuses a hostname attached to another Worker):
     DELETE /accounts/<id>/workers/domains/<id of the old attachment> first, then the PUT.
     The hostname has no answer for a few seconds in between.
  4. GET again and check that the hostname now names <worker>; exit 1 when it does not.

Auth: the deploy token from ~/.config/duck_station/cloudflare.env ($HTB_CF_ENV overrides the path),
in a request header only. Cloudflare makes the DNS record and the certificate.
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Callable

CF_ENV = pathlib.Path.home() / ".config/duck_station/cloudflare.env"
CF_DIR = pathlib.Path.home() / "Sandbox/cloudflare"
ZONE = "htunteza.com"

Api = Callable[[str, str, "dict | None"], dict]


def deploy_env(path: pathlib.Path | None = None) -> dict:
    path = pathlib.Path(path or os.environ.get("HTB_CF_ENV") or CF_ENV)
    out = {}
    for line in path.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, _, v = line.partition("=")
            out[k.strip()] = v.strip().strip("'\"")
    return out


def make_api(env: dict) -> Api:
    def api(method: str, path: str, body: dict | None = None) -> dict:
        req = urllib.request.Request(
            f"https://api.cloudflare.com/client/v4/accounts/{env['CLOUDFLARE_ACCOUNT_ID']}{path}",
            method=method, data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {env['CLOUDFLARE_API_TOKEN']}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                # DELETE answers with an empty body (found in the 2026-12-05 throwaway test)
                return json.loads(raw) if raw.strip() else {"success": True}
        except urllib.error.HTTPError as e:
            raise SystemExit(f"{method} {path}: HTTP {e.code}: {e.read().decode(errors='replace')[:500]}") from None
    return api


def zone_id() -> str:
    """The zone id of htunteza.com, from ~/Sandbox/cloudflare/add_service.py (as attach_beta_domain.py)."""
    sys.path.insert(0, str(CF_DIR))
    import add_service as svc  # noqa: PLC0415

    return svc.ZONE_ID


def attached(api: Api, host: str) -> list[dict]:
    q = urllib.parse.urlencode({"hostname": host})
    return [d for d in api("GET", f"/workers/domains?{q}", None).get("result") or [] if d.get("hostname") == host]


def put_body(host: str, worker: str, zone: str, override: bool = False) -> dict:
    # never "override_scope" (R2); "override_existing_origin" moves a hostname from another Worker in
    # one call (the plain PUT answers 409 "already in use", found in the 2026-12-05 throwaway test)
    body = {"hostname": host, "service": worker, "zone_id": zone, "environment": "production"}
    if override:
        body["override_existing_origin"] = True
    return body


def attach(api: Api, host: str, worker: str, zone: str, *, apply: bool = False, delete_first: bool = False,
           override: bool = False, out=sys.stdout) -> int:
    if host != ZONE and not host.endswith("." + ZONE):
        raise SystemExit(f"{host} is not a hostname of {ZONE}")
    now = attached(api, host)
    where = ", ".join(f"{d.get('service')} (id {d.get('id')})" for d in now) or "no Worker"
    out.write(f"{host}: now on {where}\n")
    if any(d.get("service") == worker for d in now):
        out.write(f"{host}: already on {worker}; nothing to do\n")
        return 0
    body = put_body(host, worker, zone, override)
    old = [d for d in now if d.get("id")]
    if not apply:
        if delete_first:
            for d in old:
                out.write(f"would DELETE /workers/domains/{d['id']} ({d.get('service')})\n")
        out.write(f"would PUT /workers/domains {json.dumps(body)}\n(dry run: add --apply to send it)\n")
        return 0
    if delete_first:
        for d in old:
            api("DELETE", f"/workers/domains/{d['id']}", None)
            out.write(f"deleted: {host} from {d.get('service')}\n")
    try:
        res = api("PUT", "/workers/domains", body)
    except BaseException:
        if delete_first and old:
            out.write(f"PUT FAILED: {host} is detached from every Worker now. Attach it again at once:\n"
                      f"  {sys.argv[0]} {host} {worker} --apply   (or {old[0].get('service')} to go back)\n")
        raise
    out.write(f"PUT: {host} -> {worker} (id {(res.get('result') or {}).get('id')})\n")
    after = attached(api, host)
    if [d.get("service") for d in after] != [worker]:
        out.write(f"CHECK FAILED: {host} is on {[d.get('service') for d in after]}, not only {worker}\n")
        return 1
    out.write(f"check: {host} is on {worker}\n")
    return 0


def remove(api: Api, host: str, worker: str, *, apply: bool = False, out=sys.stdout) -> int:
    """Detach `host` from `worker` only (a hostname on another Worker is left alone)."""
    if host != ZONE and not host.endswith("." + ZONE):
        raise SystemExit(f"{host} is not a hostname of {ZONE}")
    mine = [d for d in attached(api, host) if d.get("service") == worker and d.get("id")]
    if not mine:
        out.write(f"{host}: not on {worker}; nothing to do\n")
        return 0
    for d in mine:
        if not apply:
            out.write(f"would DELETE /workers/domains/{d['id']} ({host} from {worker})\n(dry run: add --apply to send it)\n")
            continue
        api("DELETE", f"/workers/domains/{d['id']}", None)
        out.write(f"deleted: {host} from {worker}\n")
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("hostname")
    p.add_argument("worker")
    p.add_argument("--apply", action="store_true", help="send the change (default: read and print only)")
    p.add_argument("--remove", action="store_true", help="detach the hostname from <worker> instead")
    p.add_argument("--override", action="store_true",
                   help="move the hostname from another Worker in one PUT (override_existing_origin)")
    p.add_argument("--delete-first", action="store_true",
                   help="fallback: delete the current attachment, then attach (seconds without an answer)")
    a = p.parse_args(argv)
    env = deploy_env()
    if a.remove:
        return remove(make_api(env), a.hostname.lower(), a.worker, apply=a.apply)
    return attach(make_api(env), a.hostname.lower(), a.worker, zone_id(), apply=a.apply, delete_first=a.delete_first, override=a.override)


if __name__ == "__main__":
    sys.exit(main())
