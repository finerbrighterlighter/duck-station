/// <reference path="../pb_data/types.d.ts" />
// Admin UX redesign (2026-12-03), decision Q1 part 3: faster loads for the admin.
// One global middleware:
//   GET /                     -> 302 to /admin/ (the public origin showed a 404 there).
//   GET /admin/* and /api/*   -> gzip when the browser accepts it (PocketBase's own
//                                $apis.gzip()). Not for /api/realtime (the live event
//                                stream), /api/files/ (images, already compressed)
//                                or /api/backups/ (zip files).
//   GET /admin/assets/<file>  -> Cache-Control: public, max-age=31536000, immutable,
//                                only when the file exists (Vite puts a content hash
//                                in these names, so a new build has new names).
//   GET /admin, /admin/, /admin/index.html -> Cache-Control: no-cache (the browser
//                                checks for a new build on every visit).
// /_/ (the PocketBase dashboard) and every other route are not changed.
// HTB_PUBLIC_DIR (tests only) replaces the public folder (default pb/pb_public, as
// in ops/htb-pocketbase.service).
// Handlers run in separate JS runtimes: keep every constant inside the handler.

routerUse((e) => {
  const method = e.request.method
  if (method !== "GET" && method !== "HEAD") return e.next()
  const p = e.request.url.path

  if (p === "/") return e.redirect(302, "/admin/")

  const admin = p === "/admin" || p.indexOf("/admin/") === 0
  if (admin) {
    if (p === "/admin" || p === "/admin/" || p === "/admin/index.html") {
      e.response.header().set("Cache-Control", "no-cache")
    } else if (p.indexOf("/admin/assets/") === 0 && p.indexOf("..") < 0) {
      const pub = $os.getenv("HTB_PUBLIC_DIR") || $filepath.dir(__hooks) + "/pb_public"
      try {
        if (!$os.stat(pub + p).isDir()) {
          e.response.header().set("Cache-Control", "public, max-age=31536000, immutable")
        }
      } catch (_) {
        // no such file: no long cache, so a later build can still fill this name
      }
    }
  }

  const api = p.indexOf("/api/") === 0 &&
    p.indexOf("/api/realtime") !== 0 && p.indexOf("/api/files/") !== 0 && p.indexOf("/api/backups") !== 0
  if (method === "GET" && (admin || api)) return $apis.gzip().func(e)
  return e.next()
})
