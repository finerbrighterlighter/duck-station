// Single sign-on rules for GET /api/sso (sso.pb.js). Plain CommonJS with no PocketBase
// globals, so the same file runs in the hook (goja) and in the vitest unit tests (node).
//
// Two ways in, tried in this order:
//   A. Cloudflare Access: the header Cf-Access-Jwt-Assertion holds an RS256 JWT. The hook
//      verifies the signature against the team's public keys (JWKS), then aud, iss, exp,
//      nbf and the email. A request that carries any Cloudflare header (the JWT, Cf-Ray,
//      Cf-Connecting-Ip) is judged by path A only.
//   B. Tailnet: `tailscale serve` sets Tailscale-User-Login to the login of the person who
//      owns the calling device (it removes a client-sent copy and sets nothing for tagged
//      devices). The login must be in the config, and the client address (rightmost
//      X-Forwarded-For, which tailscale serve sets) must be a tailnet address.
// Everything else (loopback with no identity, unknown people) is refused.
//
// Config (sso.json in pb_data, see sso.pb.js):
//   { "team": "<access-team>", "aud": "<Access app audTag>", "emails": ["owner@…"],
//     "tailnet_logins": ["owner@…"], "editor": "<email of the editors record>",
//     "certs_url": "(optional, tests only)" }

"use strict"

// ------------------------------------------------------------------ bytes and numbers

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

/** base64url (or base64) text -> array of byte values. Throws on a bad character. */
function b64urlBytes(s) {
  s = String(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  const out = []
  let buf = 0
  let bits = 0
  for (let i = 0; i < s.length; i++) {
    const v = B64.indexOf(s[i])
    if (v < 0) throw new Error("bad base64url")
    buf = (buf << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buf >> bits) & 0xff)
    }
  }
  return out
}

/** base64url text -> string (each byte one char; JWT JSON parts are UTF-8). */
function b64urlText(s) {
  const bytes = b64urlBytes(s)
  let pct = ""
  for (const b of bytes) pct += "%" + (b < 16 ? "0" : "") + b.toString(16)
  return decodeURIComponent(pct)
}

function bytesToBig(bytes) {
  let hex = ""
  for (const b of bytes) hex += (b < 16 ? "0" : "") + b.toString(16)
  return BigInt("0x" + (hex || "0"))
}

function modPow(base, exp, mod) {
  let r = BigInt(1)
  base %= mod
  while (exp > BigInt(0)) {
    if (exp & BigInt(1)) r = (r * base) % mod
    exp >>= BigInt(1)
    base = (base * base) % mod
  }
  return r
}

// DER prefix of DigestInfo for SHA-256 (RFC 8017, section 9.2, note 1)
const SHA256_PREFIX = "3031300d060960864801650304020105000420"

/**
 * RSASSA-PKCS1-v1_5 with SHA-256. `sha256hex(text)` hashes the ASCII signing input.
 * True only when sig^e mod n equals the full expected encoded message.
 */
function verifyRS256(signingInput, sigB64, jwk, sha256hex) {
  if (!jwk || jwk.kty !== "RSA" || !jwk.n || !jwk.e) return false
  const nBytes = b64urlBytes(jwk.n)
  while (nBytes.length && nBytes[0] === 0) nBytes.shift()
  const k = nBytes.length
  if (k < 256) return false // under 2048 bits
  const n = bytesToBig(nBytes)
  const e = bytesToBig(b64urlBytes(jwk.e))
  const sig = b64urlBytes(sigB64)
  if (sig.length !== k) return false
  const s = bytesToBig(sig)
  if (s >= n) return false
  let m = modPow(s, e, n).toString(16)
  while (m.length < 2 * k) m = "0" + m
  const t = SHA256_PREFIX + String(sha256hex(signingInput)).toLowerCase()
  const ps = 2 * k - 6 - t.length // hex chars of 0xff padding: k - 3 - tLen bytes
  if (ps < 16) return false
  const want = "0001" + "f".repeat(ps) + "00" + t
  return m === want
}

// ------------------------------------------------------------------ JWT

/** Split and decode a JWT. Throws on a malformed token. */
function parseJWT(token) {
  const parts = String(token).split(".")
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) throw new Error("not a JWT")
  return {
    header: JSON.parse(b64urlText(parts[0])),
    claims: JSON.parse(b64urlText(parts[1])),
    signingInput: parts[0] + "." + parts[1],
    sig: parts[2],
  }
}

