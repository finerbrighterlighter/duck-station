// @vitest-environment jsdom
/**
 * Based in (2026-12-05, lib/based-in.ts) on a built page: a fixtures build (a copy of the
 * fixtures with settings.data.based_in = BASED_SEED and two more tiles: a Working hours tile with
 * the label "{city} (usually)" and an Automatic Clock) the day before the move. The built tiles
 * show Bangkok and carry the move (data-moves, data-label-t); the fixtures' pinned Clock carries
 * none. Then tiles-runtime.js on that page, under a fake clock past the move, shows Trondheim on
 * the automatic tiles without a rebuild and leaves the pinned Clock in Bangkok.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { BASED_SEED } from "../src/lib/based-in";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";
import { aheadText } from "../src/lib/work-plan";

const WEB = resolve(__dirname, "..");
const AT = "2027-01-18T10:00:00Z"; // 17:00 in Bangkok on 18 January, the day before the move

const tile = (id: string, type: string, position: number, settings: Record<string, unknown>) => ({
  id, collectionId: "pbc_tiles", collectionName: "tiles", published_at: "2026-12-03 00:00:00.000Z",
  published: { type, size: "small", position, settings, label_mm: "", show_from: "", show_until: "", successor: "" },
});

describe("Based in on a built page, and the switch at the move in the browser", () => {
  let tmp = "";
  let out = "";
  beforeAll(() => {
    const base = join(WEB, "node_modules", ".htb-test");
    mkdirSync(base, { recursive: true });
    tmp = mkdtempSync(join(base, "based-in-"));
    const fx = join(tmp, "fixtures");
    cpSync(join(WEB, "test", "fixtures"), fx, { recursive: true });
    const settings = JSON.parse(readFileSync(join(fx, "settings.json"), "utf-8"));
    settings[0].published.data.based_in = BASED_SEED;
    writeFileSync(join(fx, "settings.json"), JSON.stringify(settings));
    const tiles = JSON.parse(readFileSync(join(fx, "tiles.json"), "utf-8"));
    tiles.push(tile("basedwork000001", "WorkHours", 41, { label: "{city} (usually)", view: "clock" }), tile("basedclock00001", "Clock", 42, {}));
    writeFileSync(join(fx, "tiles.json"), JSON.stringify(tiles));
    out = join(tmp, "dist");
    const env = { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1", HTB_NOW: AT };
    execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 300_000 });
  }, 360_000);
  afterAll(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });
  afterEach(() => { rt.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

  const load = () => {
    const html = readFileSync(join(out, "index.html"), "utf-8");
    document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  };
  const tileEl = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-tile-id="${id}"]`)];

  it("the build: Bangkok now, the move carried on the automatic tiles only; the Name rules carry the zones", () => {
    load();
    const work = tileEl("basedwork000001").map((t) => t.querySelector<HTMLElement>("[data-work]")!);
    expect(work.length).toBeGreaterThan(0);
    for (const w of work) {
      expect([w.dataset.tz, w.dataset.city, w.dataset.moves, w.dataset.labelT]).toEqual(["Asia/Bangkok", "Bangkok", "2027-01-19~Europe/Oslo~Trondheim", "{city} (usually)"]);
      expect(w.querySelector(".k")!.textContent).toMatch(/(^|: )Bangkok \(usually\)$/); // after the live dot's "Live now:"
    }
    const auto = tileEl("basedclock00001").map((t) => t.querySelector<HTMLElement>(".clock")!);
    for (const c of auto) {
      expect([c.dataset.tz, c.dataset.city, c.dataset.moves, c.dataset.labelT]).toEqual(["Asia/Bangkok", "Bangkok", "2027-01-19~Europe/Oslo~Trondheim", "Time in {city}"]);
      expect(c.querySelector(".k")!.textContent).toBe("Time in Bangkok");
    }
    for (const t of tileEl("f78ebbfd7424aec")) { // the fixtures' Clock: a stored zone (pinned)
      const c = t.querySelector<HTMLElement>(".clock")!;
      expect(c.hasAttribute("data-moves")).toBe(false);
      expect(c.hasAttribute("data-label-t")).toBe(false);
    }
    for (const n of document.querySelectorAll<HTMLElement>("[data-name-tile]")) {
      // with the cities since the weather ducks (2026-12-06) and the coordinates for the weather links, and the weather rules at the end
      expect(n.dataset.duckRules!.startsWith("z~~Asia/Bangkok~~Bangkok~13.775,100.524|z~~Europe/Oslo~2027-01-19~Trondheim~63.421,10.391|")).toBe(true);
      // the 4 everyday rows ship off (owner 2026-12-06, option B): "hot" is the last packed row
      expect(n.dataset.duckRules!.endsWith("|w~~hot~{t}°. Hot.~:32~https://www.yr.no/en/forecast/daily-table/{lat},{lon}")).toBe(true);
      expect(n.dataset.duckRules!).not.toContain("|w~~clear-night~");
    }
  });

  it("the runtime past the move: Trondheim on the automatic tiles, Bangkok on the pinned Clock", () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })));
    vi.useFakeTimers({ now: new Date("2027-01-19T08:00:00Z"), toFake: ["Date", "setTimeout", "setInterval", "clearTimeout", "clearInterval"] });
    load();
    rt.init(document);
    for (const t of tileEl("basedwork000001")) {
      // the label without the visitor's time difference after it (clock view, 2026-12-07)
      const k = t.querySelector(".k")!.cloneNode(true) as HTMLElement;
      const off = k.querySelector("[data-work-off]");
      if (off) expect(off.textContent).toBe(aheadText("Europe/Oslo", new Date(), -new Date().getTimezoneOffset()));
      off?.remove();
      expect(k.textContent).toMatch(/(^|: )Trondheim \(usually\)$/);
      expect(t.querySelector("[data-flap]")!.getAttribute("aria-label")).toBe("09:00"); // 09:00 in Oslo
      expect(t.querySelector("[data-work-sr]")!.textContent).toMatch(/Trondheim time\. Now 09:00/);
    }
    for (const t of tileEl("basedclock00001")) {
      expect(t.querySelector(".k")!.textContent).toBe("Time in Trondheim");
      expect(t.querySelector("[data-flap], [data-clock-t]")!.getAttribute("aria-label") ?? t.querySelector("[data-clock-t]")!.textContent).toBe("09:00");
    }
    for (const t of tileEl("f78ebbfd7424aec")) {
      const c = t.querySelector<HTMLElement>(".clock")!;
      expect(c.querySelector("[data-flap]")!.getAttribute("aria-label")).toBe("15:00"); // 15:00 in Bangkok
    }
  });
});
