/**
 * The one rule for "this record is the same as the live site" (owner request 2026-12-05:
 * a change that is changed back leaves the Publish queue on its own).
 *
 *   changedFields(rec)   editable fields that differ from the `published` snapshot
 *                        (the Publish list shows them, screens/Publish/ChangeRow.tsx)
 *   sameAsLive(rec)      live, not marked for removal, no "Publish at", no editable field differs:
 *                        data.ts `save` then stores `pending: false`, and
 *                        scripts/settle-pending.ts clears records that wait for nothing
 *   settleRecord(col, id) the `pending: false` write both use
 *
 * A value empty on both sides (null, "", false, [], {}) is no change. Inside JSON fields an
 * entry null, "", [] or {} equals a missing one; false does only in FALSE_IS_EMPTY fields
 * (CV entry fields), never in tile settings. Object key order is no change. Snapshot keys the record does not have (e.g. image_names) do not count.
 * No runtime imports: Node runs scripts/settle-pending.ts on this file as is.
 */
import type { Rec } from "./status";

/** Fields the app never writes as content (py/htb/publish/run.py NOT_EDITABLE). */
export const NOT_EDITABLE = [
  "id", "collectionId", "collectionName", "created", "updated", "expand",
  "pending", "published", "published_at", "unpublish", "publish_at",
];

function empty(v: unknown): boolean {
  return v == null || v === false || v === "" || (Array.isArray(v) && v.length === 0)
    || (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0);
}

/**
 * JSON fields whose booleans are off when missing, so an entry `false` inside them equals a
 * missing one: CV entry fields (cv.ts leaves an empty optional field out, e.g. Next position).
 * Not tile settings: their options are on unless `false` (optionOf(...) !== false).
 */
const FALSE_IS_EMPTY: Record<string, string[]> = { cv_entries: ["fields"] };

/**
 * The value with empty object entries (null, "", [], {}; also false with `offIsEmpty`)
 * dropped, at every depth. Array items keep their places; only the objects inside them
 * lose empty entries.
 */
function trimmed(v: unknown, offIsEmpty: boolean): unknown {
  if (Array.isArray(v)) return v.map((x) => trimmed(x, offIsEmpty));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const t = trimmed(x, offIsEmpty);
      if (!empty(t) || (t === false && !offIsEmpty)) out[k] = t;
    }
    return out;
  }
  return v;
}

/** JSON with sorted object keys, so key order does not count as a change. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => `${JSON.stringify(k)}:${stable(x)}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/** Editable fields of `rec` that differ from its `published` snapshot (empty values count as equal). */
export function changedFields<T extends Rec>(rec: T): string[] {
  const fields: Record<string, unknown> = rec;
  const snap = rec.published ?? {};
  const off = FALSE_IS_EMPTY[rec.collectionName] ?? [];
  return Object.keys(rec)
    .filter((k) => !NOT_EDITABLE.includes(k))
    .filter((k) => {
      const [a, b] = [trimmed(fields[k], off.includes(k)), trimmed(snap[k], off.includes(k))];
      return !(empty(a) && empty(b)) && stable(a) !== stable(b);
    });
}

/**
 * True when nothing about `rec` waits for a publish: it is live, stays, has no "Publish at"
 * time (the scheduled publish needs `pending`), and equals its snapshot.
 */
export function sameAsLive<T extends Rec>(rec: T): boolean {
  const snap = rec.published;
  return snap != null && typeof snap === "object" && !rec.unpublish && !rec.publish_at && changedFields(rec).length === 0;
}

/**
 * Store `pending: false` on a record that `sameAsLive` passed. PocketBase has no conditional
 * update, so the answer is checked: when another save changed the record in between, `pending`
 * goes back to true. Returns the stored record.
 */
export async function settleRecord(col: { update(id: string, body: Record<string, unknown>): Promise<Rec> }, id: string): Promise<Rec> {
  const r = await col.update(id, { pending: false });
  return sameAsLive(r) ? r : col.update(id, { pending: true });
}
