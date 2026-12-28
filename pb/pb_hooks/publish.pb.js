/// <reference path="../pb_data/types.d.ts" />
// Task 11: the publish trigger. The admin Publish screen (/admin/#/publish) is the only
// publish page; the old standalone GET /publish page was removed (owner, 2026-12-03).
//   POST /api/publish  -> superuser or editor: marks dead running rows (jobs_lib.js reap),
//                         creates a `publishes` row, starts `site publish --publish-id <id>`
//                         as the systemd user unit htb-publish-<id> (jobs_lib.js), and
//                         returns {id}. The page polls that row until `finished`.
//                         Optional JSON body {"ids": [...]}: publish only those
//                         pending records (`site publish --only <ids>`). The CLI adds
//                         what they need (htb.publish.deps) and refuses a half pair,
//                         so a stale browser cannot publish half a pair.
//                         Optional {"beta_only": true}: `site publish --beta-only`, deploy to
//                         beta.htunteza.com only (crossover plan C2); the main site keeps its
//                         release until "Promote beta to main" (POST /api/promote, station.pb.js).
// The pipeline itself (lock, build, checks, swap) is py/htb/publish/run.py.
// Handlers run in separate JS runtimes: compute paths inside each handler.
//
// HTB_PUBLISH_ROOT (tests only) replaces the project root, so the hook runs
// <root>/py/.venv/bin/site and writes <root>/releases/logs. Test PocketBases set it
// to a temp folder (admin/test/setup-pb.ts, admin/test/publish-endpoint.test.ts), so a
// POST there can never start a publish of the live site. Production leaves it unset.

routerAdd("POST", "/api/publish", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks)) // pb/pb_hooks -> project root
  const site = root + "/py/.venv/bin/site"
  try {
    $os.stat(site)
  } catch (_) {
    throw new InternalServerError("The site CLI is missing: " + site)
  }

  // optional selection; record ids are 15 lowercase letters or digits
  let ids = null
  const body = e.requestInfo().body || {}
  if (body.ids !== undefined && body.ids !== null) {
    if (!Array.isArray(body.ids) || body.ids.length === 0) throw new BadRequestError("ids must be a non-empty list")
    ids = []
    for (const id of body.ids) {
      if (typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id)) throw new BadRequestError("not a record id: " + id)
      if (ids.indexOf(id) < 0) ids.push(id)
    }
  }

  if (body.beta_only !== undefined && body.beta_only !== null && typeof body.beta_only !== "boolean") {
    throw new BadRequestError("beta_only must be true or false")
  }
  const betaOnly = body.beta_only === true

  const jobs = require(`${__hooks}/jobs_lib.js`)
  jobs.reap(root)
  if (jobs.locked(root)) {
    throw new ApiError(409, "Another publish is already running.")
  }
  const rec = new Record($app.findCollectionByNameOrId("publishes"))
  rec.set("started", new DateTime())
  rec.set("ok", false)
  $app.save(rec)
  jobs.start(root, "publish", rec, ["publish", "--publish-id", rec.id]
    .concat(ids ? ["--only", ids.join(",")] : [])
    .concat(betaOnly ? ["--beta-only"] : []))

  return e.json(202, { id: rec.id })
}, $apis.requireAuth("_superusers", "editors"))

// Atomic publish commit (studio sprint 2, 2026-12-28): applies all record snapshot updates
// inside a single SQLite transaction so a failure mid-commit never leaves half-published state.
// Optimistic check on `expected_updated`: if an Admin autosave modified a record during the
// build, its newer draft stays pending=true while `published` updates to the deployed snapshot.
routerAdd("POST", "/api/publish/commit", (e) => {
  const ALLOWED = {
    works: 1, posts: 1, pages: 1, cv_entries: 1, researchers: 1, institutions: 1,
    blood_centres: 1, tiles: 1, profile: 1, settings: 1, redirects: 1, files: 1,
  }
  const body = e.requestInfo().body || {}
  const items = Array.isArray(body.items) ? body.items : null
  if (!items) throw new BadRequestError("items must be a list")
  const drifted = []
  $app.runInTransaction((txApp) => {
    for (const item of items) {
      if (!item || !ALLOWED[item.coll] || typeof item.id !== "string") {
        throw new BadRequestError("bad commit item")
      }
      const rec = txApp.findRecordById(item.coll, item.id)
      const patch = item.patch || {}
      const curUpdated = rec.getString("updated")
      const changedDuringBuild = !!(item.expected_updated && curUpdated && curUpdated !== item.expected_updated)
      for (const k of ["published", "published_at", "pending", "unpublish", "publish_at"]) {
        if (Object.prototype.hasOwnProperty.call(patch, k)) {
          rec.set(k, patch[k])
        }
      }
      if (changedDuringBuild) {
        rec.set("pending", true)
        drifted.push(item.id)
      }
      txApp.save(rec)
    }
  })
  // Best-effort publishes retention: keep the newest 150 finished rows to prevent unbounded growth.
  try {
    const old = $app.findRecordsByFilter("publishes", "finished != ''", "-created", 100, 150)
    for (const r of old) {
      if (r) $app.delete(r)
    }
  } catch (_) {}
  return e.json(200, { committed: items.length, drifted: drifted })
}, $apis.requireAuth("_superusers", "editors"))
