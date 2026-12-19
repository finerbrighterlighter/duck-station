# Switch htunteza.com from Hugo to duck_station

This page holds the exact commands for the crossover from the Hugo site to duck_station.
Status: done on 2026-12-05. The page stays as the record of the switch and for the rollback.
The owner runs every command on the build machine. No agent runs them.

All `attach_domain.py` commands read only, until you add `--apply`.
Each command uses the deploy token in `~/.config/duck_station/cloudflare.env`.
Run each command first without `--apply`, read the output, then run it again with `--apply`.

```bash
cd duck_station   # the repository root
export PATH=~/.config/nvm/versions/node/v25.9.0/bin:$PATH
AD="python3 ops/attach_domain.py"
```

## Order

```mermaid
flowchart TD
  A[1. now.json CORS] --> B[2. VPS uptime checks]
  B --> C[3. main Worker exists, flag on]
  C --> D[4. throwaway-hostname test]
  D --> E[5. Hugo archive host]
  E --> F[6. switch day: apex to htunteza-main]
  F --> G[7. checks]
  G -. problem .-> R[rollback: apex to hugo-between]
```

## 1. now.json CORS (before the switch)

The code change is in `ops/oslo-now/expose_now.py` `SITE_ORIGINS` and the `Caddyfile` regex.

1. Run `python3 ops/oslo-now/expose_now.py`.
2. Run `ops/oslo-now/deploy.sh`.
3. Check the header:

```bash
curl -sI -H 'Origin: https://htunteza.com' https://now.htunteza.com/now.json | grep -i access-control-allow-origin
# access-control-allow-origin: https://htunteza.com
curl -sI -H 'Origin: https://beta.htunteza.com' https://now.htunteza.com/now.json | grep -i access-control-allow-origin
```

## 2. VPS uptime checks

The uptime monitor on the VPS keeps its checks outside this repository.
Add two HTTP status checks, each with the expected code 200:

| URL | When |
|---|---|
| `https://htunteza.com/` | Add it now. Hugo answers 200 before the switch, and duck_station answers 200 after it. |
| `https://archive.htunteza.com/` | Add it after step 5. Remove it after one month. |

## 3. The main Worker exists, and publishes reach it

The first deploy creates the Worker `htunteza-main` (`wrangler deploy` with `ops/wrangler-main.jsonc`).
It has no domain, no workers.dev URL and no preview URLs, so nobody can reach it before step 6.

1. Add `HTB_MAIN_ENABLED=1` to `~/.config/duck_station/web.env`.
2. Restart PocketBase once, so it applies migration 31 (`publishes.targets`, kind `promote`) and loads the new hooks.
3. Run `py/.venv/bin/site promote`. It deploys the release of the beta site to `htunteza-main` and points `releases/current-main` at it. The admin button **Send to main site** (Publish screen) does the same.
4. From now on, every publish deploys to beta first and then to main (`site publish --beta-only` skips main).

To stop all main deploys, remove the line from `web.env`.

## 4. Throwaway-hostname test (done 2026-12-05)

| Command | Result |
|---|---|
| Plain PUT | HTTP 409: the hostname is already in use. |
| `--delete-first` | About 2 s of 522. The script also crashed on the empty body of the DELETE answer (fixed). |
| `--override` | The host moved with no failed request. Use this one. |

This test shows what the account-level `PUT /workers/domains` does with a hostname that another Worker holds.
Never test on the apex.

1. Attach the test host to the Hugo Worker (public content, so nothing leaks):
   `$AD xover-test.htunteza.com hugo-between --apply`
2. Check it: `curl -sI https://xover-test.htunteza.com/ | head -1` gives 200.
3. Move it with a plain PUT: `$AD xover-test.htunteza.com htunteza-main --apply`
4. Record the result:
   - The script prints `check: ... is on htunteza-main`: the PUT moves a hostname. Use the plain command on switch day.
   - The PUT fails, or the check fails: use `--delete-first` on switch day. Test it now: `$AD xover-test.htunteza.com htunteza-main --apply --delete-first`
