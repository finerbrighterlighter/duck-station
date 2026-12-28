/**
 * Data layer. Save and publish are two stages:
 *   save / createDraft / markRemove only set `pending`; the live site reads the
 *   `published` snapshot, which only POST /api/publish (py/htb/publish/run.py) writes.
 *
 * `files` arguments go to the SDK as is, so a key such as "images+" appends
 * to a multi-file field and "images" replaces it.
 *
 * Every write fires `onChange` listeners (the top bar refreshes its badge) and
 * updates the session cache in place (cache.ts): lists open from memory, and a write
 * never reloads every list (UX redesign Q1).
 * Every write runs through session.ts `withAuth`: an expired login opens the
 * log-in dialog and the write runs again after it.
 *
 * Pending changes come from one hook, GET /api/pending (pb_hooks/pending.pb.js): hooks
 * run on the server, so PocketBase's random delay for empty filtered lists (non-superuser
 * requests) does not apply. The badge asks again only after a write.
 */
import { pb } from "./pb";
import { withAuth } from "./session";
import { statusOf, type Rec, type Status } from "./status";
import { fieldsOf, narrow, type CollName, type CvRec, type Records } from "./records";
import { dropCached, putCached, cachedList, invalidate } from "./cache";
import { NOT_EDITABLE, sameAsLive, settleRecord } from "./live";

export type { Rec, Status } from "./status";
export type * from "./records";

/** Content collections, same list as py/htb/publish/run.py CONTENT. */
export const CONTENT = [
  "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
  "blood_centres", "institutions", "researchers", "profile", "settings",
] as const;
export type Coll = (typeof CONTENT)[number];

/** Fields the app never writes as content (run.py NOT_EDITABLE); the list lives in live.ts. */
export { NOT_EDITABLE };

/** File fields per collection (editors cannot read the schema, so they are listed here). */
export const FILE_FIELDS: Record<string, string[]> = { posts: ["images"], pages: ["images"], files: ["file"] };

export type PendingItem = { coll: CollName; rec: Rec; status: Status; label: string };

// ------------------------------------------------------------------ change events

