/**
 * Tile templates step 3 (2026-12-04): named views and content options in the admin.
 *   - SchemaForm: the generated form edits the right keys (view, bool, select, Clock zone and
 *     time zone with an invalid zone, Next stop date and format with `when`), the storage rules,
 *     mm choices only while the Burmese site is on
 *   - fields.ts: dead keys and schema keys are never plain fields
 *   - Inspector: the order (View, content fields, options, dates, Look and layout), the Burmese
 *     label only while the Burmese site is on, per-layout independence
 *   - TileView: every view and option of every template, with the site's classes
 *   - presets keep the new options
 * In-memory data layer and mocked presets, as templates-step2.test.tsx.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { useState } from "preact/hooks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { TileRec } from "../src/records";

const saveNow = async () => { await userEvent.keyboard("{Control>}s{/Control}"); await new Promise((r) => setTimeout(r, 10)); };

const store = vi.hoisted(() => ({ tiles: [] as any[], presets: [] as any[], n: 0, burmese: false }));

vi.mock("../src/data", () => {
  const find = (id: string) => store.tiles.find((t) => t.id === id);
  return {
    onChange: () => () => {},
    listCached: vi.fn(async (c: string, o?: unknown) => ((await import("../src/data")) as any).list(c, o)),
    list: vi.fn(async (c: string) =>
      c === "works" ? []
        : c === "settings" ? [{ id: "settings", published: { data: { burmese_enabled: store.burmese } } }]
        : [...store.tiles].sort((a, b) => a.position - b.position).map((t) => structuredClone(t))),
    save: vi.fn(async (_c: string, id: string, fields: Record<string, unknown>) => {
      const t = find(id);
      Object.assign(t, structuredClone(fields), { pending: true });
      return structuredClone(t);
    }),
    createDraft: vi.fn(async (_c: string, fields: Record<string, unknown>) => {
      const t = { id: `new${++store.n}`, collectionId: "", collectionName: "tiles", label_mm: "", show_from: "", show_until: "", successor: "", ...structuredClone(fields), pending: true, published: null, unpublish: false };
      store.tiles.push(t);
      return structuredClone(t);
    }),
    markRemove: vi.fn(),
    discard: vi.fn(),
    pendingCount: vi.fn(async () => 0),
  };
});

vi.mock("../src/screens/Home/presets", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    listPresets: vi.fn(async () => structuredClone(store.presets)),
    createPreset: vi.fn(async (p: Record<string, unknown>) => ({ id: `pre${++store.n}`, ...structuredClone(p) })),
    renamePreset: vi.fn(),
    deletePreset: vi.fn(),
  };
});

import * as data from "../src/data";
import * as presets from "../src/screens/Home/presets";
import Home from "../src/screens/Home";
import { SchemaForm, applyOption } from "../src/screens/Home/SchemaForm";
import { fieldsFor } from "../src/screens/Home/fields";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { dotMay, dotOn, kText } from "./live-dot-kit";

const NOW = new Date("2026-12-04T12:00:00Z");
type Lay = "desktop" | "phone";
type Slot = { position: number; size: string; span?: { cols: number; rows: number } };

function one(id: string, type: string, lay: Lay, slot: Slot, settings: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): TileRec {
  const base = {
    type, size: slot.size, position: slot.position, layout_name: lay, layout: { [lay]: slot }, settings,
    label_mm: "", show_from: "", show_until: "", successor: "", pair: "", ...extra,
  };
  return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
}

function board(): TileRec[] {
  return [
    one("name", "Name", "desktop", { position: 1, size: "large", span: { cols: 6, rows: 2 } }, { name: "Htun Teza" }),
    one("clock", "Clock", "desktop", { position: 2, size: "small", span: { cols: 6, rows: 2 } }, { zone: "bangkok", city: "BANGKOK", colour: "navy" }),
    one("listen", "Listening", "desktop", { position: 3, size: "wide", span: { cols: 6, rows: 1 } }, { user: "finer", source: "listenbrainz", fallback: "https://music.example" }),
    one("wo", "WorkingOn", "desktop", { position: 4, size: "wide", span: { cols: 6, rows: 1 } }, { text: "THESIS", detail: "Chapter 2" }),
    one("name-p", "Name", "phone", { position: 1, size: "large", span: { cols: 2, rows: 2 } }, { name: "Htun Teza" }, { pair: "name" }),
    one("clock-p", "Clock", "phone", { position: 2, size: "small", span: { cols: 2, rows: 1 } }, { zone: "bangkok", city: "BANGKOK", colour: "yellow" }, { pair: "clock" }),
  ];
}

const home = { screen: "home" as const, params: [] };
const rec = (id: string) => store.tiles.find((t) => t.id === id)!;
const lastSave = () => (data.save as any).mock.calls.at(-1)[2];

beforeEach(() => {
  store.tiles = board();
  store.presets = [];
  store.n = 0;
  store.burmese = false;
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

async function openTile(name: RegExp) {
  await userEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("complementary", { name: /Tile settings/ });
}

/** Both parts of the generated form over local state; `got()` gives the settings as they stand. */
function form(type: string, init: Record<string, unknown>, burmese: boolean | null = false) {
  let now = init;
  function Harness() {
    const [s, setS] = useState<Record<string, unknown>>(init);
    now = s;
    return (
      <div>
        <SchemaForm part="view" type={type} settings={s} onChange={setS} burmese={burmese} />
        <SchemaForm part="options" type={type} settings={s} onChange={setS} burmese={burmese} />
        <SchemaForm part="look" type={type} settings={s} onChange={setS} burmese={burmese} />
      </div>
    );
  }
  const r = render(<Harness />);
  return { ...r, got: () => now };
}

