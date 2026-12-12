/// <reference path="../pb_data/types.d.ts" />
// Admin UX redesign (2026-12-03), decision Q1: one request for everything that waits
// for the next publish.
//   GET /api/pending  -> superuser or editor, read-only:
//     {count: number of pending records,
//      items: [{coll, rec}]   every record with pending = true or unpublish = true in the
//                             content collections, newest change first; rec is the full
//                             record, as the REST API returns it to an editor,
//      scheduled: [{coll, id, label, publish_at, status}]
//                             posts and works with a "Publish at" time, soonest first;
//                             status "New" (never live), "Changed" (live) or "Leaving"
//                             (removal waits); label = url, else title}
// The query runs inside PocketBase, so it costs one request instead of twelve. It also
// avoids the random 0-500 ms delay that PocketBase adds to an empty filtered list
// for a REST client.
// The content list is the same as CONTENT in py/htb/publish/run.py.
// Handlers run in separate JS runtimes: keep every constant inside the handler.

routerAdd("GET", "/api/pending", (e) => {
  const CONTENT = [
    "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
    "blood_centres", "institutions", "researchers", "profile", "settings",
  ]
  const items = []
  for (const coll of CONTENT) {
    const recs = $app.findRecordsByFilter(coll, "pending = true || unpublish = true", "-updated", 0, 0)
    for (const rec of recs) {
      if (rec) items.push({ coll: coll, rec: rec, updated: rec.getString("updated") })
    }
  }
  items.sort((a, b) => (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0))

  const scheduled = []
  for (const coll of ["posts", "works"]) {
    const recs = $app.findRecordsByFilter(coll, "publish_at != ''", "publish_at", 0, 0)
    for (const rec of recs) {
      if (!rec) continue
      let status = "Changed"
      if (rec.getBool("unpublish")) status = "Leaving"
      else if (rec.get("published") === null || rec.getString("published") === "null" || rec.getString("published") === "") status = "New"
      scheduled.push({
        coll: coll,
        id: rec.id,
        label: rec.getString("url") || rec.getString("title"),
        publish_at: rec.getString("publish_at"),
        status: status,
      })
    }
  }
  scheduled.sort((a, b) => (a.publish_at < b.publish_at ? -1 : a.publish_at > b.publish_at ? 1 : 0))

  return e.json(200, {
    count: items.length,
    items: items.map((it) => ({ coll: it.coll, rec: it.rec })),
    scheduled: scheduled,
  })
}, $apis.requireAuth("_superusers", "editors"))
