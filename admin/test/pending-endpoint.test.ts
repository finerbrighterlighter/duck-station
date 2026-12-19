// @vitest-environment node
// @pb
/**
 * GET /api/pending (pb_hooks/pending.pb.js) against the throwaway PocketBase of
 * test/setup-pb.ts: one request returns every pending record of the content
 * collections, the count, and the posts and works with a "Publish at" time.
 */
import PocketBase from "pocketbase";
import { beforeAll, describe, expect, inject, test } from "vitest";
import { EDITOR } from "./creds";

const url = () => inject("pbUrl");
const pb = new PocketBase(inject("pbUrl"));
const tag = `pe-${Date.now().toString(36)}`;

type Pending = {
  count: number;
  items: { coll: string; rec: Record<string, unknown> & { id: string } }[];
  scheduled: { coll: string; id: string; label: string; publish_at: string; status: string }[];
};

const get = async (token?: string) =>
  fetch(`${url()}/api/pending`, { headers: token ? { Authorization: token } : {} });

describe("GET /api/pending", () => {
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    await pb.collection("editors").authWithPassword(EDITOR.email, EDITOR.password);
    ids.draft = (await pb.collection("posts").create({ title: `${tag} draft`, url: `/posts/${tag}-d/`, pending: true })).id;
    ids.sched = (await pb.collection("works").create({
      title: `${tag} work`, url: `/works/${tag}/`, pending: true, publish_at: "2031-01-02 03:04:05.000Z",
      published: { title: "old" },
    })).id;
    ids.leaving = (await pb.collection("tiles").create({ type: "Text", unpublish: true, pending: true, published: { type: "Text" } })).id;
    ids.live = (await pb.collection("posts").create({ title: `${tag} live`, url: `/posts/${tag}-l/`, published: { title: "live" } })).id;
  });

  test("an editor gets count, full records and the scheduled list", async () => {
    const r = await get(pb.authStore.token);
    expect(r.status).toBe(200);
    const body = (await r.json()) as Pending;
    expect(body.count).toBe(body.items.length);
    const byId = new Map(body.items.map((i) => [i.rec.id, i]));
    expect(byId.get(ids.draft)?.coll).toBe("posts");
    expect(byId.get(ids.draft)?.rec.title).toBe(`${tag} draft`); // editable fields, as the REST API gives an editor
    expect(byId.get(ids.sched)?.coll).toBe("works");
    expect(byId.get(ids.leaving)?.rec.unpublish).toBe(true);
    expect(byId.has(ids.live)).toBe(false);
    const times = body.items.map((i) => String(i.rec.updated));
    expect([...times].sort().reverse()).toEqual(times); // newest change first
    expect(body.scheduled).toContainEqual({
      coll: "works", id: ids.sched, label: `/works/${tag}/`, publish_at: "2031-01-02 03:04:05.000Z", status: "Changed",
    });
  });

  test("a new record with a time is New; a cleared time leaves the list", async () => {
    await pb.collection("posts").update(ids.draft, { publish_at: "2031-01-01 00:00:00.000Z" });
    let body = (await (await get(pb.authStore.token)).json()) as Pending;
    expect(body.scheduled.find((s) => s.id === ids.draft)?.status).toBe("New");
    const i = body.scheduled.findIndex((s) => s.id === ids.draft);
    expect(i).toBeLessThan(body.scheduled.findIndex((s) => s.id === ids.sched)); // soonest first
    await pb.collection("posts").update(ids.draft, { publish_at: "" });
    body = (await (await get(pb.authStore.token)).json()) as Pending;
    expect(body.scheduled.some((s) => s.id === ids.draft)).toBe(false);
  });

  test("a guest is refused", async () => {
    expect((await get()).status).toBe(401);
    expect((await get("not-a-token")).status).toBe(401);
  });
});
