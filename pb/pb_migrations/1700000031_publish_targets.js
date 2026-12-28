/// <reference path="../pb_data/types.d.ts" />
// Two deploy targets (crossover plan R8, 2026-12-05): beta.htunteza.com and htunteza.com.
// - publishes.kind gets "promote": `site promote` deploys beta's live release to main, no rebuild.
// - publishes.targets: what happened per target, {"beta": {...}, "main": {...}}, each
//   {state: "ok" | "failed" | "skipped", release, previous, note}. A publish whose beta deploy
//   worked and whose main deploy failed is ok=true with targets.main.state "failed" (a partial
//   failure; py/htb/publish/run.py). Empty for older rows.

migrate((app) => {
  const publishes = app.findCollectionByNameOrId("publishes")
  const kind = publishes.fields.getByName("kind")
  if (kind.values.indexOf("promote") < 0) kind.values = ["publish", "rollback", "promote"]
  publishes.fields.add(new JSONField({ name: "targets", maxSize: 20000 }))
  app.save(publishes)
}, (app) => {
  // promote rows would fail the narrower select: they become plain publishes rows ("" kind)
  for (const r of app.findRecordsByFilter("publishes", "kind = 'promote'", "", 0, 0)) {
    if (!r) continue
    r.set("kind", "")
    app.save(r)
  }
  const publishes = app.findCollectionByNameOrId("publishes")
  publishes.fields.getByName("kind").values = ["publish", "rollback"]
  publishes.fields.removeByName("targets")
  app.save(publishes)
})