const listeners = new Set<(coll?: string) => void>();
/** Called after every write (with the collection). Returns an unsubscribe function. */
export function onChange(fn: (coll?: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
/** A write happened: drop the pending cache, tell the listeners. */
export function changed(coll?: string): void {
  pendingCache = null;
  for (const fn of listeners) fn(coll);
}

// ------------------------------------------------------------------ helpers

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** A file field's value as a list of names (one name, a list, or nothing). */
const names = (v: unknown): string[] => ([] as unknown[]).concat(v ?? []).filter((x): x is string => typeof x === "string");

/** Copy of `fields` without the bookkeeping keys. */
export function editableOnly(fields: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) if (!NOT_EDITABLE.includes(k)) out[k] = v;
  return out;
}

/** Short human label: address, title, name, path, redirect, tile type + size, CV row. */
export function labelOf(coll: string, rec: Rec): string {
  const r: Record<string, unknown> = rec;
  if (coll === "tiles") return [r.type, r.size].filter(Boolean).join(" ") || "tile";
  if (coll === "redirects" && r.from) return `${r.from} → ${r.to ?? ""}`;
  if (coll === "cv_entries") return cvLabel(r);
  for (const k of ["url", "title", "name", "path"]) if (r[k]) return String(r[k]);
  return coll;
}

/** CV section keys as the CV names them. */
export const CV_SECTION: Record<string, string> = {
  education: "Education", experience: "Experience", projects: "Projects", awards: "Awards",
  skills: "Skills", interests: "Research interests", additional: "Additional experience",
};

/** "Projects · Data Manager, CEB Data Warehouse's Dementia Theme" (never "projects 0"). */
export function cvLabel(r: Pick<CvRec, "section" | "order" | "fields"> | Record<string, unknown>): string {
  const f: Record<string, unknown> = isObj(r.fields) ? r.fields : {};
  const section = typeof r.section === "string" ? r.section : "";
  const sec = CV_SECTION[section] ?? (section ? section[0].toUpperCase() + section.slice(1) : "CV");
  const join = (...xs: unknown[]) => xs.filter((x) => typeof x === "string" && x.trim()).join(", ");
  const main =
    join(f.role, f.title) || join(f.degree, f.university) || join(f.area) || join(f.text) || join(f.institution) ||
    (r.order !== undefined && r.order !== "" ? `entry ${Number(r.order) + 1}` : "entry");
  return `${sec} · ${main}`;
}

// ------------------------------------------------------------------ API

export type ListOpts = { filter?: string; sort?: string; fields?: string };

/** Every record of a collection (one request per 1000). `fields` asks only for those fields. */
export async function list<C extends CollName>(coll: C, opts: ListOpts = {}): Promise<Records[C][]> {
  const o: Record<string, string> = {};
  if (opts.filter) o.filter = opts.filter;
  if (opts.sort) o.sort = opts.sort;
  if (opts.fields) o.fields = withBookkeeping(opts.fields);
  return (await pb.collection(coll).getFullList(o)).map((r) => narrow(coll, r));
}

/** One record, read fresh from the server (withAuth: expired sessions trigger relogin now that GUEST_READ is off). */
export async function getRecord<C extends CollName>(coll: C, id: string): Promise<Records[C]> {
  return narrow(coll, await withAuth(() => pb.collection(coll).getOne(id)));
}

/** A `fields` list always carries what statusOf, the cache and the conflict check need. */
function withBookkeeping(fields: string): string {
  const have = new Set(fields.split(",").map((f) => f.trim()).filter(Boolean));
  for (const k of ["id", "collectionName", "updated", "pending", "unpublish", "published_at", "published.id"]) have.add(k);
  return [...have].join(",");
}

/**
 * `list` from the session cache (cache.ts): the first call loads, later calls answer
 * from memory. Writes through this module update the cached lists in place.
 * `maxAgeMs` (default 5 minutes) reloads in the background when the copy is older,
 * so changes made elsewhere (the CLI, another device) still show up.
 */
export function listCached<C extends CollName>(coll: C, opts: ListOpts = {}, maxAgeMs?: number): Promise<Records[C][]> {
  return cachedList(coll, opts, () => list(coll, opts), maxAgeMs);
}
export { invalidate, onCacheUpdate, peekCached } from "./cache";

export async function createDraft<C extends CollName>(
  coll: C,
  fields: Record<string, unknown>,
  files?: Record<string, File | File[]>,
): Promise<Records[C]> {
  const rec = narrow(coll, await withAuth(() => pb.collection(coll).create({
    ...editableOnly(fields), ...(files ?? {}), pending: true, published: null, unpublish: false,
  })));
  putCached(coll, rec);
  changed(coll);
  return rec;
}

/**
 * Several new drafts at once (the people a work's author list adds): one batch request
 * (PocketBase /api/batch, one transaction) where the server allows batches, else one
 * request each. Returns the made records in the same order.
 */
export async function createDrafts<C extends CollName>(coll: C, many: Record<string, unknown>[]): Promise<Records[C][]> {
  if (!many.length) return [];
  const body = (f: Record<string, unknown>) => ({ ...editableOnly(f), pending: true, published: null, unpublish: false });
  let made: Records[C][] | null = null;
  if (many.length > 1) {
    try {
      made = await withAuth(async () => {
        // the server takes at most 100 requests per batch (pb_migrations/1700000025): 50 at a time
        const out: Records[C][] = [];
        for (let i = 0; i < many.length; i += 50) {
          const b = pb.createBatch();
          for (const f of many.slice(i, i + 50)) b.collection(coll).create(body(f));
          out.push(...(await b.send()).map((r) => narrow(coll, r.body)));
        }
        return out;
      });
    } catch (err) {
      // batches off on this server (403): one request each; any other error is real
      if (!isObj(err) || err.status !== 403) throw err;
    }
  }
  if (!made) {
    made = [];
    for (const f of many) made.push(narrow(coll, await withAuth(() => pb.collection(coll).create(body(f)))));
  }
  for (const r of made) putCached(coll, r);
  changed(coll);
  return made;
}

/**
 * Store editable fields. The record waits for the next publish (`pending`) unless the save
 * leaves it equal to its live snapshot (live.ts `sameAsLive`): a change that is changed back
 * (a resize and back, a text and back, an Undo) leaves the Publish queue on its own.
 * The rule needs the stored record, so it runs on the server's answer: only a save that
 * ends equal to the snapshot costs a second request (live.ts `settleRecord`).
 * `unpublish: false` in `fields` takes back a removal (the board's Undo); nothing else here
 * writes `unpublish` (markRemove sets it).
 */
export async function save<C extends CollName>(
  coll: C,
  id: string,
  fields: Record<string, unknown>,
  files?: Record<string, File | File[]>,
): Promise<Records[C]> {
  const keep = fields.unpublish === false ? { unpublish: false } : {};
  let rec = narrow(coll, await withAuth(() => pb.collection(coll).update(id, { ...editableOnly(fields), ...keep, ...(files ?? {}), pending: true })));
  if (sameAsLive(rec)) {
    // the save is stored either way: a failed second request only leaves the record pending
    try { rec = narrow(coll, await withAuth(() => settleRecord(pb.collection(coll), id))); } catch { /* stays pending */ }
  }
  putCached(coll, rec);
  changed(coll);
  return rec;
}

/** Draft: delete. Otherwise copy the snapshot back into the editable fields and clear "Publish at". */
export function discard(coll: CollName, id: string): Promise<void> {
  return withAuth(() => discardNow(coll, id));
}
async function discardNow(coll: CollName, id: string): Promise<void> {
  const stored = await getRecord(coll, id);
  const rec = fieldsOf(stored);
  if (stored.published == null) {
    await pb.collection(coll).delete(id);
    dropCached(coll, id);
    changed(coll);
    return;
  }
  const snap = stored.published;
  const fileFields = FILE_FIELDS[coll] ?? [];
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(snap)) {
    if (NOT_EDITABLE.includes(k) || !(k in rec)) continue; // snapshot extras (e.g. image_names)
    if (fileFields.includes(k)) {
      // keep only snapshot files that still exist; uploads made since are dropped
      const have = new Set(names(rec[k]));
      const keep = names(v).filter((name) => have.has(name));
      patch[k] = Array.isArray(rec[k]) ? keep : (keep[0] ?? null);
    } else {
      patch[k] = v;
    }
  }
  // a "Publish at" time was for the dropped change: left behind, it would publish the next edit by itself
  if (rec.publish_at) patch.publish_at = "";
  putCached(coll, narrow(coll, await pb.collection(coll).update(id, { ...patch, pending: false, unpublish: false })));
  changed(coll);
}

