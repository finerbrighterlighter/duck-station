/**
 * Save at once (UX redesign Q3, 2026-12-03). Every edit saves by itself: typing waits
 * `delay` ms after the last key, a click or a pick saves at once (`now()`). A save only
 * sets `pending`; nothing is live until Publish. The save line says "Saved 14:05" and
 * offers "Undo"; an ordinary save shows no toast (Writing Phase 1, 2026-12-04: the save
 * line moved Undo out of the toast). Undo reverts the LAST save burst only:
 * the form goes back to the value stored before that burst (a burst is one save, plus the
 * saves that edits made during it chain on), which then saves again. Undo never deletes
 * a record: a save that made a new record (`save` returns "made") offers no Undo; deleting
 * a draft is the editor's explicit Delete action (Phase 0 bug 1, 2026-12-04).
 *
 * Typing saves are "quiet" writes: the phone's floating "Publish now" (ui/Shell.tsx) shows
 * only after a deliberate save (`now()`: a pick, a click), never after a keystroke save.
 * Non-stop typing still saves: the wait restarts on every key, but at most MAX_WAIT_MS
 * after the first unsaved key (Phase 0, 2026-12-04).
 *
 *   const auto = useAutosave({ value: form, ready: loaded && valid, save: (v) => doSave(v), onUndo: setForm });
 *   {auto.indicator}            "Saving…", "Saved 14:05", "Could not save: …" (aria-live)
 *   auto.now()                  save at once (a select, a checkbox, a drop)
 *   auto.flush()                save what waits (before Preview, before leaving)
 *
 * `save(value)` returns true when stored. It is never called twice at the same time: edits
 * made during a save wait for it and then save again. `ready` false (still loading, a field
 * error) holds the save; the local draft (ui/safety.tsx) keeps the text meanwhile.
 * Leaving the screen with a save waiting runs it (safety.ts `confirmLeave` calls flushAll).
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { toast } from "./Toast";
import { registerFlusher } from "./safety";
import { quietWrites } from "./quiet";

export const TYPING_MS = 800;
/** Non-stop typing saves at least this often. */
export const MAX_WAIT_MS = 5000;

export type AutosaveState = "idle" | "waiting" | "saving" | "saved" | "error";

type Opts<T> = {
  value: T;
  /** false: do not save yet (loading, invalid) */
  ready: boolean;
  /**
   * true: stored; "made": stored as a new record (no Undo); false: not stored;
   * { stored, made? }: stored as `stored` (the editor changed a value while saving, e.g. an
   * address made unique; the form gets the same value, so no second save follows)
   */
  save: (v: T) => Promise<SaveResult<T>>;
  /** Undo: put this value back in the form (it saves again by itself). Leave out for no Undo. */
  onUndo?: (v: T) => void;
  delay?: number;
  /** non-stop typing saves at least this often (default MAX_WAIT_MS) */
  maxWait?: number;
};

