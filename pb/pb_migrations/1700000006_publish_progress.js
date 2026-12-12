/// <reference path="../pb_data/types.d.ts" />
// Publish progress (owner, 2026-12-03): py/htb/publish/progress.py fills these
// while a publish runs; the admin Publish screen shows them.
// - publishes.step: the step key (collect, cv, build, a check name, commit, swap,
//   restart, done; on failure the step that failed, or lock / only)
// - publishes.progress: 0-100; 100 only after a successful publish
// - publishes.log: the last 50 lines as [{time, text}]

migrate((app) => {
  const c = app.findCollectionByNameOrId("publishes")
  c.fields.add(new TextField({ name: "step", max: 200 }))
  c.fields.add(new NumberField({ name: "progress", min: 0, max: 100 }))
  c.fields.add(new JSONField({ name: "log", maxSize: 1 << 20 }))
  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("publishes")
  for (const f of ["step", "progress", "log"]) c.fields.removeByName(f)
  app.save(c)
})
