/**
 * Session expiry (Round A, item 3). Every write goes through `withAuth`:
 *   - an expired token (checked locally) opens the log-in dialog first;
 *   - a write the server refuses for the login (401/403, or 404 from a record
 *     rule) is retried once after a log-in, when a token refresh shows the
 *     login is gone.
 * Single sign-on is tried first, silently (`loginSSO`); the dialog opens only when it fails.
 * The dialog (<AuthDialog/> in the Shell) sits over the form, so nothing typed
 * is lost. Without a Shell (unit tests of one screen) the write fails as before.
 * `keepFresh` renews a valid token every 20 minutes and when the tab comes back.
 */
import { loginSSO, pb, refreshAuth } from "./pb";

type Waiter = { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void };
let waiting: Waiter | null = null;
const hosts = new Set<(open: boolean) => void>();

export class LoginCancelled extends Error {
  constructor() { super("You did not sign in. Your text is still here."); }
}

/** The Shell's dialog subscribes here. */
export function onLoginRequest(fn: (open: boolean) => void): () => void {
  hosts.add(fn);
  return () => void hosts.delete(fn);
}

let trying: Promise<boolean> | null = null;

/** Ask the owner to log in again; resolves after a log-in, rejects on Cancel.
 *  Single sign-on first: with it, no dialog shows at all. */
export async function requestLogin(): Promise<void> {
  if (!waiting) {
    trying ??= loginSSO().finally(() => { trying = null; });
    if (await trying) return;
  }
  return askLogin();
}

function askLogin(): Promise<void> {
  if (!hosts.size) return Promise.reject(new Error("Session expired. Sign in again."));
  if (waiting) return waiting.promise;
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
  waiting = { promise, resolve, reject };
  for (const fn of hosts) fn(true);
  return promise;
}

/** The dialog calls one of these. */
export function loginFinished(ok: boolean): void {
  const w = waiting;
  waiting = null;
  for (const fn of hosts) fn(false);
  if (!w) return;
  if (ok) w.resolve();
  else w.reject(new LoginCancelled());
}

const status = (e: unknown) => (e as { status?: number })?.status ?? 0;

/** True when the login is gone (not only a rule or a missing record). */
async function loginLost(): Promise<boolean> {
  if (!pb.authStore.isValid) return true;
  return !(await refreshAuth());
}

export async function withAuth<T>(fn: () => Promise<T>): Promise<T> {
  if (!pb.authStore.isValid) await requestLogin();
  try {
    return await fn();
  } catch (e) {
    if (![401, 403, 404].includes(status(e)) || !(await loginLost())) throw e;
    await requestLogin();
    return fn();
  }
}

/** Renew a valid token now and then. Returns a stop function. */
export function keepFresh(everyMs = 20 * 60_000): () => void {
  const tick = () => { if (pb.authStore.isValid) void refreshAuth(); };
  const onVisible = () => { if (document.visibilityState === "visible") tick(); };
  const t = setInterval(tick, everyMs);
  document.addEventListener("visibilitychange", onVisible);
  return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
}
