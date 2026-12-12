/**
 * Shared parts of every editor (UX redesign 2026-12-03, Q3, Q8, Q9):
 *
 *   timing.typingMs          the autosave wait after the last key (tests make it short)
 *   editorKey(id) / adoptNew(id)   a "new" editor that made its record stays mounted when
 *                            the address changes to the new id (screens key editors by editorKey)
 *   <SaveLine …/>            the save state ("Saved 14:05") and one line: nothing is live until Publish
 *   <SaveBar …/>             phone only: the same save state, sticky under the page header while typing
 *   <Section title open>     a folding form section with a visible name (open state remembered)
 *   useDesktop() / <EditorTabs/>   "Edit" | "Preview" tabs, desktop only
 */
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { SaveState, TYPING_MS } from "../ui/autosave";
import "./forms.css";
import { list } from "../data";
import { pb } from "../pb";
import { DESKTOP_MEDIA } from "@site/lib/breakpoints";

/** The autosave wait after the last key, in ms. One place, so tests can shorten it. */
export const timing = { typingMs: TYPING_MS };

// ------------------------------------------------------------------ new records

const adopted = new Map<string, string>();
let gen = 0;

/**
 * The key of an editor for the route id. A "new" editor that made its record keeps its
 * key when the address changes to the new id: the editor is not mounted again, so the
 * focus and the typing stay.
 */
export function editorKey(id: string): string {
  return id === "new" ? `new:${gen}` : (adopted.get(id) ?? id);
}

/** The "new" editor made record `id`: the route to `id` keeps that editor. */
export function adoptNew(id: string): void {
  adopted.set(id, `new:${gen}`);
  gen += 1;
}

// ------------------------------------------------------------------ save state

export const SAVE_HINT = "Edits save automatically.";

/**
 * The save state of an editor, near its actions. `invalid`: a change waits for the marked
 * fields; `waitingNew`: a new record is made when its required fields are filled.
 */
export function SaveLine(p: { indicator: ComponentChildren; invalid?: boolean; waitingNew?: boolean }) {
  return (
    <div class="save-line">
      {p.waitingNew
        ? <p class="save-state save-waiting" role="status" aria-live="polite">Not saved. Fill the required fields.</p>
        : p.invalid
          ? <SaveState state="error" at={0} />
          : p.indicator}
      <p class="hint">{SAVE_HINT}</p>
    </div>
  );
}

/**
 * Phone: the save state in a bar that stays under the page header (top bar and tabs)
 * while the owner types (Phase 0 bug 5). The side panel's SaveLine is below the form there.
 * Desktop: nothing (the side panel shows the SaveLine).
 */
export function SaveBar(p: { indicator: ComponentChildren; invalid?: boolean; waitingNew?: boolean }) {
  const desktop = useDesktop();
  if (desktop) return null;
  return (
    <div class="save-bar">
      {p.waitingNew
        ? <p class="save-state save-waiting">Not saved. Fill the required fields.</p>
        : p.invalid ? <SaveState state="error" at={0} /> : p.indicator}
    </div>
  );
}

/**
 * Field errors from a PocketBase error answer (`err.response.data`: {field: {code, message}}),
 * in plain words, keyed by form field. `alias` maps a record field to the form field that
 * edits it (for example slug → url); `only`: the form's fields (others are left out). Empty when
 * the answer names no field of the form.
 */
export function serverFieldErrors(err: any, words: Record<string, string> = {}, alias: Record<string, string> = {}, only?: string[]): Record<string, string> {
  const data = err?.response?.data ?? err?.data?.data;
  const out: Record<string, string> = {};
  if (!data || typeof data !== "object") return out;
  for (const [k, v] of Object.entries(data) as [string, any][]) {
    const key = alias[k] ?? k;
    if (only && !only.includes(key)) continue; // not a field of this form (e.g. a batch of people): no mark to show
    const code = String(v?.code ?? "");
    out[key] = words[key] && code === "validation_not_unique" ? words[key]
      : code === "validation_not_unique" ? "Another item already uses this value. Change it."
      : String(v?.message ?? v ?? "This value was refused.");
  }
  return out;
}

