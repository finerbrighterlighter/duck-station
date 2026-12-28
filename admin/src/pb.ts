/** PocketBase client and login. The app is served by PocketBase itself, so the
 *  base URL is the page origin; tests set PB_URL (test/setup-pb.ts). */
import PocketBase from "pocketbase";

function baseUrl(): string {
  const env = typeof process !== "undefined" ? process.env?.PB_URL : undefined;
  if (env) return env;
  return typeof location !== "undefined" ? location.origin : "http://127.0.0.1:8090";
}

export const pb = new PocketBase(baseUrl());
pb.autoCancellation(false); // screens load several lists at once

/**
 * True on the private hosts (the tailnet name, localhost). The admin is also served at
 * a public origin (web-admin.htunteza.com, behind Cloudflare Access) whose tunnel blocks
 * the superuser API: there the `editors` login comes first and is the only one tried.
 */
export function privateHost(): boolean {
  if (typeof location === "undefined") return true;
  const h = location.hostname;
  return h.endsWith(".ts.net") || h === "localhost" || h === "127.0.0.1" || h === "[::1]";
}

/** The auth collections to try, in order. */
export function authOrder(): ("_superusers" | "editors")[] {
  return privateHost() ? ["_superusers", "editors"] : ["editors"];
}

/** Superuser first, then an `editors` account (public origin: editors only). Throws when all fail. */
export async function login(email: string, password: string): Promise<void> {
  let last: unknown;
  for (const coll of authOrder()) {
    try {
      await pb.collection(coll).authWithPassword(email, password);
      markSignedOut(false);
      return;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

export function logout(): void {
  pb.authStore.clear();
}

/** The "Sign out" button: logs out and keeps single sign-on from signing in again by itself. */
export function signOut(): void {
  markSignedOut(true);
  logout();
}

// ------------------------------------------------------------------ single sign-on

/**
 * The server proves who you are (pb_hooks/sso.pb.js): the Cloudflare Access token on
 * web-admin.htunteza.com, or the tailnet login on the tailnet host. True when it gave
 * an editor login; false (no prompt, no error) when it did not.
 */
export async function loginSSO(): Promise<boolean> {
  try {
    const res = await pb.send<{ token: string; record: any }>("/api/sso", { method: "POST" });
    if (!res?.token) return false;
    pb.authStore.save(res.token, res.record);
    markSignedOut(false);
    return true;
  } catch {
    return false;
  }
}

/**
 * After "Sign out" the page does not sign in by itself again (until "Sign in again"), for
 * SIGNED_OUT_MS only. The key holds the time of the Log out: Safari keeps a tab (and its
 * sessionStorage) for days, and a plain flag stopped silent sign-in there for good.
 */
const SIGNED_OUT = "htb.signedOut";
export const SIGNED_OUT_MS = 12 * 60 * 60_000;

export function signedOut(now = Date.now()): boolean {
  try {
    const at = Number(sessionStorage.getItem(SIGNED_OUT));
    if (at > 0 && now - at >= 0 && now - at < SIGNED_OUT_MS) return true;
    sessionStorage.removeItem(SIGNED_OUT); // old, from the future, or the old "1" flag
    return false;
  } catch {
    return false;
  }
}

export function markSignedOut(on: boolean, now = Date.now()): void {
  try {
    if (on) sessionStorage.setItem(SIGNED_OUT, String(now));
    else sessionStorage.removeItem(SIGNED_OUT);
  } catch { /* storage blocked: nothing to remember */ }
}

export function isLoggedIn(): boolean {
  return pb.authStore.isValid;
}

// ------------------------------------------------------------------ OAuth2 / OIDC (Pocket ID)

/** An enabled OAuth2 provider: the owner logs in with it instead of a password. */
export type OAuthChoice = { coll: "_superusers" | "editors"; name: string; label: string };

/**
 * The first enabled OAuth2 provider, superusers first, an "oidc*" provider before
 * others; null when PocketBase has none (then the password form is the login).
 * The list comes from the public auth-methods endpoint of each auth collection.
 */
export async function oauthProvider(): Promise<OAuthChoice | null> {
  for (const coll of authOrder()) {
    try {
      const m = await pb.collection(coll).listAuthMethods();
      const providers = m.oauth2?.enabled ? (m.oauth2.providers ?? []) : [];
      const p = providers.find((x) => x.name.startsWith("oidc")) ?? providers[0];
      if (p) return { coll, name: p.name, label: p.name.startsWith("oidc") ? "Pocket ID" : p.displayName || p.name };
    } catch {
      /* collection not reachable: try the next one */
    }
  }
  return null;
}

/**
 * Pocket ID sign-in, the OAuth2 code flow in the same tab (no popup, no realtime):
 *   1. startOAuth: PocketBase's auth-methods give the provider's authURL, state and PKCE
 *      codeVerifier; state, verifier and provider wait in sessionStorage; the page goes to
 *      the provider with redirect_uri = the admin's own address (callbackUrl()).
 *   2. The provider sends the browser back to /admin/?code=…&state=…; finishOAuth checks
 *      the state, trades the code for a token (auth-with-oauth2) and cleans the address.
 * It needs neither the Access token nor the tailnet. The hook sso.pb.js still decides who
 * may sign in. Pocket ID must list callbackUrl() of each admin origin (docs/admin-guide.md).
 */
const OAUTH = "htb.oauth";
/** A sign-in that does not come back within this time is dropped. */
export const OAUTH_MAX_MS = 15 * 60_000;

type OAuthStash = { state: string; verifier: string; provider: string; coll: OAuthChoice["coll"]; redirect: string; hash: string; at: number };

/** The address the provider sends the browser back to: the admin's start page. */
export function callbackUrl(): string {
  return new URL("/admin/", location.origin).href; // vite.config.ts base; PocketBase serves pb_public/admin there
}

/** Test seam: the full-page move to the provider. */
export const nav = { go: (url: string) => location.assign(url) };

/** Leave for the provider. Resolves only if the page could not leave (tests). */
export async function startOAuth(c: OAuthChoice): Promise<void> {
  const m = await pb.collection(c.coll).listAuthMethods();
  const p = (m.oauth2?.providers ?? []).find((x) => x.name === c.name);
  if (!p?.authURL || !p.state || !p.codeVerifier) throw new Error("The sign-in service is not set up on the server.");
  const redirect = callbackUrl();
  // PocketBase ends authURL with "redirect_uri=" for the client to fill in
  const url = new URL(p.authURL);
  url.searchParams.set("redirect_uri", redirect);
  if (url.searchParams.get("state") !== p.state) url.searchParams.set("state", p.state);
  const stash: OAuthStash = {
    state: p.state, verifier: p.codeVerifier, provider: p.name, coll: c.coll, redirect,
    hash: /^#\/[^#]*$/.test(location.hash) ? location.hash : "", at: Date.now(),
  };
  try {
    sessionStorage.setItem(OAUTH, JSON.stringify(stash));
  } catch {
    throw new Error("This browser blocks sign-in. Use a password.");
  }
  nav.go(url.href);
}

/** True when the address is a return from the provider (code, error or state in the query). */
export function isOAuthReturn(href = location.href): boolean {
  const q = new URL(href).searchParams;
  return q.has("state") && (q.has("code") || q.has("error"));
}

function takeStash(): OAuthStash | null {
  try {
    const raw = sessionStorage.getItem(OAUTH);
    sessionStorage.removeItem(OAUTH); // one use only
    const s = raw ? JSON.parse(raw) : null;
    return s && typeof s.state === "string" && typeof s.verifier === "string" ? s : null;
  } catch {
    return null;
  }
}

/** Plain text, short: provider text never goes into the page as HTML. */
const clip = (t: string | null) => (t ?? "").replace(/[\u0000-\u001f]/g, " ").slice(0, 200);

/** One text for every broken return: the details do not help the owner. */
const SIGN_IN_FAILED = "Could not sign in. Sign in again.";

/**
 * Finish a return from the provider. Always removes code and state from the address and
 * the stash from storage. Resolves after a login; throws an Error with a message for the
 * login screen. Call only when isOAuthReturn().
 */
export async function finishOAuth(href = location.href, now = Date.now()): Promise<void> {
  const url = new URL(href);
  const q = url.searchParams;
  const stash = takeStash();
  const clean = new URL(url.pathname, url.origin);
  history.replaceState(null, "", clean.pathname + (stash?.hash ?? ""));
  if (!stash) throw new Error(SIGN_IN_FAILED);
  if (q.get("state") !== stash.state) throw new Error(SIGN_IN_FAILED);
  if (now - stash.at > OAUTH_MAX_MS || now < stash.at) throw new Error(SIGN_IN_FAILED);
  if (q.has("error")) {
    if (q.get("error") === "access_denied") throw new Error("You cancelled the sign-in.");
    throw new Error(`Could not sign in: ${clip(q.get("error_description")) || clip(q.get("error"))}.`);
  }
  const code = q.get("code");
  if (!code) throw new Error(SIGN_IN_FAILED);
  try {
    await pb.collection(stash.coll).authWithOAuth2Code(stash.provider, code, stash.verifier, stash.redirect);
  } catch (e) {
    const status = (e as { status?: number })?.status ?? 0;
    if (status === 403) throw new Error("This account cannot sign in to the admin.");
    throw new Error(`Could not sign in: ${e instanceof Error ? e.message : String(e)}`);
  }
  markSignedOut(false);
}

/** Renew the token while it is still valid (a valid token can refresh, an expired one cannot). */
export async function refreshAuth(): Promise<boolean> {
  if (!pb.authStore.isValid) return false;
  const coll = pb.authStore.record?.collectionName ?? "_superusers";
  try {
    await pb.collection(coll).authRefresh();
    return true;
  } catch {
    return false;
  }
}

/** Short-lived file token cache for protected PocketBase file fields (posts.images, pages.images, files.file). */
let _fileTok = "";
let _fileTokAt = 0;
let _fileTokInflight: Promise<string> | null = null;
const FILE_TOK_TTL_MS = 90_000;

export function currentFileToken(): string {
  return Date.now() - _fileTokAt < FILE_TOK_TTL_MS ? _fileTok : "";
}

export function ensureFileToken(): Promise<string> {
  if (!pb.authStore.isValid) return Promise.resolve("");
  const cur = currentFileToken();
  if (cur) return Promise.resolve(cur);
  if (_fileTokInflight) return _fileTokInflight;
  _fileTokInflight = pb.files.getToken()
    .then((t) => { _fileTok = t || ""; _fileTokAt = Date.now(); return _fileTok; })
    .catch(() => "")
    .finally(() => { _fileTokInflight = null; });
  return _fileTokInflight;
}

export function pbFileUrl(rec: Record<string, any>, filename: string, extra?: Record<string, any>): string {
  const token = currentFileToken();
  const opts = token ? { ...(extra ?? {}), token } : extra;
  return pb.files.getURL(rec, filename, opts);
}
