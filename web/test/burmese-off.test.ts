/**
 * Burmese site off (decisions.md "Burmese site off until localised", 2026-12-03).
 *
 * The other tests build the fixtures with `burmese_enabled: true` (the "on" state).
 * This file builds a copy of the fixtures without the key (missing = off) and checks:
 * no /mm/ page ships, every /mm/ URL answers 302 to its English page in _redirects,
 * English pages have no link to /mm/, and check_urls.py still passes the contract.
 * The same build has the exhibition gate off (settings exhibition_gate: false, 2026-12-09) and a
 * search description (settings search_description, 2026-12-09; the plain build has none: seo-build.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { burmeseOffRules } from "../src/integrations/redirects";
import { burmeseOn, offMarkIds } from "../src/lib/mm";
import { langOffMark } from "../src/i18n/languages";
import { GATE_JS, SEEN_KEY } from "../src/lib/exhibition-gate";

const SEARCH_TEXT = "Htun Teza studies when routinely collected clinical data can be reused to answer epidemiological questions, and when it cannot.";

const WEB = resolve(__dirname, "..");
const REPO = resolve(WEB, "..");
let tmp = "";
let out = "";
const read = (p: string) => readFileSync(join(out, p), "utf-8");
const page = (p: string) => parse(read(join(p, "index.html")));

function* htmlFiles(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

/** The first _redirects rule that matches a path (Cloudflare: first match wins). */
function ruleFor(text: string, path: string): string[] | undefined {
  for (const l of text.split("\n")) {
    const parts = l.trim().split(/\s+/);
    if (!parts[0] || parts[0].startsWith("#") || parts.length < 2) continue;
    const src = parts[0];
    if (src === path || (src.endsWith("*") && path.startsWith(src.slice(0, -1)))) return parts;
  }
  return undefined;
}

describe("burmeseOn", () => {
  it("is on only for an explicit true", () => {
    expect(burmeseOn({ burmese_enabled: true })).toBe(true);
    for (const s of [{}, { burmese_enabled: false }, { burmese_enabled: "true" }, null, undefined]) expect(burmeseOn(s as any)).toBe(false);
    // the registry entry wins over the legacy key
    expect(burmeseOn({ burmese_enabled: true, languages: [{ id: "mm", enabled: false }] })).toBe(false);
    expect(burmeseOn({ languages: [{ id: "mm", enabled: true }] })).toBe(true);
  });
});

describe("burmeseOffRules", () => {
  const posts: any[] = [
    { id: "en1", lang: "en", url: "/posts/one/", private: false, translation_of: "" },
    { id: "mm1", lang: "mm", url: "/mm/posts/one-mm/", private: false, translation_of: "en1" },
    { id: "mm2", lang: "mm", url: "/mm/posts/two/", private: false, translation_of: "" },
    { id: "mm3", lang: "mm", url: "/mm/posts/three/", private: false, translation_of: "" },
  ];
  const pages: any[] = [{ lang: "mm", url: "/mm/about/" }, { lang: "mm", url: "/mm/general/x/" }];
  const built = new Set(["/", "/posts/one/", "/posts/two/", "/about/", "/works/", "/posts/", "/404.html", "/sitemap.xml"]);
  const text = burmeseOffRules({ posts, pages }, (p) => built.has(p));
  it("302s each Burmese URL to its English page, else /", () => {
    expect(text.split("\n")[0]).toBe(langOffMark("mm"));
    expect([...offMarkIds(text)]).toEqual(["mm"]);
    expect(text).toContain("/mm/ / 302");
    expect(text).toContain("/mm/posts/one-mm/ /posts/one/ 302"); // its English original
    expect(text).toContain("/mm/posts/two/ /posts/two/ 302"); // same path without /mm
    expect(text).toContain("/mm/posts/three/ / 302"); // no English page
    expect(text).toContain("/mm/about/ /about/ 302");
    expect(text).toContain("/mm/general/x/ / 302");
    expect(text).toContain("/mm/works/ /works/ 302");
    expect(text.trimEnd().split("\n").at(-1)).toBe("/mm/* /:splat 302");
    expect(text).not.toMatch(/ 301$/m);
  });
});

