/**
 * Dismissed warnings (owner request, 2026-12-06). The owner hides a warning that does not apply
 * ("this paper will never be in PubMed") and the admin remembers it.
 *
 *   warnKey("works", id, "no-pmid")        "works:<id>:no-pmid"  (source:record:kind[:detail])
 *   splitDismissed(warns, dismissed)       { shown, hidden }      hidden = same key dismissed
 *   staleKeys(dismissed, warns, covers)    keys whose condition is gone (covers says which keys
 *                                          the loaded data can judge); the caller drops them
 *   loadDismissed / dismissWarning / undismissWarning   the `dismissed_warnings` collection
 *
 * A key names the issue, not the words: a new kind of issue on the same record has a new key and
 * shows again. The store is its own collection, not settings: a settings save is pending content
 * that the site build reads, and a dismissal must never wait for a publish or change the site.
 */
import { pb } from "./pb";
import { withAuth } from "./session";

export type Keyed = { key: string; text: string };
export type Dismissal = { id?: string; key: string; note?: string; created?: string };

const COLL = "dismissed_warnings";

export function warnKey(source: string, record: string, kind: string, ...detail: string[]): string {
  return [source, record, kind, ...detail].map((x) => String(x ?? "").replace(/:/g, "_")).join(":");
}

/** Warnings split into the ones to show and the dismissed ones (same key). */
export function splitDismissed<T extends { key: string }>(warns: T[], dismissed: Dismissal[]): { shown: T[]; hidden: T[] } {
  const keys = new Set(dismissed.map((d) => d.key));
  const shown: T[] = [];
  const hidden: T[] = [];
  for (const w of warns) (keys.has(w.key) ? hidden : shown).push(w);
  return { shown, hidden };
}

/**
 * Dismissed keys whose warning is gone (a PMID was added, a tile got its image): the condition
 * cleared, so the key is dropped and the warning shows again if the issue comes back. Only keys
 * that `covers` accepts count: the loaded data must be able to judge them (a key for a work that
 * is not in the list, or for a source that did not load, stays).
 */
export function staleKeys(dismissed: Dismissal[], warns: { key: string }[], covers: (key: string) => boolean): string[] {
  const now = new Set(warns.map((w) => w.key));
  return [...new Set(dismissed.map((d) => d.key))].filter((k) => !now.has(k) && covers(k));
}

/** "Dismiss warning: <short text>" (button labels; long warnings cut at a word). */
export function shortText(text: string, max = 70): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 15)).replace(/[\s,.;:]+$/, "")}…`;
}

// ------------------------------------------------------------------ store (shared by every screen)

let cache: Dismissal[] | null = null;
let loading: Promise<Dismissal[]> | null = null;
const subs = new Set<(d: Dismissal[]) => void>();
const tell = () => { for (const fn of subs) fn(cache ?? []); };

/** Called with the dismissed list after each change. Returns an unsubscribe function. */
export function onDismissed(fn: (d: Dismissal[]) => void): () => void {
  subs.add(fn);
  return () => void subs.delete(fn);
}

const toDismissal = (r: any): Dismissal => ({ id: r.id, key: r.key, note: r.note || undefined, created: r.created });

/** Every dismissal (cached for the session). A failed load gives [] (every warning shows). */
export function loadDismissed(fresh = false): Promise<Dismissal[]> {
  if (cache && !fresh) return Promise.resolve(cache);
  if (!loading || fresh) {
    loading = Promise.resolve()
      .then(() => pb.collection(COLL).getFullList({ sort: "created", requestKey: null }))
      .then((rows) => { cache = rows.map(toDismissal); tell(); return cache; })
      .catch(() => { loading = null; return cache ?? []; });
  }
  return loading;
}

/** Saved at once (no publish). Dismissing a key twice keeps one row. */
export async function dismissWarning(key: string, note = ""): Promise<Dismissal> {
  const have = (cache ?? []).find((d) => d.key === key);
  if (have) return have;
  let row: Dismissal;
  try {
    row = toDismissal(await withAuth(() => pb.collection(COLL).create({ key, note }, { requestKey: null })));
  } catch (e) {
    // the unique key: another tab dismissed it first
    const found = await pb.collection(COLL).getFirstListItem(pb.filter("key = {:key}", { key }), { requestKey: null }).catch(() => null);
    if (!found) throw e;
    row = toDismissal(found);
  }
  cache = [...(cache ?? []).filter((d) => d.key !== key), row];
  tell();
  return row;
}

/** Show again: the row goes. Unknown keys are fine. */
export async function undismissWarning(key: string): Promise<void> {
  const rows = await withAuth(() => pb.collection(COLL).getFullList({ filter: pb.filter("key = {:key}", { key }), requestKey: null }));
  for (const r of rows) await withAuth(() => pb.collection(COLL).delete(r.id, { requestKey: null }));
  cache = (cache ?? []).filter((d) => d.key !== key);
  tell();
}

/** Drop stale keys (best effort, silent). */
export async function dropStale(keys: string[]): Promise<void> {
  for (const k of keys) { try { await undismissWarning(k); } catch { /* stays; it is ignored anyway */ } }
}

/** Tests only: forget the session cache. */
export function resetDismissedCache(): void { cache = null; loading = null; tell(); }
