/**
 * The Settings status bar (docs/plans/done/2026-12-07-settings-ui.md, "Save bar"; owner 2026-12-07:
 * Settings autosaves like every other screen, decisions.md "Save model (Q3)"). Each form of a tab
 * registers here; one bar shows their joint save state:
 *
 *   Editing… · Saving… · Saved 14:05 · on the site after Publish (Undo) · Not saved. Fix the marked fields.
 *   · Could not save: … · All changes saved
 *
 *   <SaveScope>…forms…<SaveBar /></SaveScope>
 *   useSaveEntry(f);       // in a form (a RecordForm fits)
 *
 * Desktop: sticky at the bottom of the window. Phone: at the top, under the menu (never a
 * full-width bottom bar). The forms save by themselves (record.tsx, ui/autosave.tsx).
 */
import type { ComponentChildren } from "preact";
import { createContext } from "preact";
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import type { AutosaveState } from "../../ui/autosave";
import { href } from "../../route";

/** What the bar needs from one form (a RecordForm fits). */
export type SaveForm = {
  dirty: boolean;
  valid: boolean;
  rec: unknown;
  auto: { state: AutosaveState; error: string; savedAt: number; canUndo: boolean; undo: () => void; retry?: () => void };
};

type Scope = {
  put: (k: symbol, f: SaveForm | null) => void;
  forms: () => SaveForm[];
  /** the bars listen: a form's state changed (the bars are not children of the scope's render) */
  listen: (fn: () => void) => () => void;
};

const Ctx = createContext<Scope | null>(null);

export const useSaveScope = () => useContext(Ctx);

export function SaveScope({ children }: { children: ComponentChildren }) {
  const entries = useRef(new Map<symbol, SaveForm>());
  const sig = useRef("");
  const ears = useRef(new Set<() => void>());
  const scope = useRef<Scope>({
    put: (k, f) => {
      if (f) entries.current.set(k, f); else entries.current.delete(k);
      const s = JSON.stringify([...entries.current.values()].map((x) => [x.auto.state, x.auto.error, x.auto.savedAt, x.auto.canUndo, x.dirty, x.valid]));
      if (s !== sig.current) { sig.current = s; for (const fn of ears.current) fn(); }
    },
    forms: () => [...entries.current.values()],
    listen: (fn) => { ears.current.add(fn); return () => void ears.current.delete(fn); },
  });
  return <Ctx.Provider value={scope.current}>{children}</Ctx.Provider>;
}

/** Register a form with the page's bar. */
export function useSaveEntry(f: SaveForm) {
  const scope = useSaveScope();
  const key = useRef(Symbol("form"));
  useEffect(() => { scope?.put(key.current, f); });
  useEffect(() => () => scope?.put(key.current, null), []);
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The joint state: the worst state of any form first (an error, a held save, a save that runs). */
export function barState(forms: SaveForm[]): { text: string; kind: string; undo?: () => void; retry?: () => void } {
  const err = forms.find((f) => f.auto.state === "error" && f.auto.error);
  if (err) return { text: `Could not save: ${err.auto.error}`, kind: "error", retry: () => { for (const f of forms) if (f.auto.state === "error" && f.auto.error) f.auto.retry?.(); } };
  if (forms.some((f) => f.rec && f.dirty && !f.valid)) return { text: "Not saved. Fix the marked fields.", kind: "error" };
  if (forms.some((f) => f.auto.state === "saving")) return { text: "Saving…", kind: "saving" };
  if (forms.some((f) => f.auto.state === "waiting")) return { text: "Editing…", kind: "waiting" };
  const last = forms.filter((f) => f.auto.state === "saved").sort((a, b) => b.auto.savedAt - a.auto.savedAt)[0];
  if (last) return { text: `Saved ${hhmm(last.auto.savedAt)} · on the site after Publish`, kind: "saved", undo: last.auto.canUndo ? last.auto.undo : undefined };
  return { text: "All changes saved", kind: "idle" };
}

/** The bar itself: sticky at the bottom of the window (desktop); `at="top"`: the phone copy under the header. */
export function SaveBar({ at = "bottom" }: { at?: "top" | "bottom" }) {
  const scope = useSaveScope();
  const [, setTick] = useState(0);
  useEffect(() => scope?.listen(() => setTick((t) => t + 1)), [scope]);
  if (!scope) return null;
  const s = barState(scope.forms());
  return (
    <div class="kb-bar" data-at={at} data-state={s.kind} data-save-bar>
      <p class="kb-state" role={at === "bottom" ? "status" : undefined} aria-live={at === "bottom" ? "polite" : undefined}>{s.text}</p>
      {s.undo && <button type="button" class="btn kb-undo" aria-label="Undo the last save" onClick={s.undo}>Undo</button>}
      {s.kind === "saved" && <a class="btn btn-main kb-pub" href={href("publish")}>Publish</a>}
      {s.retry && <button type="button" class="btn kb-undo" aria-label="Try the save again" onClick={s.retry}>Try again</button>}
    </div>
  );
}
