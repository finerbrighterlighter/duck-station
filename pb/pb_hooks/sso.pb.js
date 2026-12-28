/// <reference path="../pb_data/types.d.ts" />
// Single sign-on (owner request, 2026-12-03: "Hiding admin behind access is okay for me").
//   GET /api/sso -> 200 {token, record}: an auth token of the owner's `editors` record
//                   (never a superuser), when the request proves the owner's identity.
//                   401 otherwise. The rules are in sso_lib.js:
//                   A. Cloudflare Access JWT (web-admin.htunteza.com), RS256 signature
//                      verified here against the team keys, then aud, iss, exp, nbf, email;
//                   B. Tailscale-User-Login from `tailscale serve` (the tailnet host :8443),
//                      only when the request carries no Cloudflare header.
// Config: <pb_data>/sso.json (not in git; not secret). No file: SSO is off (401).
//   {"team": "<access-team>", "aud": "<audTag of the web-admin Access app>",
//    "emails": ["<owner email in Access>"], "tailnet_logins": ["<owner tailnet login>"],
//    "editor": "<email of the editors record to sign in>"}
// The Access public keys are cached in the app store for 1 hour; an unknown key id fetches
// them again (at most once a minute). Rate limit: the "/api/sso" rule (migration 14).
// Handlers run in separate JS runtimes: everything is loaded inside the handler.

routerAdd("POST", "/api/sso", (e) => {
  const lib = require(`${__hooks}/sso_lib.js`)

  let cfg = null
  try {
    cfg = JSON.parse(toString($os.readFile($app.dataDir() + "/sso.json")))
  } catch (_) {
    cfg = null
  }

  const now = () => Math.floor(Date.now() / 1000)
  const keys = (refresh) => {
    const url = (cfg && cfg.certs_url) || "https://" + cfg.team + ".cloudflareaccess.com/cdn-cgi/access/certs"
    const slot = "htb.sso.jwks:" + url
    let cached = null
    try { cached = JSON.parse($app.store().get(slot) || "null") } catch (_) {}
    const age = cached ? now() - cached.at : Infinity
    if (cached && (refresh ? age < 60 : age < 3600)) return cached.keys
    try {
      const res = $http.send({ url: url, method: "GET", timeout: 10 })
      if (res.statusCode === 200 && res.json && Array.isArray(res.json.keys)) {
        $app.store().set(slot, JSON.stringify({ at: now(), keys: res.json.keys }))
        return res.json.keys
      }
      $app.logger().warn("sso: key fetch failed", "status", res.statusCode)
    } catch (err) {
      $app.logger().warn("sso: key fetch failed", "error", String(err))
    }
    return cached ? cached.keys : []
  }

  const verifyTailnetPeer = (ip, login) => {
    try {
      const out = toString($os.cmd("timeout", "3", "tailscale", "whois", "--json", ip).output())
      const info = JSON.parse(out)
      const tags = (info && info.Node && info.Node.Tags) || []
      if (Array.isArray(tags) && tags.length > 0) return "tagged device"
      const who = String((info && info.UserProfile && info.UserProfile.LoginName) || "").trim().toLowerCase()
      if (!who || who !== login) return "tailnet peer does not match login"
      return ""
    } catch (_) {
      return "could not verify tailnet peer"
    }
  }

  const h = (name) => e.request.header.get(name) || ""
  const d = lib.decide(h, e.realIP(), cfg, {
    now: now,
    sha256hex: (t) => $security.sha256(t),
    keys: keys,
    verifyTailnetPeer: verifyTailnetPeer,
  })
  if (!d.ok) {
    $app.logger().info("sso: refused", "reason", d.reason, "ip", e.realIP())
    throw new UnauthorizedError("Single sign-on did not recognise you: " + d.reason + ".")
  }

  let rec
  try {
    rec = $app.findAuthRecordByEmail("editors", cfg.editor)
  } catch (_) {
    throw new UnauthorizedError("Single sign-on has no editor account to sign in.")
  }
  $app.logger().info("sso: signed in", "via", d.via, "who", d.who, "ip", e.realIP())
  return $apis.recordAuthResponse(e, rec, "sso", { via: d.via })
})

// Pocket ID (OAuth2 provider "oidc" on `editors`, set by ops/sso_setup.py). Only the owner's
// Pocket ID account signs in, and only as the one editor in sso.json: no sign-ups.
//   sso.json "pocketid_subs": the Pocket ID user ids (the OIDC `sub`) allowed in;
//   "pocketid_group": when the provider sends a `groups` claim, it must hold this group
//   (the Pocket ID client is also restricted to that group).
// The first sign-in links the Pocket ID account to the editor (PocketBase stores the link in
// _externalAuths); a Pocket ID email never matches or creates a record by itself.
onRecordAuthWithOAuth2Request((e) => {
  if (e.providerName !== "oidc") {
    $app.logger().info("oauth2: refused provider", "provider", e.providerName)
    throw new ForbiddenError("This sign-in provider is not allowed.")
  }
  let cfg = null
  try { cfg = JSON.parse(toString($os.readFile($app.dataDir() + "/sso.json"))) } catch (_) {}
  const user = e.oAuth2User || {}
  const subs = (cfg && cfg.pocketid_subs) || []
  if (!cfg || !cfg.editor || subs.indexOf(user.id) < 0) {
    $app.logger().info("oauth2: refused", "provider", e.providerName, "sub", user.id || "")
    throw new ForbiddenError("This account cannot sign in to the admin.")
  }
  const raw = user.rawUser || {}
  if (cfg.pocketid_group && (!Array.isArray(raw.groups) || raw.groups.indexOf(cfg.pocketid_group) < 0)) {
    throw new ForbiddenError("This account is not in the admin group.")
  }
  const editor = $app.findAuthRecordByEmail("editors", cfg.editor)
  if (e.record && e.record.id !== editor.id) throw new ForbiddenError("This account is linked to another editor.")
  e.record = editor
  e.isNewRecord = false
  e.createData = {}
  return e.next()
}, "editors")
