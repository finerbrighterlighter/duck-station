/// <reference path="../pb_data/types.d.ts" />
// Admin upgrade Round B (2026-12-03): what the browser cannot read itself.
//   GET  /api/station   -> superuser or editor, read-only:
//                          {backup: {lines: [last 10 lines of ops/backup-history.log]},
//                           releases: [release folders on disk, newest first],
//                           current: the release releases/current points at (beta's; py/htb/publish/swap.py),
//                           current_beta, current_main: the release each target serves
//                                 (releases/current-beta, -main; "" when none; beta falls back to current),
//                           main_enabled: HTB_MAIN_ENABLED is on (env, else web.env), so the
//                                 Publish screen offers "Promote beta to main",
//                           publish: the newest `publishes` row or null,
//                           head: the full sha of the project's git HEAD, the commit a publish
//                                 would build from (py/htb/buildsrc.py), or "" when unknown,
//                           health: the loops' state for the Station health panel (streamline
//                                 2026-12-08, audit C T8; admin/src/health.ts judges the ages):
//                                 {now: {found, updated_at, sections: {name: {ok, fetched_at}}},
//                                  openalex, github: {found, updated_at} (the var/ mirrors),
//                                  work: {written: ms of releases/.work.json, line: {time, text} the
//                                        newest publish log line about work.json, or null},
//                                  place: {release, at: ms} of data/place.json in the main (else beta) release,
//                                  schedule: {active, last, next (ms; 0 unknown)} of htb-schedule.timer (systemctl --user
//                                        show; $HTB_SCHEDULE_UNIT names another unit), failed: the ids
//                                        in releases/.schedule-failed.json,
//                                  stamps: the "stamps:" warnings of the newest finished publish}}
//                          First it marks dead running rows (jobs_lib.js reap).
//                          The Station dashboard and the Publish history use it; the Publish
//                          screen compares `head` with the last failed publish's commit
//                          (owner-efficiency plan A7: "nothing changed since").
//   POST /api/rollback  -> superuser or editor: body {"release": "<name>"}. Creates a
//                          `publishes` row {kind: "rollback"}, starts
//                          `site rollback <release> --publish-id <id>` as the systemd user
//                          unit htb-publish-<id> (jobs_lib.js) and returns {id}; the page
//                          polls that row until `finished`.
//                          The CLI (py/htb/publish/rollback.py) checks the name again,
//                          takes the publish lock, swaps releases/current and never
//                          changes a content record.
//                          Optional "target": "beta" (default) or "main" (`--target main`;
//                          the CLI refuses while HTB_MAIN_ENABLED is off).
//   POST /api/promote   -> superuser or editor, no body. 409 while HTB_MAIN_ENABLED is off. Creates a `publishes` row {kind: "promote"},
//                          starts `site promote --publish-id <id>` (py/htb/publish/promote.py: the
//                          release beta serves goes to the main Worker, no rebuild) and returns {id}.
// HTB_PUBLISH_ROOT (tests only) replaces the project root, as in publish.pb.js.
// HTB_BACKUP_LOG overrides the backup log path, as in ops/backup.sh.
// HTB_WEB_ENV overrides ~/.config/duck_station/web.env, as in py/htb/publish/run.py.
// Handlers run in separate JS runtimes: compute paths inside each handler.

