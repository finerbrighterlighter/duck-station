/**
 * Cover tiles (Watching, Reading, Photos): build-time markup.
 *
 * Builds the home from a copy of the fixtures with the three tiles added, with
 * Simkl keys in the build environment (they must not reach the page), then
 * parses the HTML.
 * The browser side is in tiles-runtime.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { GATE_JS } from "../src/lib/exhibition-gate";

const WEB = resolve(__dirname, "..");
let tmp = "";
let out = "";
const html = (url = "/"): string => readFileSync(join(out, url, "index.html"), "utf-8");
const home = (url = "/"): HTMLElement => parse(readFileSync(join(out, url, "index.html"), "utf-8"));

function tileRecord(id: string, type: string, size: string, position: number) {
  const fields = { type, size, position, settings: {}, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
}

beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "covers-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const tiles = JSON.parse(readFileSync(join(fx, "tiles.json"), "utf-8"));
  tiles.push(tileRecord("covphotos000001", "Photos", "large", 900),
    tileRecord("covwatch0000001", "Watching", "tall", 910),
    tileRecord("covread00000001", "Reading", "tall", 920));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify(tiles));
  out = join(tmp, "dist");
  const env: Record<string, string | undefined> = {
    ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx,
    ASTRO_TELEMETRY_DISABLED: "1", HTB_SIMKL_CLIENT_ID: "test-client", HTB_SIMKL_TOKEN: "test-token",
  };
  delete env.HTB_UNSPLASH_KEY;
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
}, 300_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe("cover tiles (built)", () => {
  it("each tile has a fallback link to the profile and an empty, hidden list", () => {
    const doc = home();
    const want: Record<string, [string, string]> = {
      simkl: ["https://simkl.com/", "on Simkl"],
      anilist: ["https://anilist.co/user/finer/", "on AniList"],
      unsplash: ["https://unsplash.com/@finerbrighterlighter", "on Unsplash"],
    };
    for (const [source, [href, text]] of Object.entries(want)) {
      const root = doc.querySelector(`[data-covers="${source}"]`)!;
      expect(root, source).toBeTruthy();
      const a = root.querySelector("[data-covers-fallback]")!;
      expect(a.getAttribute("href")!.startsWith(href), source).toBe(true);
      expect(a.text).toContain(text);
      const list = root.querySelector("[data-covers-list]")!;
      expect(list.hasAttribute("hidden")).toBe(true);
      expect(list.childNodes.length).toBe(0);
      // the red dot (decisions "Red dot"): Watching and Reading only (hidden without recent activity); Photos none
      expect(!!root.querySelector("[data-live-dot]"), source).toBe(source !== "unsplash");
    }
  });

  it("no API key in the page, even when the build environment has one; the board names now.json", () => {
    const doc = home();
    const simkl = doc.querySelector('[data-covers="simkl"]')!;
    for (const a of ["data-client-id", "data-token", "data-key", "data-user"]) expect(simkl.hasAttribute(a), a).toBe(false);
    expect(html()).not.toContain("test-client");
    expect(html()).not.toContain("test-token");
    expect(doc.querySelector("[data-tiles]")!.getAttribute("data-now")).toBe("/now.json");
    // tall: each grid's copy renders its own layout's maximum
    expect(simkl.getAttribute("data-limit")).toBe("5");
    expect(simkl.querySelector("[data-covers-list]")!.getAttribute("data-dn")).toBe("5");
    const simklP = doc.querySelector('.tiles-p [data-covers="simkl"]')!;
    expect(simklP.getAttribute("data-limit")).toBe("3");
    expect(simklP.querySelector("[data-covers-list]")!.getAttribute("data-pn")).toBe("3");
    const photos = doc.querySelector('.tiles-d [data-covers="unsplash"]')!;
    expect(photos.getAttribute("data-limit")).toBe("6"); // large: desktop 6, phone 4
    expect(doc.querySelector('.tiles-p [data-covers="unsplash"]')!.getAttribute("data-limit")).toBe("4");
  });

  it("tile colours and sizes follow the board", () => {
    const doc = home();
    // the cover root sits in the tile's .lay wrapper (round 3)
    const tile = (src: string, w: "d" | "p" = "d") => doc.querySelector(`.tiles-${w} [data-covers="${src}"]`)!.parentNode!.parentNode as HTMLElement;
    expect(tile("simkl").classList.contains("c-yellow")).toBe(true); // fun category
    expect(tile("simkl", "p").classList.contains("c-yellow")).toBe(true);
    expect(tile("simkl").classList.contains("sd-tall")).toBe(true);
    expect(tile("anilist").classList.contains("c-yellow")).toBe(true);
    expect(tile("unsplash", "p").classList.contains("sp-large")).toBe(true);
  });

  it("Burmese home has them too; no inline scripts on either home but the exhibition gate", () => {
    // one copy per grid
    expect(home("/mm/").querySelectorAll(".tiles-d [data-covers]").length).toBe(3);
    expect(home("/mm/").querySelectorAll(".tiles-p [data-covers]").length).toBe(3);
    for (const url of ["/", "/mm/"]) {
      for (const s of home(url).querySelectorAll("script")) {
        if (s.getAttribute("data-goatcounter") || s.getAttribute("type") === "application/ld+json") continue;
        // the one inline script: the exhibition gate on the English home, allowed by its CSP hash
        if (url === "/" && s.text === GATE_JS) continue;
        expect(s.getAttribute("src"), url).toBeTruthy();
        expect(s.text.trim()).toBe("");
      }
    }
  });
});
