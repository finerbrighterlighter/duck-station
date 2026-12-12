/// <reference path="../pb_data/types.d.ts" />
// Thanks removed as a concept (owner, 2026-12-03): delete the public `thanks`
// counter collection. Its hook (pb_hooks/thanks.pb.js) is gone too.

migrate((app) => {
  try {
    app.delete(app.findCollectionByNameOrId("thanks"))
  } catch (_) {}
}, (app) => {
  // No down step: the thanks counter does not come back.
})
