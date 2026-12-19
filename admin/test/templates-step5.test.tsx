// @pb
/**
 * Tile templates step 5 (2026-12-04, decision R2-Q7) in the admin:
 *   - fit.ts: the new templates (Three cities, Countdown, Daylight: Live; Cited by: Work), the fit
 *     rule (a whole board row; their named sizes), the one-line descriptions
 *   - starterSettings: what a new tile starts with and what its picker preview shows; the step-4
 *     report: Featured paper, Working on and Next stop previews were empty at small shapes
 *   - TileView: each new template drawn with the site's markup and classes (the same models)
 *   - SchemaForm: the number kind (latitude, longitude) and the zone picks of the new templates
 */
import { cleanup, render, screen } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { useState } from "preact/hooks";
import { afterEach, describe, expect, test } from "vitest";
import { REGISTRY } from "@site/lib/tiles";
import type { TileRec, WorkRec } from "../src/records";
import { CATEGORIES, WHAT, categoryOf, fits, starterSettings, templateTile } from "../src/screens/Home/fit";
import { choiceTile } from "../src/screens/Home/Picker";
import { SchemaForm, applyOption } from "../src/screens/Home/SchemaForm";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { dotOn, kText } from "./live-dot-kit";

const NOW = new Date("2026-12-04T05:00:00Z");
const NEW = ["Cities", "Countdown", "Daylight", "CitedBy"];

const work = (id: string, date: string, extra: Record<string, unknown> = {}) =>
  ({ id, title: `Paper ${id}`, short_title: `Short ${id}`, date, type: "journal", venue: "J Test", unpublish: false, ...extra }) as unknown as WorkRec;