5. Time the gap: run `while true; do curl -s -o /dev/null -w '%{http_code} ' https://xover-test.htunteza.com/; sleep 1; done` in a second terminal during step 3 or 4.
6. Check that it serves duck_station: `curl -s https://xover-test.htunteza.com/ | grep -c count-main-v2.js` gives 1.
7. Remove the test host: `$AD xover-test.htunteza.com htunteza-main --remove --apply`

## 5. Hugo archive host (before switch day, done 2026-12-05)

Result: the owner disconnected Builds. The archive host answers 200 with `noindex`, and a Chromium visit sent 0 GoatCounter requests.

Hugo's last commit already counts visits only on `htunteza.com` and turns off workers.dev and preview URLs.
Disconnect Workers Builds first, so a push to `hugo_between` cannot redeploy it.

1. Disconnect Builds: Cloudflare dashboard, Worker `hugo-between`, Settings, Builds, Disconnect.
2. Attach the archive host (this only adds a hostname): `$AD archive.htunteza.com hugo-between --apply`
3. Check it: `curl -sI https://archive.htunteza.com/ | head -1` gives 200, and the page carries `noindex` (the zone rule for non-apex hosts adds `X-Robots-Tag`).
4. Open the archive host in a browser with the network panel open. No request may reach `stats.htunteza.com`.

## 6. Switch day (the owner says "go")

1. Publish once, so beta and main serve the newest release: `py/.venv/bin/site publish --rebuild-only`.
2. Check that main has the release: `readlink releases/current-beta releases/current-main` prints the same name twice.
3. Look at the plan: `$AD htunteza.com htunteza-main`
4. Switch: `$AD htunteza.com htunteza-main --apply --override`.

The test on xover-test (step 4) chose `--override`. It sends `override_existing_origin`, and it moved the host with no gap: every probe got 200. `--delete-first` also works, but it leaves about 2 s with no answer.

Warning: with `--delete-first`, the apex has no Worker between the DELETE and the PUT. If the PUT fails, the script prints `PUT FAILED` and the command to attach again. Run that command at once, or the rollback command below.

## 7. Checks after the switch

```bash
curl -sI https://htunteza.com/ | head -1                           # HTTP/2 200
curl -s https://htunteza.com/ | grep -c 'count-main-v2.js'          # 1: duck_station is live
curl -sI https://www.htunteza.com/ | grep -i '^location'            # https://htunteza.com/
curl -s https://htunteza.com/index.xml | grep -o '<title>[^<]*' | head -1   # <title>Htun Teza: works
curl -sI https://htunteza.com/feed.xml | head -1                    # 200
curl -sI https://htunteza.com/sitemap.xml | head -1                 # 200
# every contract URL: 200, 301, or 302 under /mm/
while read -r p; do
  c=$(curl -s -o /dev/null -w '%{http_code}' "https://htunteza.com$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$p")")
  case "$c" in 200|301|308) ;; 302) [[ $p == /mm/* ]] || echo "$c $p" ;; *) echo "$c $p" ;; esac
done < url-inventory.txt
python3 ops/compare_beta.py --target main                           # live main vs wrangler dev of current-main
```

Then do these checks by hand:

1. Open `https://htunteza.com/` in a browser. The live tiles load (no CORS error in the console).
2. Check that the GoatCounter dashboard (`https://stats.htunteza.com`) counts the visit.
3. Resubmit the sitemap in Search Console.

## Rollback

Hugo's last version stays deployed on `hugo-between` for one month (Builds disconnected).
Put the apex back on it with one command:

```bash
$AD htunteza.com hugo-between --apply --override   # one call, no gap (tested on xover-test)
```

Roll back a duck_station release on the main site without moving the domain:

```bash
py/.venv/bin/site rollback <release> --target main
```

## After one month

1. Remove the archive host: `$AD archive.htunteza.com hugo-between --remove --apply`
2. Remove the archive check from the uptime monitor on the VPS.
3. Delete the Worker `hugo-between` in the dashboard, and archive the GitHub repository `hugo_between`.
