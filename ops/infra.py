"""Non-secret owner and infrastructure values that stay out of git.

    import infra  (from a script in ops/: sys.path holds the script's folder)
    infra.get("HTB_TAILNET_HOST")

Each value comes from the environment first, then from ~/.config/duck_station/infra.env
(KEY=value lines, # comments). A missing value stops the script with the key's name.

| Key | Meaning | Used by |
|---|---|---|
| HTB_OWNER_EMAIL | The owner's sign-in email (Cloudflare Access, Pocket ID) | sso_setup.py |
| HTB_ACCESS_TEAM | The Cloudflare Access team name | sso_setup.py |
| HTB_TAILNET_HOST | The HTTPS name of the build machine on the tailnet | expose_public.py, accept.sh, admin/e2e |
| HTB_TAILNET_IP | The tailnet IP of the build machine | expose_public.py |
| CLOUDFLARE_ACCOUNT_ID | The Cloudflare account (also in cloudflare.env for publish) | cf_deploy_token.py |
| HTB_COMPARE_ACCESS_APP | The Access app id of the beta host | compare_beta.py |
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

FILE = Path.home() / ".config" / "duck_station" / "infra.env"


def values(path: Path = FILE) -> dict[str, str]:
    out: dict[str, str] = {}
    if path.is_file():
        for line in path.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"')
    return out


def get(key: str) -> str:
    val = os.environ.get(key) or values().get(key)
    if not val:
        sys.exit(f"{key} is not set: add it to {FILE}")
    return val
