/// <reference path="../pb_data/types.d.ts" />
// Group A fix: delete the default `users` auth collection.
// It allowed public sign-up; a signed-up user then passed the guest rule
// with a token. Only `editors` and superusers may sign in.

migrate((app) => {
  try {
    app.delete(app.findCollectionByNameOrId("users"))
  } catch (_) {}
}, (app) => {
  // No down step: the beta never needs public sign-up back.
})