// ------------------------------------------------------------------ the generated form

describe("SchemaForm", () => {
  test("view, bool and select edit their keys; a default removes the key", async () => {
    const f = form("Clock", { zone: "Asia/Bangkok" });
    await userEvent.selectOptions(screen.getByLabelText("View"), "plain");
    expect(f.got()).toEqual({ zone: "Asia/Bangkok", view: "plain" });
    expect(screen.getByLabelText("View").classList.contains("home-view")).toBe(true);
    await userEvent.click(screen.getByLabelText("Date line"));
    expect(f.got()).toMatchObject({ date: true });
    await userEvent.selectOptions(screen.getByLabelText("Hours"), "12");
    expect(f.got()).toMatchObject({ hours: "12" });
    // back to the defaults: the keys go
    await userEvent.selectOptions(screen.getByLabelText("View"), "flap");
    await userEvent.click(screen.getByLabelText("Date line"));
    await userEvent.selectOptions(screen.getByLabelText("Hours"), "24");
    expect(f.got()).toEqual({ zone: "Asia/Bangkok" });
    // a bool that is on by default stores false only
    await userEvent.click(screen.getByLabelText("Label line"));
    expect(f.got()).toEqual({ zone: "Asia/Bangkok", show_label: false });
    // text: empty removes the key
    await userEvent.type(screen.getByLabelText("Label"), "Home");
    expect(f.got()).toMatchObject({ label: "Home" });
    await userEvent.clear(screen.getByLabelText("Label"));
    expect(f.got()).not.toHaveProperty("label");
  });

  test("Clock zone (2026-12-04; Automatic since 2026-12-05): Automatic or Pin; a pinned IANA name with the list of zones and the time there; an invalid name shows the error", async () => {
    const f = form("Clock", {});
    expect(screen.queryByLabelText("Other time zone")).toBeNull();
    const mode = screen.getByLabelText("Time zone") as HTMLSelectElement;
    expect([mode.tagName, mode.value]).toEqual(["SELECT", "auto"]);
    expect(mode.options[0].text).toBe("Automatic (Bangkok)"); // no settings loaded: Bangkok, no move
    expect(screen.getByText(/^Uses Based in \(loading\): Bangkok\.$/)).toBeTruthy();
    expect(screen.queryByLabelText("City name")).toBeNull(); // Automatic: the city follows Based in
    expect(screen.queryByLabelText("Time zone name")).toBeNull();
    // Pin: starts at the place where the owner is based (zone and city, so the label keeps its text)
    await userEvent.selectOptions(mode, "pin");
    expect(f.got()).toEqual({ zone: "Asia/Bangkok", city: "Bangkok" });
    const zone = screen.getByLabelText("Time zone name") as HTMLInputElement;
    expect([zone.tagName, zone.value, zone.getAttribute("list")]).toEqual(["INPUT", "Asia/Bangkok", "home-tz-list"]);
    const list = document.getElementById("home-tz-list")!;
    const names = [...list.querySelectorAll("option")].map((o) => o.value);
    expect(names).toContain("UTC");
    expect(names).toContain("Europe/Oslo");
    expect(names.length).toBeGreaterThan(300);
    expect(screen.getByText("Now 19:00 there")).toBeTruthy(); // NOW is 12:00 UTC: 19:00 in Bangkok
    await userEvent.clear(screen.getByLabelText("City name"));
    expect((screen.getByLabelText("City name") as HTMLInputElement).placeholder).toBe("Bangkok");
    const pinned = zone;
    fireEvent.input(pinned, { target: { value: "Mars/Base" } });
    expect(f.got()).toEqual({ zone: "Mars/Base" });
    expect(screen.getByText(/Time zone: “Mars\/Base” is not a time zone, so the site shows UTC/)).toBeTruthy();
    expect(pinned.getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText(/there$/)).toBeNull();
    fireEvent.input(pinned, { target: { value: " America/New_York" } });
    expect(f.got()).toEqual({ zone: "America/New_York" });
    expect(screen.queryByText(/is not a time zone/)).toBeNull();
    expect(screen.getByText("Now 07:00 there")).toBeTruthy();
    expect((screen.getByLabelText("City name") as HTMLInputElement).placeholder).toBe("New York");
    fireEvent.input(pinned, { target: { value: "Asia/Rangoon" } }); // an alias the browser knows
    expect(screen.queryByText(/is not a time zone/)).toBeNull();
    await userEvent.type(screen.getByLabelText("City name"), "Home");
    expect(f.got()).toEqual({ zone: "Asia/Rangoon", city: "Home" });
    // back to Automatic: the zone and the city go; a label naming the shown city names {city}
    await userEvent.type(screen.getByLabelText("Label"), "Home sweet Home");
    await userEvent.selectOptions(screen.getByLabelText("Time zone"), "auto");
    expect(f.got()).toEqual({ label: "{city} sweet {city}" });
  });

  test("Clock Automatic: the place and the move from the site's Based in", async () => {
    const site = { based_in: { zone: "Asia/Bangkok", city: "Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" }] } };
    render(<SchemaForm part="options" type="Clock" settings={{}} onChange={() => {}} site={site} />);
    expect((screen.getByLabelText("Time zone") as HTMLSelectElement).options[0].text).toBe("Automatic (Bangkok)");
    expect(screen.getByText("Uses Based in: Bangkok → Trondheim on 19 Jan 2027.")).toBeTruthy();
  });

  test("older zone values (a preset, other + timezone, a Clock before step 3) show the IANA name; the next edit stores it", async () => {
    const f = form("Clock", { city: "TRONDHEIM", timezone: "Europe/Oslo" });
    expect((screen.getByLabelText("Time zone") as HTMLSelectElement).value).toBe("pin");
    expect((screen.getByLabelText("Time zone name") as HTMLInputElement).value).toBe("Europe/Oslo");
    await userEvent.click(screen.getByLabelText("Date line"));
    expect(f.got()).toEqual({ city: "TRONDHEIM", zone: "Europe/Oslo", date: true });
    cleanup();
    const g = form("Clock", { zone: "trondheim", offset_from: "bangkok" });
    expect((screen.getByLabelText("Time zone name") as HTMLInputElement).value).toBe("Europe/Oslo");
    expect((screen.getByLabelText("City name") as HTMLInputElement).value).toBe("Trondheim");
    expect((screen.getByLabelText("Time difference from") as HTMLInputElement).value).toBe("Asia/Bangkok");
    expect(screen.queryByText(/is not a time zone/)).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText("Hours"), "12");
    expect(g.got()).toEqual({ zone: "Europe/Oslo", city: "Trondheim", offset_from: "Asia/Bangkok", hours: "12" });
    cleanup();
    // Working hours (Based in, 2026-12-05): no zone field; an older zone shows as pinned, with "Use Based in"
    const h = form("WorkHours", { zone: "other", timezone: "Asia/Bangkok", city: "Bangkok", view: "compact" });
    expect(screen.queryByLabelText("Time zone")).toBeNull();
    expect(screen.getByText(/^Fixed time zone: Asia\/Bangkok\./)).toBeTruthy();
    await userEvent.click(screen.getByLabelText("Quarter-day ticks"));
    expect(h.got()).toEqual({ zone: "Asia/Bangkok", city: "Bangkok", view: "compact", ticks: true });
    await userEvent.click(screen.getByRole("button", { name: "Use Based in" }));
    expect(h.got()).toEqual({ view: "compact", ticks: true });
    expect(screen.getByText(/^Uses Based in \(loading\): Bangkok\./)).toBeTruthy();
  });

  test("Next stop: the format shows only with a date", async () => {
    const f = form("NextStop", { when: "SOON" });
    expect(screen.queryByLabelText("Date format")).toBeNull();
    const date = screen.getByLabelText("Date") as HTMLInputElement;
    expect(date.type).toBe("date");
    fireEvent.input(date, { target: { value: "2027-01-18" } });
    expect(f.got()).toEqual({ when: "SOON", date: "2027-01-18" });
    await userEvent.selectOptions(await screen.findByLabelText("Date format"), "countdown");
    expect(f.got()).toEqual({ when: "SOON", date: "2027-01-18", format: "countdown" });
    await userEvent.selectOptions(screen.getByLabelText("Date format"), "mon_yyyy");
    expect(f.got()).not.toHaveProperty("format");
    fireEvent.input(screen.getByLabelText("Date"), { target: { value: "" } });
    expect(f.got()).toEqual({ when: "SOON" });
    expect(screen.queryByLabelText("Date format")).toBeNull();
  });

  test("covers: the view (an older \"big\" shows as Grid), the details line, label and live dot", async () => {
    const f = form("Watching", { view: "big", user: "finer" });
    expect((screen.getByLabelText("View") as HTMLSelectElement).value).toBe("grid");
    expect([...(screen.getByLabelText("View") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["list", "grid", "single", "strip"]);
    await userEvent.selectOptions(screen.getByLabelText("View"), "strip");
    await userEvent.click(screen.getByLabelText("Details line"));
    await userEvent.click(screen.getByLabelText("Red dot"));
    expect(f.got()).toEqual({ view: "strip", user: "finer", meta: false, live_dot: false });
    await userEvent.selectOptions(screen.getByLabelText("View"), "list");
    expect(f.got()).not.toHaveProperty("view");
  });

  test("mm choices only while the Burmese site is on; a stored one stays, marked, with an error", () => {
    form("Posts", {}, false);
    expect([...(screen.getByLabelText("Language") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["en"]);
    cleanup();
    form("Posts", {}, null); // still loading: off
    expect([...(screen.getByLabelText("Language") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["en"]);
    cleanup();
    form("Posts", {}, true);
    expect([...(screen.getByLabelText("Language") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["en", "my"]);
    cleanup();
    form("Posts", { lang: "my" }, false);
    const sel = screen.getByLabelText("Language") as HTMLSelectElement;
    expect(sel.value).toBe("my");
    expect(sel.options[1].textContent).toMatch(/needs the Burmese site/);
    expect(screen.getByText(/Language: “my” needs the Burmese site/)).toBeTruthy();
  });

  test("Text, Works, Featured paper and Listening options", async () => {
    let f = form("Text", {});
    expect(screen.queryByLabelText("View")).toBeNull();
    expect(screen.queryByLabelText("Label")).toBeNull(); // Text has no label
    await userEvent.selectOptions(screen.getByLabelText("Title size"), "big");
    await userEvent.selectOptions(screen.getByLabelText("Alignment"), "centre");
    expect(f.got()).toEqual({ heading: "big", align: "centre" });
    cleanup();
    f = form("Works", {});
    await userEvent.selectOptions(screen.getByLabelText("Order"), "cited");
    await userEvent.click(screen.getByLabelText("Journal and year"));
    expect(f.got()).toEqual({ sort: "cited", meta: false });
    expect(screen.queryByLabelText("Red dot")).toBeNull(); // Works draws no live dot
    cleanup();
    f = form("FeaturedPaper", {});
    await userEvent.click(screen.getByLabelText("Facts"));
    await userEvent.selectOptions(screen.getByLabelText("Cited-by line"), "hide");
    expect(f.got()).toEqual({ facts: false, cited: "hide" });
    await userEvent.selectOptions(screen.getByLabelText("Cited-by line"), "");
    expect(f.got()).toEqual({ facts: false });
    cleanup();
    f = form("Listening", { user: "finer" });
    await userEvent.click(screen.getByLabelText("Artist"));
    await userEvent.click(screen.getByLabelText("Status line"));
    expect(f.got()).toEqual({ user: "finer", artist: false, status_line: false });
  });

  test("applyOption: the storage rules", () => {
    expect(applyOption("Clock", { zone: "other", timezone: "Europe/Paris" }, "zone", "UTC")).toEqual({ zone: "UTC" });
    expect(applyOption("Clock", { timezone: "Europe/Paris" }, "hours", "12")).toEqual({ zone: "Europe/Paris", hours: "12" });
    expect(applyOption("Clock", {}, "zone", " Asia/Tokyo ")).toEqual({ zone: "Asia/Tokyo" });
    expect(applyOption("Clock", { zone: "Asia/Tokyo" }, "zone", "Asia/Bangkok")).toEqual({ zone: "Asia/Bangkok" }); // pinned (Automatic is empty)
    expect(applyOption("Clock", { zone: "Asia/Tokyo" }, "zone", "")).toEqual({});
    expect(applyOption("Clock", { hours: "12" }, "hours", "24")).toEqual({});
    expect(applyOption("Clock", {}, "date", false)).toEqual({});
    expect(applyOption("Clock", {}, "city", "   ")).toEqual({});
    expect(applyOption("Photos", {}, "view", "grid")).toEqual({}); // Photos: Grid is the default
    expect(applyOption("Watching", {}, "view", "grid")).toEqual({ view: "grid" });
  });
});

// ------------------------------------------------------------------ plain fields

describe("fields.ts", () => {
  test("dead keys and schema keys are never plain fields", () => {
    expect(fieldsFor("Listening", { user: "finer", source: "lb", fallback: "x", artist: false, label: "L" }).map((f) => f.key)).toEqual(["fallback"]);
    for (const type of ["Watching", "Reading", "Photos"]) {
      expect(fieldsFor(type, { user: "finer", view: "grid", meta: false, label: "L", live_dot: false, count: 2 }).map((f) => f.key)).toEqual(["profile"]);
    }
    expect(fieldsFor("Clock", { zone: "other", timezone: "Europe/Paris", city: "PARIS", hours: "12", date: true, offset_from: "oslo", offset_city: "Oslo", show_label: false, view: "plain" })).toEqual([]);
    expect(fieldsFor("Cities", { zone1: "other", timezone1: "Asia/Tokyo", timezone3: "x" })).toEqual([]);
    expect(fieldsFor("NextStop", { place: "X", when: "Y", date: "2027-01-18", format: "countdown", label: "Off", live_dot: false }).map((f) => f.key)).toEqual(["place", "when", "status"]);
    expect(fieldsFor("Text", { title: "t", heading: "big", align: "centre" })).toEqual([]);
    // an unknown key still shows, as before
    expect(fieldsFor("Duck", { line: "x", mystery: 1 }).map((f) => f.key)).toEqual(["line", "mystery"]);
  });
});

// ------------------------------------------------------------------ inspector

describe("Inspector", () => {
  test("order: View, content fields, options, dates, Look and layout; dead keys not shown", async () => {
    render(<Home route={home} />);
    let insp = await openTile(/^Working on/);
    const order = [
      within(insp).getByLabelText("View"), within(insp).getByLabelText("Text"), within(insp).getByLabelText("Detail"),
      within(insp).getByLabelText("Label"), within(insp).getByLabelText("Start date"), insp.querySelector("details.home-look")!,
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    await userEvent.click(within(insp).getByRole("button", { name: "Close tile settings" }));
    insp = await openTile(/^Listening/);
    expect(within(insp).getByLabelText("Fallback link")).toBeTruthy();
    expect(within(insp).queryByLabelText("user")).toBeNull();
    expect(within(insp).queryByLabelText("source")).toBeNull();
    expect(within(insp).queryByLabelText("ListenBrainz user")).toBeNull();
    expect(within(insp).getByLabelText("Red dot")).toBeTruthy();
    // the Burmese label: only while the Burmese site is on (it is off here)
    await new Promise((r) => setTimeout(r, 20));
    expect(within(insp).queryByLabelText("Burmese label")).toBeNull();
  });

  test("the Burmese label shows while the Burmese site is on", async () => {
    store.burmese = true;
    render(<Home route={home} />);
    const insp = await openTile(/^Clock/);
    const mm = await within(insp).findByLabelText("Burmese label");
    expect(within(insp).getByLabelText("End date").compareDocumentPosition(mm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("a change to the Phone record leaves the Desktop record as it is", async () => {
    render(<Home route={home} />);
    await screen.findByRole("button", { name: /^Clock/ });
    await userEvent.click(screen.getByRole("button", { name: "Phone" }));
    const insp = await openTile(/^Clock/);
    await userEvent.selectOptions(within(insp).getByLabelText("View"), "plain");
    const zone = within(insp).getByLabelText("Time zone name");
    fireEvent.input(zone, { target: { value: "Europe/Oslo" } });
    await saveNow();
    await waitFor(() => expect((data.save as any).mock.calls.at(-1)?.[1]).toBe("clock-p"));
    expect(lastSave().settings).toEqual({ zone: "Europe/Oslo", city: "BANGKOK", colour: "yellow", view: "plain" });
    expect(rec("clock").settings).toEqual({ zone: "bangkok", city: "BANGKOK", colour: "navy" });
    expect((data.save as any).mock.calls.some((c: any[]) => c[1] === "clock")).toBe(false);
  });
});

// ------------------------------------------------------------------ presets

describe("presets keep the new options", () => {
  test("Save as preset stores the generated options; Add makes a tile with them", async () => {
    render(<Home route={home} />);
    const insp = await openTile(/^Clock/);
    await userEvent.selectOptions(within(insp).getByLabelText("View"), "plain");
    await userEvent.type(within(insp).getByLabelText("Time difference from"), "Europe/Oslo");
    await userEvent.type(within(insp).getByLabelText("Time difference: city"), "Trondheim");
    await userEvent.type(within(insp).getByLabelText("Preset name"), "Plain clock");
    await userEvent.click(within(insp).getByRole("button", { name: "Save as preset" }));
    await waitFor(() => expect(presets.createPreset).toHaveBeenCalledTimes(1));
    expect((presets.createPreset as any).mock.calls[0][0].settings).toEqual({ zone: "Asia/Bangkok", city: "BANGKOK", colour: "navy", view: "plain", offset_from: "Europe/Oslo", offset_city: "Trondheim" });
    cleanup();

    store.presets = [{
      id: "pr1", name: "Strip", type: "Watching", settings: { view: "strip", meta: false, label: "Shows", live_dot: false },
      shapes: { desktop: { size: "wide" }, phone: { size: "wide" } },
    }];
    render(<Home route={home} />);
    await userEvent.click(await screen.findByRole("button", { name: "+ Add tile" }));
    const list = await screen.findByRole("region", { name: "Presets" });
    await userEvent.click(within(list).getByRole("button", { name: "Add preset Strip" }));
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect((data.createDraft as any).mock.calls[0][1].settings).toEqual({ view: "strip", meta: false, label: "Shows", live_dot: false });
  });
});

// ------------------------------------------------------------------ board look-alike

const SITE: SiteData = {
  works: [{ id: "w1", title: "Resistant hypertension in Thailand", date: "2025-03-01", type: "journal", venue: "J Hypertens", facts: { show: ["n"], n: { value: 1200, label: "Patients" } } } as any],
  posts: [
    { id: "p1", title: "An English post", lang: "en", date: "2026-11-01", images: [] } as any,
    { id: "p2", title: "မြန်မာ ပို့စ်", lang: "mm", date: "2026-10-01", images: [] } as any,
  ],
  files: [],
  unsplash: [],
  live: {
    listening: { data: { track: "Song", artist: "Band" } },
    watching: { data: { items: [1, 2, 3, 4].map((i) => ({ href: `#${i}`, image: `/i${i}.jpg`, title: `Show ${i}`, meta: `Ep ${i}` })) } },
    reading: { data: { items: [1, 2].map((i) => ({ href: `#${i}`, image: `/r${i}.jpg`, title: `Manga ${i}`, meta: `Ch ${i}` })) } },
  },
  now: NOW,
  seed: 1,
};

function view(type: string, settings: Record<string, unknown>, size = "wide", extra: Record<string, unknown> = {}): HTMLElement {
  const t = one(`t-${type}`, type, "desktop", { position: 1, size }, settings, extra);
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 1 } as any} which="desktop" rows={4} cols={12} data={SITE} />);
  return container.querySelector(".tile") as HTMLElement;
}
const has = (el: HTMLElement, sel: string) => !!el.querySelector(sel);

describe("TileView: every view and option, as the site", () => {
  afterEach(cleanup);

  test("Clock: flap and plain, label, 12 h, date and time difference lines, unknown zone = UTC", () => {
    let el = view("Clock", { zone: "bangkok" }, "small");
    expect(has(el, ".clock.v-flap .flap")).toBe(true);
    expect(kText(el)).toBe("Time in Bangkok");
    expect(el.querySelector(".flap")!.getAttribute("aria-label")).toBe("19:00");
    expect(has(el, ".clock-date") || has(el, ".clock-off")).toBe(false);
    cleanup();
    el = view("Clock", { zone: "trondheim", view: "plain", hours: "12", date: true, offset_from: "bangkok", label: "Home {city}" }, "wide");
    expect(has(el, ".clock.v-plain .clock-t")).toBe(true);
    expect(has(el, ".flap")).toBe(false);
    expect(el.querySelector(".clock-t")!.textContent).toBe("01:00 PM");
    expect(kText(el)).toBe("Home Trondheim");
    expect(el.querySelector(".clock-date")!.textContent).toBe("Fri 4 Dec");
    expect(el.querySelector(".status.clock-off")!.textContent).toBe("−6 h from Bangkok");
    cleanup();
    el = view("Clock", { zone: "other", timezone: "Mars/Base", show_label: false });
    expect(has(el, ".k")).toBe(false);
    expect(el.querySelector(".flap")!.getAttribute("aria-label")).toBe("12:00");
    cleanup();
    el = view("Clock", { city: "BANGKOK", timezone: "Asia/Bangkok" }); // an older record
    expect(kText(el)).toBe("Time in BANGKOK");
  });

  test("covers: list, grid (and an older big), single and strip; details line; label and live dot", () => {
    const cases: [string, Record<string, unknown>, string[]][] = [
      ["Watching", {}, [".cov.cov-posters.cov-list"]],
      ["Watching", { view: "grid" }, [".cov.cov-big.cov-grid"]],
      ["Reading", { view: "big" }, [".cov.cov-big.cov-grid"]],
      ["Watching", { view: "single" }, [".cov.cov-big.cov-single"]],
      ["Watching", { view: "strip" }, [".cov.cov-strip"]],
      ["Photos", {}, [".cov.cov-photos.cov-grid"]],
      ["Photos", { view: "list" }, [".cov.cov-posters.cov-list"]],
      ["Photos", { view: "single" }, [".cov.cov-photos.cov-single"]],
      ["Photos", { view: "strip" }, [".cov.cov-strip.cov-strip"]],
    ];
    for (const [type, s, sels] of cases) {
      const el = view(type, s);
      for (const sel of sels) expect(has(el, sel), `${type} ${JSON.stringify(s)} ${sel}`).toBe(true);
      expect(has(el, ".no-meta")).toBe(false);
      cleanup();
    }
    let el = view("Watching", { view: "single" });
    expect(el.querySelectorAll(".cover")).toHaveLength(1);
    cleanup();
    el = view("Watching", { meta: false, label: "Shows", live_dot: false });
    expect(has(el, ".cov.no-meta")).toBe(true);
    expect(kText(el)).toBe("Shows");
    expect(dotOn(el)).toBe(false);
    cleanup();
    el = view("Reading", {});
    expect(kText(el)).toBe("Reading");
    // the red dot (decisions "Red dot"): items without a recent `at` give no dot; the wrapper is there
    expect([dotMay(el), dotOn(el)]).toEqual([true, false]);
  });

  test("Working on, Text, Next stop", () => {
    let el = view("WorkingOn", { text: "THESIS" });
    expect(has(el, ".flap")).toBe(true);
    expect(has(el, ".wo-plain")).toBe(false);
    cleanup();
    el = view("WorkingOn", { text: "THESIS", view: "plain", label: "Now" });
    expect(el.querySelector(".wo-plain")!.textContent).toBe("THESIS");
    expect(kText(el)).toBe("Now");
    cleanup();
    el = view("Text", { title: "Hi", heading: "small" });
    expect(has(el, ".tx.tx-h-small")).toBe(true);
    cleanup();
    el = view("Text", { title: "Hi", heading: "big", align: "centre" });
    expect(has(el, ".tx.tx-h-big.tx-centre")).toBe(true);
    cleanup();
    el = view("Text", { title: "Hi" });
    expect(el.querySelector(".tx")!.className).toBe("tx");
    cleanup();
    el = view("NextStop", { place: "TRONDHEIM", when: "SOON" }, "small");
    expect([...el.querySelectorAll(".flap")].map((f) => f.getAttribute("aria-label"))).toEqual(["TRONDHEIM", "SOON"]);
    expect([dotMay(el), has(el, ".live")]).toEqual([false, false]); // no red dot on Next stop (decisions "Red dot")
    cleanup();
    el = view("NextStop", { place: "TRONDHEIM", when: "SOON", date: "2027-01-18" }, "small");
    expect(el.querySelectorAll(".flap")[1].getAttribute("aria-label")).toBe("JAN 2027");
    cleanup();
    el = view("NextStop", { place: "X", date: "2027-01-18", format: "dd_mon_yyyy", live_dot: false, label: "Off to" }, "small");
    expect(el.querySelectorAll(".flap")[1].getAttribute("aria-label")).toBe("18 JAN 2027");
    expect(kText(el)).toBe("Off to");
    expect(dotOn(el)).toBe(false);
    cleanup();
    el = view("NextStop", { place: "X", date: "2027-01-18", format: "countdown" }, "small");
    const cd = el.querySelectorAll(".flap")[1];
    expect(cd.getAttribute("aria-label")).toBe("IN 45 DAYS");
    expect(cd.getAttribute("data-countdown")).toBe("2027-01-18");
  });

  test("Listening, Works, Posts, Featured paper", () => {
    let el = view("Listening", {});
    expect(el.querySelector(".song-t")!.textContent).toBe("Song, Band");
    expect(has(el, ".status")).toBe(true);
    cleanup();
    el = view("Listening", { artist: false, status_line: false, live_dot: false, label: "On air" });
    expect(el.querySelector(".song-t")!.textContent).toBe("Song");
    expect(has(el, ".status")).toBe(false);
    expect(kText(el)).toBe("On air");
    expect(dotOn(el)).toBe(false);
    cleanup();
    el = view("Works", {});
    expect(has(el, ".e-meta")).toBe(true);
    cleanup();
    el = view("Works", { meta: false, sort: "cited", label: "Papers" });
    expect(has(el, ".e-meta")).toBe(false);
    expect(el.querySelector("h2.u")!.textContent).toBe("Papers");
    expect(el.querySelectorAll(".entries li")).toHaveLength(1); // cited: newest order in the admin
    cleanup();
    el = view("Posts", {});
    expect(el.querySelector(".e-title")!.textContent).toContain("An English post");
    expect(has(el, ".e-meta")).toBe(true);
    cleanup();
    el = view("Posts", { lang: "my", meta: false });
    expect(el.querySelector(".e-title")!.textContent).toContain("မြန်မာ");
    expect(el.querySelector("ul.entries")!.getAttribute("lang")).toBe("my");
    expect(has(el, ".e-meta")).toBe(false);
    cleanup();
    el = view("FeaturedPaper", { work: "w1" });
    expect(has(el, ".fp-facts")).toBe(true);
    expect(kText(el)).toBe("Featured paper");
    cleanup();
    el = view("FeaturedPaper", { work: "w1", facts: false, label: "Read this" });
    expect(has(el, ".fp-facts")).toBe(false);
    expect(kText(el)).toBe("Read this");
    cleanup();
    el = view("FeaturedPaper", { work: "w1" }, "small");
    expect(has(el, ".fp-facts")).toBe(false); // never on small
  });
});