routerAdd("GET", "/api/station", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  const NAME = /^\d{8}-\d{6}(-\d+)?$/

  let lines = []
  let found = false
  try {
    const log = $os.getenv("HTB_BACKUP_LOG") || root + "/ops/backup-history.log"
    const text = toString($os.readFile(log))
    found = true
    lines = text.split("\n").filter((l) => l.trim() !== "").slice(-10)
  } catch (_) {}

  const releases = []
  let current = ""
  try {
    for (const d of $os.readDir(root + "/releases")) {
      if (d.isDir() && NAME.test(d.name())) releases.push(d.name())
    }
    releases.sort().reverse()
  } catch (_) {}
  const links = {}
  try {
    const dir = $os.openRoot(root + "/releases")
    try {
      for (const name of ["current", "current-beta", "current-main"]) {
        try {
          links[name] = $filepath.base(dir.readlink(name))
        } catch (_) {}
      }
    } finally {
      dir.close()
    }
  } catch (_) {}
  current = links["current"] || ""
  const currentBeta = links["current-beta"] || current
  const currentMain = links["current-main"] || ""

  const mainEnabled = require(`${__hooks}/jobs_lib.js`).mainEnabled()

  require(`${__hooks}/jobs_lib.js`).reap(root)
  let publish = null
  try {
    const rows = $app.findRecordsByFilter("publishes", "id != ''", "-created", 1, 0)
    if (rows.length && rows[0]) publish = rows[0]
  } catch (_) {}

  // git HEAD without git: .git/HEAD -> "ref: refs/heads/x" -> .git/refs/heads/x or packed-refs.
  // A worktree's .git is a file "gitdir: <dir>"; its refs live in <dir>/commondir.
  let head = ""
  try {
    const read = (f) => toString($os.readFile(f)).trim()
    let git = root + "/.git"
    let common = git
    if (!$os.stat(git).isDir()) {
      git = read(git).replace(/^gitdir:\s*/, "")
      if (!git.startsWith("/")) git = root + "/" + git
      common = git
      try {
        const c = read(git + "/commondir")
        common = c.startsWith("/") ? c : git + "/" + c
      } catch (_) {}
    }
    const h = read(git + "/HEAD")
    if (/^[0-9a-f]{40}$/.test(h)) head = h
    else if (h.startsWith("ref: ")) {
      const ref = h.slice(5).trim()
      try {
        head = read(common + "/" + ref)
      } catch (_) {
        const line = read(common + "/packed-refs").split("\n").find((l) => l.endsWith(" " + ref))
        head = line ? line.split(" ")[0] : ""
      }
    }
    if (!/^[0-9a-f]{40}$/.test(head)) head = ""
  } catch (_) {
    head = ""
  }

  // ---- health (read-only; each part on its own, so one failure leaves the others)
  const health = {}
  const readJson = (f) => JSON.parse(toString($os.readFile(f)))
  const mtime = (f) => { try { return $os.stat(f).modTime().unixMilli() } catch (_) { return 0 } }
  try {
    const n = readJson(root + "/var/now.json")
    const sections = {}
    for (const k in n) {
      const v = n[k]
      if (v && typeof v === "object" && !Array.isArray(v) && ("fetched_at" in v || "ok" in v)) sections[k] = { ok: v.ok !== false, fetched_at: v.fetched_at || "" }
    }
    health.now = { found: true, updated_at: n.updated_at || "", sections: sections }
  } catch (_) {
    health.now = { found: false, updated_at: "", sections: {} }
  }
  for (const name of ["openalex", "github"]) {
    try {
      health[name] = { found: true, updated_at: readJson(root + "/var/" + name + ".json").updated_at || "" }
    } catch (_) {
      health[name] = { found: false, updated_at: "" }
    }
  }
  health.work = { written: mtime(root + "/releases/.work.json"), line: null }
  let stamps = []
  try {
    const rows = $app.findRecordsByFilter("publishes", "finished != ''", "-created", 20, 0).filter((r) => r)
    for (const r of rows) {
      const log = JSON.parse(r.getString("log") || "[]") || []
      const hit = log.filter((l) => l && /work\.json/.test(String(l.text || ""))).pop()
      if (hit) { health.work.line = { time: hit.time || "", text: String(hit.text) }; break }
    }
    const done = rows.find((r) => r.getString("kind") === "" || r.getString("kind") === "publish")
    if (done) {
      const checks = JSON.parse(done.getString("checks") || "{}") || {}
      stamps = (checks.warnings || []).filter((w) => /^(stamps|ducks):/.test(String(w)))
    }
  } catch (_) {}
  health.stamps = stamps
  const placeRelease = currentMain || currentBeta
  health.place = { release: placeRelease, at: placeRelease ? mtime(root + "/releases/" + placeRelease + "/data/place.json") : 0 }
  health.schedule = { active: "", last: 0, next: 0, failed: [] }
  // systemctl stops after 5 s and is cached 30 s per unit in production to avoid per-poll subprocess fan-out
  try {
    const unit = $os.getenv("HTB_SCHEDULE_UNIT") || "htb-schedule.timer"
    const useCache = !$os.getenv("HTB_PUBLISH_ROOT")
    const slot = "htb.station.schedule:" + unit
    let cached = null
    if (useCache) {
      try { cached = JSON.parse($app.store().get(slot) || "null") } catch (_) {}
    }
    if (useCache && cached && Date.now() - cached.at < 30000) {
      health.schedule.active = cached.active
      health.schedule.last = cached.last
      health.schedule.next = cached.next
    } else {
      const sh = 'export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"; exec timeout 5 systemctl --user show --timestamp=unix "$1" -p ActiveState -p LastTriggerUSec -p NextElapseUSecRealtime'
      const out = toString($os.cmd("sh", "-c", sh, "sh", unit).output())
      for (const line of out.split("\n")) {
        const i = line.indexOf("=")
        if (i < 0) continue
        const k = line.slice(0, i)
        const v = line.slice(i + 1).trim()
        if (k === "ActiveState") health.schedule.active = v
        const ms = /^@\d+$/.test(v) ? Number(v.slice(1)) * 1000 : 0 // --timestamp=unix: "@<seconds>"
        if (k === "LastTriggerUSec") health.schedule.last = ms
        if (k === "NextElapseUSecRealtime") health.schedule.next = ms
      }
      if (useCache) {
        try {
          $app.store().set(slot, JSON.stringify({
            at: Date.now(), active: health.schedule.active, last: health.schedule.last, next: health.schedule.next,
          }))
        } catch (_) {}
      }
    }
  } catch (_) {}
  try { health.schedule.failed = Object.keys(readJson(root + "/releases/.schedule-failed.json") || {}) } catch (_) {}

  return e.json(200, {
    backup: { found: found, lines: lines }, releases: releases, current: current,
    current_beta: currentBeta, current_main: currentMain, main_enabled: mainEnabled, publish: publish, head: head,
    health: health,
  })
}, $apis.requireAuth("_superusers", "editors"))