/** `url` with "-2", "-3", … before the last slash, until no address in `taken` has it. */
export function uniqueUrl(url: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  if (!set.has(url)) return url;
  const base = url.replace(/\/$/, "");
  for (let n = 2; ; n++) {
    const next = `${base}-${n}/`;
    if (!set.has(next)) return next;
  }
}

/** An address free among the other records of `coll` (one query): the same, or with "-2", "-3", … */
export async function freeUrl(coll: "posts" | "works", url: string, selfId: string | null): Promise<string> {
  const stem = url.replace(/\/$/, "");
  const recs = await list(coll, { filter: pb.filter("url = {:u} || url ~ {:p}", { u: url, p: `${stem}-` }), fields: "id,url" });
  return uniqueUrl(url, recs.filter((r) => r.id !== selfId).map((r) => String(r.url)));
}

// ------------------------------------------------------------------ sections

const SEC = "htb-sec:";
const readOpen = (k: string): boolean | null => {
  try { const v = localStorage.getItem(SEC + k); return v === null ? null : v === "1"; } catch { return null; }
};

/**
 * A folding section of a long form (Q9). The title is always visible. `id` (form + section)
 * remembers the open state in this browser; without it the section starts as `open`.
 */
export function Section(p: {
  title: string; id?: string; open?: boolean; hint?: ComponentChildren; children: ComponentChildren; class?: string;
  /** open now, whatever the owner chose (e.g. a field inside has an error) */
  forceOpen?: boolean;
}) {
  const [open, setOpen] = useState<boolean>(() => (p.id ? readOpen(p.id) : null) ?? !!p.open);
  return (
    <details class={`fsec ${p.class ?? ""}`} open={open || !!p.forceOpen}
      onToggle={(e) => {
        const o = (e.currentTarget as HTMLDetailsElement).open;
        setOpen(o);
        if (p.id) try { localStorage.setItem(SEC + p.id, o ? "1" : "0"); } catch { /* storage off */ }
      }}>
      <summary><h2 class="fsec-h">{p.title}</h2></summary>
      <div class="fsec-body">
        {p.hint && <p class="hint">{p.hint}</p>}
        {p.children}
      </div>
    </details>
  );
}

// ------------------------------------------------------------------ Edit | Preview

const DESKTOP = DESKTOP_MEDIA;

/** True on a desktop-wide window (no matchMedia, as in tests: desktop). */
export function useDesktop(): boolean {
  const get = () => typeof matchMedia !== "function" || matchMedia(DESKTOP).matches;
  const [d, setD] = useState(get);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(DESKTOP);
    const fn = () => setD(m.matches);
    m.addEventListener?.("change", fn);
    return () => m.removeEventListener?.("change", fn);
  }, []);
  return d;
}

export type EditorTab = "edit" | "preview";

/** "Edit" | "Preview" (Q8). Desktop only: the phone keeps the editor. */
export function EditorTabs(p: { tab: EditorTab; onTab: (t: EditorTab) => void; what: string }) {
  return (
    <div class="seg editor-tabs" role="tablist" aria-label={`Edit or preview the ${p.what}`}>
      <button type="button" role="tab" id="etab-edit" aria-controls="epanel" aria-selected={p.tab === "edit"} aria-pressed={p.tab === "edit"}
        onClick={() => p.onTab("edit")}>Edit</button>
      <button type="button" role="tab" id="etab-preview" aria-controls="epanel" aria-selected={p.tab === "preview"} aria-pressed={p.tab === "preview"}
        onClick={() => p.onTab("preview")}>Preview</button>
    </div>
  );
}

/** A visible "required" mark after a label (the input carries aria-required). */
export const Req = () => <span class="req">required</span>;
