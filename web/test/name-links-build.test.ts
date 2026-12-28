// @vitest-environment jsdom
/**
 * Name tile duck links (owner, 2026-12-05; docs/plans/done/2026-12-05-name-duck-holidays.md "Links"):
 * a fixtures build on a Thingyan day (HTB_NOW) renders the rule duck as a link to its rule's link
 * (no JS: the build's own day; the hint line keeps its text), and tiles-runtime.js on that built page sets or removes the link for
 * the visitor's date. The plain build (pages.test.ts) covers a day with no rule.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";
import { t as tr } from "../src/i18n/catalog";

const WEB = resolve(__dirname, "..");
const AT = "2027-04-14T05:00:00Z"; // Thingyan (12:00 in Bangkok, 07:00 in Oslo)
const THINGYAN = "Thingyan, the Myanmar water festival";

describe("the Name duck link on a built rule day, and the runtime swap", () => {
  let tmp = "";
  let out = "";
  beforeAll(() => {
    const base = join(WEB, "node_modules", ".htb-test");
    mkdirSync(base, { recursive: true });
    tmp = mkdtempSync(join(base, "name-links-"));
    out = join(tmp, "dist");
    const env = { ...process.env, HTB_SOURCE: "fixtures", ASTRO_TELEMETRY_DISABLED: "1", HTB_NOW: AT };
    execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 300_000 });
  }, 360_000);
  afterAll(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });
  afterEach(() => { rt.stop(); vi.useRealTimers(); document.body.innerHTML = ""; });

  const load = (f: string) => {
    const html = readFileSync(join(out, f), "utf-8");
    document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
    return [...document.querySelectorAll<HTMLElement>("[data-name-tile]")];
  };

  it("no JS: the build's day picks Thingyan; the duck is a link (new tab, noopener, named by the label)", () => {
    for (const f of ["index.html", "mm/index.html"]) {
      const tiles = load(f);
      expect(tiles.length, f).toBeGreaterThan(0);
      for (const t of tiles) {
        const a = t.querySelector(".hide-duck")!;
        expect(a.tagName, f).toBe("A");
        expect([a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel"), a.getAttribute("aria-label")])
          .toEqual(["https://en.wikipedia.org/wiki/Thingyan", "_blank", "noopener", `${THINGYAN} — about this day${tr(f.startsWith("mm") ? "mm" : "en", "js.new_tab")}`]);
        expect(a.getAttribute("data-duck-label")).toBe(THINGYAN);
        expect(a.querySelector("img")!.getAttribute("src")).toBe("/ducks/thingyan.svg");
        expect(t.classList.contains("duck-rule")).toBe(true);
        expect(t.getAttribute("data-art")).toMatch(/^\/ducks\/blueprint(-yellow)?\/duck\.svg$/);
        expect(t.hasAttribute("data-hint")).toBe(false);
      }
    }
  });

  it("the runtime on the built page: a visitor's plain day removes the link; a rule day without a link too; Thingyan keeps it", () => {
    vi.useFakeTimers({ now: new Date("2027-07-01T12:00:00"), toFake: ["Date"] });
    load("index.html");
    rt.init(document);
    for (const t of document.querySelectorAll<HTMLElement>("[data-name-tile]")) {
      const d = t.querySelector(".hide-duck")!;
      expect(d.tagName).toBe("SPAN");
      for (const k of ["href", "target", "rel", "aria-label", "data-duck-label"]) expect(d.hasAttribute(k)).toBe(false);
      expect(d.querySelector("img")!.getAttribute("src")).toBe(t.getAttribute("data-art"));
      expect(t.classList.contains("duck-rule")).toBe(false);
      const hint = t.querySelector(".hint");
      if (hint) expect(hint.textContent).not.toBe(THINGYAN);
    }
    rt.stop();
    // a rule without a link (the birthday): the duck shows, its label too, no link
    vi.setSystemTime(new Date("2027-10-05T12:00:00"));
    load("index.html");
    rt.init(document);
    for (const t of document.querySelectorAll<HTMLElement>("[data-name-tile]")) {
      const d = t.querySelector<HTMLElement>(".hide-duck")!;
      expect(d.tagName).toBe("SPAN");
      expect(d.dataset.duckLabel).toMatch(/^Birthday duck/);
      expect(d.querySelector("img")!.getAttribute("src")).toBe("/ducks/birthday.svg");
    }
    rt.stop();
    vi.setSystemTime(new Date("2027-04-15T12:00:00"));
    load("index.html");
    rt.init(document);
    for (const t of document.querySelectorAll<HTMLElement>("[data-name-tile]"))
      expect(t.querySelector(".hide-duck")!.getAttribute("href")).toBe("https://en.wikipedia.org/wiki/Thingyan");
  });
});
