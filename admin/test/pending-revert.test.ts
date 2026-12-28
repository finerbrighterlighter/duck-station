// @vitest-environment node
// @pb
/**
 * A change that is changed back leaves the Publish queue (owner request 2026-12-05):
 * data.ts `save` stores `pending: false` when the record ends equal to its snapshot
 * (live.ts `sameAsLive`), and scripts/settle-pending.ts settles older ones.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { beforeAll, describe, expect, inject, test } from "vitest";
import { EDITOR, SUPERUSER } from "./creds";
import { login, pb } from "../src/pb";
import { createDraft, markRemove, pendingList, save, type Rec, type TileRec } from "../src/data";
import { changedFields, sameAsLive, settleRecord } from "../src/live";
import { layoutFields, reorderFields, withSlot } from "../src/screens/Home/layout";
import { settle } from "../scripts/settle-pending";

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
let n = 0;
const uniq = (p: string) => `${p}-${Date.now()}-${n++}`;

/** A live desktop tile as a publish leaves it: fields equal to the snapshot, nothing pending. */
async function liveTile(position: number, span = { cols: 3, rows: 1 }): Promise<TileRec> {
  const f = {
    type: "Text", size: "small", position, layout_name: "desktop",
    layout: { desktop: { position, size: "small", span } }, settings: { text: `t${position}` },
  };
  return su.collection("tiles").create({ ...f, published: f, published_at: "2026-01-01 00:00:00.000Z", pending: false });
}

async function livePost(): Promise<Rec> {
  const f = { title: "Old", url: `/posts/${uniq("p")}/`, kind: "essay", lang: "en", body: "old body" };
  return su.collection("posts").create({ ...f, published: f, published_at: "2026-01-01 00:00:00.000Z", pending: false });
}

const fresh = (coll: string, id: string) => su.collection(coll).getOne<TileRec>(id);
const queued = async (ids: string[]) => (await pendingList(true)).filter((i) => ids.includes(i.rec.id)).map((i) => i.rec.id);

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await login(EDITOR.email, EDITOR.password);
});

describe("sameAsLive", () => {
  const base = { id: "x", collectionId: "", collectionName: "posts" };
  test("live and equal (empty values, key order) is the same; new, leaving or changed is not", () => {
    expect(sameAsLive({ ...base, a: "", b: { y: 1, x: 2 }, published: { a: null, b: { x: 2, y: 1 } } })).toBe(true);
    expect(sameAsLive({ ...base, a: "x", published: null })).toBe(false);
    expect(sameAsLive({ ...base, a: "x", unpublish: true, published: { a: "x" } })).toBe(false);
    expect(sameAsLive({ ...base, a: "y", published: { a: "x" } })).toBe(false);
    expect(changedFields({ ...base, a: "y", published: { a: "x" } })).toEqual(["a"]);
    expect(sameAsLive({ ...base, a: "x", publish_at: "2026-12-06 01:00:00.000Z", published: { a: "x" } })).toBe(false);
  });
  test("settleRecord puts pending back when another save changed the record in between", async () => {
    const writes: Record<string, unknown>[] = [];
    const col = { update: async (_id: string, body: Record<string, unknown>) => { writes.push(body); return { ...base, a: "theirs", published: { a: "x" }, ...body } as Rec; } };
    expect((await settleRecord(col, "x")).pending).toBe(true);
    expect(writes).toEqual([{ pending: false }, { pending: true }]);
  });
});

