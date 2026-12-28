/// <reference path="../pb_data/types.d.ts" />
// Streamline 2026-12-08 (audit C Q3, Q7): two read-only questions the admin asks the site CLI.
//   GET /api/why/{id}  -> superuser or editor: `site why <id> --json` (py/htb/cli/why.py), the first
//                         cause why the item is not on the site: {id, coll, label, causes: [{code, text}]}.
//   GET /api/weight    -> superuser or editor: `site weight --json` (py/htb/cli/weight.py), the page
//                         weight of the public site's release against the publish budgets (main's
//                         release when main is on, as /api/station; else beta's; no release or a
//                         missing release folder: an empty answer):
//                         {release, budgets, home: {url, bytes}, posts: {url: bytes}, heaviest_post}.
//                         Kept per release in the app store: a release never changes after its publish.
// Both only read (the CLI lists records and reads releases/ and var/). HTB_PUBLISH_ROOT (tests only)
// replaces the project root, as in publish.pb.js; the CLI gets it as HTB_ROOT (its data root).
// Each CLI call stops after 10 s (`timeout`, as preview.pb.js): a stuck call answers 504, not a hung request.
// Handlers run in separate JS runtimes: compute paths inside each handler.

routerAdd("GET", "/api/why/{id}", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  const id = e.request.pathValue("id")
  if (!/^[a-z0-9]{15}$/.test(id)) throw new BadRequestError("not an item ID: " + id)
  const site = root + "/py/.venv/bin/site"
  try {
    $os.stat(site)
  } catch (_) {
    throw new InternalServerError("The site CLI is missing: " + site)
  }
  const CONTENT = [
    "works", "posts", "pages", "cv_entries", "researchers", "institutions",
    "blood_centres", "tiles", "profile", "settings", "redirects", "files",
  ]
  let coll = ""
  for (const c of CONTENT) {
    try {
      $app.findRecordById(c, id)
      coll = c
      break
    } catch (_) {}
  }
  let out = ""
  try {
    const sh = coll
      ? 'HTB_ROOT="$1" exec timeout 10 "$2" why "$3" --coll "$4" --json'
      : 'HTB_ROOT="$1" exec timeout 10 "$2" why "$3" --json'
    const args = coll ? [root, site, id, coll] : [root, site, id]
    out = toString($os.cmd("sh", "-c", sh, "sh", ...args).output())
    return e.json(200, JSON.parse(out))
  } catch (err) {
    if (/exit status 124/.test(String(err))) return e.json(504, { status: 504, message: "The check took too long and was stopped. Try again later.", data: {} })
    throw new InternalServerError("site why failed: " + err)
  }
}, $apis.requireAuth("_superusers", "editors"))

routerAdd("GET", "/api/weight", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  const site = root + "/py/.venv/bin/site"
  const empty = { release: "", budgets: {}, home: null, posts: {}, heaviest_post: null }
  const names = require(`${__hooks}/jobs_lib.js`).mainEnabled() ? ["current-main"] : ["current-beta", "current"]
  let release = ""
  try {
    const dir = $os.openRoot(root + "/releases")
    try {
      for (const name of names) {
        try { release = $filepath.base(dir.readlink(name)); break } catch (_) {}
      }
    } finally {
      dir.close()
    }
  } catch (_) {}
  if (!release) return e.json(200, empty)
  try {
    if (!$os.stat(root + "/releases/" + release).isDir()) return e.json(200, empty)
  } catch (_) {
    return e.json(200, empty) // the link points to a release folder that is gone
  }
  const key = "htb.weight." + release
  const kept = $app.store().get(key)
  if (kept) return e.json(200, JSON.parse(kept))
  try {
    $os.stat(site)
  } catch (_) {
    throw new InternalServerError("The site CLI is missing: " + site)
  }
  try {
    const out = toString($os.cmd("sh", "-c", 'HTB_ROOT="$1" exec timeout 10 "$2" weight --json --release "$3"', "sh", root, site, release).output())
    const w = JSON.parse(out)
    $app.store().set(key, JSON.stringify(w))
    return e.json(200, w)
  } catch (err) {
    if (/exit status 124/.test(String(err))) return e.json(504, { status: 504, message: "The page weight check took too long and was stopped. Try again later.", data: {} })
    throw new InternalServerError("site weight failed: " + err)
  }
}, $apis.requireAuth("_superusers", "editors"))
