/// <reference path="../pb_data/types.d.ts" />
// Round E / UX redesign Q8: "Preview" builds the real page from an unsaved form.
//   POST /api/preview  -> superuser or editor. Body {coll, id, fields}:
//                         coll = posts | works | pages, id = record id or null (new),
//                         fields = the form as record fields. Runs `site preview`
//                         (py/htb/preview.py) and waits for it (a few seconds).
//                         200 {url, path, ms}: url = /api/preview/<token><page path>.
//                         409 when a preview or a publish runs (one build at a time).
//   GET /api/preview/{token}/{path...} -> the built files. No login: the token in the
//                         URL is the key (an iframe cannot send the auth header).
//                         Only the newest preview exists; it expires after 30 minutes.
//                         Served with noindex, no-store and a sandbox CSP, so the page
//                         cannot read the admin's login in the browser.
// Nothing here publishes: the files live in <root>/var/preview/ (not in git).
// HTB_PUBLISH_ROOT (tests only) replaces the project root, as in publish.pb.js.
// PB_URL (optional) is the PocketBase address the build reads (default 127.0.0.1:8090).
// Handlers run in separate JS runtimes: compute paths inside each handler.

routerAdd("POST", "/api/preview", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  const site = root + "/py/.venv/bin/site"
  try {
    $os.stat(site)
  } catch (_) {
    throw new InternalServerError("The site CLI is missing: " + site)
  }

  const body = e.requestInfo().body || {}
  const coll = body.coll
  if (["posts", "works", "pages"].indexOf(coll) < 0) throw new BadRequestError("coll must be posts, works or pages")
  const id = body.id === undefined || body.id === null || body.id === "" ? null : body.id
  if (id !== null && (typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id))) throw new BadRequestError("not a record id: " + id)
  const fields = body.fields
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new BadRequestError("fields must be an object")
  const collection = $app.findCollectionByNameOrId(coll)

  const dir = root + "/var/preview"
  $os.mkdirAll(dir, 0o755)
  const token = $security.randomString(32)
  const req = dir + "/req-" + token + ".json"
  $os.writeFile(req, JSON.stringify({ coll: coll, id: id, collectionId: collection.id, fields: fields }), 0o600)

  // sh always exits 0, so the output survives a failed build; the exit code is the last line
  const script =
    'cd "$1" && timeout 180 nice -n 19 "$2" preview --root "$1" --request "$3" --token "$4" ${5:+--pb-url "$5"} 2>&1; echo "__exit $?"'
  let text = ""
  try {
    text = toString($os.cmd("sh", "-c", script, "sh", root, site, req, token, $os.getenv("PB_URL") || "").combinedOutput())
  } finally {
    try { $os.remove(req) } catch (_) {}
  }
  const lines = text.trim().split("\n")
  const m = /^__exit (\d+)$/.exec(lines[lines.length - 1] || "")
  const code = m ? parseInt(m[1], 10) : -1
  const rest = lines.slice(0, -1).join("\n").trim()

  if (code === 0) {
    let res = null
    try { res = JSON.parse(lines[lines.length - 2]) } catch (_) {}
    if (res && typeof res.path === "string") {
      return e.json(200, { url: "/api/preview/" + token + res.path, path: res.path, ms: res.ms })
    }
  }
  const msg = rest.replace(/^site: /, "") || "The preview build stopped (exit " + code + ")."
  if (msg.indexOf("busy:") === 0) return e.json(409, { status: 409, message: msg.slice(5).trim(), data: {} })
  if (code === 124) return e.json(504, { status: 504, message: "The preview build took too long and was stopped.", data: {} })
  return e.json(500, { status: 500, message: msg.slice(-1500), data: {} })
}, $apis.requireAuth("_superusers", "editors"))

routerAdd("GET", "/api/preview/{token}/{path...}", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  const token = e.request.pathValue("token")
  const gone = "This preview is gone. Build a new one in the admin."
  if (!/^[A-Za-z0-9]{24,64}$/.test(token)) throw new NotFoundError(gone)
  const dir = root + "/var/preview/" + token
  let info = null
  try {
    info = $os.stat(dir)
  } catch (_) {
    throw new NotFoundError(gone)
  }
  if (!info.isDir() || Date.now() - info.modTime().unixMilli() > 30 * 60 * 1000) throw new NotFoundError(gone)

  const h = e.response.header()
  h.set("X-Robots-Tag", "noindex, nofollow")
  h.set("Cache-Control", "no-store")
  h.set("Referrer-Policy", "no-referrer")
  // an opaque origin: the page runs its scripts but cannot touch the admin (same host)
  h.set("Content-Security-Policy", "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox")
  // $os.dirFS + $apis.static: index.html for folders, content types, no ".." paths
  return $apis.static($os.dirFS(dir), false)(e)
})
