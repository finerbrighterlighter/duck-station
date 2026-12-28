/**
 * No lost work (Round A, item 2), one hook per open editor:
 *
 *   const safe = useEditorSafety({ key: `posts/${id}`, value: form, onRestore: setForm, onSave: doSave });
 *   safe.loaded(form)   after the record loads: the baseline; offers a stored local draft
 *   safe.saved(form)    after a successful save: the new baseline; the local draft goes
 *   safe.reset(form)    discard / take theirs: the new baseline; the local draft goes
 *   {safe.prompt}       "Restore unsaved draft from 14:05, 3 Dec 2026?"
 *
 * - dirty = the value differs from the baseline (JSON compare);
 * - a dirty value is stored in localStorage under `htb-draft:<key>` about 300 ms after each
 *   change, on `pagehide` and when the tab is hidden, and every 3 s (Phase 0, 2026-12-04);
 * - leaving the page (beforeunload) or the route (App.tsx, `confirmLeave`) asks first;
 * - Ctrl/Cmd+S runs `onSave`.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { ask } from "./ask";
import { fmtTimeDay } from "./date";

const PREFIX = "htb-draft:";
export const AUTOSAVE_MS = 3000;
/** A change is stored locally at most this long after it was made. */
export const DRAFT_THROTTLE_MS = 300;

type Stored<T> = { at: number; value: T };

/** per open editor: [dirty now, dirty and not handled by its autosave] */
const editors = new Map<symbol, { raw: () => boolean; ask: () => boolean }>();
const flushers = new Set<() => boolean>();
let skipUntil = 0;

/**
 * An autosaving editor (ui/autosave.tsx) registers here. On a route change it saves what
 * waits and returns true: then its dirty state does not ask the owner.
 */
export function registerFlusher(fn: () => boolean): () => void {
  flushers.add(fn);
  return () => void flushers.delete(fn);
}

/** Save every waiting autosave now (route change, Preview). */
export function flushAll(): void {
  for (const fn of flushers) fn();
}

/**
 * Image uploads running in a body editor (writing/BodyEditor.tsx). Leaving the editor or
 * closing the tab while one runs asks first; Publish warns.
 */
export const uploadsRunning = { n: 0 };

/** True when an open editor has unsaved changes. */
export function anyDirty(): boolean {
  for (const e of editors.values()) if (e.ask()) return true;
  return false;
}
/** Unsaved anywhere, also where an autosave is about to store it (closing the tab). */
function anyUnsaved(): boolean {
  for (const e of editors.values()) if (e.raw()) return true;
  return false;
}

/** The next route change does not ask (e.g. after deleting a draft). */
export function allowLeave(): void {
  skipUntil = Date.now() + 500; // the hashchange event follows within a task or two
}

/**
 * Route change: true when it may go on at once (nothing unsaved); else a promise of the owner's
 * answer in a dialog. `ifLeaving(fn)` runs `fn` when it may go on.
 */
export function confirmLeave(): true | Promise<boolean> {
  if (Date.now() < skipUntil) { skipUntil = 0; return true; }
  if (uploadsRunning.n === 0) { flushAll(); return anyDirty() ? askUnsaved() : true; }
  return ask({ title: "Exit without the image?", body: "An image is still uploading. The text will not get it.", yes: "Exit" })
    .then((ok) => { if (!ok) return false; flushAll(); return anyDirty() ? askUnsaved() : true; });
}
const askUnsaved = () => ask({ title: "Exit without saving?", body: "You have unsaved changes. A local copy stays in this browser.", yes: "Exit" });

export function ifLeaving(fn: () => void): void {
  const may = confirmLeave();
  if (may === true) fn(); else void may.then((ok) => { if (ok) fn(); });
}

if (typeof window !== "undefined") {
  addEventListener("beforeunload", (e) => {
    if (!anyUnsaved() && uploadsRunning.n === 0) return;
    flushAll();
    e.preventDefault();
    e.returnValue = "";
  });
}

