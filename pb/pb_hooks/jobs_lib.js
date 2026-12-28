// Publish and rollback jobs for publish.pb.js and station.pb.js. Plain CommonJS: the pure
// parts (jobArgv, deadRows) also run in the vitest unit tests (admin/test/jobs-lib.test.ts).
//
// start(): `site <args>` runs as its own transient systemd user unit htb-publish-<row id> in
// agents.slice, at nice 19 and idle I/O, so a PocketBase restart never stops a publish.
// Its output goes to releases/logs/<kind>-<row id>.log; `journalctl --user -u 'htb-publish-*'`
// shows each unit's start and end.
// reap(): a `publishes` row with no `finished`, older than SAFE_AGE_MS, whose job does not hold
// releases/.lock (htb.publish.swap.lock writes "<pid> <row id>" there) gets finished=now,
// ok=false and the STOPPED line. A live job takes the lock within seconds of its row and
// holds it to the end (a rollback also while it uploads the release to the Worker).

"use strict"

const SAFE_AGE_MS = 3 * 60 * 1000
const STOPPED = "stopped: the publish process ended without finishing"

/** The systemd-run argv that starts `<root>/py/.venv/bin/site <args>` for publishes row `id`. */
function jobArgv(root, kind, id, args) {
  const log = root + "/releases/logs/" + kind + "-" + id + ".log"
  return [
    "systemd-run", "--user", "--quiet", "--collect", "--unit=htb-publish-" + id, "--slice=agents.slice",
    "--nice=19", "--property=IOSchedulingClass=idle", "--working-directory=" + root,
    "--property=StandardOutput=truncate:" + log,
    "--property=StandardError=append:" + log,
    root + "/py/.venv/bin/site",
  ].concat(args)
}

/** True when releases/.lock names a currently running PID. */
function locked(root) {
  let lock = ""
  try { lock = toString($os.readFile(root + "/releases/.lock")).trim() } catch (_) { return false }
  if (!lock) return false
  const [pid] = lock.split(/\s+/)
  if (!/^\d+$/.test(pid)) return false
  try {
    $os.stat("/proc/" + pid)
    return true
  } catch (_) {
    return false
  }
}

/** Ids of the rows (each {id, started: ms}) whose job is gone. lockText is releases/.lock;
 *  alive(pid) says whether that process still runs. */
function deadRows(rows, lockText, alive, nowMs) {
  const [pid, owner] = String(lockText || "").trim().split(/\s+/)
  return rows
    .filter((r) => nowMs - r.started > SAFE_AGE_MS && !(owner === r.id && alive(pid)))
    .map((r) => r.id)
}

const ms = (pbDate) => new Date(String(pbDate).replace(" ", "T")).getTime()

/** Finish one `publishes` record as failed, with `text` as its last log line. */
function fail(rec, text) {
  const log = JSON.parse(rec.getString("log") || "[]") || []
  log.push({ time: new DateTime().string(), text: text })
  rec.set("finished", new DateTime())
  rec.set("ok", false)
  const kind = rec.getString("kind")
  rec.set("checks", { [kind === "rollback" || kind === "promote" ? kind : "build"]: [text] })
  rec.set("log", log)
  $app.save(rec)
}

/** Start the job for the saved `publishes` record `rec`. A failed start finishes the row and throws. */
function start(root, kind, rec, args) {
  try {
    $os.mkdirAll(root + "/releases/logs", 0o755)
    // XDG_RUNTIME_DIR finds the user manager: PocketBase under systemd has it, a test PocketBase may not
    const sh = 'export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"; exec "$@"'
    $os.cmd("sh", "-c", sh, "sh", ...jobArgv(root, kind, rec.id, args)).run()
  } catch (err) {
    fail(rec, "could not start the " + kind + ": " + err)
    throw new InternalServerError("could not start the " + kind + ": " + err)
  }
}

/** Mark the rows whose job ended without finishing (see the top of this file). */
function reap(root) {
  try {
    const rows = $app.findRecordsByFilter("publishes", "finished = ''", "", 50, 0).filter((r) => r)
    let lock = ""
    try {
      lock = toString($os.readFile(root + "/releases/.lock"))
    } catch (_) {}
    const alive = (pid) => {
      try {
        $os.stat("/proc/" + pid)
        return true
      } catch (_) {
        return false
      }
    }
    const items = rows.map((r) => ({ id: r.id, started: ms(r.getString("started") || r.getString("created")) }))
    const dead = deadRows(items, lock, alive, Date.now())
    for (const r of rows) if (dead.indexOf(r.id) >= 0) fail(r, STOPPED)
  } catch (err) {
    console.warn("publishes reaper: " + err) // never blocks the request that called it
  }
}

/** HTB_MAIN_ENABLED as py/htb/publish/deploy.py main_enabled reads it: the environment (empty =
 *  unset), else the line in web.env ($HTB_WEB_ENV or ~/.config/duck_station/web.env). */
function mainEnabled() {
  let flag = $os.getenv("HTB_MAIN_ENABLED")
  if (!flag) {
    try {
      const env = $os.getenv("HTB_WEB_ENV") || $os.getenv("HOME") + "/.config/duck_station/web.env"
      for (const line of toString($os.readFile(env)).split("\n")) {
        const m = line.trim().replace(/^export\s+/, "").match(/^HTB_MAIN_ENABLED\s*=\s*['"]?([^'"]*)['"]?\s*$/)
        if (m) flag = m[1]
      }
    } catch (_) {}
  }
  return ["1", "true", "yes", "on"].indexOf(String(flag || "").trim().toLowerCase()) >= 0
}

module.exports = { SAFE_AGE_MS, STOPPED, jobArgv, deadRows, locked, start, reap, mainEnabled }
