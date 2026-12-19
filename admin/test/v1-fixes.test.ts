// @vitest-environment node
// @pb
/**
 * v1 regression check fixes (2026-12-05), on the throwaway PocketBase.
 *
 *   post time of day   an edit keeps the stored time when the day did not change (PostEditor fieldsOf)
 *   stale Publish at   Discard clears publish_at (data.ts discard)
 *   changed back       the empty-value rule inside JSON fields; clearing "Publish at" settles (live.ts)
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { beforeAll, describe, expect, inject, test } from "vitest";
import { EDITOR, SUPERUSER } from "./creds";
import { login } from "../src/pb";
import { discard, save, type CvRec, type PostRec, type Rec } from "../src/data";
import { changedFields, sameAsLive } from "../src/live";
import { setPublishAt } from "../src/forms/PublishAt";
import { fieldsOf as cvFields, formOf as cvForm } from "../src/screens/CV/cv";
import { fieldsOf, formOf } from "../src/screens/Posts/PostEditor";

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
let n = 0;
const uniq = (p: string) => `${p}-${Date.now()}-${n++}`;
const fresh = (coll: string, id: string) => su.collection(coll).getOne<PostRec>(id);

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
  await login(EDITOR.email, EDITOR.password);
});

describe("post editor keeps the stored time of day", () => {
  test("fieldsOf: same day keeps the time, another day starts at 00:00", () => {
    const f = formOf({ id: "x", collectionId: "", collectionName: "posts", title: "T", url: "/posts/t/", date: "2026-09-24 07:00:00.000Z" } as unknown as PostRec);
    expect(f.date).toBe("2026-09-24");
    expect(fieldsOf(f, "2026-09-24 07:00:00.000Z").date).toBe("2026-09-24 07:00:00.000Z");
    expect(fieldsOf({ ...f, date: "2026-09-25" }, "2026-09-24 07:00:00.000Z").date).toBe("2026-09-25 00:00:00.000Z");
    expect(fieldsOf(f).date).toBe("2026-09-24 00:00:00.000Z");
  });

  test("a 07:00 post: edit the title and restore it, then it is not pending and the date is unchanged", async () => {
    const slug = uniq("seven");
    const live = { title: "Seven", url: `/posts/${slug}/`, slug, kind: "essay", lang: "en", body: "b", date: "2026-09-24 07:00:00.000Z" };
    const r0 = await su.collection("posts").create<PostRec>({ ...live, published: live, published_at: "2026-10-01 00:00:00.000Z", pending: false });
    const f = formOf(r0);
    const r1 = await save("posts", r0.id, fieldsOf({ ...f, title: "Seven, edited" }, r0.date));
    expect(r1.pending).toBe(true);
    expect(r1.date).toBe("2026-09-24 07:00:00.000Z");
    const r2 = await save("posts", r0.id, fieldsOf({ ...formOf(r1), title: "Seven" }, r1.date));
    expect(changedFields(r2)).toEqual([]);
    expect(r2.pending).toBe(false);
    const stored = await fresh("posts", r0.id);
    expect(stored.date).toBe("2026-09-24 07:00:00.000Z");
    expect(stored.pending).toBe(false);
  });
});

describe("Discard clears a Publish at time", () => {
  test("a scheduled change that is discarded leaves no publish_at behind", async () => {
    const slug = uniq("sched");
    const live = { title: "Live", url: `/posts/${slug}/`, slug, kind: "essay", lang: "en", body: "b" };
    const r0 = await su.collection("posts").create<PostRec>({ ...live, published: live, published_at: "2026-10-01 00:00:00.000Z", pending: false });
    await save("posts", r0.id, { ...live, title: "Changed" });
    await su.collection("posts").update(r0.id, { publish_at: "2030-01-01 09:00:00.000Z" });
    await discard("posts", r0.id);
    const got = await fresh("posts", r0.id);
    expect(got.title).toBe("Live");
    expect(got.pending).toBe(false);
    expect(got.publish_at).toBe("");
  });
});

describe("changed back: the empty-value rule inside JSON fields", () => {
  const base = { id: "x", collectionId: "", collectionName: "cv_entries" };
  test("an entry with an empty value equals a missing one, at any depth", () => {
    expect(changedFields({ ...base, fields: { role: "R" }, published: { fields: { role: "R", next: false } } } as Rec)).toEqual([]);
    expect(changedFields({ ...base, fields: { a: { b: "", c: [] }, d: [{ x: 1, y: null }] }, published: { fields: { d: [{ x: 1 }] } } } as Rec)).toEqual([]);
    expect(changedFields({ ...base, fields: { role: "R", next: true }, published: { fields: { role: "R", next: false } } } as Rec)).toEqual(["fields"]);
    expect(changedFields({ ...base, fields: { d: [1, 2] }, published: { fields: { d: [2, 1] } } } as Rec)).toEqual(["fields"]);
    expect(changedFields({ ...base, fields: { n: 0 }, published: { fields: {} } } as Rec)).toEqual(["fields"]); // 0 is a value
    // tile options are on unless false: switching one off is a change
    const tile = { id: "t", collectionId: "", collectionName: "tiles" };
    expect(changedFields({ ...tile, settings: { meta: false }, published: { settings: {} } } as Rec)).toEqual(["settings"]);
    expect(changedFields({ ...tile, settings: { text: "", meta: true }, published: { settings: { meta: true } } } as Rec)).toEqual([]);
  });

  test("CV Next position on, then off: the entry leaves the queue", async () => {
    const live = { section: "experience", order: 0, fields: { role: "R", institution: "I", next: false } };
    const r0 = await su.collection("cv_entries").create<CvRec>({ ...live, published: live, published_at: "2026-10-01 00:00:00.000Z", pending: false });
    const f = cvForm(r0);
    const r1 = await save("cv_entries", r0.id, cvFields({ ...f, values: { ...f.values, next: true } }, r0));
    expect(r1.pending).toBe(true);
    const f1 = cvForm(r1);
    const r2 = await save("cv_entries", r0.id, cvFields({ ...f1, values: { ...f1.values, next: false } }, r1));
    expect(changedFields(r2)).toEqual([]);
    expect((await fresh("cv_entries", r0.id)).pending).toBe(false);
  });
});

describe("changed back: clearing Publish at settles", () => {
  test("a change, a schedule, the change undone, then Clear: not pending", async () => {
    const slug = uniq("clear");
    const live = { title: "Live", url: `/posts/${slug}/`, slug, kind: "essay", lang: "en", body: "b" };
    const r0 = await su.collection("posts").create<PostRec>({ ...live, published: live, published_at: "2026-10-01 00:00:00.000Z", pending: false });
    await save("posts", r0.id, { ...live, title: "Changed" });
    await setPublishAt("posts", r0.id, "2030-01-01 09:00:00.000Z");
    const back = await save("posts", r0.id, live);
    expect(back.pending).toBe(true); // a scheduled record stays pending (sameAsLive refuses publish_at)
    const r = await setPublishAt("posts", r0.id, "");
    expect(sameAsLive(r)).toBe(true);
    expect(r.pending).toBe(false);
    expect((await fresh("posts", r0.id)).pending).toBe(false);
  });

  test("Clear on a record with a real change keeps it pending", async () => {
    const slug = uniq("clear2");
    const live = { title: "Live", url: `/posts/${slug}/`, slug, kind: "essay", lang: "en", body: "b" };
    const r0 = await su.collection("posts").create<PostRec>({ ...live, published: live, published_at: "2026-10-01 00:00:00.000Z", pending: false });
    await save("posts", r0.id, { ...live, title: "Changed" });
    await setPublishAt("posts", r0.id, "2030-01-01 09:00:00.000Z");
    expect((await setPublishAt("posts", r0.id, "")).pending).toBe(true);
  });
});
