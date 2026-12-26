---
name: verify
description: Use after any change in duck_station, before a commit and before you ask the owner to merge. It runs the fast checks, builds and opens the site locally, and checks the FEATURES.md rows that the change touches.
---

# Verify a change in duck_station

`CLAUDE.md` wins over this file. Run every command from the root of your worktree.

## 1. Fast checks

| Check | Command | Pass |
|---|---|---|
| Targeted tests while you work | py: `cd py && PYTHONPATH=. .venv/bin/python -m pytest -q tests/<file>`; web or admin: `node node_modules/vitest/vitest.mjs run <file>` | 0 failed |
| All fast suites, once per task (about 2 min, peak 2.4 GB) | `XDG_RUNTIME_DIR=/run/user/$(id -u) systemd-run --user --scope -q -p MemoryMax=6G -p MemorySwapMax=0 -- ops/test.sh fast` | Last line `all ok` |
| Full suites: before the owner merges, or after a change to build output | The same command with `MemoryMax=8G` and `ops/test.sh full` | Last line `all ok` |

Do not pipe a test into `| tail` and chain `&& git commit`: the pipe hides the exit code.

## 2. Build the site and look at it

1. Put the nvm Node first on PATH: `export PATH="$(ls -d ~/.config/nvm/versions/node/*/bin | sort -V | tail -1):$PATH"`.
2. Copy in the private assets: `python3 ops/sync_private_assets.py`.
3. Build from the fixtures (about 3 s, no PocketBase): `(cd web && HTB_SOURCE=fixtures node node_modules/astro/bin/astro.mjs build)`. The output is `web/dist/`.
4. Serve it: `node ops/serve_static.js web/dist 8791 & SRV=$!`.
5. Check the pages: `for p in / /about/ /cv/ /posts/ /works/ /nope/; do curl -s -o /dev/null -w "%{http_code} $p\n" http://127.0.0.1:8791$p; done`. Expect `200`, and `404` for `/nope/`.
6. Take a screenshot at 1440 x 900 and at 390 x 844. Use `/?home`: a new browser goes to `/exhibition/` first (F02).

```bash
node -e 'const pp=require("./web/node_modules/puppeteer");(async()=>{const[u,o,w,h]=process.argv.slice(1);
const b=await pp.launch({args:["--no-sandbox"]}),p=await b.newPage(),e=[];p.on("pageerror",x=>e.push(String(x)));
await p.setViewport({width:+w,height:+h,deviceScaleFactor:1});const r=await p.goto(u,{waitUntil:"load"});
await new Promise(s=>setTimeout(s,1500));await p.screenshot({path:o});console.log(r.status(),await p.title(),e);await b.close()})()' \
  "http://127.0.0.1:8791/?home" /tmp/ds-home-1440.png 1440 900
```

7. Read the PNG yourself. Look for holes, overlap, cut text and contrast.
8. Run the publish checks on the build (each takes a few seconds):
   - `node ops/check_layout.js web/dist`: the last line is `layout ok`.
   - `node ops/a11y.js web/dist`: compare with `node ops/a11y.js releases/current-main`. Only a new error is a failure. On 2026-12-20 both show 2 `H30.2` errors on `/`.
   - `python3 ops/page_weight.py web/dist` and `python3 check_urls.py web/dist` (`0 missing`).
9. Stop the server: `kill $SRV`.

The fixtures are not the live data. `py/.venv/bin/site weight` measures the live release only, not your build. For a refactor, also use the output gates in `CLAUDE.md` (`ops/compare_dist.py --source fixtures`, `compare_cv.py`, `compare_home.js`).

## 3. Check the affected features

1. Map the change to FEATURES.md rows. Use the "Code" column to find each row that the changed files touch.
2. For each row, check the "Works when" result on your local build. Show the output or the screenshot.
3. Try one input that should fail, for example an unknown path (`404`, F36), a page with no data, or a bad query string. Show that the page fails in the expected way.
4. Admin rows (F54 to F77) need a login. Run their vitest files and say that the row stays unverified for the owner.
5. If the change adds, changes or removes a feature, update FEATURES.md in the same commit.

## Never

| Do not | Rule |
|---|---|
| Merge to main, or commit on main | Safety 1: a merge is a deploy; only the owner merges |
| Run `site publish`, `promote` or `rollback` | Safety 2 |
| Push, run `ops/export_public.py`, deploy (`ops/oslo-now/deploy.sh`) | Safety 3 |
| Delete content or records | Safety 4 |
| Write to the live PocketBase (`127.0.0.1:8090`) or `pb/pb_data` from a check | Safety 5. A read of `/api/health` is OK |
| Restart an `htb-*` unit | Only after a merge, on the owner's word (Safety 6) |

The public export copies this file. Do not write secrets, emails, tailnet names or home paths here.

## Report

Give, in this order:

1. The commands that you ran, with the pass and fail counts.
2. The F-IDs that you checked, each with its "Works when" result and the evidence (output line or screenshot path).
3. The input that should fail, and what happened.
4. The rows that stay unverified, and why.
