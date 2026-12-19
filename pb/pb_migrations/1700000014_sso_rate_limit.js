/// <reference path="../pb_data/types.d.ts" />
// Single sign-on (2026-12-03): GET /api/sso hands out a login, so it gets the same limit
// as the other login routes ("*:auth"): 10 a minute per client IP. 127.0.0.1 stays excluded
// (1700000009_rate_limits.js); tailnet and tunnel requests carry X-Forwarded-For.
// Undo: the rule is removed.

const RULE = { label: "/api/sso", audience: "", duration: 60, maxRequests: 10 }

migrate((app) => {
  const s = app.settings()
  const rules = (s.rateLimits.rules || []).filter((r) => r.label !== RULE.label)
  rules.unshift(RULE)
  s.rateLimits.rules = rules
  app.save(s)
}, (app) => {
  const s = app.settings()
  s.rateLimits.rules = (s.rateLimits.rules || []).filter((r) => r.label !== RULE.label)
  app.save(s)
})
