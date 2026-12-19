import { describe, expect, test, vi } from "vitest";
import { cachedList, dropCached, invalidate, onCacheUpdate, peekCached, putCached } from "../src/cache";
import type { PostRec, TileRec, WorkRec } from "../src/records";

const rec = (id: string, extra: Record<string, unknown> = {}): unknown => ({ id, collectionId: "c", collectionName: "posts", ...extra });
const r = (id: string, extra: Record<string, unknown> = {}) => rec(id, extra) as PostRec;
const w = (id: string) => rec(id) as WorkRec;
const t = (id: string) => rec(id) as TileRec;

describe("session cache (Q1)", () => {
  test("the second call answers from memory", async () => {
    invalidate();
    const load = vi.fn(async () => [r("a")]);
    expect(await cachedList("posts", {}, load)).toHaveLength(1);
    expect(await cachedList("posts", {}, load)).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(1);
  });
  test("a write updates every cached list of the collection in place", async () => {
    invalidate();
    await cachedList("posts", { sort: "-date" }, async () => [r("a", { title: "old" })]);
    await cachedList("posts", { fields: "id,title" }, async () => [r("a", { title: "old" })]);
    const seen: string[] = [];
    const off = onCacheUpdate((c) => seen.push(c));
    putCached("posts", r("a", { title: "new" }));
    putCached("posts", r("b"));
    expect(peekCached("posts", { sort: "-date" })!.map((x) => x.title ?? x.id)).toEqual(["new", "b"]);
    expect(peekCached("posts", { fields: "id,title" })![0].title).toBe("new");
    dropCached("posts", "a");
    expect(peekCached("posts", { sort: "-date" })!.map((x) => x.id)).toEqual(["b"]);
    expect(seen).toEqual(["posts", "posts", "posts"]);
    off();
  });
  test("an old copy answers at once and reloads in the background", async () => {
    invalidate();
    let n = 0;
    const load = vi.fn(async () => [w(`v${++n}`)]);
    await cachedList("works", {}, load);
    const now = Date.now;
    Date.now = () => now() + 10 * 60_000;
    try {
      expect((await cachedList("works", {}, load))[0].id).toBe("v1");
    } finally {
      Date.now = now;
    }
    await new Promise((ok) => setTimeout(ok, 0));
    expect(peekCached("works")![0].id).toBe("v2");
  });
  test("a failed first load is not cached", async () => {
    invalidate();
    await expect(cachedList("tiles", {}, async () => { throw new Error("down"); })).rejects.toThrow("down");
    expect(await cachedList("tiles", {}, async () => [t("t")])).toHaveLength(1);
  });
});
