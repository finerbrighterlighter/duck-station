/**
 * Tile templates step 2 (2026-12-04): one tile record per layout in the admin.
 *   - layout.ts: counterpart (pair key, else the same place in order), contentDiff, pairWarnings,
 *     copyFields / overwriteFields (span converted, no successor), copyArrangement (updates and creates)
 *   - Library: Name once per layout, every other type many times
 *   - Inspector / Home: "Copy to Phone" (overwrite or create), "Copy settings from the other layout",
 *     the pair warning, "Save as preset", and the Presets list (Add, Rename, Delete)
 * In-memory data layer; presets.ts is mocked (its own PocketBase check is in templates-step2-pb.test.ts).
 */
import { cleanup, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { asker } from "../src/ui/ask";
import type { TileRec } from "../src/records";

const saveNow = async () => { await userEvent.keyboard("{Control>}s{/Control}"); await new Promise((r) => setTimeout(r, 10)); };

const store = vi.hoisted(() => ({ tiles: [] as any[], presets: [] as any[], n: 0 }));

vi.mock("../src/data", () => {
  const find = (id: string) => store.tiles.find((t) => t.id === id);
  return {
    onChange: () => () => {},
    listCached: vi.fn(async (c: string, o?: unknown) => ((await import("../src/data")) as any).list(c, o)),
    list: vi.fn(async (c: string) => (c === "works" ? [] : [...store.tiles].sort((a, b) => a.position - b.position).map((t) => structuredClone(t)))),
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
    renamePreset: vi.fn(async (id: string, name: string) => ({ ...store.presets.find((p) => p.id === id), name })),
    deletePreset: vi.fn(async () => {}),
  };
});

import * as data from "../src/data";
import * as presets from "../src/screens/Home/presets";
import Home from "../src/screens/Home";
import { addable } from "../src/screens/Home/Library";
import {
  contentDiff, copyArrangement, copyFields, counterpart, lastPosition, overwriteFields, pairWarnings, settingsFromTwin,
} from "../src/screens/Home/layout";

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

// desktop: Name 6x2 | Clock 6x2 (navy) ; phone: Name 2x2, Clock 2x1 (yellow, other city), Text phone-only
function board(): TileRec[] {
  return [
    one("name", "Name", "desktop", { position: 1, size: "large", span: { cols: 6, rows: 2 } }, { name: "Htun Teza", line: "data" }),
    one("clock", "Clock", "desktop", { position: 2, size: "small", span: { cols: 6, rows: 2 } }, { city: "BANGKOK", timezone: "Asia/Bangkok", colour: "navy" }),
    one("name-p", "Name", "phone", { position: 1, size: "large", span: { cols: 2, rows: 2 } }, { name: "Htun Teza", line: "data" }, { pair: "name" }),
    one("clock-p", "Clock", "phone", { position: 2, size: "small", span: { cols: 2, rows: 1 } }, { city: "OSLO", timezone: "Europe/Oslo", colour: "yellow" }, { pair: "clock" }),
    one("posts-p", "Text", "phone", { position: 3, size: "large", span: { cols: 2, rows: 1 } }, { title: "Posts", colour: "white" }),
  ];
}

const home = { screen: "home" as const, params: [] };
const rec = (id: string) => store.tiles.find((t) => t.id === id)!;

beforeEach(() => {
  store.tiles = board();
  store.presets = [];
  store.n = 0;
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
/** Tile templates step 4: "+ Add a tile" opens the gallery (the panel beside the board on desktop). */
async function openGallery() {
  await userEvent.click(await screen.findByRole("button", { name: "+ Add tile" }));
  return screen.findByRole("region", { name: "Add tile" });
}
const toPhone = () => userEvent.click(screen.getByRole("button", { name: "Phone" }));

// ------------------------------------------------------------------ layout helpers

describe("counterpart and the pair check", () => {
  test("by the pair key, both ways", () => {
    const t = board();
    expect(counterpart(t[1], t)!.id).toBe("clock-p");
    expect(counterpart(t[3], t)!.id).toBe("clock");
    expect(counterpart(t[4], t)).toBeUndefined(); // a phone-only Text
    // the same key on both copies (two copies of a third record) matches too
    const a = one("a", "Duck", "desktop", { position: 1, size: "small" }, {}, { pair: "orig" });
    const b = one("b", "Duck", "phone", { position: 9, size: "small" }, {}, { pair: "orig" });
    expect(counterpart(a, [a, b])!.id).toBe("b");
  });

  test("else by the same place in order among same-type tiles without a key", () => {
    const d1 = one("d1", "WorkingOn", "desktop", { position: 4, size: "small" });
    const d2 = one("d2", "WorkingOn", "desktop", { position: 13, size: "wide" });
    const p1 = one("p1", "WorkingOn", "phone", { position: 7, size: "small" });
    const p2 = one("p2", "WorkingOn", "phone", { position: 15, size: "wide" });
    const all = [d2, p2, d1, p1];
    expect(counterpart(d1, all)!.id).toBe("p1");
    expect(counterpart(d2, all)!.id).toBe("p2");
    expect(counterpart(p2, all)!.id).toBe("d2");
    // a tile marked for removal takes no part
    // (order matching then pairs the first desktop tile with the one phone tile left)
    expect(counterpart(d1, [d1, d2, { ...p1, unpublish: true } as TileRec, p2])!.id).toBe("p2");
    expect(counterpart(d2, [d1, d2, { ...p1, unpublish: true } as TileRec, p2])).toBeUndefined();
    // an older record on both layouts has no counterpart
    expect(counterpart({ ...d1, layout_name: "" } as TileRec, all)).toBeUndefined();
  });

  test("contentDiff skips look keys and counts the Burmese label and the dates", () => {
    const a = one("a", "Clock", "desktop", { position: 1, size: "small" }, { city: "BANGKOK", colour: "navy", count: 2, view: "big" });
    const b = one("b", "Clock", "phone", { position: 1, size: "wide" }, { city: "BANGKOK", colour: "yellow" });
    expect(contentDiff(a, b)).toEqual([]);
    expect(contentDiff({ ...a, label_mm: "အချိန်", show_until: "2027-01-01 00:00:00.000Z" } as TileRec, { ...b, settings: { city: "OSLO" } } as TileRec))
      .toEqual(["city", "i18n", "show_until"]);
    // an old-shape label and the same label in i18n are the same content (localisation S3)
    expect(contentDiff({ ...a, label_mm: "အချိန်" } as TileRec, { ...a, i18n: { mm: { label: "အချိန်" } } } as TileRec)).toEqual([]);
  });

  test("Text looks are per layout and trailing white space is no content (2026-12-06)", () => {
    const a = one("a", "Text", "desktop", { position: 1, size: "small" }, { title: "Hi", text: "+66 1\n", heading: "small", align: "centre", valign: "top", style: "number" });
    const b = one("b", "Text", "phone", { position: 1, size: "small" }, { title: "Hi", text: "+66 1" });
    expect(contentDiff(a, b)).toEqual([]);
    expect(contentDiff(a, { ...b, settings: { title: "Hi", text: "+66 2" } } as TileRec)).toEqual(["text"]);
  });

  test("pairWarnings: one warning per pair that differs, for both tiles", () => {
    const w = pairWarnings(board(), (t) => t.type);
    expect(w).toHaveLength(1);
    expect(w[0].ids).toEqual(["clock", "clock-p"]);
    expect(w[0].keys).toEqual(["city", "timezone"]);
    expect(w[0].text).toMatch(/^Clock: the desktop and phone tiles differ in city, timezone\. To make them the same, use “Match desktop board”/);
  });
});

describe("copy between layouts", () => {
  test("settingsFromTwin keeps this tile's looks: colour, title size, alignment, vertical position, style", () => {
    expect(settingsFromTwin({ colour: "navy", heading: "small", text: "old" }, { colour: "yellow", align: "centre", style: "number", text: "new" }))
      .toEqual({ colour: "navy", heading: "small", text: "new" });
  });

  test("copyFields: settings, label and dates; the span converted; no successor; pair = the source", () => {
    const src = one("clock", "Clock", "desktop", { position: 2, size: "small", span: { cols: 6, rows: 2 } },
      { city: "BANGKOK", colour: "navy" }, { label_mm: "အချိန်", show_until: "2027-01-18 00:00:00.000Z", successor: "x" });
    expect(copyFields(src, "phone", 50)).toEqual({
      type: "Clock", settings: { city: "BANGKOK", colour: "navy" }, i18n: { mm: { label: "အချိန်" } }, show_from: "", show_until: "2027-01-18 00:00:00.000Z",
      successor: "", pair: "clock", layout_name: "phone", layout: { phone: { position: 50, size: "small", span: { cols: 2, rows: 2 } } },
      size: "small", position: 50,
    });
    // phone to desktop: each phone column is 3 desktop columns; a copy of a copy keeps the first key
    const p = one("p", "Clock", "phone", { position: 3, size: "small", span: { cols: 1, rows: 1.5 } }, {}, { pair: "orig" });
    expect(copyFields(p, "desktop", 7)).toMatchObject({ pair: "orig", layout: { desktop: { position: 7, size: "small", span: { cols: 3, rows: 1.5 } } } });
    // the same layout keeps the span as it is (Duplicate)
    expect(copyFields(src, "desktop", 9).layout).toEqual({ desktop: { position: 9, size: "small", span: { cols: 6, rows: 2 } } });
  });

  test("overwriteFields: content and shape; the target keeps its place, successor and key", () => {
    const t = board();
    const f = overwriteFields(t[1], t[3]);
    expect(f).toMatchObject({ settings: { city: "BANGKOK", timezone: "Asia/Bangkok", colour: "navy" }, layout_name: "phone", position: 2 });
    expect(f.layout).toEqual({ phone: { position: 2, size: "small", span: { cols: 2, rows: 2 } } });
    expect(f).not.toHaveProperty("successor");
    expect(f).not.toHaveProperty("pair");
  });

  test("copyArrangement: matched tiles move, unmatched ones get a copy", () => {
    const t = board();
    const toPhone = copyArrangement(t, "desktop");
    expect(toPhone.creates).toEqual([]);
    // name-p already has the converted shape (6 x 2 -> 2 x 2): only clock-p moves
    expect(toPhone.updates.map((u) => u.id)).toEqual(["clock-p"]);
    expect(toPhone.updates[0].fields.layout).toEqual({ phone: { position: 2, size: "small", span: { cols: 2, rows: 2 } } });
    const toDesk = copyArrangement(t, "phone");
    expect(toDesk.creates).toHaveLength(1);
    expect(toDesk.creates[0]).toMatchObject({ type: "Text", pair: "posts-p", layout: { desktop: { position: 3, size: "large", span: { cols: 6, rows: 1 } } } });
    expect(lastPosition(t, "desktop")).toBe(12);
    expect(lastPosition(t, "phone", 1)).toBe(23);
  });

  test("Name is once per layout; every other type may be added many times", () => {
    const t = board();
    expect(addable(t, "desktop")).not.toContain("Name");
    expect(addable(t, "desktop")).toContain("Clock");
    const noPhoneName = t.filter((x) => x.id !== "name-p");
    expect(addable(noPhoneName, "phone")).toContain("Name");
    expect(addable(noPhoneName, "desktop")).not.toContain("Name");
  });
});

// ------------------------------------------------------------------ inspector and board

describe("inspector: the other board", () => {
  test("Copy to Phone overwrites the counterpart; its place stays; no link stays", async () => {
    render(<Home route={home} />);
    const insp = await openTile(/^Clock/);
    expect(within(insp).getByText(/^On the desktop board only\./)).toBeTruthy();
    await userEvent.click(within(insp).getByRole("button", { name: "Duplicate tile to phone" }));
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "clock-p", expect.anything()));
    expect(data.createDraft).not.toHaveBeenCalled();
    expect(rec("clock-p")).toMatchObject({ settings: { city: "BANGKOK", timezone: "Asia/Bangkok", colour: "navy" }, position: 2, pair: "clock" });
  });

  test("Copy to Desktop adds a copy at the end when no tile matches", async () => {
    render(<Home route={home} />);
    await screen.findByRole("button", { name: /^Clock/ });
    await toPhone();
    const insp = await openTile(/^Text/);
    expect((within(insp).getByRole("button", { name: "Match desktop board" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(insp).getByRole("button", { name: "Duplicate tile to desktop" }));
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect((data.createDraft as any).mock.calls[0][1]).toMatchObject({
      type: "Text", layout_name: "desktop", position: 12, pair: "posts-p", settings: { title: "Posts", colour: "white" },
      layout: { desktop: { position: 12, size: "large", span: { cols: 6, rows: 1 } } },
    });
  });

  test("the pair warning, and Copy settings from the other layout keeps this tile's colour", async () => {
    render(<Home route={home} />);
    await screen.findByRole("button", { name: /^Clock/ });
    expect(await screen.findByText(/Clock: the desktop and phone tiles differ in city, timezone/)).toBeTruthy();
    await toPhone();
    const insp = await openTile(/^Clock/);
    expect(insp.querySelector(".home-pair")!.textContent).toMatch(/^Different on the desktop board: city, timezone\./);
    await userEvent.click(within(insp).getByRole("button", { name: "Match desktop board" }));
    expect((within(insp).getByLabelText("City name") as HTMLInputElement).value).toBe("BANGKOK");
    await saveNow();
    await waitFor(() => expect((data.save as any).mock.calls.at(-1)?.[1]).toBe("clock-p"));
    expect((data.save as any).mock.calls.at(-1)[2].settings).toEqual({ city: "BANGKOK", timezone: "Asia/Bangkok", colour: "yellow" });
    await waitFor(() => expect(insp.querySelector(".home-pair")).toBeNull());
  });

  test("switching boards opens the counterpart, or closes the inspector", async () => {
    render(<Home route={home} />);
    await openTile(/^Clock/);
    await toPhone();
    let insp = await screen.findByRole("complementary", { name: /Tile settings/ });
    expect((within(insp).getByLabelText("City name") as HTMLInputElement).value).toBe("OSLO");
    await userEvent.click(screen.getByRole("button", { name: /^Text/ }));
    insp = await screen.findByRole("complementary", { name: /Tile settings: Text/ });
    await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: /Tile settings/ })).toBeNull());
  });
});

