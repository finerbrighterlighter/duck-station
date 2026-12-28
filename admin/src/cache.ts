/**
 * Session cache of record lists (UX redesign Q1, 2026-12-03).
 *
 *   cachedList(coll, opts, load)   the first call loads; later calls answer from memory
 *   putCached(coll, rec)           a write: replace (or add) the record in every cached list of coll
 *   dropCached(coll, id)           a delete: take it out of every cached list of coll
 *   invalidate(coll?)              forget one collection (or everything)
 *   onCacheUpdate(fn)              called with the collection after any of the above
 *   peekCached(coll, opts)         the cached copy now, or undefined (no request)
 *
 * The cache lives in memory only: a reload of the page starts empty. A copy older than
 * `maxAgeMs` is still returned at once, and reloads in the background.
 */
import { isColl, type CollName, type Records } from "./records";

type Entry<T> = { at: number; data: T[] | null; promise: Promise<T[]> };
/** The cached lists of each collection, by request options. */
type Store = { [C in CollName]: Map<string, Entry<Records[C]>> };
const store: Store = {
  works: new Map(), posts: new Map(), pages: new Map(), cv_entries: new Map(), tiles: new Map(),
  files: new Map(), redirects: new Map(), blood_centres: new Map(), institutions: new Map(),
  researchers: new Map(), profile: new Map(), settings: new Map(), publishes: new Map(),
};
const subs = new Set<(coll: string) => void>();
export const MAX_AGE_MS = 5 * 60_000;

const keyOf = (opts: object) => JSON.stringify(opts);
const entriesOf = <C extends CollName>(coll: C): Store[C] => store[coll];

export function onCacheUpdate(fn: (coll: string) => void): () => void {
  subs.add(fn);
  return () => void subs.delete(fn);
}
const tell = (coll: string) => { for (const fn of subs) fn(coll); };

export function peekCached<C extends CollName>(coll: C, opts: object = {}): Records[C][] | undefined {
  return entriesOf(coll).get(keyOf(opts))?.data ?? undefined;
}

export function cachedList<C extends CollName>(coll: C, opts: object, load: () => Promise<Records[C][]>, maxAgeMs = MAX_AGE_MS): Promise<Records[C][]> {
  const key = keyOf(opts);
  const e = entriesOf(coll).get(key);
  if (e && e.data) {
    if (Date.now() - e.at > maxAgeMs) refresh(key, coll, load);
    return Promise.resolve(e.data);
  }
  if (e) return e.promise;
  return refresh(key, coll, load);
}

function refresh<C extends CollName>(key: string, coll: C, load: () => Promise<Records[C][]>): Promise<Records[C][]> {
  const entries = entriesOf(coll);
  const old = entries.get(key);
  const promise = load().then((data) => {
    const cur = entries.get(key);
    if (cur && cur.promise === promise) {
      cur.data = data;
      cur.at = Date.now();
      if (old?.data) tell(coll);
    }
    return data;
  });
  promise.catch(() => {
    const cur = entries.get(key);
    if (cur && cur.promise === promise) {
      if (cur.data) cur.promise = Promise.resolve(cur.data);
      else entries.delete(key);
    }
  });
  entries.set(key, { at: old?.at ?? 0, data: old?.data ?? null, promise });
  return old?.data ? Promise.resolve(old.data) : promise;
}

export function putCached<C extends CollName>(coll: C, rec: Records[C]): void {
  let hit = false;
  for (const e of entriesOf(coll).values()) {
    if (!e.data) continue;
    const i = e.data.findIndex((r) => r.id === rec.id);
    e.data = i < 0 ? [...e.data, rec] : e.data.map((r, j) => (j === i ? { ...r, ...rec } : r));
    e.promise = Promise.resolve(e.data);
    hit = true;
  }
  if (hit) tell(coll);
}

export function dropCached<C extends CollName>(coll: C, id: string): void {
  let hit = false;
  for (const e of entriesOf(coll).values()) {
    if (!e.data) continue;
    e.data = e.data.filter((r) => r.id !== id);
    e.promise = Promise.resolve(e.data);
    hit = true;
  }
  if (hit) tell(coll);
}

export function invalidate(coll?: string): void {
  if (!coll) for (const m of Object.values(store)) m.clear();
  if (coll && isColl(coll)) store[coll].clear();
  if (coll) tell(coll);
}
