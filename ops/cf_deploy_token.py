#!/usr/bin/env python3
"""Create the Cloudflare API token that publish uses to deploy the Worker `htunteza-beta`.

    PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH python3 ~/Sandbox/duck_station/ops/cf_deploy_token.py

Run on fibrilinux (the `cf` CLI is signed in there). The script refuses to run when the
env file exists already: delete the old token in the dashboard and the file first.

| Token            | `duck-station-deploy` (account-owned)                     |
|------------------|-----------------------------------------------------------|
| Permission       | Workers Scripts Write, this account only                  |
| Not included     | zone, DNS, routes, Access: the custom domain is set once by hand |
| Stored in        | ~/.config/duck_station/cloudflare.env (mode 600, not in git) |

The token value goes straight into the file. The script prints only the token id.
"""
import json
import os
import pathlib
import subprocess
import sys

WORKERS_SCRIPTS_WRITE = "e086da7e2179491d91ee5f35b3ca210a"
NAME = "duck-station-deploy"
ENV = pathlib.Path.home() / ".config/duck_station/cloudflare.env"


def main() -> int:
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import infra  # the account id is not in git: CLOUDFLARE_ACCOUNT_ID, env or ~/.config/duck_station/infra.env

    account = infra.get("CLOUDFLARE_ACCOUNT_ID")
    if ENV.exists():
        print(f"{ENV} exists; nothing done", file=sys.stderr)
        return 1
    policies = [{
        "effect": "allow",
        "resources": {f"com.cloudflare.api.account.{account}": "*"},
        "permission_groups": [{"id": WORKERS_SCRIPTS_WRITE}],
    }]
    p = subprocess.run(["cf", "accounts", "tokens", "create",
                        "--name", NAME, "--policies", json.dumps(policies)],
                       capture_output=True, text=True, env=os.environ | {"CLOUDFLARE_ACCOUNT_ID": account})
    if p.returncode != 0:
        print(p.stderr.strip()[-800:], file=sys.stderr)
        return p.returncode
    res = json.loads(p.stdout)
    res = res.get("result", res)
    value = res["value"]
    ENV.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(ENV, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as fh:
        fh.write("# Cloudflare deploy token for the Worker htunteza-beta (ops/cf_deploy_token.py)\n"
                 f"# token id {res['id']}, permission: Workers Scripts Write on the account\n"
                 f"CLOUDFLARE_ACCOUNT_ID={account}\nCLOUDFLARE_API_TOKEN={value}\n")
    print(f"token {NAME} id={res['id']} status={res.get('status')} -> {ENV} (mode 600)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
