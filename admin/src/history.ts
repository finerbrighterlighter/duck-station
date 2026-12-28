/**
 * Version history (Round B, item 3). Every successful publish stores the published
 * snapshot of each record it changed in `versions` (py/htb/publish/versions.py);
 * `site versions backfill` stored one "initial" version per record published before.
 *
 *   listVersions("posts", id)        → newest first
 *   versionDiff(v.snapshot, rec)     → [{key, then, now}] for the fields that differ
 *   restoreFields(v.snapshot, rec)   → the fields a restore saves (as a pending change)
 */
import { FILE_FIELDS, NOT_EDITABLE } from "./data";
import { pb } from "./pb";
import { fieldsOf, type Rec } from "./records";
import { legacyToI18n, type TileI18n } from "@site/lib/tile-i18n";

export type Version = Rec & { coll: string; record: string; label: string; snapshot: Record<string, unknown>; published_at: string; kind: string; publish: string };
export type DiffRow = { key: string; then: string; now: string; long?: boolean };

export async function listVersions(coll: string, record: string): Promise<Version[]> {
  return pb.collection("versions").getFullList<Version>({
    filter: pb.filter("coll = {:c} && record = {:r}", { c: coll, r: record }),
    sort: "-published_at,-created",
  });
}

const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, sorted(x)]))
      : v;
/** One text per value; empty values ("", null, [], {}) are the same. */
export function norm(v: unknown): string {
  if (v === null || v === undefined || v === false) return "";
  if (Array.isArray(v) && !v.length) return "";
  if (typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length) return "";
  if (typeof v === "string") return v;
  return JSON.stringify(sorted(v));
}

/** Snapshot keys a restore may write: editable, not a file field, and a field the record has. */
function keysOf(coll: string, snapshot: Record<string, unknown>, current: object): string[] {
  const files = FILE_FIELDS[coll] ?? [];
  return Object.keys(snapshot).filter((k) => k !== "image_names" && !NOT_EDITABLE.includes(k) && !files.includes(k) && k in current);
}

const clip = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * A tile version from before migrations 1700000015 / 1700000026 still holds its old keys next to
 * the current ones (1700000045 added those and `_shape`): label_mm, settings.title_my / text_my
 * (web/src/lib/tile-i18n.ts legacyToI18n drops them) and settings.colour_phone go, so the diff
 * and the restore use the current shape only. Other snapshots stay as they are.
 */
export function currentShape(coll: string, snapshot: Record<string, unknown>, current?: Rec): Record<string, unknown> {
  if (coll !== "tiles") return snapshot;
  const { _shape: shape, ...snap } = snapshot;
  const out = legacyToI18n(snap);
  if (out.settings && typeof out.settings === "object" && "colour_phone" in out.settings) {
    const { colour_phone: _p, ...settings } = out.settings as Record<string, unknown>;
    out.settings = settings;
  }
  // an old version knows Burmese only: the other languages' texts stay as they are now
  const added = shape && typeof shape === "object" && Array.isArray((shape as { added?: unknown }).added) ? (shape as { added: unknown[] }).added : [];
  const now = current ? fieldsOf(current).i18n : undefined;
  if ((!("i18n" in snap) || added.includes("i18n")) && now && typeof now === "object") {
    const others = Object.fromEntries(Object.entries(now).filter(([id]) => id !== "mm"));
    out.i18n = { ...others, ...out.i18n };
  }
  return out;
}

/**
 * A tile Inspector draft kept in this browser (ui/safety.tsx, localStorage `htb-draft:tiles/<id>`)
 * from before migration 1700000026 has `labelMm` and settings.title_my / text_my, and no `i18n`:
 * it comes back in the current shape (legacyToI18n), so a restore never writes the old keys.
 */
export function currentDraft<D extends { settings?: Record<string, unknown>; i18n?: unknown }>(d: D): Omit<D, "labelMm"> & { i18n: TileI18n } {
  const { labelMm, ...rest } = d as D & { labelMm?: unknown };
  if (rest.i18n && typeof rest.i18n === "object" && !Array.isArray(rest.i18n)) {
    const m = legacyToI18n({ settings: rest.settings ?? {}, i18n: rest.i18n });
    return { ...rest, settings: m.settings, i18n: m.i18n } as any;
  }
  const m = legacyToI18n({ settings: rest.settings ?? {}, label_mm: typeof labelMm === "string" ? labelMm : "" });
  return { ...rest, settings: m.settings, i18n: m.i18n } as any;
}

/** Fields where the version and the current editable state differ. */
export function versionDiff(coll: string, snapshot0: Record<string, unknown>, rec: Rec): DiffRow[] {
  const current = fieldsOf(rec);
  const snapshot = currentShape(coll, snapshot0, rec);
  return keysOf(coll, snapshot, current)
    .filter((k) => norm(snapshot[k]) !== norm(current[k]))
    .map((k) => {
      const a = norm(snapshot[k]);
      const b = norm(current[k]);
      const yn = (v: unknown, n: string) => (typeof v === "boolean" ? (v ? "Yes" : "No") : n);
      if (a.length <= 160 && b.length <= 160) return { key: k, then: yn(snapshot[k], a), now: yn(current[k], b) };
      // long text: the first lines that differ, and how many lines differ
      const al = a.split("\n");
      const bl = b.split("\n");
      const bs = new Set(bl);
      const as = new Set(al);
      const gone = al.filter((l) => l.trim() && !bs.has(l));
      const added = bl.filter((l) => l.trim() && !as.has(l));
      const sum = (n: number, what: string) => `${n.toLocaleString("en-US")} ${what}`;
      return {
        key: k, long: true,
        then: `${sum(gone.length, gone.length === 1 ? "line only here" : "lines only here")}${gone[0] ? `: “${clip(gone[0], 120)}”` : ""}`,
        now: `${sum(added.length, added.length === 1 ? "line only here" : "lines only here")}${added[0] ? `: “${clip(added[0], 120)}”` : ""}`,
      };
    });
}

/** The version's fields to save back (only fields that differ). */
export function restoreFields(coll: string, snapshot0: Record<string, unknown>, current: Rec): Record<string, unknown> {
  const snapshot = currentShape(coll, snapshot0, current);
  const out: Record<string, unknown> = {};
  for (const r of versionDiff(coll, snapshot, current)) out[r.key] = snapshot[r.key] ?? null;
  return out;
}