export type SaveResult<T> = boolean | "made" | { stored: T; made?: boolean };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function useAutosave<T>(o: Opts<T>) {
  const opts = useRef(o);
  opts.current = o;
  const [state, setState] = useState<AutosaveState>("idle");
  const [at, setAt] = useState<number>(0);
  const [err, setErr] = useState("");
  /** the value last stored (or loaded): a change from it saves */
  const base = useRef<T | undefined>(undefined);
  /** the stored value before the last save burst: Undo goes back to it (undefined: no Undo) */
  const undoTo = useRef<T | undefined>(undefined);
  const [canUndo, setCanUndo] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  /** the waiting save was asked for by a click or a pick (now()), not by typing */
  const deliberate = useRef(false);

  /** when the first unsaved key of this run came (0: none waits) */
  const firstKey = useRef(0);
  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } firstKey.current = 0; };
  const due = () => o.ready && base.current !== undefined && !same(opts.current.value, base.current);

  const undo = () => {
    const back = undoTo.current;
    const fn = opts.current.onUndo;
    if (back === undefined || !fn) return;
    // edits wait to be saved: Undo would drop them silently. Save them first; Undo again then.
    if (timer.current || running.current) {
      void run();
      toast("Saving. Select Undo again.", "ok");
      return;
    }
    undoTo.current = undefined;
    setCanUndo(false);
    deliberate.current = true;
    fn(back);
  };

  /** One save; `chained`: edits made during the previous save of the same burst. */
  const run = async (chained = false): Promise<void> => {
    clear();
    if (running.current) { again.current = true; return running.current; }
    const v = opts.current.value;
    if (!opts.current.ready || base.current === undefined || same(v, base.current)) { deliberate.current = false; return; }
    setState("saving");
    const before = base.current;
    const loud = deliberate.current;
    deliberate.current = false;
    const job = (async () => {
      let res: SaveResult<T> = false;
      if (!loud) quietWrites.n += 1;
      try {
        res = await opts.current.save(v);
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        if (!loud) quietWrites.n -= 1;
      }
      running.current = null;
      const ok = !!res;
      const made = res === "made" || (typeof res === "object" && !!res.made);
      if (ok) {
        base.current = typeof res === "object" ? res.stored : v;
        setAt(Date.now());
        setErr("");
        setState("saved");
        // a new burst starts from what was stored before it; a chained save keeps the burst's start
        if (made) undoTo.current = undefined;
        else if (!chained || undoTo.current === undefined) undoTo.current = before;
        setCanUndo(!!opts.current.onUndo && undoTo.current !== undefined);
      } else {
        setState("error");
      }
      if (again.current) { again.current = false; if (!same(opts.current.value, base.current)) await run(true); }
    })();
    running.current = job;
    return job;
  };

  // a new value: wait for typing to stop, but never longer than MAX_WAIT_MS after the first unsaved key
  const key = JSON.stringify(o.value);
  useEffect(() => {
    if (!due()) return;
    setState((s) => (s === "saving" ? s : "waiting"));
    const first = firstKey.current || Date.now();
    if (timer.current) clearTimeout(timer.current);
    const wait = Math.min(opts.current.delay ?? TYPING_MS, Math.max(0, first + (opts.current.maxWait ?? MAX_WAIT_MS) - Date.now()));
    timer.current = setTimeout(() => void run(), wait);
    firstKey.current = first;
  }, [key, o.ready]);

  // leaving the screen saves what waits
  useEffect(() => registerFlusher(() => {
    if (!timer.current && !running.current) return true;
    void run();
    return true;
  }), []);
  useEffect(() => () => { if (timer.current) { clear(); void run(); } }, []);

  /** "Try again" after a save that failed (offline, a server error) */
  const retry = () => { deliberate.current = true; void run(); };

  return {
    state,
    retry,
    error: err,
    savedAt: at,
    /** the stored value is `v` (after load, discard, take theirs): no save, no Undo */
    reset(v: T) { clear(); base.current = v; undoTo.current = undefined; deliberate.current = false; setCanUndo(false); setState("idle"); },
    /** the save that runs now, if any (await it before a discard or a delete) */
    settled: (): Promise<void> => running.current ?? Promise.resolve(),
    /** save at once (a click or a pick: a deliberate save) */
    now: () => { deliberate.current = true; return run(); },
    flush: () => run(),
    pending: () => !!timer.current || !!running.current,
    /** put back the value before the last save burst (the save line's Undo) */
    undo,
    canUndo,
    indicator: <SaveState state={state} at={at} error={err} onUndo={canUndo && state === "saved" ? undo : undefined} onRetry={err ? retry : undefined} />,
  };
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function SaveState({ state, at, error, onUndo, onRetry }: { state: AutosaveState; at: number; error?: string; onUndo?: () => void; onRetry?: () => void }) {
  const text =
    state === "waiting" ? "Editing…" :
    state === "saving" ? "Saving…" :
    state === "saved" ? `Saved ${hhmm(at)}` :
    state === "error" ? (error ? `Could not save: ${error}` : "Not saved. Fix the marked fields.") :
    "All changes saved";
  return (
    <p class={`save-state save-${state}`}>
      <span role="status" aria-live="polite">{text}</span>
      {onUndo && <> <button type="button" class="btn-link save-undo" aria-label="Undo the last save" onClick={onUndo}>Undo</button></>}
      {state === "error" && error && onRetry && <> <button type="button" class="btn-link save-undo" aria-label="Try the save again" onClick={onRetry}>Try again</button></>}
    </p>
  );
}
