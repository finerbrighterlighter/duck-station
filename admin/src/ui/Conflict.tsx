/**
 * Two tabs or devices (Round A, item 4). Before a save the editor calls
 * `check(coll, loaded, mine)`: when the record's `updated` changed since it was
 * loaded, and someone else changed a field that this save would overwrite with
 * another value, a dialog shows both values per field and the owner picks:
 *   "mine"   keep mine: the save goes on and overwrites theirs
 *   "theirs" take theirs: the editor reloads the stored record
 *   "cancel" nothing happens
 * A change that touched none of these fields (e.g. a publish) is not a conflict.
 *
 * Autosave (UX redesign Q3) saves often, so the check must be cheap: an editor calls
 * `noteOwnSave(coll, rec)` after each save, and while the record's `updated` is still the
 * one that this session wrote less than OWN_MS ago, `check` does not ask the server.
 * After a pause longer than OWN_MS the next save asks again.
 */
import { useState } from "preact/hooks";
import { editableOnly, getRecord } from "../data";
import { fieldsOf, type CollName, type Rec, type Records } from "../records";
import { fmtDayTime } from "./date";
import { Modal } from "./Modal";

export type ConflictChoice = "ok" | "mine" | "theirs" | "cancel";
export type ConflictRow = { key: string; theirs: string; mine: string };

/** Keys sorted at every level, so the same object in another key order compares equal. */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, sorted(x)]))
      : v;
const norm = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  return JSON.stringify(sorted(v));
};
const short = (s: string) => (s.length > 160 ? `${s.slice(0, 159)}…` : s);

/** Fields of `mine` that someone else changed (theirs ≠ loaded) to a value other than mine. */
export function conflictRows(mine: object, theirs: Rec, loaded: Rec): ConflictRow[] {
  const t = editableOnly(theirs);
  const m = editableOnly(mine);
  const l = fieldsOf(loaded);
  return Object.keys(m)
    .filter((k) => k in t && norm(t[k]) !== norm(l[k]) && norm(t[k]) !== norm(m[k]))
    .map((k) => ({ key: k, theirs: short(norm(t[k])), mine: short(norm(m[k])) }));
}

/** How long an own save counts as "nobody else saved in between". */
export const OWN_MS = 60_000;
const own = new Map<string, { updated: string; at: number }>();

/** This session stored `rec` (save or create): its `updated` is ours. */
export function noteOwnSave(coll: string, rec: Rec): void {
  if (rec?.id && rec.updated) own.set(`${coll}/${rec.id}`, { updated: rec.updated, at: Date.now() });
}
/** True when `loaded.updated` is what this session wrote a short time ago. */
export function isOwnSave(coll: string, loaded: Rec): boolean {
  const o = own.get(`${coll}/${loaded.id}`);
  return !!o && o.updated === loaded.updated && Date.now() - o.at < OWN_MS;
}

type Open = { theirs: Rec; rows: ConflictRow[]; done: (c: ConflictChoice) => void };

export function useConflict() {
  const [open, setOpen] = useState<Open | null>(null);

  const check = async <C extends CollName>(
    coll: C, loaded: Rec, mine: object,
  ): Promise<{ choice: ConflictChoice; theirs?: Records[C] }> => {
    if (!loaded.updated || isOwnSave(coll, loaded)) return { choice: "ok" };
    const theirs = await getRecord(coll, loaded.id);
    if (theirs.updated === loaded.updated) return { choice: "ok" };
    const rows = conflictRows(mine, theirs, loaded);
    if (!rows.length) return { choice: "ok", theirs };
    const choice = await new Promise<ConflictChoice>((done) => setOpen({ theirs, rows, done }));
    setOpen(null);
    return { choice, theirs };
  };

  const dialog = open && (
    <Modal title="Saved somewhere else" onCancel={() => open.done("cancel")} wide class="conflict">
      <p class="hint">
        Saved at {fmtDayTime(open.theirs.updated)} in another tab or device. These fields differ:
      </p>
      <table class="conflict-table">
        <thead><tr><th scope="col">Field</th><th scope="col">Theirs</th><th scope="col">Mine</th></tr></thead>
        <tbody>
          {open.rows.map((r) => (
            <tr key={r.key}><th scope="row">{r.key}</th><td>{r.theirs || <em>empty</em>}</td><td>{r.mine || <em>empty</em>}</td></tr>
          ))}
        </tbody>
      </table>
      <div class="row conflict-actions">
        <button type="button" class="btn btn-main" onClick={() => open.done("mine")}>Keep mine</button>
        <button type="button" class="btn btn-navy" onClick={() => open.done("theirs")}>Use theirs</button>
        <button type="button" class="btn btn-quiet" onClick={() => open.done("cancel")}>Cancel</button>
      </div>
    </Modal>
  );

  return { check, dialog };
}
