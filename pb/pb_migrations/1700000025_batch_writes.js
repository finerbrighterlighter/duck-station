/// <reference path="../pb_data/types.d.ts" />
// Batch writes on (Phase 0 bug 8, 2026-12-04): the work editor makes the new people of an
// author list in one /api/batch request (one transaction) instead of one POST each.
// The collection rules still apply to each request of a batch. The admin falls back to
// one request each when batches are off, so this migration is safe to undo.
// Undo: batches off again (the previous state).

migrate((app) => {
  const s = app.settings()
  s.batch.enabled = true
  s.batch.maxRequests = 100
  s.batch.timeout = 10
  s.batch.maxBodySize = 0 // the default (128 MB)
  app.save(s)
}, (app) => {
  const s = app.settings()
  s.batch.enabled = false
  app.save(s)
})
