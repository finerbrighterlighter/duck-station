// @vitest-environment node
// @pb
/** Data layer against the throwaway PocketBase (test/setup-pb.ts). */
import PocketBase from "pocketbase";
import { beforeAll, describe, expect, inject, test } from "vitest";
import { SUPERUSER, EDITOR } from "./creds";
import { login, logout, isLoggedIn, pb } from "../src/pb";
import { createDraft, discard, list, markRemove, pendingCount, pendingList, save } from "../src/data";
import { statusOf } from "../src/status";

const su = new PocketBase(inject("pbUrl"));
let n = 0;
const uniq = (p: string) => `${p}-${Date.now()}-${n++}`;

/** A post as the importer leaves it: fields + snapshot, nothing pending. */
async function publishedPost(title = "Old") {
  const url = `/posts/${uniq("p")}/`;
  return su.collection("posts").create({
    title, url, kind: "essay", lang: "en", body: "old body",
    published: { title, url, kind: "essay", lang: "en", body: "old body" },
    published_at: "2026-01-01 00:00:00.000Z",
    pending: false,
  });
}

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await login(EDITOR.email, EDITOR.password);
});

describe("pb", () => {
  test("login falls back to editors, logout clears", async () => {
    expect(isLoggedIn()).toBe(true);
    expect(pb.authStore.record?.collectionName).toBe("editors");
    logout();
    expect(isLoggedIn()).toBe(false);
    await expect(login(EDITOR.email, "wrong-password")).rejects.toThrow();
    await login(SUPERUSER.email, SUPERUSER.password);
    expect(pb.authStore.record?.collectionName).toBe("_superusers");
    logout();
    await login(EDITOR.email, EDITOR.password);
  });
});

describe("data", () => {
  test("test_save_sets_pending_keeps_snapshot", async () => {
    const p = await publishedPost("Old");
    const r = await save("posts", p.id, { title: "New", published: { title: "hacked" }, pending: false });
    expect(r.title).toBe("New");
    expect(r.pending).toBe(true);
    expect(r.published?.title).toBe("Old");
    const again = await su.collection("posts").getOne(p.id); // a reload still shows the edit
    expect(again.title).toBe("New");
    expect(again.published.title).toBe("Old");
    expect(statusOf(again)).toBe("Changed");
  });

  test("test_create_draft_has_no_snapshot", async () => {
    const r = await createDraft("posts", { title: "Draft", url: `/posts/${uniq("d")}/`, published: { title: "x" } });
    expect(r.published).toBeNull();
    expect(r.pending).toBe(true);
    expect(statusOf(r)).toBe("New");
  });

  test("test_discard_restores_snapshot", async () => {
    const p = await publishedPost("Old");
    await save("posts", p.id, { title: "New", body: "new body" });
    await discard("posts", p.id);
    const r = await su.collection("posts").getOne(p.id);
    expect(r.title).toBe("Old");
    expect(r.body).toBe("old body");
    expect(r.pending).toBe(false);
    expect(r.unpublish).toBe(false);
    expect(r.published.title).toBe("Old");

    const d = await createDraft("posts", { title: "Gone", url: `/posts/${uniq("g")}/` });
    await discard("posts", d.id);
    await expect(su.collection("posts").getOne(d.id)).rejects.toMatchObject({ status: 404 });
  });

  test("test_mark_remove", async () => {
    const p = await publishedPost();
    const r = await markRemove("posts", p.id);
    expect(r.unpublish).toBe(true);
    expect(r.pending).toBe(true);
    expect(statusOf(r)).toBe("Leaving");

    const d = await createDraft("posts", { title: "Gone", url: `/posts/${uniq("g")}/` });
    await markRemove("posts", d.id);
    await expect(su.collection("posts").getOne(d.id)).rejects.toMatchObject({ status: 404 });
  });

  test("test_pending_list_labels", async () => {
    const url = `/posts/${uniq("pl")}/`;
    const post = await createDraft("posts", { title: "Listed", url });
    const tile = await createDraft("tiles", { type: "NextStop", size: "wide", position: 990 });
    const items = (await pendingList()).filter((i) => i.rec.id === post.id || i.rec.id === tile.id);
    expect(items).toHaveLength(2);
    const byColl = Object.fromEntries(items.map((i) => [i.coll, i]));
    expect(byColl.posts.label).toBe(url);
    expect(byColl.posts.status).toBe("New");
    expect(byColl.tiles.label).toBe("NextStop wide");
    expect(await pendingCount()).toBeGreaterThanOrEqual(2);
  });

  test("list filters and sorts", async () => {
    const a = await createDraft("redirects", { from: `/${uniq("a")}/`, to: "/x/", code: 301 });
    const rows = await list("redirects", { filter: `id = "${a.id}"`, sort: "-created" });
    expect(rows.map((r) => r.id)).toEqual([a.id]);
  });
});
