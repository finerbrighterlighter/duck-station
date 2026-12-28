#!/usr/bin/env python3
"""Single sign-on setup for the duck_station admin (idempotent). Never prints a secret.

1. Writes <pb_data>/sso.json, the config of pb_hooks/sso.pb.js (not secret, not in git):
   - Cloudflare Access: team, the audTag of the web-admin Access app (read from the tunnel
     ingress with the cf CLI, or --aud), the owner email;
   - tailnet: the login of this machine's owner (`tailscale status --json`);
   - Pocket ID: the owner's user id (the OIDC `sub`, read over SSH from the Pocket ID API on
     oslo, or --pocketid-sub) and the group;
   - editor: the email of the `editors` record that every way of signing in uses.
2. Turns on OAuth2 provider "oidc" (Pocket ID) on the `editors` collection through the
   superuser API, with the client secret from ~/.config/duck_station/pocketid.env and the
   endpoints from the discovery document. Before a change it makes a PocketBase backup.

Run on fib:  python3 ops/sso_setup.py [--aud X] [--pocketid-sub Y] [--dry-run]
Try it first on a throwaway copy:  --pb-url http://127.0.0.1:<port> --pb-data <copy>/pb_data
The live PocketBase runs with automigrate on, so a collection change here also writes
pb/pb_migrations/<timestamp>_updated_editors.js (only "oauth2.enabled", no secret). Delete
that file; the provider lives in the database, not in git.
Undo: delete sso.json (SSO and Pocket ID sign-in stop) and turn OAuth2 off in the PocketBase UI.
"""
import argparse
import json
import os
import pathlib
import subprocess
import sys
import urllib.request
from datetime import datetime

HOME = pathlib.Path.home()
ROOT = pathlib.Path(__file__).resolve().parent.parent
PB_DATA = ROOT / "pb/pb_data"
# Not in git (owner values, ops/infra.py): HTB_ACCESS_TEAM, HTB_OWNER_EMAIL and
# HTB_POCKETID_KEY_FILE (the Pocket ID API key file on the VPS, relative to the SSH home)
sys.path.insert(0, str(ROOT / "ops"))
from infra import get as infra  # noqa: E402
ADMIN_HOST = "web-admin.htunteza.com"
GROUP = "duck_station"
ISSUER = "https://id.htunteza.com"
CF = HOME / ".config/nvm/versions/node/v25.9.0/bin"


def env_file(name):
    out = {}
    for line in (HOME / ".config/duck_station" / name).read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def http(method, url, body=None, token=None):
    req = urllib.request.Request(url, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "User-Agent": "duck-station-ops/1",
                                          **({"Authorization": token} if token else {})})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    return json.loads(raw) if raw else None


def access_aud():
    sys.path.insert(0, str(HOME / "Sandbox/cloudflare"))
    os.environ["PATH"] = f"{CF}:{os.environ['PATH']}"
    os.chdir(HOME / "Sandbox/cloudflare")  # the cf CLI writes a .cloudflare/ cache in the working directory
    import add_service as svc  # noqa: E402  (read-only call)
    for r in svc.cf("tunnels", "config", "get", svc.TUNNELS["oslo-vps"])["config"]["ingress"]:
        aud = ((r.get("originRequest") or {}).get("access") or {}).get("audTag")
        if r.get("hostname") == ADMIN_HOST and aud:
            return aud[0]
    raise SystemExit(f"no Access audTag on the {ADMIN_HOST} ingress rule; pass --aud")


def tailnet_login():
    d = json.loads(subprocess.run(["tailscale", "status", "--json"], capture_output=True, text=True, check=True).stdout)
    user = d["User"][str(d["Self"]["UserID"])]
    return user["LoginName"]


