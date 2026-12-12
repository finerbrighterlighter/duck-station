/// <reference path="../pb_data/types.d.ts" />
// Rate limits on (admin upgrade, Round A item 7, 2026-12-03).
// - Logins: 10 a minute per IP (auth-with-password, OAuth2, OTP: the "*:auth" tag).
// - Writes are generous (the admin saves several records per action); reads stay wide.
// - 127.0.0.1 and ::1 are excluded: the `site` CLI, the publish hook (POST /api/publish
//   runs `site publish` on this machine) and the test instances must never hit a limit.
// - The client IP comes from X-Forwarded-For (rightmost value, set by tailscale serve),
//   so requests over the tailnet are limited per real client and cannot spoof 127.0.0.1.
//   This was already the live setting; the migration makes it part of the schema.
// Undo: limits off again (the previous live state).

const RULES = [
  { label: "*:auth", audience: "", duration: 60, maxRequests: 10 },
  { label: "*:requestOTP", audience: "", duration: 60, maxRequests: 5 },
  { label: "*:requestPasswordReset", audience: "", duration: 60, maxRequests: 5 },
  { label: "*:create", audience: "", duration: 10, maxRequests: 60 },
  { label: "*:update", audience: "", duration: 10, maxRequests: 120 },
  { label: "*:delete", audience: "", duration: 10, maxRequests: 60 },
  { label: "/api/batch", audience: "", duration: 1, maxRequests: 5 },
  { label: "/api/", audience: "", duration: 10, maxRequests: 600 },
]

migrate((app) => {
  const s = app.settings()
  s.trustedProxy.headers = ["X-Forwarded-For"]
  s.trustedProxy.useLeftmostIP = false
  s.rateLimits.enabled = true
  s.rateLimits.excludedIPs = ["127.0.0.1", "::1"]
  s.rateLimits.rules = RULES
  app.save(s)
}, (app) => {
  const s = app.settings()
  s.rateLimits.enabled = false
  s.rateLimits.excludedIPs = []
  app.save(s)
})