routerAdd("POST", "/api/rollback", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  const site = root + "/py/.venv/bin/site"
  const body = e.requestInfo().body || {}
  const release = body.release
  if (typeof release !== "string" || !/^\d{8}-\d{6}(-\d+)?$/.test(release)) {
    throw new BadRequestError("release must be a release folder name such as 20261203-073120")
  }
  const target = body.target === undefined || body.target === null ? "beta" : body.target
  if (target !== "beta" && target !== "main") throw new BadRequestError("target must be beta or main")
  try {
    $os.stat(root + "/releases/" + release)
  } catch (_) {
    throw new BadRequestError("release " + release + " is not on disk any more")
  }
  try {
    $os.stat(site)
  } catch (_) {
    throw new InternalServerError("The site CLI is missing: " + site)
  }

  const jobs = require(`${__hooks}/jobs_lib.js`)
  jobs.reap(root)
  if (jobs.locked(root)) throw new ApiError(409, "Another publish is already running.")
  const rec = new Record($app.findCollectionByNameOrId("publishes"))
  rec.set("started", new DateTime())
  rec.set("ok", false)
  rec.set("kind", "rollback")
  rec.set("release", release)
  $app.save(rec)
  jobs.start(root, "rollback", rec, ["rollback", release, "--publish-id", rec.id].concat(target === "main" ? ["--target", "main"] : []))

  return e.json(202, { id: rec.id })
}, $apis.requireAuth("_superusers", "editors"))

routerAdd("POST", "/api/promote", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  const site = root + "/py/.venv/bin/site"
  try {
    $os.stat(site)
  } catch (_) {
    throw new InternalServerError("The site CLI is missing: " + site)
  }
  const jobs = require(`${__hooks}/jobs_lib.js`)
  if (!jobs.mainEnabled()) throw new ApiError(409, "main is off: HTB_MAIN_ENABLED is not set in web.env")
  jobs.reap(root)
  if (jobs.locked(root)) throw new ApiError(409, "Another publish is already running.")
  const rec = new Record($app.findCollectionByNameOrId("publishes"))
  rec.set("started", new DateTime())
  rec.set("ok", false)
  rec.set("kind", "promote")
  $app.save(rec)
  jobs.start(root, "promote", rec, ["promote", "--publish-id", rec.id])

  return e.json(202, { id: rec.id })
}, $apis.requireAuth("_superusers", "editors"))