def pocketid_sub():
    code = (
        "import json, sys, urllib.request\n"
        "key_file, owner_email = sys.argv[1], sys.argv[2]\n"
        "k = open(key_file).read().strip()\n"
        "req = urllib.request.Request('http://127.0.0.1:8087/api/users?pagination[limit]=100', headers={'X-API-Key': k})\n"
        "r = urllib.request.urlopen(req)\n"
        "print(next(u['id'] for u in json.load(r)['data'] if u['email'] == owner_email))\n"
    )
    return subprocess.run(
        ["ssh", "oslo", "python3", "-", infra("HTB_POCKETID_KEY_FILE"), infra("HTB_OWNER_EMAIL")],
        input=code, capture_output=True, text=True, check=True,
    ).stdout.strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--aud")
    ap.add_argument("--pocketid-sub")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--pb-url", help="another PocketBase (a throwaway copy); default PB_URL of superuser.env")
    ap.add_argument("--pb-data", type=pathlib.Path, default=PB_DATA, help="its pb_data directory")
    a = ap.parse_args()

    su = env_file("superuser.env")
    pb_url = (a.pb_url or su.get("PB_URL", "http://127.0.0.1:8090")).rstrip("/")
    token = http("POST", f"{pb_url}/api/collections/_superusers/auth-with-password",
                 {"identity": su["PB_SUPERUSER_EMAIL"], "password": su["PB_SUPERUSER_PASSWORD"]})["token"]
    editor = env_file("editor.env").get("PB_EDITOR_EMAIL") or http(
        "GET", f"{pb_url}/api/collections/editors/records?perPage=1", token=token)["items"][0]["email"]

    cfg = {
        "team": infra("HTB_ACCESS_TEAM"),
        "aud": a.aud or access_aud(),
        "emails": [infra("HTB_OWNER_EMAIL")],
        "tailnet_logins": [tailnet_login()],
        "editor": editor,
        "pocketid_subs": [a.pocketid_sub or pocketid_sub()],
        "pocketid_group": GROUP,
    }
    path = a.pb_data / "sso.json"
    old_cfg = json.loads(path.read_text()) if path.exists() else None
    print(f"sso.json: {'same' if old_cfg == cfg else 'new' if old_cfg is None else 'CHANGED'} "
          f"(editor {editor}, tailnet {cfg['tailnet_logins'][0]}, aud {cfg['aud'][:12]}…)")

    disc = http("GET", f"{ISSUER}/.well-known/openid-configuration")
    pid = env_file("pocketid.env")
    provider = {
        "name": "oidc", "displayName": "Pocket ID", "pkce": True,
        "clientId": pid["POCKETID_CLIENT_ID"], "clientSecret": pid["POCKETID_CLIENT_SECRET"],
        "authURL": disc["authorization_endpoint"], "tokenURL": disc["token_endpoint"],
        "userInfoURL": disc["userinfo_endpoint"],
    }
    coll = http("GET", f"{pb_url}/api/collections/editors", token=token)
    cur = coll.get("oauth2") or {}
    cur_p = next((p for p in cur.get("providers") or [] if p.get("name") == "oidc"), None)
    # the API never returns the secret, so compare the other fields only
    same = cur.get("enabled") and cur_p and all(cur_p.get(k) == v for k, v in provider.items() if k != "clientSecret")
    print(f"editors OAuth2 oidc: {'same' if same else 'to set'} ({provider['authURL']})")
    if coll.get("createRule") is not None:
        print(f"WARNING: editors createRule is {coll['createRule']!r}; the hook still blocks OAuth2 sign-ups")
    if a.dry_run:
        return

    if old_cfg != cfg:
        path.write_text(json.dumps(cfg, indent=2) + "\n")
        path.chmod(0o600)
    if not same:
        name = f"sso_setup_{datetime.now():%Y%m%d_%H%M%S}.zip"
        http("POST", f"{pb_url}/api/backups", {"name": name}, token=token)
        print(f"backup: {name}")
        http("PATCH", f"{pb_url}/api/collections/editors",
             {"oauth2": {"enabled": True, "providers": [provider], "mappedFields": cur.get("mappedFields") or {}}}, token=token)
        print("editors OAuth2 oidc: set")


if __name__ == "__main__":
    main()
