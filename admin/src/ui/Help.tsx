/**
 * Compact help (owner request 2026-12-06: help texts "are helpful but take too much space").
 *
 *   <Help id="board-intro">The home page as the site shows it…</Help>
 *       a small "? How this works" button (aria-expanded); the text shows under it when open.
 *       Closed by default; the open/closed choice is kept per id in localStorage.
 *   <Notes items={[{ key, text }]} />
 *       one line "2 warnings ▸" that opens the list; each warning has Dismiss (same keys and store
 *       as the warnings, dismiss.ts) and the dismissed ones sit under "Dismissed (n)".
 *
 * Nothing is removed, only folded: both are buttons a keyboard and a screen reader reach.
 */
import type { ComponentChildren } from "preact";
import { useId, useState } from "preact/hooks";
import { DismissButton, DismissedList, useDismissed } from "./Dismissable";

const KEY = (id: string) => `htb-help:${id}`;

function stored(id: string): boolean {
  try { return localStorage.getItem(KEY(id)) === "open"; } catch { return false; }
}

export function Help({ id, label = "How this works", children, class: cls }: { id: string; label?: string; children: ComponentChildren; class?: string }) {
  const [open, setOpen] = useState(() => stored(id));
  const body = useId();
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(KEY(id), next ? "open" : "closed"); } catch { /* private mode: not kept */ }
  };
  return (
    <div class={`help${open ? " help-open" : ""}${cls ? ` ${cls}` : ""}`} data-help={id}>
      <button type="button" class="help-toggle" aria-expanded={open ? "true" : "false"} aria-controls={body} onClick={toggle}>
        <span class="help-q" aria-hidden="true">?</span>{label}
      </button>
      <div id={body} class="hint help-body" hidden={!open}>{children}</div>
    </div>
  );
}

export type Note = { key: string; text: string };

export function Notes({ items, label = "warning", class: cls }: { items: Note[]; label?: string; class?: string }) {
  const [open, setOpen] = useState(false);
  const dis = useDismissed();
  const body = useId();
  if (!dis.ready || !items.length) return null;
  const { shown, hidden } = dis.split(items);
  const n = shown.length;
  return (
    <div class={`notes${cls ? ` ${cls}` : ""}`}>
      <button type="button" class="notes-toggle" aria-expanded={open ? "true" : "false"} aria-controls={body} onClick={() => setOpen(!open)}>
        {n ? `${n.toLocaleString("en-US")} ${label}${n === 1 ? "" : "s"}` : `No ${label}s`}
        {hidden.length ? ` · ${hidden.length.toLocaleString("en-US")} dismissed` : ""}
        <span aria-hidden="true" class="notes-caret">{open ? "▾" : "▸"}</span>
      </button>
      <div id={body} hidden={!open}>
        {n > 0 && (
          <ul class="notes-list">
            {shown.map((w) => (
              <li key={w.key}><span>{w.text}</span><DismissButton text={w.text} onClick={() => void dis.dismiss(w)} /></li>
            ))}
          </ul>
        )}
        <DismissedList items={hidden} onShow={(w) => void dis.restore(w.key)} />
      </div>
    </div>
  );
}
