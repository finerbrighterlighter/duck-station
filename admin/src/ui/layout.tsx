/**
 * Admin layout controls (owner request 2026-12-03):
 *
 *   useNavHidden()   the desktop left nav is shown or hidden (burger in the top bar); remembered
 *                    in localStorage. The phone keeps its tab strip.
 *   Burger           the top bar button: aria-expanded, aria-controls="admin-nav"
 *   SplitHandle      the left edge of a right-hand panel (`.split`): drag it, or focus it and
 *                    press Left / Right (Shift for big steps), Home / End; double-click resets.
 *                    Width: 280 px to 60 % of the window, in --panel-w on <html>, remembered
 *                    in localStorage, the same for every panel. Desktop only.
 */
import { useEffect, useRef, useState } from "preact/hooks";

const NAV_KEY = "htb.admin.nav-hidden";
const PANEL_KEY = "htb.admin.panel-width";
export const PANEL_DEFAULT = 330;
export const PANEL_MIN = 280;
const STEP = 16;

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => {
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ }
};

export function useNavHidden(): [boolean, () => void] {
  const [hidden, setHidden] = useState(() => read(NAV_KEY) === "1");
  const toggle = () => setHidden((h) => { write(NAV_KEY, h ? null : "1"); return !h; });
  return [hidden, toggle];
}

export function Burger({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  return (
    <button type="button" class="btn btn-quiet burger hide-phone" aria-expanded={hidden ? "false" : "true"} aria-controls="admin-nav"
      aria-label={hidden ? "Show the menu" : "Hide the menu"} title={hidden ? "Show the menu" : "Hide the menu"} onClick={onToggle}>
      <BurgerIcon />
    </button>
  );
}

export const BurgerIcon = () => (
  <svg class="burger-icon" width="20" height="16" viewBox="0 0 20 16" aria-hidden="true" focusable="false">
    <rect y="0" width="20" height="2.5" fill="currentColor" /><rect y="6.75" width="20" height="2.5" fill="currentColor" /><rect y="13.5" width="20" height="2.5" fill="currentColor" />
  </svg>
);

const maxWidth = () => Math.max(PANEL_MIN, Math.floor((typeof innerWidth === "number" ? innerWidth : 1440) * 0.6));
export const clampPanel = (w: number) => Math.round(Math.min(maxWidth(), Math.max(PANEL_MIN, w)));

function applyPanel(w: number | null) {
  if (typeof document === "undefined") return;
  if (w === null) document.documentElement.style.removeProperty("--panel-w");
  else document.documentElement.style.setProperty("--panel-w", `${w}px`);
}

/** The stored panel width (none = the default), applied at start. */
export function storedPanel(): number | null {
  const n = Number(read(PANEL_KEY));
  return Number.isFinite(n) && n > 0 ? clampPanel(n) : null;
}
applyPanel(storedPanel());

export function SplitHandle() {
  const [w, setW] = useState(() => storedPanel() ?? PANEL_DEFAULT);
  const drag = useRef<{ right: number } | null>(null);
  const set = (n: number | null) => {
    const v = n === null ? PANEL_DEFAULT : clampPanel(n);
    setW(v);
    applyPanel(n === null ? null : v);
    write(PANEL_KEY, n === null ? null : String(v));
  };
  // the window got narrower: keep the panel under 60 %
  useEffect(() => {
    const fit = () => { const s = storedPanel(); if (s !== null) { applyPanel(s); setW(s); } };
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  return (
    <div
      class="split-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label="Side panel width"
      aria-valuenow={w}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={maxWidth()}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const split = (e.currentTarget as HTMLElement).parentElement!;
        drag.current = { right: split.getBoundingClientRect().right };
        try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* jsdom */ }
      }}
      onPointerMove={(e) => { if (drag.current) set(drag.current.right - e.clientX); }}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      onDblClick={() => set(null)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? STEP * 4 : STEP;
        const k: Record<string, number> = { ArrowLeft: w + step, ArrowRight: w - step, Home: PANEL_MIN, End: maxWidth() };
        if (k[e.key] === undefined) return;
        e.preventDefault();
        set(k[e.key]);
      }}
    />
  );
}
