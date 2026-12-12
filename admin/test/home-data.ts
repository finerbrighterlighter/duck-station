/**
 * The in-memory data layer of the Home board tests (home.test.tsx, home-board.test.tsx).
 * Each test file mocks ../src/data with it:
 *
 *   vi.mock("../src/data", async () => (await import("./home-data")).dataMock());
 *   import { store } from "./home-data";
 *
 * Each describe block sets `store` in a beforeEach: the tiles, the other collections
 * (`lists`), and `live` (save, add, remove and discard tell onChange listeners, and
 * pendingCount counts the pending tiles; otherwise nothing is told and the count is 0).
 */
import { vi } from "vitest";

type Any = any; // the tests pass these records as Rec, Draft or plain objects

export const store = {
  tiles: [] as Any[],
  files: [] as Any[],
  works: [] as Any[],
  n: 0,
  /** a slow server: save waits until the test resolves this promise */
  gate: null as null | Promise<void>,
  live: false,
  listeners: new Set<() => void>(),
  /** the records of a collection other than tiles; undefined: the tiles (as the older mocks did) */
  lists: (_c: string): Any[] | undefined => undefined,
};

/** The Burmese site is on (the Inspector's Burmese label shows only then; tile templates step 3). */
export const BURMESE_ON = [{ id: "settings", published: { data: { burmese_enabled: true } } }];

/** A fresh store for each test; `over` sets the describe block's own data. */
export function resetStore(over: Partial<typeof store> = {}): void {
  Object.assign(store, { tiles: [], files: [], works: [], n: 0, gate: null, live: false, lists: () => undefined }, over);
  store.listeners.clear();
}

export function dataMock() {
  const changed = () => { if (store.live) store.listeners.forEach((fn) => fn()); };
  const find = (id: string) => store.tiles.find((t) => t.id === id);
  const list = async (c: string) => {
    const other = c === "tiles" ? undefined : store.lists(c);
    return other ? other.map((r) => structuredClone(r)) : [...store.tiles].sort((a, b) => a.position - b.position).map((t) => structuredClone(t));
  };
  return {
    onChange: (fn: () => void) => { store.listeners.add(fn); return () => store.listeners.delete(fn); },
    listCached: vi.fn(async (c: string, o?: unknown) => ((await import("../src/data")) as any).list(c, o)),
    list: vi.fn(list),
    save: vi.fn(async (_c: string, id: string, fields: Any) => {
      if (store.gate) await store.gate;
      const t = find(id)!;
      Object.assign(t, structuredClone(fields), { pending: true });
      changed();
      return structuredClone(t);
    }),
    createDraft: vi.fn(async (c: string, fields: Any, files?: Record<string, File>) => {
      const id = `new${++store.n}`;
      if (c === "files") {
        const f = { id, collectionId: "files", collectionName: "files", ...fields, file: files?.file?.name ?? "", pending: true, published: null, unpublish: false };
        store.files.push(f);
        return structuredClone(f);
      }
      const t = { id, collectionId: "", collectionName: "tiles", label_mm: "", show_from: "", show_until: "", successor: "", ...structuredClone(fields), pending: true, published: null, unpublish: false };
      store.tiles.push(t);
      changed();
      return structuredClone(t);
    }),
    markRemove: vi.fn(async (_c: string, id: string) => {
      if (!store.live) return undefined;
      const t = find(id)!;
      if (t.published == null) store.tiles = store.tiles.filter((x) => x.id !== id);
      else Object.assign(t, { unpublish: true, pending: true });
      changed();
      return structuredClone(t);
    }),
    discard: vi.fn(async (_c: string, id: string) => {
      if (!store.live) return;
      const t = find(id)!;
      Object.assign(t, structuredClone(t.published), { pending: false, unpublish: false });
      changed();
    }),
    pendingCount: vi.fn(async () => (store.live ? store.tiles.filter((t) => t.pending || t.unpublish).length : 0)),
  };
}
