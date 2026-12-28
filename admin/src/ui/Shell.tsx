/** Page frame: top bar (Publish badge, the burger that hides the desktop nav), nav or tabs, the screen, toasts.
 *  The badge asks GET /api/pending once, after a write (data.ts onChange), after a publish,
 *  when a publish finishes anywhere (realtime), and when the tab is shown again. */
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { changed, onChange, pendingCount } from "../data";
import { pb } from "../pb";
import type { Route } from "../route";
import { Nav } from "./Nav";
import { TopBar } from "./TopBar";
import { dropUndo, Toast } from "./Toast";
import { AuthDialog } from "./AuthDialog";
import { QuickJump } from "./QuickJump";
import { useNavHidden } from "./layout";
import { href } from "../route";
import { quietWrites } from "./quiet";
import { PHONE_MEDIA } from "@site/lib/breakpoints";

const PHONE = PHONE_MEDIA;
/** How long "Publish now" stays on the phone after an edit (Q7). */
export const PUBLISH_NOW_MS = 20_000;

/** A text field has the focus (the phone keyboard is up): floating buttons must not cover it. */
const typingTarget = (el: Element | null) =>
  // a select opens no keyboard: after a pick, "Publish now" may show
  !!el && (el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable
    || (el instanceof HTMLInputElement && !["button", "submit", "checkbox", "radio", "file", "range", "color", "reset"].includes(el.type)));

/**
 * True while the owner types: a field has the focus, or the visual viewport is much smaller
 * than the window (the on-screen keyboard is open).
 */
export function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const check = () => {
      // a pinch zoom also shrinks the visual viewport: only an unzoomed one means the keyboard
      const kb = !!vv && (vv.scale ?? 1) < 1.05 && vv.height < window.innerHeight * 0.75;
      setTyping(kb || typingTarget(document.activeElement));
    };
    // focusout fires before the next field takes the focus: check after it settles
    const later = () => setTimeout(check, 0);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", later);
    vv?.addEventListener("resize", check);
    return () => {
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", later);
      vv?.removeEventListener("resize", check);
    };
  }, []);
  return typing;
}

/**
 * "c" (Writing Phase 1): a new post from any screen. Ignored with a modifier, while an input
 * method composes, inside a field (input, textarea, select, contenteditable such as the
 * Rich editor) and while a dialog is open.
 */
export function newPostKey(e: KeyboardEvent): boolean {
  if (e.key !== "c" || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return false;
  const el = (e.target instanceof Element ? e.target : null) as HTMLElement | null;
  if (el && (el.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])") || el.isContentEditable)) return false;
  if (typeof document !== "undefined" && document.querySelector('[aria-modal="true"], dialog[open]')) return false;
  return true;
}

export function Shell({ route, children }: { route: Route; children?: ComponentChildren }) {
  const [count, setCount] = useState(0);
  // Q7: after a deliberate change on the phone, a floating "Publish now" shows for a while (never while typing)
  const [recent, setRecent] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [navHidden, toggleNav] = useNavHidden();
  const typing = useTyping();
  useEffect(() => {
    // only the newest request may set the badge (an older, slower one would undo a save)
    let latest = 0;
    let alive = true;
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = (fresh = false) => {
      const mine = ++latest;
      pendingCount(fresh).then((c) => alive && mine === latest && setCount(c)).catch(() => {}); // the badge is a hint; screens show their own errors
    };
    refresh();
    // typing saves often: one badge request after the writes stop
    let r: ReturnType<typeof setTimeout> | null = null;
    const off = onChange(() => {
      dropUndo();
      if (t) clearTimeout(t);
      t = setTimeout(refresh, 400);
      // only a deliberate change (a pick, a click, an upload) offers "Publish now"; typing saves are quiet
      if (quietWrites.n === 0 && typeof matchMedia === "function" && matchMedia(PHONE).matches) {
        setRecent(true);
        if (r) clearTimeout(r);
        r = setTimeout(() => setRecent(false), PUBLISH_NOW_MS);
      }
    });
    // publishes can also finish elsewhere (another tab, the phone, the schedule timer):
    // listen to the server (PocketBase realtime on `publishes`) instead of polling,
    // and ask once more when the tab comes back (covers edits made in another tab)
    const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";
    const onBack = () => { if (visible()) refresh(true); };
    let unsub: (() => Promise<void>) | null = null;
    if (typeof EventSource !== "undefined") pb.collection("publishes").subscribe("*", (e) => {
      if (e.record?.finished) changed();
    }).then((u) => { if (alive) unsub = u; else u().catch(() => {}); }).catch(() => {}); // no realtime: focus still refreshes
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onBack);
    if (typeof window !== "undefined") window.addEventListener("focus", onBack);
    return () => {
      alive = false; off(); if (unsub) unsub().catch(() => {});
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onBack);
      if (typeof window !== "undefined") window.removeEventListener("focus", onBack);
      if (t) clearTimeout(t); if (r) clearTimeout(r);
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setJumpOpen((v) => !v);
        return;
      }
      if (!newPostKey(e)) return;
      e.preventDefault();
      location.hash = href("posts", "new");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  return (
    <div class={`shell${navHidden ? " nav-off" : ""}`}>
      <a class="skip" href="#work">Skip to content</a>
      <TopBar count={count} screen={route.screen} navHidden={navHidden} onToggleNav={toggleNav} onFind={() => setJumpOpen(true)} />
      <Nav current={route.screen} count={count} />
      <main id="work" class="work" tabIndex={-1} data-screen-name={route.screen}>{children}</main>
      {recent && !typing && count > 0 && route.screen !== "publish" && (
        <a class="btn btn-navy fab publish-now" href={href("publish")} onClick={() => setRecent(false)}>
          Publish ({count.toLocaleString("en-US")})
        </a>
      )}
      <QuickJump open={jumpOpen} count={count} onClose={() => setJumpOpen(false)} />
      <Toast />
      <AuthDialog />
    </div>
  );
}