describe("presets", () => {
  test("Save as preset stores the type, the settings and a shape per layout", async () => {
    render(<Home route={home} />);
    const insp = await openTile(/^Clock/);
    const btn = within(insp).getByRole("button", { name: "Save as preset" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    await userEvent.type(within(insp).getByLabelText("Preset name"), "Bangkok clock");
    await userEvent.click(btn);
    await waitFor(() => expect(presets.createPreset).toHaveBeenCalledTimes(1));
    expect((presets.createPreset as any).mock.calls[0][0]).toEqual({
      name: "Bangkok clock", type: "Clock", settings: { city: "BANGKOK", timezone: "Asia/Bangkok", colour: "navy" },
      // this layout as it is; the other from the counterpart there
      shapes: { desktop: { size: "small", span: { cols: 6, rows: 2 } }, phone: { size: "small", span: { cols: 2, rows: 1 } } },
    });
    await openGallery();
    const list = await screen.findByRole("region", { name: "Presets" });
    expect(within(list).getByText("Bangkok clock")).toBeTruthy();
  });

  test("the Presets list: Add makes a tile on the board in view; Rename; Delete", async () => {
    store.presets = [{
      id: "pr1", name: "Trondheim clock", type: "Clock", settings: { city: "TRONDHEIM", timezone: "Europe/Oslo" },
      shapes: { desktop: { size: "small", span: { cols: 4, rows: 1 } }, phone: { size: "small", span: { cols: 1, rows: 1.5 } } },
    }];
    render(<Home route={home} />);
    await screen.findByRole("button", { name: /^Clock/ });
    await toPhone();
    await openGallery();
    let list = await screen.findByRole("region", { name: "Presets" });
    await userEvent.click(within(list).getByRole("button", { name: "Add preset Trondheim clock" }));
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect((data.createDraft as any).mock.calls[0][1]).toEqual({
      type: "Clock", settings: { city: "TRONDHEIM", timezone: "Europe/Oslo" }, layout_name: "phone",
      layout: { phone: { position: 13, size: "small", span: { cols: 1, rows: 1.5 } } }, size: "small", position: 13,
    });
    // the new tile is not linked to the preset
    expect((data.createDraft as any).mock.calls[0][1]).not.toHaveProperty("pair");
    // the new tile opens in the inspector; the gallery opens again for Rename and Delete
    await screen.findByRole("complementary", { name: /Tile settings: Clock/ });
    await openGallery();
    list = await screen.findByRole("region", { name: "Presets" });

    await userEvent.click(within(list).getByRole("button", { name: "Rename preset Trondheim clock" }));
    const input = within(list).getByLabelText("New name for Trondheim clock");
    await userEvent.clear(input);
    await userEvent.type(input, "Home clock");
    await userEvent.click(within(list).getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(presets.renamePreset).toHaveBeenCalledWith("pr1", "Home clock"));
    expect(await within(list).findByText("Home clock")).toBeTruthy();

    vi.spyOn(asker, "ask").mockResolvedValue(true);
    await userEvent.click(within(list).getByRole("button", { name: "Delete preset Home clock" }));
    await waitFor(() => expect(presets.deletePreset).toHaveBeenCalledWith("pr1"));
    await waitFor(() => expect(within(list).getByText(/No presets\. Use/)).toBeTruthy());
  });
});
