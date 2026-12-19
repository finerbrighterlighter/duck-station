/** Root: login gate, then the Shell with the screen for the current hash.
 *  Screens load on first use (one chunk each; Station is in the main chunk), so the
 *  editors (CodeMirror, KaTeX, yaml) and Media are not in the first download (Q1). */
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import { pb, finishOAuth, isLoggedIn, isOAuthReturn, loginSSO, signedOut } from "./pb";
import { parseHash, type Route, type Screen } from "./route";
import { keepFresh } from "./session";
import { confirmLeave } from "./ui/safety";
import { Login } from "./Login";
import { Shell } from "./ui/Shell";
import Station from "./screens/Station";

type View = ComponentType<{ route: Route }>;
type Loader = () => Promise<{ default: View }>;

const LOADERS: Record<Screen, Loader> = {
  station: async () => ({ default: Station as View }),
  home: () => import("./screens/Home"),
  posts: () => import("./screens/Posts"),
  works: () => import("./screens/Works"),
  publish: () => import("./screens/Publish"),
  text: () => import("./screens/Text"),
  pages: () => import("./screens/Pages"),
  cv: () => import("./screens/CV"),
  people: () => import("./screens/People"),
  settings: () => import("./screens/Settings"),
  media: () => import("./screens/Media"),
};

const loaded = new Map<Screen, View>([["station", Station as View]]);

/** The screen's component; null while its chunk loads. */
function useScreen(screen: Screen): { View: View | null; error: string } {
  const [, tick] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    if (loaded.has(screen)) return;
    let alive = true;
    setError("");
    LOADERS[screen]().then(
      (m) => { loaded.set(screen, m.default); if (alive) tick((n) => n + 1); },
      (e) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => { alive = false; };
  }, [screen]);
  return { View: loaded.get(screen) ?? null, error };
}

/** Load the chunks of the screens the owner is likely to open next, when the browser is idle. */
function preload() {
  const later = (fn: () => void) => ((globalThis as any).requestIdleCallback ? (globalThis as any).requestIdleCallback(fn) : setTimeout(fn, 1500));
  later(() => {
    for (const s of ["home", "publish", "posts", "works"] as Screen[]) {
      if (!loaded.has(s)) LOADERS[s]().then((m) => loaded.set(s, m.default)).catch(() => {});
    }
  });
}

export function App() {
  const [authed, setAuthed] = useState(isLoggedIn());
  // On load: a return from Pocket ID finishes its sign-in first (pb.ts finishOAuth; an error
  // shows on the login screen). Otherwise single sign-on (Access or tailnet identity); the
  // login form is the fallback. After "Log out" the page waits for "Sign in again" instead.
  const [oauthReturn] = useState(() => isOAuthReturn());
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash));
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(() => oauthReturn || (!isLoggedIn() && !signedOut()));
  useEffect(() => {
    if (!checking) return;
    let alive = true;
    const run = oauthReturn
      ? finishOAuth().catch((e) => { if (alive) setNotice(e instanceof Error ? e.message : String(e)); })
      : loginSSO();
    // finishOAuth puts the saved route back with replaceState (no hashchange): read it here
    run.finally(() => { if (alive) { setChecking(false); setAuthed(isLoggedIn()); if (oauthReturn) setRoute(parseHash(location.hash)); } });
    return () => { alive = false; };
  }, []);
  useEffect(() => pb.authStore.onChange(() => setAuthed(isLoggedIn())), []);
  useEffect(() => (authed ? keepFresh() : undefined), [authed]);
  useEffect(() => {
    // in-app route change: an editor with unsaved changes asks first (ui/safety.tsx)
    let current = location.hash;
    const fn = () => {
      if (location.hash === current) return;
      if (!confirmLeave()) {
        history.replaceState(null, "", current || location.pathname);
        return;
      }
      current = location.hash;
      setRoute(parseHash(current));
    };
    addEventListener("hashchange", fn);
    return () => removeEventListener("hashchange", fn);
  }, []);
  useEffect(() => { if (authed && typeof window !== "undefined") preload(); }, [authed]);
  const { View, error } = useScreen(route.screen);
  if (!authed && checking) return <main class="login"><p class="muted" role="status">Signing in…</p></main>;
  if (!authed) return <Login onDone={() => setAuthed(isLoggedIn())} notice={notice} />;
  return (
    <Shell route={route}>
      {View ? <View route={route} key={route.screen} />
        : error ? <p class="error" role="alert">Could not load this screen: {error}. Reload the page.</p>
          : <p class="muted">Loading…</p>}
    </Shell>
  );
}