describe("save: changed back leaves the queue", () => {
  test("resize, push neighbours, then all back: no tile stays pending", async () => {
    const [a, b, c] = [await liveTile(1), await liveTile(2), await liveTile(3)];
    const ids = [a.id, b.id, c.id];
    // resize a (as Home.tsx onResize), then move a to the end (as onInsert: b and c move up)
    await save("tiles", a.id, layoutFields(withSlot(a, "desktop", { span: { cols: 6, rows: 2 } })));
    const now = await Promise.all(ids.map((id) => fresh("tiles", id)));
    const moved = reorderFields(now, [now[1], now[2], now[0]], "desktop");
    await Promise.all(moved.map(({ tile, fields }) => save("tiles", tile.id, fields)));
    expect((await Promise.all(ids.map((id) => fresh("tiles", id)))).every((t) => t.pending)).toBe(true);
    expect(await queued(ids)).toHaveLength(3);

    // move back and resize back
    const later = await Promise.all(ids.map((id) => fresh("tiles", id)));
    const order = [later[1], later[2], later[0]].sort((x, y) => x.position - y.position);
    const back = reorderFields(order, [later[0], later[1], later[2]], "desktop");
    await Promise.all(back.map(({ tile, fields }) => save("tiles", tile.id, fields)));
    const a2 = await fresh("tiles", a.id);
    await save("tiles", a.id, layoutFields(withSlot(a2, "desktop", { span: { cols: 3, rows: 1 } })));

    const end = await Promise.all(ids.map((id) => fresh("tiles", id)));
    expect(end.map((t) => [t.position, t.pending])).toEqual([[1, false], [2, false], [3, false]]);
    expect(await queued(ids)).toEqual([]);
  });

  test("a text edited and restored is not pending; the Publish list never sees it", async () => {
    const p = await livePost();
    const r1 = await save("posts", p.id, { title: "New" });
    expect(r1.pending).toBe(true);
    const r2 = await save("posts", p.id, { title: "Old" });
    expect(r2.pending).toBe(false);
    expect((await fresh("posts", p.id)).pending).toBe(false);
    expect(await queued([p.id])).toEqual([]);
  });

  test("a real change stays pending", async () => {
    const p = await livePost();
    await save("posts", p.id, { title: "New" });
    const r = await save("posts", p.id, { body: "old body" }); // title still differs
    expect(r.pending).toBe(true);
    expect(await queued([p.id])).toEqual([p.id]);
  });

  test("a scheduled post changed back stays pending, so the scheduled publish still runs", async () => {
    const p = await livePost();
    await su.collection("posts").update(p.id, { publish_at: "2027-01-01 00:00:00.000Z" });
    await save("posts", p.id, { title: "New" });
    expect((await save("posts", p.id, { title: "Old" })).pending).toBe(true);
  });

  test("a new record stays pending, also when saved again unchanged", async () => {
    const d = await createDraft("posts", { title: "Draft", url: `/posts/${uniq("d")}/` });
    const r = await save("posts", d.id, { title: "Draft" });
    expect(r.pending).toBe(true);
    expect(await queued([d.id])).toEqual([d.id]);
  });

  test("a removal stays when fields are saved back; Undo of the removal (unpublish: false) settles it", async () => {
    const t = await liveTile(9);
    await markRemove("tiles", t.id);
    const r = await save("tiles", t.id, { settings: { text: "t9" } });
    expect([r.unpublish, r.pending]).toEqual([true, true]);
    expect(await queued([t.id])).toEqual([t.id]);
    const undone = await save("tiles", t.id, { unpublish: false }); // Home "Remove from queue" Undo (coming.ts)
    expect([undone.unpublish, undone.pending]).toEqual([false, false]);
    expect(await queued([t.id])).toEqual([]);
  });
});

describe("scripts/settle-pending.ts", () => {
  test("settles only pending records equal to their snapshot; dry run writes nothing", async () => {
    const same = await livePost();
    await su.collection("posts").update(same.id, { pending: true }); // saved before 2026-12-05
    const changed = await livePost();
    await su.collection("posts").update(changed.id, { title: "Other", pending: true });
    const leaving = await liveTile(20);
    await su.collection("tiles").update(leaving.id, { pending: true, unpublish: true });
    const draft = await createDraft("posts", { title: "D", url: `/posts/${uniq("s")}/` });

    const dry = await settle(pb, false);
    expect(dry.map((s) => s.id)).toContain(same.id);
    expect((await fresh("posts", same.id)).pending).toBe(true);

    const done = (await settle(pb, true)).map((s) => s.id);
    expect(done).toContain(same.id);
    for (const id of [changed.id, leaving.id, draft.id]) expect(done).not.toContain(id);
    expect((await fresh("posts", same.id)).pending).toBe(false);
    expect((await fresh("posts", changed.id)).pending).toBe(true);
    expect((await fresh("tiles", leaving.id)).pending).toBe(true);
    expect((await fresh("posts", draft.id)).pending).toBe(true);
  });
});
