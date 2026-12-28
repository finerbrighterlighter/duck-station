/**
 * Localisation S2: N-language plumbing, built from copies of the fixtures.
 *   - a third language (`nb`, on, no records) builds with no code change;
 *   - languages that are off are not built (R5) and get an off block only when they have
 *     records (R12), served right by the Worker emulation (ops/serve_static.js);
 *   - an admin Preview of a Burmese post builds /mm/ even while Burmese is off.
 * Plus the guards: reserved top-level segments (R8) and the off-block unit rules.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { FIXTURES_DIR } from "../src/lib/pb";
import { languages, RESERVED_SEGMENTS } from "../src/i18n/languages";
import { offBlocks } from "../src/integrations/redirects";
import { plainDist } from "./kit";

const WEB = resolve(__dirname, "..");
const REPO = resolve(WEB, "..");
const ss = createRequire(import.meta.url)(join(REPO, "ops", "serve_static.js"));
const NB = { id: "nb", hreflang: "nb", intl: "nb-NO", name: "Norwegian", native: "Norsk" };
const EN_POST = "3iwf3zify2dmhsr"; // /posts/a-phe-ein/
const MM_POST = "xtqandqd9c47m6z"; // /mm/posts/a-phe-ein/

let base = "";

/** Build a copy of the fixtures after `edit` changed it; returns the dist folder. */
function build(name: string, edit: (fx: string) => void, env: (fx: string) => Record<string, string> = () => ({})): string {
  const tmp = mkdtempSync(join(base, `${name}-`));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  edit(fx);
  const out = join(tmp, "dist");
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], {
    cwd: WEB, stdio: "pipe", timeout: 280_000,
    env: { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1", ...env(fx) },
  });
  return out;
}

function editSettings(fx: string, f: (data: Record<string, any>) => void) {
  const p = join(fx, "settings.json");
  const recs = JSON.parse(readFileSync(p, "utf-8"));
  for (const r of recs) f(r.published.data);
  writeFileSync(p, JSON.stringify(recs));
}

function addPost(fx: string, id: string, fields: Record<string, unknown>) {
  const p = join(fx, "posts.json");
  const recs = JSON.parse(readFileSync(p, "utf-8"));
  const en = recs.find((r: any) => r.id === EN_POST);
  recs.push({ ...en, id, published: { ...en.published, image_names: [], images: [], cover: "", ...fields } });
  writeFileSync(p, JSON.stringify(recs));
}

beforeAll(() => {
  base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  base = mkdtempSync(join(base, "langs-"));
});
afterAll(() => {
  if (base) rmSync(base, { recursive: true, force: true });
});

describe("a third language, on and empty (nb)", () => {
  let out = "";
  beforeAll(() => {
    out = build("nb-on", (fx) => editSettings(fx, (d) => { d.languages = [{ ...NB, enabled: true }]; }));
  }, 300_000);

  it("builds with no code change: its sitemap, listed in the index", () => {
    // no translated page yet (L4): only the nearest 404 of its prefix and its sitemap (S5)
    expect(readdirSync(join(out, "nb")).sort()).toEqual(["404.html", "sitemap.xml"]);
    expect(readFileSync(join(out, "nb", "sitemap.xml"), "utf-8")).not.toContain("<url>");
    const index = readFileSync(join(out, "sitemap.xml"), "utf-8");
    expect(index.match(/<loc>[^<]+<\/loc>/g)).toEqual([
      "<loc>https://htunteza.com/en/sitemap.xml</loc>",
      "<loc>https://htunteza.com/mm/sitemap.xml</loc>",
      "<loc>https://htunteza.com/nb/sitemap.xml</loc>",
    ]);
    expect(existsSync(join(out, "mm", "404.html"))).toBe(true); // generic <prefix>/404.html move
    expect(readFileSync(join(out, "_redirects"), "utf-8")).not.toContain("# lang off");
  });
});