/** Draft: delete (returns the deleted record). Otherwise mark for removal at the next publish. */
export function markRemove<C extends CollName>(coll: C, id: string): Promise<Records[C]> {
  return withAuth(() => markRemoveNow(coll, id));
}
async function markRemoveNow<C extends CollName>(coll: C, id: string): Promise<Records[C]> {
  const rec = await getRecord(coll, id);
  if (rec.published == null) {
    await pb.collection(coll).delete(id);
    dropCached(coll, id);
    changed(coll);
    return rec;
  }
  const out = narrow(coll, await pb.collection(coll).update(id, { unpublish: true, pending: true }));
  putCached(coll, out);
  changed(coll);
  return out;
}

/** A post or work with "Publish at" set (the scheduled publish, ops/htb-schedule.timer). */
export type Scheduled = { coll: string; id: string; label: string; publish_at: string; status: Status };

export type PendingInfo = { count: number; items: PendingItem[]; scheduled: Scheduled[] };

type PendingWire = {
  count: number;
  items: { coll: CollName; rec: Rec }[];
  scheduled?: { coll: string; id: string; label: string; publish_at: string; status?: Status }[];
};

let pendingCache: Promise<PendingInfo> | null = null;

/** GET /api/pending: every pending change and the scheduled ones, in one request. Cached until the next write. */
export function pendingInfo(fresh = false): Promise<PendingInfo> {
  if (fresh || !pendingCache) {
    const p = pb.send<PendingWire>("/api/pending", { method: "GET" }).then((w) => ({
      count: w.count,
      items: w.items.map(({ coll, rec }) => ({ coll, rec, status: statusOf(rec), label: labelOf(coll, rec) })),
      scheduled: (w.scheduled ?? []).map((x) => ({ ...x, status: x.status ?? "New" })),
    }));
    p.catch(() => { if (pendingCache === p) pendingCache = null; });
    pendingCache = p;
  }
  return pendingCache;
}

export async function pendingList(fresh = false): Promise<PendingItem[]> {
  return (await pendingInfo(fresh)).items;
}

export async function pendingCount(fresh = false): Promise<number> {
  return (await pendingInfo(fresh)).count;
}