const tile = (id: string, type: string, settings: Record<string, unknown>, size = "wide") =>
  ({ id, type, size, position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;

const SITE: SiteData = {
  works: [
    work("w1", "2024-01-01", { doi: "10.1000/a", authors: [{ highlight: true }] }),
    work("w2", "2025-06-01", { doi: "https://doi.org/10.1000/B", authors: [{ highlight: false }] }),
    work("w3", "2026-02-01", { type: "conference" }),
  ],
  posts: [], files: [], unsplash: [], live: {}, now: NOW, seed: 1,
  citations: { "10.1000/a": 1200, "10.1000/b": 34 },
  tiles: [],
};

function view(t: TileRec, data: SiteData = SITE): HTMLElement {
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
  return container.querySelector(".tile") as HTMLElement;
}

describe("fit rule and groups", () => {
  test("the new templates are in Live (Three cities, Countdown, Daylight) and Work (Cited by), each with a line", () => {
    expect(NEW.map(categoryOf)).toEqual(["live", "live", "live", "work"]);
    for (const t of NEW) {
      expect(REGISTRY[t], t).toBeTruthy();
      expect(WHAT[t], t).toBeTruthy();
    }
    expect(CATEGORIES.find((c) => c.id === "live")!.types).toEqual(expect.arrayContaining(["Cities", "Countdown", "Daylight"]));
  });

  test("they need a whole board row and fit their named sizes only", () => {
    for (const t of NEW) expect([t, fits(t, { cols: 6, rows: 0.5 }, "desktop")]).toEqual([t, false]);
    expect(fits("Cities", { cols: 6, rows: 1 }, "desktop")).toBe(true); // wide
    expect(fits("Cities", { cols: 3, rows: 1 }, "desktop")).toBe(false); // small: three rows need the room
    expect(fits("Cities", { cols: 2, rows: 1 }, "phone")).toBe(true);
    expect(fits("Cities", { cols: 1, rows: 2 }, "phone")).toBe(true); // tall
    expect(fits("Countdown", { cols: 3, rows: 1 }, "desktop")).toBe(true);
    expect(fits("Countdown", { cols: 3, rows: 2 }, "desktop")).toBe(false); // no tall size
    expect(fits("Daylight", { cols: 1, rows: 1 }, "phone")).toBe(true);
    expect(fits("Daylight", { cols: 3, rows: 2 }, "desktop")).toBe(true);
    expect(fits("Daylight", { cols: 6, rows: 2 }, "desktop")).toBe(false); // no large size
    expect(fits("CitedBy", { cols: 1, rows: 1 }, "phone")).toBe(true);
    expect(fits("CitedBy", { cols: 6, rows: 2 }, "desktop")).toBe(false);
  });
});

describe("starter settings: the previews show what the pick gives", () => {
  test("Featured paper: the newest journal paper that no Featured paper tile shows yet", () => {
    expect(starterSettings("FeaturedPaper", SITE)).toEqual({ work: "w2" });
    const shown = { ...SITE, tiles: [tile("fp", "FeaturedPaper", { work: "w2" })] };
    expect(starterSettings("FeaturedPaper", shown)).toEqual({ work: "w1" });
    expect(starterSettings("FeaturedPaper", { works: [] })).toEqual({});
  });

  test("Working on and Next stop: the owner's own content, else sample words", () => {
    expect(starterSettings("WorkingOn", SITE)).toMatchObject({ text: "THESIS" });
    expect(starterSettings("NextStop", SITE)).toMatchObject({ place: "TRONDHEIM" });
    const owner = { ...SITE, tiles: [
      tile("wo", "WorkingOn", { text: "DEMENTIA", detail: "Cohort", colour: "navy", view: "plain" }),
      tile("ns", "NextStop", { place: "OSLO", date: "2027-01-18", format: "countdown", colour: "yellow" }),
    ] };
    expect(starterSettings("WorkingOn", owner)).toEqual({ text: "DEMENTIA", detail: "Cohort" });
    expect(starterSettings("NextStop", owner)).toEqual({ place: "OSLO", date: "2027-01-18", format: "countdown" });
    // Countdown: to the Next stop's date while it is ahead, else 45 days on
    expect(starterSettings("Countdown", owner)).toEqual({ date: "2027-01-18", label: "Days to Oslo" });
    expect(starterSettings("Countdown", SITE)).toEqual({ date: "2027-01-18" });
    // the rest: fields.ts newSettings
    expect(starterSettings("Text", SITE)).toEqual({ title: "New text", link_on: "tile" });
    expect(starterSettings("Daylight", SITE)).toEqual({});
  });

  test("the small-shape previews of Featured paper, Working on and Next stop draw their content", () => {
    for (const [type, sel, text] of [
      ["FeaturedPaper", ".fp-head", "Short w2"], ["WorkingOn", ".flap", "THESIS"], ["NextStop", ".flap", "TRONDHEIM"],
    ] as const) {
      const t = choiceTile({ type }, "phone", { cols: 1, rows: 1 }, SITE);
      const el = view(t);
      const got = el.querySelector(sel);
      expect([type, got?.getAttribute("aria-label") ?? got?.textContent]).toEqual([type, text]);
      cleanup();
    }
  });
});

describe("TileView: the new templates as the site draws them", () => {
  afterEach(cleanup);

  test("Three cities: rows of city and time; plain view, 12 h and UTC offsets; two rows", () => {
    let el = view(tile("c", "Cities", {}));
    expect(el.classList.contains("t-Cities")).toBe(true);
    expect([...el.querySelectorAll(".ct-row .ct-name")].map((n) => n.textContent)).toEqual(["Yangon", "Bangkok", "Trondheim"]);
    expect([...el.querySelectorAll(".ct-row .flap")].map((f) => f.getAttribute("aria-label"))).toEqual(["11:30", "12:00", "06:00"]);
    cleanup();
    el = view(tile("c", "Cities", { view: "plain", hours: "12", offsets: true, zone3: "none" }));
    expect([...el.querySelectorAll(".ct-t")].map((n) => n.textContent)).toEqual(["11:30 AM", "12:00 PM"]);
    expect([...el.querySelectorAll(".ct-utc")].map((n) => n.textContent)).toEqual(["UTC+6:30", "UTC+7"]);
  });

  test("Countdown: the day count, then TODAY, then the text after; no date", () => {
    let el = view(tile("d", "Countdown", { date: "2027-01-18", label: "Days to Trondheim" }, "small"));
    expect(kText(el)).toBe("Days to Trondheim");
    expect(el.querySelector(".flap")!.getAttribute("aria-label")).toBe("45");
    expect(el.querySelector(".cd-sub")!.textContent).toBe("days to 18 JAN 2027");
    cleanup();
    el = view(tile("d", "Countdown", { date: "2026-12-04" }));
    expect(el.querySelector(".flap")!.getAttribute("aria-label")).toBe("TODAY");
    cleanup();
    el = view(tile("d", "Countdown", { date: "2026-11-01", after: "date" }));
    expect(el.querySelector(".flap")!.getAttribute("aria-label")).toBe("1 NOV 2026");
    cleanup();
    el = view(tile("d", "Countdown", {}));
    expect(el.querySelector(".cd-none")!.textContent).toBe("No date yet.");
  });

  test("Daylight: day length, sunrise and sunset; the bar; polar night in plain words", () => {
    let el = view(tile("l", "Daylight", { view: "bar" }));
    expect(kText(el)).toBe("Daylight in Trondheim");
    expect(el.querySelector(".dl-len .flap")!.getAttribute("aria-label")).toMatch(/^5H \d\dM$/);
    expect(el.querySelectorAll(".dl-bar .dl-seg").length).toBe(1);
    expect((el.querySelector(".dl-polar") as HTMLElement).hidden).toBe(true);
    cleanup();
    el = view(tile("l", "Daylight", { lat: 69.65, lon: 18.96, place: "Tromsø" }));
    expect(el.querySelector(".dl-polar")!.textContent).toBe("Sun: not today.");
    expect((el.querySelector(".dl-len") as HTMLElement).hidden).toBe(true);
  });

  test("Cited by: the total of the last build's counts; first-author works; no counts", () => {
    let el = view(tile("b", "CitedBy", {}));
    expect(el.querySelector(".flap")!.getAttribute("aria-label")).toBe("1,234");
    expect(el.querySelector(".cb-sub")!.textContent).toBe("across 2 works, OpenAlex");
    // the site's markup (lib/core-tiles.ts citedByHtml); the link stays on the board, its name says where it goes
    expect(el.querySelector("a.stretch")!.getAttribute("href")).toBe("#");
    expect(el.querySelector("a.stretch .sr-only")!.textContent).toBe(" 1,234, across 2 works. Open OpenAlex profile");
    cleanup();
    el = view(tile("b", "CitedBy", { href: "https://scholar.google.com/x" }));
    expect(el.querySelector("a.stretch .sr-only")!.textContent).toMatch(/Open scholar\.google\.com$/);
    cleanup();
    el = view(tile("b", "CitedBy", { scope: "first" }));
    expect(el.querySelector(".flap")!.getAttribute("aria-label")).toBe("1,200");
    cleanup();
    el = view(tile("b", "CitedBy", {}), { ...SITE, citations: {} });
    expect(el.querySelector(".cb-none")!.textContent).toBe("No count yet.");
  });
});

describe("SchemaForm: numbers and zone picks", () => {
  afterEach(cleanup);

  test("applyOption: a whole number is stored as a number, a half-typed one as text; the default is not stored", () => {
    expect(applyOption("Daylight", {}, "lat", "59.91")).toEqual({ lat: 59.91 });
    expect(applyOption("Daylight", {}, "lat", "59.")).toEqual({ lat: "59." });
    expect(applyOption("Daylight", { lat: 1 }, "lat", "63.43")).toEqual({});
    expect(applyOption("Daylight", { lat: 1 }, "lat", "")).toEqual({});
  });

  test("applyOption: a zone is an IANA name; an older 'other' + time zone becomes the name on the next edit (Daylight, each city)", () => {
    expect(applyOption("Daylight", { zone: "other", timezone: "Europe/Paris" }, "view", "bar")).toEqual({ zone: "Europe/Paris", view: "bar" });
    expect(applyOption("Daylight", { zone: "other", timezone: "Europe/Paris" }, "zone", "Asia/Tokyo")).toEqual({ zone: "Asia/Tokyo" });
    expect(applyOption("Cities", { zone2: "other", timezone2: "Europe/Paris", timezone1: "Asia/Tokyo", zone1: "other" }, "zone2", "UTC"))
      .toEqual({ zone2: "UTC", zone1: "Asia/Tokyo" });
  });

  test("the Daylight form: latitude and longitude fields with the range error; the time zone as an IANA name", async () => {
    function Host() {
      const [s, set] = useState<Record<string, unknown>>({ lat: 91 });
      return <SchemaForm type="Daylight" settings={s} onChange={(fn) => set(fn)} burmese={false} part="options" />;
    }
    render(<Host />);
    expect(screen.getByLabelText("Latitude")).toBeTruthy();
    expect(screen.getByText(/Latitude: “91” is not a number from -90 to 90/)).toBeTruthy();
    expect(screen.queryByLabelText("Other time zone")).toBeNull();
    expect((screen.getByLabelText("Time zone") as HTMLInputElement).placeholder).toBe("Europe/Oslo");
    expect(screen.getByLabelText("Place name")).toBeTruthy();
    expect(screen.getByLabelText("Label")).toBeTruthy();
  });

  test("the Three cities form: three time zones, each with its name; the third can be none; city 3 reads Trondheim by default", () => {
    render(<SchemaForm type="Cities" settings={{}} onChange={() => {}} burmese={false} part="options" />);
    for (const n of [1, 2, 3]) {
      expect((screen.getByLabelText(`City ${n}`) as HTMLInputElement).tagName).toBe("INPUT");
      expect(screen.getByLabelText(`City ${n}: name`)).toBeTruthy();
    }
    expect((screen.getByLabelText("City 3") as HTMLInputElement).placeholder).toBe("Europe/Oslo");
    expect((screen.getByLabelText("City 3: name") as HTMLInputElement).placeholder).toBe("Trondheim");
    expect((screen.getByLabelText("City 1: name") as HTMLInputElement).placeholder).toBe("Yangon");
    cleanup();
    render(<SchemaForm type="Cities" settings={{ zone3: "none" }} onChange={() => {}} burmese={false} part="options" />);
    expect(screen.queryByText(/is not a time zone/)).toBeNull();
  });
});

test("templateTile of each new template has its first size", () => {
  expect(NEW.map((t) => templateTile(t, "desktop").size)).toEqual(["wide", "small", "small", "small"]);
});

describe("Cited by: the Link option (2026-12-04)", () => {
  afterEach(cleanup);

  function Host({ out }: { out: { s: Record<string, unknown> } }) {
    const [s, set] = useState<Record<string, unknown>>({});
    out.s = s;
    return <SchemaForm part="options" type="CitedBy" settings={s} onChange={set} burmese={false} />;
  }

  test("empty means the OpenAlex page; an https link is stored; another link shows an error", async () => {
    const out = { s: {} as Record<string, unknown> };
    render(<Host out={out} />);
    const input = screen.getByLabelText("Link") as HTMLInputElement;
    expect(screen.getByText(/Empty: your OpenAlex page/)).toBeTruthy();
    await userEvent.type(input, "http://example.org");
    expect(screen.getByText(/Link: “http:\/\/example.org” is not an https:\/\/ link or an address/)).toBeTruthy();
    await userEvent.clear(input);
    await userEvent.type(input, "https://scholar.google.com/x");
    expect(out.s).toEqual({ href: "https://scholar.google.com/x" });
    expect(screen.queryByText(/is not an https/)).toBeNull();
    await userEvent.clear(input);
    expect(out.s).toEqual({});
  });
});
