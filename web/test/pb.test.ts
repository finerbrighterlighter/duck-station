import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadAll, fileLocation, clearCache, pick, FIXTURES_DIR } from "../src/lib/pb";

const fixture = (name: string) => JSON.parse(readFileSync(join(FIXTURES_DIR, `${name}.json`), "utf-8"));

const COLLECTIONS = [
  "works", "posts", "pages", "cv_entries", "tiles", "files", "redirects",
  "blood_centres", "institutions", "researchers", "profile", "settings",
];

/** A minimal fixtures dir: every collection empty except the given ones. */
function tmpFixtures(records: Record<string, unknown[]>): string {
  const dir = mkdtempSync(join(tmpdir(), "htb-fx-"));
  for (const c of COLLECTIONS) writeFileSync(join(dir, `${c}.json`), JSON.stringify(records[c] ?? []));
  return dir;
}

const rec = (id: string, published: unknown, extra: Record<string, unknown> = {}) => ({
  id, collectionId: "pbc_posts", collectionName: "posts", published, published_at: "2026-12-03 00:00:00.000Z", ...extra,
});

afterEach(() => {
  clearCache();
  vi.unstubAllGlobals();
});

describe("loadAll (fixtures)", () => {
  it("returns posts whose title equals the snapshot title", async () => {
    const site = await loadAll({ source: "fixtures" });
    const snaps = fixture("posts").filter((r: any) => r.published);
    expect(site.posts.length).toBe(snaps.length);
    const byId = new Map(snaps.map((r: any) => [r.id, r.published.title]));
    for (const p of site.posts) expect(p.title).toBe(byId.get(p.id));
  });

  it("test_loader_ignores_pending_fields", async () => {
    const dir = tmpFixtures({
      posts: [rec("aaaaaaaaaaaaaaa", { title: "Old", url: "/posts/x/", date: "2026-01-01 00:00:00.000Z" },
        { title: "New", pending: true })],
    });
    const site = await loadAll({ source: "fixtures", fixturesDir: dir });
    expect(site.posts).toHaveLength(1);
    expect(site.posts[0].title).toBe("Old");
    // the shipped fixture has the same case
    clearCache();
    const real = await loadAll({ source: "fixtures" });
    const lh = real.posts.find((p) => p.url === "/posts/learning_html/")!;
    expect(lh.title).toBe("Learning HTML");
  });

  it("drops records with no snapshot", async () => {
    const site = await loadAll({ source: "fixtures" });
    expect(site.posts.find((p) => p.url === "/posts/unpublished_draft/")).toBeUndefined();
  });

  it("covers every collection with real data", async () => {
    const site = await loadAll({ source: "fixtures" });
    expect(site.works).toHaveLength(16); // every work has a page (the render flag is retired)
    expect(site.posts.find((p) => p.url === "/posts/DScHc/")).toBeTruthy();
    expect(site.pages.find((p) => p.url === "/mm/about/")?.lang).toBe("mm");
    expect(site.cv.length).toBeGreaterThan(5);
    expect(site.tiles.map((t) => t.position)).toEqual([...site.tiles.map((t) => t.position)].sort((a, b) => a - b));
    expect(site.files.find((f) => f.path.includes(" "))).toBeTruthy();
    expect(site.researchers.length).toBeGreaterThan(0);
    expect(site.institutions.length).toBeGreaterThan(0);
    expect(site.blood.length).toBeGreaterThan(0);
    expect(site.redirects.length).toBeGreaterThan(0);
    expect(site.profile.identity.name).toBe("Htun Teza");
    expect(site.settings.work_filters).toBeTruthy();
    expect(site.posts.some((p) => p.private)).toBe(true);
    expect(site.cv.find((c) => c.fields.until)?.section).toBe("experience");
    const w2026 = site.works.find((w) => w.url.startsWith("/works/journal/2026_"))!;
    expect(w2026.facts?.subjects?.value).toBe("114,364");
  });

  it("sorts works and posts newest first and normalises dates to ISO", async () => {
    const site = await loadAll({ source: "fixtures" });
    const d = site.posts.map((p) => p.date);
    expect(d).toEqual([...d].sort().reverse());
    expect(site.works[0].date).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const tile = site.tiles.find((t) => t.type === "Clock")!;
    expect(tile.show_until).toBeNull();
  });

  it("HTB_PUBLISH_IDS overlay uses editable fields for the listed ids", async () => {
    const dir = tmpFixtures({
      posts: [
        rec("aaaaaaaaaaaaaaa", { title: "Old", url: "/posts/a/" }, { title: "New", url: "/posts/a/", pending: true }),
        rec("bbbbbbbbbbbbbbb", null, { title: "Brand new", url: "/posts/b/", pending: true }),
        rec("ccccccccccccccc", { title: "Gone", url: "/posts/c/" }, { title: "Gone", url: "/posts/c/", unpublish: true }),
        rec("ddddddddddddddd", { title: "Untouched", url: "/posts/d/" }, { title: "Draft edit", pending: true }),
      ],
    });
    const site = await loadAll({
      source: "fixtures", fixturesDir: dir,
      publishIds: ["aaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbb", "ccccccccccccccc"],
    });
    const titles = site.posts.map((p) => p.title).sort();
    expect(titles).toEqual(["Brand new", "New", "Untouched"]);
    const a = site.posts.find((p) => p.id === "aaaaaaaaaaaaaaa") as any;
    expect(a.pending).toBeUndefined();
    expect(a.published).toBeUndefined();
  });

  it("publish overlay keeps snapshot-only extras (image_names) under the editable fields", async () => {
    const dir = tmpFixtures({
      posts: [
        rec("eeeeeeeeeeeeeee",
          { title: "Old", url: "/posts/e/", images: ["a_x1.webp"], image_names: { "a.webp": "a_x1.webp" } },
          { title: "New", url: "/posts/e/", images: ["a_x1.webp"], cover: "a.webp", pending: true }),
        // an editable field always wins over the snapshot value
        rec("fffffffffffffff", { title: "Old", url: "/posts/f/", image_names: { x: "y" } },
          { title: "New", url: "/posts/f/", image_names: { x: "z" }, pending: true }),
      ],
    });
    const site = await loadAll({ source: "fixtures", fixturesDir: dir, publishIds: ["eeeeeeeeeeeeeee", "fffffffffffffff"] });
    const e = site.posts.find((p) => p.id === "eeeeeeeeeeeeeee") as any;
    expect(e.title).toBe("New");
    expect(e.cover).toBe("a.webp");
    expect(e.image_names).toEqual({ "a.webp": "a_x1.webp" });
    expect(e.published).toBeUndefined();
    const f = site.posts.find((p) => p.id === "fffffffffffffff") as any;
    expect(f.image_names).toEqual({ x: "z" });
  });

  it("pick: unpublish gives nothing; guests get the snapshot only", () => {
    const raw = { id: "g", published: { title: "Snap", extra: 1 }, title: "Edit", unpublish: false };
    expect(pick(raw, new Set())).toEqual({ title: "Snap", extra: 1 });
    expect(pick({ ...raw, unpublish: true }, new Set(["g"]))).toBeNull();
    expect(pick(raw, new Set(["g"]))).toEqual({ extra: 1, title: "Edit" });
    expect(pick({ id: "h", published: null, title: "New" }, new Set(["h"]))).toEqual({ title: "New" });
  });

  it("blood centres sort by order (missing last), then name", async () => {
    const b = (id: string, name: string, order?: unknown) =>
      ({ ...rec(id, { name, ...(order === undefined ? {} : { order }) }), collectionName: "blood_centres" });
    const dir = tmpFixtures({
      blood_centres: [b("b1", "Zeta", 1), b("b2", "Alpha"), b("b3", "Beta", 0), b("b4", "Gamma", 1), b("b5", "Aardvark", null)],
    });
    const site = await loadAll({ source: "fixtures", fixturesDir: dir });
    expect(site.blood.map((c) => c.name)).toEqual(["Beta", "Gamma", "Zeta", "Aardvark", "Alpha"]);
  });

  it("fixture blood centres keep the live order", async () => {
    const site = await loadAll({ source: "fixtures" });
    expect(site.blood.map((c) => c.name)).toEqual([
      "Ramathibodi Hospital", "National Blood Center, Thai Red Cross Society", "National Blood Center, Myanmar",
      "Thailand RH- Blood Donation", "List of blood donation agencies",
    ]);
    expect(site.blood.map((c) => c.order)).toEqual([0, 1, 2, 3, 4]);
  });

  it("fileLocation points into the fixture blob store", async () => {
    const site = await loadAll({ source: "fixtures" });
    const f = site.files.find((x) => x.path === "/favicon.ico")!;
    const loc = fileLocation(f, f.file);
    expect(existsSync(loc)).toBe(true);
  });
});

