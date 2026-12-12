#!/usr/bin/env python3
"""Expose now.htunteza.com/now.json: public, no Access, cached by Cloudflare. Idempotent.

    PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH python3 ~/Sandbox/duck_station/ops/oslo-now/expose_now.py

Run on fibrilinux (the `cf` CLI is signed in there). The origin is the container duck-now on
oslo, 127.0.0.1:8100 (deploy.sh). Steps:

| Step | What                                                                                     |
|------|------------------------------------------------------------------------------------------|
| 1    | Ingress backup: ~/Sandbox/cloudflare/backup/manual/ingress-before-now-<date>.json         |
| 2    | Tunnel oslo-vps: rule now.htunteza.com -> http://127.0.0.1:8100 (whole list + final 404)  |
| 3    | Proxied CNAME now -> oslo-vps tunnel                                                      |
| 4    | WAF: the music read-only rule (70604afe) also covers now.htunteza.com (GET/HEAD only)     |
| 5    | Cache rule "now: cache now.json" (JSON is not cached by default; TTL from the origin, 60 s) |
| 6    | Response header rules "now: CORS allow" / "now: CORS strip": the edge caches one copy for  |
|      | every Origin, so the edge sets Access-Control-Allow-Origin per request after the cache     |

There is no Access app on purpose: the site fetches the file without cookies.
"""
import datetime
import json
import pathlib
import subprocess
import sys

CF_DIR = pathlib.Path.home() / "Sandbox/cloudflare"
sys.path.insert(0, str(CF_DIR))
import add_service as svc  # noqa: E402  (cf(), ensure_dns(), TUNNELS, ZONE, ZONE_ID)

SUB = "now"
HOST = f"{SUB}.{svc.ZONE}"
ORIGIN = "http://127.0.0.1:8100"
Z = ["-z", svc.ZONE_ID]
WAF_RULESET = "70a9e29f17904fa58ae4c8b7804e7f36"
WAF_RULE = "70604afee944487caa096a22d08fc622"  # music: read-only from the internet
HEADERS_RULESET = "a2230ce744f54bbf9f5b9dfc280cd007"
# The beta and the main site read now.json (crossover plan step 4, run before the switch).
# The Caddyfile regex matches the same three origins.
SITE_ORIGINS = ["https://beta.htunteza.com", "https://htunteza.com", "https://www.htunteza.com"]
ALLOWED = 'any(http.request.headers["origin"][*] in {%s})' % " ".join(f'"{o}"' for o in SITE_ORIGINS)

WAF_EXPR = ('(http.host in {"music.htunteza.com" "now.htunteza.com"} '
            'and not http.request.method in {"GET" "HEAD"})')
WAF_DESC = "music, now: read-only from the internet (GET/HEAD only; Koito admin only via tailnet)"

CACHE_RULE = {
    "ref": "now_cache", "description": "now: cache now.json (TTL from the origin)",
    "expression": f'http.host eq "{HOST}"', "action": "set_cache_settings",
    "action_parameters": {"cache": True, "edge_ttl": {"mode": "respect_origin"},
                          "browser_ttl": {"mode": "respect_origin"}},
}
CORS_RULES = [
    {"ref": "now_cors_allow", "description": "now: CORS allow (echo a site origin)",
     "expression": f'http.host eq "{HOST}" and {ALLOWED}', "action": "rewrite",
     "action_parameters": {"headers": {
         "Access-Control-Allow-Origin": {"operation": "set", "expression": 'http.request.headers["origin"][0]'},
         "Vary": {"operation": "set", "value": "Origin"}}}},
    {"ref": "now_cors_strip", "description": "now: CORS strip (other origins)",
     "expression": f'http.host eq "{HOST}" and not {ALLOWED}', "action": "rewrite",
     "action_parameters": {"headers": {"Access-Control-Allow-Origin": {"operation": "remove"}}}},
]


def ensure_rule(ruleset, rule, rules):
    """Create the rule (by ref) or update it in place when it differs."""
    have = next((r for r in rules if r.get("ref") == rule["ref"]), None)
    if have is None:
        svc.cf("rulesets", "rules", "create", ruleset, *Z, "--body", json.dumps(rule))
        return "created"
    keys = ("description", "expression", "action", "action_parameters")
    if all(have.get(k) == rule.get(k) for k in keys):
        return "unchanged"
    svc.cf("rulesets", "rules", "update", have["id"], "--ruleset-id", ruleset, *Z,
           "--body", json.dumps({**rule, "enabled": True}))
    return "updated"


def main():
    svc.TUNNEL = svc.TUNNELS["oslo-vps"]

    # 1-2 tunnel ingress
    cfg = svc.cf("tunnels", "config", "get", svc.TUNNEL)["config"]
    backup = CF_DIR / f"backup/manual/ingress-before-now-{datetime.date.today()}.json"
    if not backup.exists():
        backup.write_text(json.dumps({"config": cfg}, indent=2) + "\n")
        print(f"backup: {backup}")
    rules = [r for r in cfg["ingress"] if r.get("hostname") and r["hostname"] != HOST]
    rules.append({"hostname": HOST, "service": ORIGIN})
    rules.append({"service": "http_status:404"})
    if rules != cfg["ingress"]:
        svc.cf("tunnels", "config", "update", svc.TUNNEL, "--body", json.dumps({"config": {"ingress": rules}}))
    print(f"tunnel: {HOST} -> {ORIGIN} on oslo ({len(rules)} rules, final 404)")

    # 3 DNS
    svc.ensure_dns(SUB, HOST)
    print(f"dns: {HOST} proxied CNAME")

    # 4 WAF: GET/HEAD only (shares the music rule; zone custom rules are 4 of 5)
    waf = svc.cf("rulesets", "get", WAF_RULESET, *Z)
    rule = next(r for r in waf["rules"] if r["id"] == WAF_RULE)
    if rule["expression"] != WAF_EXPR or rule["description"] != WAF_DESC:
        svc.cf("rulesets", "rules", "update", WAF_RULE, "--ruleset-id", WAF_RULESET, *Z, "--body", json.dumps(
            {"action": rule["action"], "expression": WAF_EXPR, "description": WAF_DESC, "enabled": True}))
        print("waf: rule 70604afe now covers music + now (GET/HEAD only)")
    else:
        print("waf: unchanged")

    # 5 cache rule (the phase entrypoint does not exist until the first rule)
    out = subprocess.run(["cf", "rulesets", "entrypoint", "get", "http_request_cache_settings", *Z],
                         capture_output=True, text=True)
    try:
        entry = json.loads(out.stdout)
    except json.JSONDecodeError:
        entry = None
    if not entry or not entry.get("id"):
        svc.cf("rulesets", "entrypoint", "update", "http_request_cache_settings", *Z,
               "--body", json.dumps({"rules": [CACHE_RULE]}))
        print("cache: entrypoint created with rule now_cache")
    else:
        print(f"cache: {ensure_rule(entry['id'], CACHE_RULE, entry.get('rules') or [])}")

    # 6 CORS at the edge
    hdr = svc.cf("rulesets", "get", HEADERS_RULESET, *Z)
    for r in CORS_RULES:
        print(f"headers: {r['ref']} {ensure_rule(HEADERS_RULESET, r, hdr.get('rules') or [])}")


if __name__ == "__main__":
    main()