export function readDraft<T>(key: string): Stored<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as Stored<T>) : null;
  } catch {
    return null;
  }
}
export function writeDraft<T>(key: string, value: T): void {
  try { localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value })); } catch { /* storage full or off */ }
}
export function clearDraft(key: string): void {
  try { localStorage.removeItem(PREFIX + key); } catch { /* storage off */ }
}

type Opts<T> = {
  key: string;
  value: T;
  onRestore: (v: T) => void;
  onSave?: () => void;
  /** Autosaving editor (ui/autosave.tsx): true when its autosave will store the value
   *  (loaded and valid). Then a route change does not ask; the save runs instead. */
  autosaved?: () => boolean;
};

export function useEditorSafety<T>(o: Opts<T>) {
  const base = useRef<string | undefined>(undefined);
  const value = useRef(o.value);
  value.current = o.value;
  const key = useRef(o.key);
  key.current = o.key;
  const handlers = useRef(o);
  handlers.current = o;
  const [offer, setOffer] = useState<Stored<T> | null>(null);
  const asking = useRef(false);
  asking.current = offer !== null;

  const dirtyNow = () => base.current !== undefined && JSON.stringify(value.current) !== base.current;

  const store = () => { if (!asking.current && dirtyNow()) writeDraft(key.current, value.current); };
  // each change: store it within DRAFT_THROTTLE_MS (one timer at a time, so fast typing writes ~3 times a second)
  const throttle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const json = JSON.stringify(o.value);
  useEffect(() => {
    if (throttle.current) return;
    throttle.current = setTimeout(() => { throttle.current = null; store(); }, DRAFT_THROTTLE_MS);
  }, [json]);

  useEffect(() => {
    const me = Symbol(o.key);
    editors.set(me, { raw: dirtyNow, ask: () => dirtyNow() && !handlers.current.autosaved?.() });
    const t = setInterval(store, AUTOSAVE_MS);
    // the tab closes or goes to the background (a phone may kill it there): store now
    // the cleanup uses this window and document: a late cleanup (tests: after the page is gone)
    // must not reach for a global that is no longer there (as in Home/Board.tsx)
    const win = window;
    const doc = typeof document !== "undefined" ? document : null;
    const onHide = () => { if (!doc || doc.visibilityState === "hidden") store(); };
    win.addEventListener("pagehide", store);
    doc?.addEventListener("visibilitychange", onHide);
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handlers.current.onSave?.();
      }
    };
    win.addEventListener("keydown", onKey);
    return () => {
      editors.delete(me); clearInterval(t); win.removeEventListener("keydown", onKey);
      win.removeEventListener("pagehide", store);
      doc?.removeEventListener("visibilitychange", onHide);
      if (throttle.current) { clearTimeout(throttle.current); throttle.current = null; store(); }
    };
  }, []);

  const loaded = (v: T) => {
    base.current = JSON.stringify(v);
    const d = readDraft<T>(key.current);
    if (d && JSON.stringify(d.value) !== base.current) setOffer(d);
    else if (d) clearDraft(key.current);
  };
  const saved = (v: T) => {
    base.current = JSON.stringify(v);
    clearDraft(key.current);
    setOffer(null);
  };
  const reset = saved;

  const prompt = offer && (
    <div class="draft-prompt" role="alert">
      <p><strong>Restore local copy from {fmtTimeDay(offer.at)}?</strong></p>
      <div class="row">
        <button type="button" class="btn btn-navy" onClick={() => { handlers.current.onRestore(offer.value); setOffer(null); }}>Restore</button>
        <button type="button" class="btn btn-quiet" onClick={() => { clearDraft(key.current); setOffer(null); }}>Discard local copy</button>
      </div>
    </div>
  );

  return { dirty: dirtyNow(), loaded, saved, reset, prompt };
}