/** hreflang alternates of a built page: [hreflang, path] pairs. */
function alternatesOf(out: string, path: string): [string, string][] {
  const f = join(out, path.replace(/^\//, ""), path.endsWith("/") ? "index.html" : "");
  const html = readFileSync(f, "utf-8");
  return [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="https:\/\/htunteza\.com([^"]+)">/g)].map((m) => [m[1], m[2]]);
}

/** Every page that lists alternates lists itself, x-default, and the same set as each alternate (reciprocal). */
function checkReciprocal(out: string, pages: string[]) {
  for (const p of pages) {
    const alts = alternatesOf(out, p);
    expect(alts.length, p).toBeGreaterThan(2);
    expect(alts.map((a) => a[1]), p).toContain(p);
    expect(alts.filter((a) => a[0] === "x-default"), p).toHaveLength(1);
    for (const [hl, href] of alts) {
      if (hl === "x-default") continue;
      expect(alternatesOf(out, href), `${p} -> ${href}`).toEqual(alts);
    }
  }
}

describe("a third language, on with one post (nb), Burmese on", () => {
  let out = "";
  beforeAll(() => {
    out = build("nb-post", (fx) => {
      editSettings(fx, (d) => { d.languages = [{ ...NB, enabled: true }]; });
      addPost(fx, "nbpost000000001", { lang: "nb", url: "/nb/posts/hei/", slug: "hei", title: "Hei", summary: "Et innlegg.", translation_of: EN_POST });
    });
  }, 300_000);

  it("builds the post, its list, its 404 and its sitemap with no code change; no home without a record (L4)", () => {
    expect(readdirSync(join(out, "nb")).sort()).toEqual(["404.html", "posts", "sitemap.xml"]);
    expect(readdirSync(join(out, "nb", "posts")).sort()).toEqual(["hei", "index.html"]);
    const post = readFileSync(join(out, "nb", "posts", "hei", "index.html"), "utf-8");
    expect(post).toMatch(/^<!DOCTYPE html><html lang="nb" data-locale="nb-NO-u-nu-latn">/);
    expect(post).toMatch(/<a href="\/posts\/a-phe-ein\/" hreflang="en"[^>]*>Read in English<\/a>/); // the English original under the title
  });

  it("reciprocal hreflang with x-default across three languages (post, home, about, posts list)", () => {
    expect(alternatesOf(out, "/posts/a-phe-ein/")).toEqual([
      ["en", "/posts/a-phe-ein/"], ["my", "/mm/posts/a-phe-ein/"], ["nb", "/nb/posts/hei/"], ["x-default", "/posts/a-phe-ein/"],
    ]);
    checkReciprocal(out, ["/posts/a-phe-ein/", "/", "/about/", "/posts/"]);
    expect(alternatesOf(out, "/posts/").map((a) => a[1])).toContain("/nb/posts/");
    expect(alternatesOf(out, "/about/").map((a) => a[0])).toEqual(["en", "my", "x-default"]); // nb has no about page
  });

  it("nested sitemaps: one per language in the index; each lists its pages with alternates", () => {
    const index = readFileSync(join(out, "sitemap.xml"), "utf-8");
    expect(index).toContain("<loc>https://htunteza.com/nb/sitemap.xml</loc>");
    const nb = readFileSync(join(out, "nb", "sitemap.xml"), "utf-8");
    expect(nb).toContain("<loc>https://htunteza.com/nb/posts/hei/</loc>");
    expect(nb).toContain("<loc>https://htunteza.com/nb/posts/</loc>"); // the list: no record, built for its post
    expect(nb).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://htunteza.com/posts/a-phe-ein/"/>');
    const mm = readFileSync(join(out, "mm", "sitemap.xml"), "utf-8");
    expect(mm).toMatch(/<loc>https:\/\/htunteza\.com\/mm\/about\/<\/loc>(<lastmod>[^<]+<\/lastmod>)?<xhtml:link rel="alternate" hreflang="en" href="https:\/\/htunteza\.com\/about\/"\/>/);
  });

  it("Bar and Footer: no switch to a language without a home; its pages link to English pages marked (English)", () => {
    const en = readFileSync(join(out, "index.html"), "utf-8");
    expect(en).toContain('<a href="/mm/" lang="my" hreflang="my">');
    expect(en).not.toContain('href="/nb/"');
    const nbList = readFileSync(join(out, "nb", "posts", "index.html"), "utf-8");
    expect(nbList).toContain('<a href="/" lang="en" hreflang="en">English</a>');
    expect(nbList).toContain('<a href="/mm/" lang="my" hreflang="my">');
    expect(nbList).toContain('<a href="/about/" hreflang="en">About (English)</a>');
    expect(nbList).toContain('<a href="/works/" hreflang="en">Works</a>');
  });
});

describe("Burmese on (the fixtures): reciprocal hreflang on every page type", () => {
  let out = "";
  beforeAll(() => {
    out = plainDist(); // the fixtures as they are: the shared plain build (test/kit.ts)
  }, 300_000);

  it("home, about, blood, posts list, a post, works, general and a document", () => {
    checkReciprocal(out, ["/", "/about/", "/blood/", "/posts/", "/posts/a-phe-ein/", "/works/", "/general/", "/general/bds-transcript/"]);
    expect(alternatesOf(out, "/mm/")).toEqual([["en", "/"], ["my", "/mm/"], ["x-default", "/"]]);
  });

  it("English-only pages (CV, a work page, credits) list no alternates", () => {
    expect(alternatesOf(out, "/cv/")).toEqual([]);
    expect(alternatesOf(out, "/general/credits/")).toEqual([]);
    const work = readdirSync(join(out, "works", "journal"))[0];
    expect(alternatesOf(out, `/works/journal/${work}/`)).toEqual([]);
  });

  it("/mm/ pages take the full templates: one look per page type", () => {
    const about = readFileSync(join(out, "mm", "about", "index.html"), "utf-8");
    expect(about).toContain('class="page-head"');
    expect(about).not.toContain("mm-head");
    const post = readFileSync(join(out, "mm", "posts", "a-phe-ein", "index.html"), "utf-8");
    expect(post).toContain('class="post"');
    expect(post).toMatch(/<a href="\/posts\/a-phe-ein\/" hreflang="en"[^>]*>English /); // "English လို ဖတ်မယ်" (with syllable breaks)
    const list = readFileSync(join(out, "mm", "posts", "index.html"), "utf-8");
    expect(list).toContain('id="wall"');
    expect(list).not.toContain('data-filter="mm"'); // no Burmese filter on the Burmese list
  });
});

describe("languages off: not built, one off block per language with records", () => {
  let out = "";
  beforeAll(() => {
    out = build("off", (fx) => {
      editSettings(fx, (d) => { delete d.burmese_enabled; d.languages = [{ ...NB, enabled: false }]; });
      addPost(fx, "nbpost000000001", { lang: "nb", url: "/nb/posts/hei/", slug: "hei", title: "Hei", translation_of: EN_POST });
    });
  }, 300_000);

  it("writes no /mm/ and no /nb/ folder", () => {
    expect(existsSync(join(out, "mm"))).toBe(false);
    expect(existsSync(join(out, "nb"))).toBe(false);
    expect(readFileSync(join(out, "sitemap.xml"), "utf-8")).not.toMatch(/\/(mm|nb)\/sitemap/);
  });

  it("_redirects carries an off block per language; the Worker sends each URL to English", () => {
    const text = readFileSync(join(out, "_redirects"), "utf-8");
    expect(text).toContain("\n# lang off: mm\n");
    expect(text).toContain("\n# lang off: nb\n# The Norwegian site is off (settings: Show the Norwegian site). Each /nb/ URL goes to its English page.\n");
    // the exact line names the translation's original (a different slug)
    expect(ss.resolve(out, "/nb/posts/hei/")).toEqual({ status: 302, location: "/posts/a-phe-ein/" });
    // with the splat matched first (the Worker on 2026-12-03) the path is kept: a 302, never a 404
    expect(ss.resolve(out, "/nb/posts/hei/", { order: "splat-first" })).toEqual({ status: 302, location: "/posts/hei/" });
    for (const order of ["static-first", "splat-first"]) {
      expect(ss.resolve(out, "/mm/posts/a-phe-ein/", { order })).toEqual({ status: 302, location: "/posts/a-phe-ein/" });
      expect(ss.resolve(out, "/nb/about/", { order })).toEqual({ status: 302, location: "/about/" });
    }
    expect(ss.resolve(out, "/nb/")).toEqual({ status: 302, location: "/" });
    expect([...ss.offLanguages(out)].sort()).toEqual(["mm", "nb"]);
  });

  it("check_urls.py passes the off languages' paths as 302s", () => {
    const inv = join(base, "inv-off.txt");
    writeFileSync(inv, "/\n/mm/\n/mm/about/\n/nb/\n/nb/posts/hei/\n");
    const r = spawnSync("python3", [join(REPO, "check_urls.py"), out, inv], { encoding: "utf-8" });
    expect(r.stdout).toMatch(/^0 missing$/m);
  });
});

describe("admin Preview of a Burmese post while Burmese is off", () => {
  let out = "";
  beforeAll(() => {
    out = build("preview", (fx) => {
      editSettings(fx, (d) => { delete d.burmese_enabled; });
      const posts = JSON.parse(readFileSync(join(fx, "posts.json"), "utf-8"));
      const mm = posts.find((r: any) => r.id === MM_POST);
      writeFileSync(join(fx, "req.json"), JSON.stringify({ coll: "posts", id: MM_POST, fields: { ...mm.published, title: "အစမ်း preview" } }));
    }, (fx) => ({ HTB_PREVIEW_FILE: join(fx, "req.json") }));
  }, 300_000);

  it("builds the previewed /mm/ page (before, the build deleted /mm/ and the page with it)", () => {
    const page = readFileSync(join(out, "mm", "posts", "a-phe-ein", "index.html"), "utf-8");
    expect(page).toContain("preview");
    expect(readFileSync(join(out, "_redirects"), "utf-8")).not.toContain("# lang off: mm");
  });
});

describe("guards", () => {
  it("reserved segments cover every top-level name the site writes", () => {
    const names = [
      ...readdirSync(join(WEB, "public")),
      ...readdirSync(join(WEB, "src", "pages")).filter((n) => !n.startsWith("[")).map((n) => n.replace(/\.(astro|ts)$/, "")),
    ].filter((n) => !n.startsWith("_") || n === "_astro").filter((n) => !/\.(png|ico|svg)$/.test(n) && n !== "index" && n !== "404");
    const missing = names.filter((n) => !RESERVED_SEGMENTS.has(n));
    expect(missing).toEqual([]);
    expect(() => languages({ languages: [{ id: "posts" }] })).toThrow(/reserved/);
    expect(() => languages({ languages: [{ id: "docs" }] })).toThrow(/reserved/);
  });

  it("off blocks only for languages that have records (R12)", () => {
    const settings = { languages: [{ ...NB, enabled: false }] };
    const site: any = { settings, posts: [], pages: [] };
    expect(offBlocks(site, () => true)).toEqual({ ids: [], text: "" });
    site.pages = [{ lang: "mm", url: "/mm/about/" }];
    expect(offBlocks(site, () => true).ids).toEqual(["mm"]);
    site.posts = [{ lang: "nb", url: "/nb/posts/x/", translation_of: "" }];
    expect(offBlocks(site, () => true).ids).toEqual(["mm", "nb"]);
  });
});
