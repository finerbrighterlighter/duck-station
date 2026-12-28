/// <reference path="../pb_data/types.d.ts" />
// Live tile data for the admin Home board (2026-12-03): the board draws Listening, Watching,
// Reading and Photos with the same data as the site.
//   GET /api/now -> superuser or editor, read-only: now.json (<root>/var/now.json, the copy of
//                   now.htunteza.com/now.json that ops/now_mirror.sh keeps) as it is; {} before the first copy.
// The site reads now.json from its own address, which the admin (another origin) cannot fetch.
// HTB_PUBLISH_ROOT (tests only) replaces the project root, as in publish.pb.js.
routerAdd("GET", "/api/now", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  try {
    return e.json(200, JSON.parse(toString($os.readFile(root + "/var/now.json"))))
  } catch (_) {
    return e.json(200, {})
  }
}, $apis.requireAuth("_superusers", "editors"))

// Tile templates step 5 (2026-12-04), source changed 2026-12-05 (plan 2026-12-05-hugo-tiles H9): the
// citation counts the build uses, for the Cited by, Citations by year and Featured paper tiles on the board.
//   GET /api/citations -> superuser or editor, read-only: {fetched_at, counts: {doi: n}, author_id, years_all}
//                         from <root>/var/openalex.json (the mirror of now.htunteza.com/openalex.json that
//                         ops/now_mirror.sh keeps); {fetched_at: "", counts: {}} before the first copy.
//   GET /api/github    -> superuser or editor, read-only: <root>/var/github.json as it is; {} before the first copy.
routerAdd("GET", "/api/citations", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  try {
    const c = JSON.parse(toString($os.readFile(root + "/var/openalex.json")))
    const counts = {}
    const per = (c && typeof c.per_work === "object" && c.per_work) || {}
    for (const k in per) {
      const w = per[k]
      const n = w && typeof w.citing_count === "number" ? w.citing_count : (Number(w && w.cited_by_count) || 0)
      if (w && w.doi) counts[String(w.doi).toLowerCase()] = Math.max(counts[String(w.doi).toLowerCase()] || 0, n)
    }
    return e.json(200, { fetched_at: (c && c.updated_at) || "", counts: counts, author_id: (c && c.author_id) || "",
      years_all: (c && Array.isArray(c.years_all) && c.years_all) || [] })
  } catch (_) {
    return e.json(200, { fetched_at: "", counts: {} })
  }
}, $apis.requireAuth("_superusers", "editors"))

routerAdd("GET", "/api/github", (e) => {
  const root = $os.getenv("HTB_PUBLISH_ROOT") || $filepath.dir($filepath.dir(__hooks))
  try {
    return e.json(200, JSON.parse(toString($os.readFile(root + "/var/github.json"))))
  } catch (_) {
    return e.json(200, {})
  }
}, $apis.requireAuth("_superusers", "editors"))
