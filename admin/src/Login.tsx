/**
 * Log-in. The order (owner decisions, 2026-12-03 and 2026-12-06):
 *   1. single sign-on, with no screen at all (App.tsx and session.ts call pb.ts loginSSO);
 *   2. "Sign in with Pocket ID", the main button, when PocketBase has the OAuth2 provider.
 *      It leaves the page for Pocket ID and comes back to /admin/ (pb.ts startOAuth,
 *      finishOAuth); it needs neither Access nor the tailnet;
 *   3. a password, folded under "Use a password" (the only form when there is no provider).
 * After "Sign out" (for 12 hours), "Sign in again" runs step 1 on request and is the main
 * button; when it fails, Pocket ID becomes the main button. The same form sits in the
 * session-expiry dialog (ui/AuthDialog.tsx), with a note that Pocket ID leaves the page.
 */
import { useEffect, useState } from "preact/hooks";
import { login, loginSSO, oauthProvider, signedOut, startOAuth, type OAuthChoice } from "./pb";
import { Field } from "./ui/Field";

type FormProps = {
  onDone?: () => void;
  /** another button is the main one ("Sign in again" after Sign out) */
  quiet?: boolean;
  /** an error to show at once (a failed return from Pocket ID) */
  notice?: string;
  /** in the session-expiry dialog: say that Pocket ID leaves the page */
  inDialog?: boolean;
};

export function LoginForm({ onDone, quiet, notice, inDialog }: FormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(notice ?? "");
  const [busy, setBusy] = useState(false);
  const [oauth, setOauth] = useState<OAuthChoice | null>(null);

  useEffect(() => {
    let alive = true;
    oauthProvider().then((c) => alive && setOauth(c)).catch(() => {});
    return () => { alive = false; };
  }, []);

  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(email.trim(), password);
      onDone?.();
    } catch {
      setError("Email or password is wrong.");
    } finally {
      setBusy(false);
    }
  };

  const viaOauth = async () => {
    if (!oauth) return;
    setBusy(true);
    setError("");
    try {
      await startOAuth(oauth); // the page leaves for Pocket ID
    } catch (err) {
      setError(`Could not open ${oauth.label}: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  };

  const form = (
    <form class="login-form" onSubmit={submit} aria-label="Sign in with a password">
      <Field label="Email" type="email" value={email} onInput={setEmail} />
      <Field label="Password" type="password" value={password} onInput={setPassword} />
      {error && !oauth && <p class="error" role="alert">{error}</p>}
      <button type="submit" class={oauth ? "btn" : "btn btn-main"} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
  if (!oauth) return form;
  return (
    <div class="login-form">
      <button type="button" class={quiet ? "btn" : "btn btn-main"} disabled={busy} aria-busy={busy} onClick={viaOauth}>
        {busy ? `Opening ${oauth.label}…` : `Sign in with ${oauth.label}`}
      </button>
      {inDialog && <p class="hint">{oauth.label} opens in this tab. Unsaved text is lost.</p>}
      {error && <p class="error" role="alert">{error}</p>}
      <details class="login-more">
        <summary>Use a password</summary>
        {form}
      </details>
    </div>
  );
}

/** After "Sign out": one button signs in again through Access or the tailnet (no password). */
function SignInAgain({ onDone, onFail, quiet }: { onDone?: () => void; onFail: () => void; quiet: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const again = async () => {
    setBusy(true);
    setError("");
    if (await loginSSO()) onDone?.();
    else { setError("Could not sign in. Use another way below."); onFail(); }
    setBusy(false);
  };
  return (
    <div class="login-sso">
      <button type="button" class={quiet ? "btn" : "btn btn-main"} disabled={busy} aria-busy={busy} onClick={again}>{busy ? "Signing in…" : "Sign in again"}</button>
      {error && <p class="error" role="alert">{error}</p>}
    </div>
  );
}

export function Login({ onDone, notice }: { onDone?: () => void; notice?: string }) {
  const out = signedOut();
  // "Sign in again" is the main action only while it can work; after it fails, Pocket ID is
  const [ssoFailed, setSsoFailed] = useState(false);
  const again = out && !ssoFailed;
  return (
    <main class="login">
      <section class="login-card" aria-labelledby="login-title">
        <header class="login-head">
          <img class="login-duck" src={`${import.meta.env.BASE_URL}ducks/station.svg`} alt="" width={112} height={112} />
          <h1 id="login-title">htunteza.com <span>admin</span></h1>
        </header>
        <div class="login-body">
          <p class="login-status" role="status">{out ? "You are signed out. Welcome back." : "Sign in to edit the site."}</p>
          {out && <SignInAgain onDone={onDone} onFail={() => setSsoFailed(true)} quiet={!again} />}
          <LoginForm onDone={onDone} quiet={again} notice={notice} />
        </div>
      </section>
    </main>
  );
}
