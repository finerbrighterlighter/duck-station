/**
 * About timeline settings (owner, 2026-12-05): the About record's data.timeline over the automatic
 * timeline (lib/about.ts), and the section ducks (lib/duck-map.ts markSections).
 *
 * Unit tests: about-timeline-unit.test.ts. Here: fixtures builds with a custom config: the timeline
 * markup, the section data-duck, the panel duck, the build warning, and (browser, 1440 px) the
 * panel swap to a configured duck. An empty config builds today's page byte for byte: the plain
 * fixtures build has no config and polish.test.ts checks it; this file also builds the fixtures
 * with an empty list and compares the About pages with the plain build.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { NEXT_ID } from "../src/lib/about";
import { plainDist, testBrowser } from "./kit";

const WEB = resolve(__dirname, "..");
const NOW = "2026-12-03T05:00:00Z";

// ------------------------------------------------------------------ build

const CONFIG = [
  { id: "yangon-2012-2019", sup: "2012 to 2019", label: "Yangon (dentistry)", sub: "Dental school", duck: "book" },
  { id: "bangkok-2019-2021", show: false },
  { id: "ramathibodi-since-2021", duck: "not-a-duck" },
  { id: "what-i-am-working-on", show: true, duck: "laptop" },
  { id: NEXT_ID, sub: "Moving soon" },
  { id: "gone-heading", label: "Old" },
];

let tmp = "";
const outs: Record<string, string> = {};
const logs: Record<string, string> = {};
function build(name: string, timelineData: unknown) {
  const fx = join(tmp, `fx-${name}`);
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const pages = JSON.parse(readFileSync(join(fx, "pages.json"), "utf-8"));
  for (const p of pages) if (p.published?.url === "/about/") p.published.data = { ...p.published.data, timeline: timelineData };
  writeFileSync(join(fx, "pages.json"), JSON.stringify(pages));
  outs[name] = join(tmp, name);
  const env = { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, HTB_NOW: NOW, ASTRO_TELEMETRY_DISABLED: "1" };
  const r = spawnSync(process.execPath, [join(WEB, "node_modules/astro/bin/astro.mjs"), "build", "--outDir", outs[name]], {
    cwd: WEB, env, timeout: 240_000, encoding: "utf-8",
  });
  if (r.status !== 0) throw new Error(`build ${name} failed: ${r.stderr}`);
  logs[name] = `${r.stdout}\n${r.stderr}`;
}
beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "timeline-"));
  build("custom", CONFIG);
  build("empty", []);
}, 600_000);
afterAll(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });

const read = (name: string, url: string) => readFileSync(join(outs[name], url, "index.html"), "utf-8");

describe("built About with timeline settings", () => {
  it("an empty config builds the same About pages as the plain fixtures (no config)", () => {
    // the plain build runs without HTB_NOW; its Next stop tile still shows on the fixtures' dates
    for (const url of ["about", "mm/about"]) expect(read("empty", url)).toBe(readFileSync(join(plainDist(), url, "index.html"), "utf-8"));
  });

  it("custom config: stops, texts, sub labels, hidden stop, shown heading", () => {
    const doc = parse(read("custom", "about"));
    const stops = doc.querySelectorAll(".timeline li").map((li) => [
      li.querySelector(".when")?.text ?? "", li.querySelector(".place")!.text, li.querySelector(".tag-next, .sub")?.text ?? "", li.querySelector(".tag-next") ? "badge" : "", !!li.querySelector(".live"),
    ]);
    expect(stops).toEqual([
      ["2012 to 2019", "Yangon (dentistry)", "Dental school", "", false],
      ["since 2021", "Ramathibodi", "", "", false],
      ["", "What I am working on", "", "", false],
      ["from January 2027", "Trondheim", "Moving soon", "badge", true],
    ]);
    expect(doc.querySelector(".timeline a.place")!.getAttribute("href")).toBe("#yangon-2012-2019");
  });

  it("custom duck flows to the section data-duck and the panel duck; an unknown duck falls back with a warning", () => {
    const doc = parse(read("custom", "about"));
    const ducks = Object.fromEntries(doc.querySelectorAll(".prose h2[data-duck]").map((h) => [h.id, h.getAttribute("data-duck")]));
    expect(ducks).toMatchObject({ "yangon-2012-2019": "book", "bangkok-2019-2021": "data-engineer", "ramathibodi-since-2021": "epidemiologist", "what-i-am-working-on": "laptop" });
    // the place now: the last "Place, years" stop before the Next stop (a shown "What I am working on" does not move it)
    expect(doc.querySelector(".tl-duck")!.getAttribute("data-duck")).toBe("epidemiologist");
    expect(logs.custom).toMatch(/timeline duck “not-a-duck” of “ramathibodi-since-2021” is not a kit duck; using Automatic/);
  });

  it("desktop panel swaps to the configured duck of the section in view (1440 px)", async () => {
    const { createServer } = await import("node:http");
    const root = outs.custom;
    const server = createServer((req, res) => {
      let p = decodeURIComponent((req.url ?? "/").split("?")[0]);
      if (p.endsWith("/")) p += "index.html";
      try {
        const body = readFileSync(join(root, p));
        const type = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : p.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
        res.writeHead(200, { "content-type": type }).end(body);
      } catch { res.writeHead(404).end(); }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const browser = await testBrowser(origin);
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page.goto(`${origin}/about/`, { waitUntil: "load" });
      await page.evaluate(() => document.getElementById("yangon-2012-2019")!.scrollIntoView());
      await page.waitForFunction(() => document.querySelector<HTMLImageElement>(".tl-duck")!.src.endsWith("/ducks/book.svg"), { timeout: 5000 });
      const current = await page.$eval(".timeline a.place[aria-current]", (a: Element) => a.getAttribute("href"));
      expect(current).toBe("#yangon-2012-2019");
    } finally {
      await browser.close();
      server.close();
    }
  }, 60_000);
});