describe("a build with the Burmese site off", () => {
  beforeAll(() => {
    const base = join(WEB, "node_modules", ".htb-test");
    mkdirSync(base, { recursive: true });
    tmp = mkdtempSync(join(base, "mm-off-"));
    const fx = join(tmp, "fixtures");
    cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
    symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
    const settings = JSON.parse(readFileSync(join(fx, "settings.json"), "utf-8"));
    for (const r of settings) {
      delete r.published.data.burmese_enabled; // missing = off
      r.published.data.exhibition_gate = false; // the exhibition gate off too (2026-12-09): one build for both
      r.published.data.search_description = SEARCH_TEXT; // and a search description (2026-12-09)
    }
    writeFileSync(join(fx, "settings.json"), JSON.stringify(settings));
    out = join(tmp, "dist");
    const env = { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1" };
    execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 280_000 });
  }, 300_000);

  afterAll(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it("search_description: the home page meta and og descriptions and the home Person description", () => {
    const doc = parse(read("index.html"));
    expect(doc.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(SEARCH_TEXT);
    expect(doc.querySelector('meta[property="og:description"]')?.getAttribute("content")).toBe(SEARCH_TEXT);
    const ld = JSON.parse(doc.querySelector('script[type="application/ld+json"]')!.textContent);
    expect(ld.publisher.description).toBe(SEARCH_TEXT);
    // another page keeps its own description
    expect(parse(read("about/index.html")).querySelector('meta[name="description"]')?.getAttribute("content")).not.toBe(SEARCH_TEXT);
  });

  it("exhibition_gate false: the home page has no gate script; /exhibition/ stays", () => {
    const home = read("index.html");
    expect(home).not.toContain(GATE_JS);
    expect(home).not.toContain(SEEN_KEY);
    if (existsSync(join(WEB, "public", "exhibition", "index.html"))) expect(existsSync(join(out, "exhibition", "index.html"))).toBe(true);
  });

  it("ships no /mm/ page", () => {
    expect(existsSync(join(out, "mm"))).toBe(false);
  });

  it("_redirects sends every /mm/ URL to its English page with 302", () => {
    const text = read("_redirects");
    expect(text).toContain("\n# lang off: mm\n");
    expect(text).not.toContain("# burmese: off");
    expect(ruleFor(text, "/mm/")).toEqual(["/mm/", "/", "302"]);
    expect(ruleFor(text, "/mm/posts/a-phe-ein/")).toEqual(["/mm/posts/a-phe-ein/", "/posts/a-phe-ein/", "302"]);
    expect(ruleFor(text, "/mm/about/")).toEqual(["/mm/about/", "/about/", "302"]);
    expect(ruleFor(text, "/mm/blood/")).toEqual(["/mm/blood/", "/blood/", "302"]);
    expect(ruleFor(text, "/mm/no-such-page/")).toEqual(["/mm/*", "/:splat", "302"]);
    // the hugo_between and collection rules are still there, unchanged
    expect(text).toContain("/posts/thaihai_datathon/ /posts/thahai_datathon/ 301");
  });

  it("English pages have no language switch, hreflang or link to /mm/", () => {
    const home = page("/");
    expect(home.querySelector("header.bar nav")!.text).not.toContain("မြန်မာ");
    expect(home.querySelectorAll("header.bar nav a").map((a) => a.getAttribute("href"))).toEqual(["/works/", "/posts/", "/cv/"]);
    for (const p of ["/about/", "/blood/", "/general/", "/posts/a-phe-ein/"]) {
      expect(page(p).querySelector('link[rel="alternate"][hreflang]')).toBeNull();
    }
    const bad: string[] = [];
    for (const f of htmlFiles(out)) {
      if (/(href|src)="\/mm[/"]/.test(readFileSync(f, "utf-8"))) bad.push(f.slice(out.length));
    }
    expect(bad).toEqual([]);
  });

  it("sitemaps and llms.txt leave /mm/ out", () => {
    expect(read("sitemap.xml")).not.toContain("/mm/");
    expect(read("en/sitemap.xml")).not.toContain("/mm/");
    expect(read("en/sitemap.xml")).not.toContain('hreflang="my"');
    expect(read("llms.txt")).not.toContain("/mm/");
    expect(read("llms-full.txt")).not.toContain("/mm/");
  });

  it("check_urls.py passes the contract's /mm/ paths: they are 302s to English while Burmese is off", () => {
    // the contract's /mm/ paths (the fixtures do not carry every /docs/ file, so English files are left out)
    const mm = readFileSync(join(REPO, "url-inventory.txt"), "utf-8").split("\n").filter((l) => l.startsWith("/mm/"));
    expect(mm.length).toBeGreaterThan(15);
    const inv = join(tmp, "inv-mm.txt");
    writeFileSync(inv, ["/", "/about/", "/posts/a-phe-ein/", ...mm].join("\n") + "\n");
    const r = spawnSync("python3", [join(REPO, "check_urls.py"), out, inv], { encoding: "utf-8" });
    expect(r.stdout.split("\n").filter((l) => l.startsWith("MISSING"))).toEqual([]);
    expect(r.stdout).toMatch(/^0 missing$/m);
    expect(r.status).toBe(0);
  });

  it("check_urls.py still fails a missing English page", () => {
    const inv = join(tmp, "inv.txt");
    writeFileSync(inv, "/\n/mm/\n/no-such-english-page/\n");
    const r = spawnSync("python3", [join(REPO, "check_urls.py"), out, inv], { encoding: "utf-8" });
    expect(r.stdout).toContain("MISSING /no-such-english-page/");
    expect(r.stdout).toContain("1 missing");
  });
});
