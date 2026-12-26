/** Toast: call `toast("Saved")` anywhere; <Toast/> (in the Shell) shows it.
 *  An action (Q3: "Saved" + Undo) adds a button: `toast("Saved.", "ok", { label: "Undo", run })`.
 *  A toast with an action stays 8 s; a plain one 3 s; an error 8 s. */
import { useEffect, useState } from "preact/hooks";
import { PHONE_MEDIA } from "@site/lib/breakpoints";

const PHONE = PHONE_MEDIA;
/** the sticky page header on the phone: top bar 56 px + tabs 48 px, and a gap */
const HEAD = 112;

/**
 * Phone (Phase 0 bug 5): where the toast goes so that it never covers the focused field or
 * the keyboard. No field focused: the default place (CSS, above the floating button).
 * A field focused: under the page header when the field is lower on screen, else just
 * above the keyboard (the visual viewport's bottom).
 */
export function toastPlace(): Record<string, string> | undefined {
  if (typeof matchMedia !== "function" || !matchMedia(PHONE).matches || typeof document === "undefined") return undefined;
  const el = document.activeElement as HTMLElement | null;
  const field = Boolean(el && el !== document.body && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable));
  const vv = window.visualViewport;
  const top = vv?.offsetTop ?? 0;
  const height = vv?.height ?? window.innerHeight;
  const keyboard = Math.max(0, window.innerHeight - (top + height));
  if (!field && keyboard < 80) return undefined;
  const r = field ? el!.getBoundingClientRect() : null;
  const bottom = top + height;
  // under the header unless the field sits right there: a field low on screen, or a tall one
  // that reaches down to the keyboard (the caret is near its end), keeps the bottom free
  if (!r || r.top > top + HEAD + 90 || r.bottom > bottom - 80) return { top: `${top + HEAD}px`, bottom: "auto" };
  return { bottom: `${keyboard + 12}px`, top: "auto" };
}

export type ToastAction = { label: string; run: () => void };
type Msg = { text: string; kind: "ok" | "error"; n: number; action?: ToastAction };
const subs = new Set<(m: Msg) => void>();
let n = 0;

export function toast(text: string, kind: "ok" | "error" = "ok", action?: ToastAction): void {
  const m = { text, kind, n: ++n, action };
  for (const fn of subs) fn(m);
}

export function Toast() {
  const [msg, setMsg] = useState<Msg | null>(null);
  const [place, setPlace] = useState<Record<string, string> | undefined>(undefined);
  useEffect(() => {
    const fn = (m: Msg) => { setPlace(toastPlace()); setMsg(m); };
    subs.add(fn);
    return () => void subs.delete(fn);
  }, []);
  // the focus or the keyboard moves while a toast shows: move it too
  useEffect(() => {
    if (!msg || typeof document === "undefined") return;
    const again = () => setPlace(toastPlace());
    document.addEventListener("focusin", again);
    window.visualViewport?.addEventListener("resize", again);
    return () => { document.removeEventListener("focusin", again); window.visualViewport?.removeEventListener("resize", again); };
  }, [msg]);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.kind === "error" || msg.action ? 8000 : 3000);
    return () => clearTimeout(t);
  }, [msg]);
  return (
    <div class="toast-host" role="status" aria-live="polite" style={place}>
      {msg && (
        <div class={`toast toast-${msg.kind}`}>
          <span>{msg.text}</span>
          {msg.action && (
            <button type="button" class="btn btn-quiet toast-action" onClick={() => { const a = msg.action!; setMsg(null); a.run(); }}>
              {msg.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