describe("loadAll (PocketBase)", () => {
  it("authenticates as editor, fetches file token, reads every collection, and follows pagination", async () => {
    const calls: string[] = [];
    const page1 = Array.from({ length: 500 }, (_, i) => rec(`p${String(i).padStart(14, "0")}`, { title: `T${i}`, url: `/posts/${i}/` }));
    const page2 = [rec("zzzzzzzzzzzzzzz", { title: "Last", url: "/posts/last/" })];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.endsWith("/api/collections/editors/auth-with-password")) {
        return new Response(JSON.stringify({ token: "ED_TOK" }), { status: 200 });
      }
      if (url.endsWith("/api/files/token")) {
        expect((init?.headers as Record<string, string> | undefined)?.Authorization).toBe("ED_TOK");
        return new Response(JSON.stringify({ token: "FILE_TOK" }), { status: 200 });
      }
      expect((init?.headers as Record<string, string> | undefined)?.Authorization).toBe("ED_TOK");
      const u = new URL(url);
      const coll = u.pathname.split("/")[3];
      const page = Number(u.searchParams.get("page"));
      let items: unknown[] = [];
      if (coll === "posts") items = page === 1 ? page1 : page === 2 ? page2 : [];
      if (coll === "profile") items = [rec("prof", { data: { name: "Htun Teza" } })];
      return new Response(JSON.stringify({ page, perPage: 500, items }), { status: 200 });
    });
    const site = await loadAll({ source: "pb", pbUrl: "http://pb.test", editor: { email: "e@test", password: "pw" } });
    expect(site.posts).toHaveLength(501);
    expect(site.profile.name).toBe("Htun Teza");
    expect(calls.filter((c) => c.includes("/posts/records")).length).toBe(2);
    expect(calls.some((c) => c.endsWith("/api/collections/editors/auth-with-password"))).toBe(true);
    expect(calls.some((c) => c.endsWith("/api/files/token"))).toBe(true);
  });

  it("throws on a non-200 response", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 500 }));
    await expect(loadAll({ source: "pb", pbUrl: "http://pb.test" })).rejects.toThrow(/500/);
  });

  it("publish overlay authenticates as editor", async () => {
    const seen: Record<string, string | undefined> = {};
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/collections/editors/auth-with-password")) {
        return new Response(JSON.stringify({ token: "TOKEN" }), { status: 200 });
      }
      const coll = new URL(url).pathname.split("/")[3];
      seen[coll] = (init?.headers as Record<string, string> | undefined)?.Authorization;
      const items = coll === "posts"
        ? [rec("aaaaaaaaaaaaaaa", { title: "Old" }, { title: "New", pending: true })]
        : [];
      return new Response(JSON.stringify({ items }), { status: 200 });
    });
    const site = await loadAll({
      source: "pb", pbUrl: "http://pb.test", publishIds: ["aaaaaaaaaaaaaaa"],
      editor: { email: "e@x", password: "p" },
    });
    expect(seen.posts).toBe("TOKEN");
    expect(site.posts[0].title).toBe("New");
  });
});
