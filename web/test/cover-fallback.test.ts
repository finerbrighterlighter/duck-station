/**
 * Post covers (posts.cover, posts.cover_alt) and the live-release fallback for
 * stored files that PocketBase no longer has (2026-12-03).
 *
 * Unit tests for lib/posts.ts coverHref / coverAlt and lib/live-release.ts, then one
 * fixture build: a large Posts tile, og:image from a cover (and the fallback), and
 * a files record plus a post image whose blobs are missing but sit in a fake live
 * release ($HTB_LIVE_RELEASE).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve as resolvePath } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR, type Post } from "../src/lib/pb";
import { coverAlt, coverHref } from "../src/lib/posts";
import { liveReleaseBytes, storedBytes } from "../src/lib/live-release";

const WEB = resolvePath(__dirname, "..");

function post(extra: Partial<Post> & Record<string, any>): Post {
  return {
    id: "p1", collectionId: "pbc_posts", collectionName: "posts", published_at: null,
    slug: "x", url: "/posts/x/", url_locked: false, title: "A post", short_title: "", kind: "essay",
    date: null, body: "", lang: "en", translation_of: "", images: [], private: false, math: false, summary: "",
    ...extra,
  } as Post;
}

describe("coverHref and coverAlt", () => {
  const p = post({
    images: ["rcpt_1_abc.webp", "plain_def.webp"],
    image_names: { "rcpt-1.webp": "rcpt_1_abc.webp" },
  });

  it("maps an original name through image_names, or takes a stored name", () => {
    expect(coverHref({ ...p, cover: "rcpt-1.webp" })).toBe("/posts/x/rcpt_1_abc.webp");
    expect(coverHref({ ...p, cover: "plain_def.webp" })).toBe("/posts/x/plain_def.webp");
    // a stored name that image_names also maps (the admin picks stored names)
    expect(coverHref({ ...p, cover: "rcpt_1_abc.webp" })).toBe("/posts/x/rcpt_1_abc.webp");
  });

  it("gives null for no cover or a name that no longer resolves", () => {
    expect(coverHref({ ...p, cover: "" })).toBeNull();
    expect(coverHref({ ...p, cover: undefined })).toBeNull();
    expect(coverHref({ ...p, cover: "gone.webp" })).toBeNull();
  });

  it("alt: cover_alt, else the title", () => {
    expect(coverAlt({ ...p, cover_alt: "Two people at a poster" })).toBe("Two people at a poster");
    expect(coverAlt({ ...p, cover_alt: "  " })).toBe("A post");
    expect(coverAlt(p)).toBe("A post");
  });
});

describe("live-release fallback", () => {
  let live = "";
  beforeAll(() => {
    live = mkdtempSync(join(tmpdir(), "htb-live-"));
    mkdirSync(join(live, "docs"), { recursive: true });
    writeFileSync(join(live, "docs", "a b.pdf"), "LIVE PDF");
  });
  afterAll(() => rmSync(live, { recursive: true, force: true }));
  afterEach(() => vi.unstubAllGlobals());

  it("liveReleaseBytes reads <live>/<public path>, refuses escapes and missing dirs", () => {
    expect(liveReleaseBytes("/docs/a b.pdf", live)?.toString()).toBe("LIVE PDF");
    expect(liveReleaseBytes("/docs/none.pdf", live)).toBeNull();
    expect(liveReleaseBytes("/docs", live)).toBeNull(); // a directory is not a file
    expect(liveReleaseBytes("/../../etc/passwd", live)).toBeNull();
    expect(liveReleaseBytes("/docs/a b.pdf", "")).toBeNull();
  });

  it("a missing fixture blob falls back to the live copy, else fails", async () => {
    const got = await storedBytes(join(live, "no-such-blob"), "/docs/a b.pdf", live);
    expect(got).toEqual({ bytes: Buffer.from("LIVE PDF"), fromLive: true });
    await expect(storedBytes(join(live, "no-such-blob"), "/docs/other.pdf", live)).rejects.toThrow(/no copy in the live release/);
    await expect(storedBytes(join(live, "no-such-blob"), "/docs/a b.pdf", undefined)).rejects.toThrow(/HTB_LIVE_RELEASE not set/);
  });

  it("an existing blob wins over the live copy", async () => {
    const blob = join(live, "blob.bin");
    writeFileSync(blob, "PB");
    expect(await storedBytes(blob, "/docs/a b.pdf", live)).toEqual({ bytes: Buffer.from("PB"), fromLive: false });
  });

  it("PocketBase 404 falls back to the live copy; other errors still fail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    const got = await storedBytes("http://pb/api/files/c/r/x.pdf", "/docs/a b.pdf", live);
    expect(got.fromLive).toBe(true);
    expect(got.bytes.toString()).toBe("LIVE PDF");
    await expect(storedBytes("http://pb/api/files/c/r/x.pdf", "/docs/other.pdf", live)).rejects.toThrow(/404/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 500 })));
    await expect(storedBytes("http://pb/api/files/c/r/x.pdf", "/docs/a b.pdf", live)).rejects.toThrow(/500/);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("PB BYTES", { status: 200 })));
    expect((await storedBytes("http://pb/api/files/c/r/x.pdf", "/docs/a b.pdf", live)).fromLive).toBe(false);
  });
});

// ------------------------------------------------------------------ fixture build

let tmp = "";
let out = "";
let docPath = "";
const GONE_IMAGE = "rcpt_slide_1_gone000000.webp";
const COVER_ALT = "The RCPT poster hall";

const tileRec = (id: string, type: string, position: number, size: string, settings: Record<string, any> = {}) => ({
  id, collectionId: "pbc_tiles", collectionName: "tiles", published_at: "2026-12-03 00:00:00.000Z",
  published: {
    type, size, position, layout: { desktop: { position, size }, phone: { position, size } },
    settings, label_mm: "", show_from: "", show_until: "", successor: "",
  },
});

beforeAll(() => {
  // Astro moves assets with rename(): the output must be on the same disk as web/.
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "cover-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => src !== join(FIXTURES_DIR, "files") && !src.startsWith(join(FIXTURES_DIR, "files") + "/") });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));

  writeFileSync(join(fx, "tiles.json"), JSON.stringify([
    tileRec("cvname000000001", "Name", 1, "large", { name: "Htun Teza", line: "x" }),
    tileRec("cvposts00000001", "Posts", 2, "large"),
  ]));

  const posts = JSON.parse(readFileSync(join(fx, "posts.json"), "utf-8"));
  const rcpt = posts.find((r: any) => r.published?.url === "/posts/rcpt_2026/");
  rcpt.published.cover_alt = COVER_ALT;
  // the stored bytes of one image are gone from PocketBase (blob store); the live release has them
  rcpt.published.images = rcpt.published.images.map((n: string) => (n.startsWith("rcpt_slide_1_") ? GONE_IMAGE : n));
  rcpt.published.image_names["rcpt-slide-1.webp"] = GONE_IMAGE;
  writeFileSync(join(fx, "posts.json"), JSON.stringify(posts));

  const files = JSON.parse(readFileSync(join(fx, "files.json"), "utf-8"));
  const doc = files.find((r: any) => r.published?.path?.startsWith("/docs/"));
  doc.published.file = "gone_0000000000.pdf";
  docPath = doc.published.path;
  writeFileSync(join(fx, "files.json"), JSON.stringify(files));

  const live = join(tmp, "live");
  mkdirSync(join(live, "posts", "rcpt_2026"), { recursive: true });
  writeFileSync(join(live, "posts", "rcpt_2026", GONE_IMAGE), "LIVE IMAGE");
  mkdirSync(join(live, dirname(docPath)), { recursive: true });
  writeFileSync(join(live, docPath), "LIVE DOC");

  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = {
    ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx,
    ASTRO_TELEMETRY_DISABLED: "1", HTB_LIVE_RELEASE: live,
  };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
}, 300_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

const html = (rel: string) => parse(readFileSync(join(out, rel), "utf-8"));
const meta = (doc: ReturnType<typeof parse>, prop: string) =>
  doc.querySelector(`meta[property="${prop}"]`)?.getAttribute("content");

describe("built site: covers and fallback", () => {
  it("og:image of a post is its cover, absolute, with og:image:alt from cover_alt", () => {
    const doc = html("posts/rcpt_2026/index.html");
    expect(meta(doc, "og:image")).toBe("https://htunteza.com/posts/rcpt_2026/rcpt_1_xo2fdhj2z2.webp");
    expect(meta(doc, "og:image:alt")).toBe(COVER_ALT);
  });

  it("a cover with no cover_alt uses the post title for og:image:alt", () => {
    const doc = html("posts/published_photographer/index.html");
    expect(meta(doc, "og:image")).toBe("https://htunteza.com/posts/published_photographer/cover_o7lyz5k695.webp");
    expect(meta(doc, "og:image:alt")).toBe(doc.querySelector("h1")!.text.trim());
  });

  it("a post without a cover and other pages keep the site image, with no og:image:alt", () => {
    for (const rel of ["posts/DScHc/index.html", "index.html", "blood/index.html"]) {
      const doc = html(rel);
      expect(meta(doc, "og:image")).toBe("https://htunteza.com/general/og_image.webp");
      expect(meta(doc, "og:image:alt")).toBeUndefined();
    }
  });

  it("the large Posts tile shows the cover as a decorative image beside its entry", () => {
    for (const rel of ["index.html", "mm/index.html"]) {
      const tile = html(rel).querySelector(".tile.t-Posts")!;
      const withCover = tile.querySelectorAll("li.has-cover");
      expect(withCover.length).toBeGreaterThan(0);
      const li = withCover.find((l) => l.querySelector(".e-text a")!.getAttribute("href") === "/posts/rcpt_2026/")!;
      expect(li).toBeTruthy();
      const thumb = li.querySelector("a.e-thumb")!;
      expect(thumb.getAttribute("href")).toBe("/posts/rcpt_2026/");
      expect(thumb.getAttribute("tabindex")).toBe("-1");
      expect(thumb.getAttribute("aria-hidden")).toBe("true");
      const img = thumb.querySelector("img")!;
      expect(img.getAttribute("src")).toBe("/posts/rcpt_2026/rcpt_1_xo2fdhj2z2.webp");
      expect(img.getAttribute("alt")).toBe("");
      // entries without a cover have no image
      const plain = tile.querySelectorAll("li:not(.has-cover)");
      expect(plain.length).toBeGreaterThan(0);
      for (const l of plain) expect(l.querySelector("img")).toBeNull();
    }
  });

  it("the cover image file is in the build", () => {
    expect(readFileSync(join(out, "posts", "rcpt_2026", "rcpt_1_xo2fdhj2z2.webp")).length).toBeGreaterThan(0);
  });

  it("files and post images that the blob store lost come from the live release", () => {
    expect(readFileSync(join(out, "posts", "rcpt_2026", GONE_IMAGE), "utf-8")).toBe("LIVE IMAGE");
    expect(readFileSync(join(out, docPath), "utf-8")).toBe("LIVE DOC");
  });
});