const lower = (s) => String(s || "").trim().toLowerCase()
const has = (list, v) => Array.isArray(list) && list.some((x) => lower(x) === lower(v))

/** Claim checks after the signature. Returns "" when good, else the reason. */
function checkClaims(c, cfg, now) {
  const iss = "https://" + cfg.team + ".cloudflareaccess.com"
  if (c.iss !== iss) return "wrong issuer"
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud]
  if (!cfg.aud || aud.indexOf(cfg.aud) < 0) return "wrong audience"
  if (typeof c.exp !== "number" || c.exp <= now) return "expired"
  if (typeof c.nbf === "number" && c.nbf > now + 30) return "not valid yet"
  if (typeof c.iat === "number" && c.iat > now + 30) return "issued in the future"
  if (!c.email || !has(cfg.emails, c.email)) return "not the owner"
  return ""
}

/** True for a valid tailnet address: 100.64.0.0/10 or fd7a:115c:a1e0::/48. */
function tailnetIP(ip) {
  ip = String(ip || "").trim()
  const m = /^100\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (m) {
    const o1 = +m[1], o2 = +m[2], o3 = +m[3]
    return o1 >= 64 && o1 <= 127 && o2 <= 255 && o3 <= 255
  }
  return /^fd7a:115c:a1e0:[0-9a-f:]+$/i.test(ip) && !/::.*::/.test(ip)
}

/**
 * Decide who signs in.
 *   h(name)  -> request header value ("" when absent)
 *   ip       -> client address as PocketBase sees it (e.realIP())
 *   cfg      -> the sso.json config (null when SSO is not set up)
 *   deps     -> { now(): seconds, sha256hex(text), keys(refresh): JWKS key list }
 * Returns { ok: true, via: "access" | "tailnet", who } or { ok: false, reason }.
 */
function decide(h, ip, cfg, deps) {
  if (!cfg || !cfg.editor) return { ok: false, reason: "single sign-on is not set up" }
  const jwt = h("Cf-Access-Jwt-Assertion")
  const viaCloudflare = jwt || h("Cf-Ray") || h("Cf-Connecting-Ip")

  if (viaCloudflare) {
    if (!jwt) return { ok: false, reason: "Cloudflare request without an Access token" }
    if (!cfg.team || !cfg.aud) return { ok: false, reason: "Access is not set up" }
    let t
    try { t = parseJWT(jwt) } catch (_) { return { ok: false, reason: "malformed Access token" } }
    if (t.header.alg !== "RS256" || !t.header.kid) return { ok: false, reason: "unsupported token" }
    const find = (keys) => (keys || []).find((k) => k.kid === t.header.kid)
    let key = find(deps.keys(false))
    if (!key) key = find(deps.keys(true)) // keys rotated: fetch once more
    if (!key) return { ok: false, reason: "unknown signing key" }
    if (!verifyRS256(t.signingInput, t.sig, key, deps.sha256hex)) return { ok: false, reason: "bad signature" }
    const why = checkClaims(t.claims, cfg, deps.now())
    if (why) return { ok: false, reason: why }
    return { ok: true, via: "access", who: lower(t.claims.email) }
  }

  const login = h("Tailscale-User-Login")
  if (login) {
    if (/tagged-devices/i.test(login)) return { ok: false, reason: "tagged device" }
    if (!has(cfg.tailnet_logins, login)) return { ok: false, reason: "not the owner's tailnet login" }
    if (!tailnetIP(ip)) return { ok: false, reason: "not a tailnet address" }
    if (cfg.tailnet_secret && h("X-Tailnet-Secret") !== cfg.tailnet_secret) {
      return { ok: false, reason: "missing tailnet proxy secret" }
    }
    if (cfg.tailnet_whois !== false && deps && typeof deps.verifyTailnetPeer === "function") {
      const peerErr = deps.verifyTailnetPeer(ip, lower(login))
      if (peerErr) return { ok: false, reason: peerErr }
    }
    return { ok: true, via: "tailnet", who: lower(login) }
  }

  return { ok: false, reason: "no sign-in identity" }
}

module.exports = { b64urlBytes, b64urlText, verifyRS256, parseJWT, checkClaims, tailnetIP, decide }
