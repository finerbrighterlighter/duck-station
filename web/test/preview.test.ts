/** Preview builds (admin Preview tab): one record shows the unsaved form fields. */
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyPreview, clearCache, loadAll, PREVIEW_NEW_ID } from "../src/lib/pb";

const COLLECTIONS = [
  "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
  "blood_centres", "institutions", "researchers", "profile", "settings",
];

function tmpFixtures(records: Record<string, unknown[]>): string {
  const dir = mkdtempSync(join(tmpdir(), "htb-prev-"));
  for (const c of COLLECTIONS) writeFileSync(join(dir, `${c}.json`), JSON.stringify(records[c] ?? []));
  return dir;
}

const post = (id: string, published: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => ({
  id, collectionId: "pbc_posts", collectionName: "posts", published, published_at: published ? "2026-12-01 00:00:00.000Z" : null, ...extra,
});
const snap = (title: string, url: string) => ({ title, url, date: "2026-01-01 00:00:00.000Z", lang: "en", image_names: ["a.jpg"] });

afterEach(() => {
  clearCache();
  delete process.env.HTB_PREVIEW_FILE;
});

describe("applyPreview", () => {
  it("replaces the record with the form fields and keeps the snapshot underneath", () => {
    const raw: Record<string, Record<string, any>[]> = { posts: [post("aaaaaaaaaaaaaaa", snap("Old", "/posts/a/"))] };
    const id = applyPreview(raw, { coll: "posts", id: "aaaaaaaaaaaaaaa", fields: { title: "New", url: "/posts/a/", pending: true, published: null } });
    expect(id).toBe("aaaaaaaaaaaaaaa");
    expect(raw.posts).toHaveLength(1);
    const r = raw.posts[0];
    expect(r.title).toBe("New");
    expect(r.published.title).toBe("Old"); // form "published" key is ignored
    expect(r.pending).toBeUndefined();
    expect(r.unpublish).toBe(false);
    expect(r.collectionId).toBe("pbc_posts");
  });

  it("adds a new record with PREVIEW_NEW_ID and the given collection id", () => {
    const raw: Record<string, Record<string, any>[]> = { posts: [] };
    const id = applyPreview(raw, { coll: "posts", id: null, collectionId: "pbc_x", fields: { title: "Brand new" } });
    expect(id).toBe(PREVIEW_NEW_ID);
    expect(raw.posts[0]).toMatchObject({ id: PREVIEW_NEW_ID, collectionId: "pbc_x", collectionName: "posts", title: "Brand new", published: null });
  });

  it("refuses unknown collections and non-object fields", () => {
    expect(() => applyPreview({}, { coll: "editors", id: null, fields: {} })).toThrow(/unknown collection/);
    expect(() => applyPreview({ posts: [] }, { coll: "posts", id: null, fields: [] as any })).toThrow(/object/);
  });
});

describe("loadAll with a preview", () => {
  it("shows the preview record's form fields; every other record keeps its snapshot", async () => {
    const dir = tmpFixtures({
      posts: [
        post("aaaaaaaaaaaaaaa", snap("Old A", "/posts/a/"), { title: "Saved A, not published" }),
        post("bbbbbbbbbbbbbbb", snap("Old B", "/posts/b/"), { title: "Saved B, not published" }),
        post("ccccccccccccccc", null, { title: "Never published C", url: "/posts/c/" }),
      ],
    });
    const site = await loadAll({
      source: "fixtures", fixturesDir: dir,
      preview: { coll: "posts", id: "aaaaaaaaaaaaaaa", fields: { title: "Form A", url: "/posts/a/", date: "2026-02-01 00:00:00.000Z", lang: "en" } },
    });
    const byId = Object.fromEntries(site.posts.map((p) => [p.id, p]));
    expect(byId.aaaaaaaaaaaaaaa.title).toBe("Form A");
    expect((byId.aaaaaaaaaaaaaaa as any).image_names).toEqual(["a.jpg"]); // snapshot extra kept
    expect(byId.aaaaaaaaaaaaaaa.date).toBe("2026-02-01T00:00:00.000Z");
    expect(byId.bbbbbbbbbbbbbbb.title).toBe("Old B"); // other records: snapshot only
    expect(byId.ccccccccccccccc).toBeUndefined(); // never published: not shown
  });

  it("reads HTB_PREVIEW_FILE", async () => {
    const dir = tmpFixtures({ posts: [] });
    const f = join(dir, "req.json");
    writeFileSync(f, JSON.stringify({ coll: "posts", id: null, collectionId: "pbc_posts", fields: { title: "From file", url: "/posts/n/", lang: "en" } }));
    process.env.HTB_PREVIEW_FILE = f;
    const site = await loadAll({ source: "fixtures", fixturesDir: dir });
    expect(site.posts.map((p) => [p.id, p.title])).toEqual([[PREVIEW_NEW_ID, "From file"]]);
  });
});
