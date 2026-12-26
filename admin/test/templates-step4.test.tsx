/**
 * Tile templates step 4 (2026-12-04, decisions R1-Q5 / R2-Q6): the picker.
 *   - fit.ts: the fit rule, sizeFor, the categories, holePlacement (the new tile lands in the hole; no other tile moves)
 *   - "Fill this hole": a hole lists only the templates and presets that fit its shape; a pick makes one record on the
 *     board in view, at the hole's place and span; Undo takes it away; the keyboard flow; Name once per layout
 *   - the gallery: search; a card dragged onto a hole (desktop) fills that hole
 * In-memory data layer; presets.ts is mocked.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { REGISTRY } from "@site/lib/tiles";
import type { TileRec } from "../src/records";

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
    // a New record is deleted (data.ts markRemove)
    markRemove: vi.fn(async (_c: string, id: string) => {
      const t = find(id);
      store.tiles = store.tiles.filter((x) => x.id !== id);
      return t;
    }),
    discard: vi.fn(),
    pendingCount: vi.fn(async () => 0),
  };
});

vi.mock("../src/screens/Home/presets", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    listPresets: vi.fn(async () => structuredClone(store.presets)),
    createPreset: vi.fn(),
    renamePreset: vi.fn(),
    deletePreset: vi.fn(),
  };
});

import * as data from "../src/data";
import Home from "../src/screens/Home";
import { Toast } from "../src/ui/Toast";
import { categoryOf, fits, holePlacement, sizeFor } from "../src/screens/Home/fit";
import { layout, movable } from "../src/screens/Home/layout";

const NOW = new Date("2026-12-04T12:00:00Z");
type Lay = "desktop" | "phone";
type Slot = { position: number; size: string; span?: { cols: number; rows: number } };

function one(id: string, type: string, lay: Lay, slot: Slot, settings: Record<string, unknown> = {}): TileRec {
  const base = {
    type, size: slot.size, position: slot.position, layout_name: lay, layout: { [lay]: slot }, settings,
    label_mm: "", show_from: "", show_until: "", successor: "", pair: "",
  };
  return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
}

// Desktop: Name 6×2 | Clock 3×2 | (a 3 × 2 hole) ; Text 12×1 under them. Phone: Name 2×2 only.
function board(): TileRec[] {
  return [
    one("name", "Name", "desktop", { position: 1, size: "large", span: { cols: 6, rows: 2 } }, { name: "Htun Teza" }),
    one("clock", "Clock", "desktop", { position: 2, size: "tall", span: { cols: 3, rows: 2 } }, { zone: "bangkok" }),
    one("text", "Text", "desktop", { position: 3, size: "wide", span: { cols: 12, rows: 1 } }, { title: "Hello" }),
    one("name-p", "Name", "phone", { position: 1, size: "large", span: { cols: 2, rows: 2 } }, { name: "Htun Teza" }),
  ];
}

const home = { screen: "home" as const, params: [] };
const PRESETS = [
  { id: "pc", name: "Oslo clock", type: "Clock", settings: { zone: "oslo" }, shapes: { desktop: { size: "small" }, phone: { size: "small" } } },
  { id: "pn", name: "Trip", type: "NextStop", settings: { place: "OSLO" }, shapes: { desktop: { size: "wide" }, phone: { size: "wide" } } },
];

beforeEach(() => {
  store.tiles = board();
  store.presets = structuredClone(PRESETS);
  store.n = 0;
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const typesIn = (el: HTMLElement) => [...el.querySelectorAll("li[data-type]:not([data-preset])")].map((li) => li.getAttribute("data-type"));
const presetsIn = (el: HTMLElement) => [...el.querySelectorAll("li[data-preset]")].map((li) => li.getAttribute("data-preset"));
const blockAt = (id: string) => document.querySelector(`.tile-block[data-tile-id="${id}"]`) as HTMLElement | null;

// ------------------------------------------------------------------ fit.ts

describe("fit rule", () => {
  test("sizeFor: wide from 1.5 board columns, tall from 2 board rows", () => {
    expect(sizeFor({ cols: 4, rows: 1 }, "desktop")).toBe("small");
    expect(sizeFor({ cols: 5, rows: 1 }, "desktop")).toBe("wide");
    expect(sizeFor({ cols: 3, rows: 2 }, "desktop")).toBe("tall");
    expect(sizeFor({ cols: 7, rows: 2 }, "desktop")).toBe("large");
    expect(sizeFor({ cols: 1, rows: 1.5 }, "phone")).toBe("small");
    expect(sizeFor({ cols: 2, rows: 2.5 }, "phone")).toBe("large");
  });

  test("a 3 × 2 desktop hole: only templates with a tall size", () => {
    const ok = Object.keys(REGISTRY).filter((t) => fits(t, { cols: 3, rows: 2 }, "desktop"));
    expect(ok).not.toContain("Name");
    expect(ok).not.toContain("NextStop");
    expect(ok).not.toContain("Listening");
    expect(ok).not.toContain("WorkingOn");
    expect(ok).toEqual(expect.arrayContaining(["Clock", "Works", "MyPhoto", "Unsplash", "Text", "Duck", "Watching"]));
  });

  test("a half-row, one-column desktop strip takes only the Photo types, Text and Duck", () => {
    expect(Object.keys(REGISTRY).filter((t) => fits(t, { cols: 1, rows: 0.5 }, "desktop")).sort()).toEqual(["Duck", "MyPhoto", "Text", "Unsplash"]);
  });

  test("every tile shape on the owner's board (2026-12-04) fits its own template", () => {
    const shapes: [string, Lay, number, number][] = [
      ["Name", "desktop", 6, 1.5], ["Clock", "desktop", 5, 1], ["WorkingOn", "desktop", 5, 1], ["Listening", "desktop", 6, 1],
      ["NextStop", "desktop", 5, 1], ["Watching", "desktop", 3, 1], ["Reading", "desktop", 3, 1], ["MyPhoto", "desktop", 6, 1.5],
      ["Text", "desktop", 6, 1], ["Unsplash", "desktop", 7, 2], ["WorkingOn", "desktop", 3, 1], ["FeaturedPaper", "desktop", 3, 1],
      ["Name", "phone", 2, 2.5], ["Clock", "phone", 2, 1], ["WorkingOn", "phone", 2, 1], ["Listening", "phone", 2, 1],
      ["NextStop", "phone", 2, 1], ["Watching", "phone", 1, 1.5], ["Reading", "phone", 1, 1.5], ["MyPhoto", "phone", 1, 1.5],
      ["Text", "phone", 1, 1.5], ["Unsplash", "phone", 2, 1], ["WorkingOn", "phone", 1, 1.5], ["FeaturedPaper", "phone", 1, 1.5],
    ];
    for (const [type, w, cols, rows] of shapes) expect([type, w, cols, rows, fits(type, { cols, rows }, w)]).toEqual([type, w, cols, rows, true]);
  });

  test("categories", () => {
    expect(["Works", "Clock", "Name", "Watching", "Duck"].map(categoryOf)).toEqual(["work", "live", "personal", "fun", "filler"]);
  });

  test("holePlacement: the earliest place that lands in the hole; no other tile moves", () => {
    const tiles = board();
    const at = holePlacement(tiles, movable(tiles, "desktop"), 4, NOW, [], "desktop", { row: 0, col: 9 }, { cols: 3, rows: 2 });
    expect(at).toMatchObject({ exact: true, position: 2.5 });
    const before = layout(tiles, 4, NOW, []).places.map((p) => [p.tile.id, p.row, p.col]);
    const added = [...tiles, one("x", "Duck", "desktop", { position: at.position, size: "tall", span: { cols: 3, rows: 2 } })];
    const after = layout(added, 4, NOW, []);
    expect(after.places.filter((p) => p.tile.id !== "x").map((p) => [p.tile.id, p.row, p.col])).toEqual(before);
    expect(after.holes).toEqual([]);
  });
});

// ------------------------------------------------------------------ Fill this hole

describe("Fill this hole", () => {
  test("the hole lists only the templates and presets that fit, by category, presets first", async () => {
    render(<Home route={home} />);
    await userEvent.click(await screen.findByRole("button", { name: "Fill this gap (3 × 2)" }));
    const dlg = await screen.findByRole("dialog", { name: "Fill this gap (3 × 2)" });
    const types = typesIn(dlg);
    expect(types.length).toBeGreaterThan(0);
    for (const t of types) expect([t, fits(t!, { cols: 3, rows: 2 }, "desktop")]).toEqual([t, true]);
    expect(types).not.toContain("NextStop");
    expect(types).not.toContain("Name");
    // the Clock preset fits, the Next stop preset does not
    expect(presetsIn(dlg)).toEqual(["pc"]);
    const heads = within(dlg).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(heads[0]).toBe("Presets");
    expect(heads.slice(1)).toEqual(["Work", "Real time", "Personal", "Fun", "Filler"].filter((h) => heads.includes(h)));
    // each card previews the template at the hole's shape
    expect(dlg.querySelectorAll(".pk-prev .tile-preview").length).toBe(types.length + 1);
  });

  test("a pick makes one record on the board in view, at the hole's place and span; Undo takes it away", async () => {
    render(<><Home route={home} /><Toast /></>);
    await userEvent.click(await screen.findByRole("button", { name: "Fill this gap (3 × 2)" }));
    const dlg = await screen.findByRole("dialog", { name: "Fill this gap (3 × 2)" });
    await userEvent.click(within(dlg).getByRole("button", { name: "Add Duck here" }));
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect((data.createDraft as any).mock.calls[0][1]).toEqual({
      type: "Duck", settings: {}, layout_name: "desktop",
      layout: { desktop: { position: 2.5, size: "tall", span: { cols: 3, rows: 2 } } }, size: "tall", position: 2.5,
    });
    expect(data.save).not.toHaveBeenCalled(); // no other tile moves, the phone board is not touched
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(blockAt("new1")).toBeTruthy());
    expect(blockAt("new1")!.style.gridColumn).toBe("10 / span 3");
    expect(document.querySelectorAll(".hole").length).toBe(0);
    await waitFor(() => expect(document.activeElement).toBe(blockAt("new1")));

    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(data.markRemove).toHaveBeenCalledWith("tiles", "new1"));
    await waitFor(() => expect(blockAt("new1")).toBeNull());
    expect(await screen.findByRole("button", { name: "Fill this gap (3 × 2)" })).toBeTruthy();
  });

  test("a preset fills the hole with its settings at the hole's shape", async () => {
    render(<Home route={home} />);
    await userEvent.click(await screen.findByRole("button", { name: "Fill this gap (3 × 2)" }));
    const dlg = await screen.findByRole("dialog");
    await userEvent.click(within(dlg).getByRole("button", { name: "Add preset Oslo clock here" }));
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect((data.createDraft as any).mock.calls[0][1]).toMatchObject({
      type: "Clock", settings: { zone: "oslo" }, layout_name: "desktop", layout: { desktop: { size: "tall", span: { cols: 3, rows: 2 } } },
    });
  });

  test("keyboard: Enter opens, arrows move, Escape closes and the focus goes back to the hole; Enter adds", async () => {
    render(<Home route={home} />);
    const hole = await screen.findByRole("button", { name: "Fill this gap (3 × 2)" });
    hole.focus();
    await userEvent.keyboard("{Enter}");
    const dlg = await screen.findByRole("dialog");
    const cards = [...dlg.querySelectorAll<HTMLElement>(".pk-card")];
    await waitFor(() => expect(document.activeElement).toBe(cards[0]));
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(cards[1]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(cards[0]);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(cards.at(-1));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(hole);

    await userEvent.keyboard(" "); // Space opens too
    const again = await screen.findByRole("dialog");
    await waitFor(() => expect(again.contains(document.activeElement)).toBe(true));
    const name = (document.activeElement as HTMLElement).getAttribute("aria-label");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect(name).toBe("Add preset Oslo clock here");
  });

  test("Room to grow: full width, one row; Name fits but is on the board already, so it is disabled with the reason", async () => {
    render(<Home route={home} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add tile in free space (12 × 1)" }));
    const dlg = await screen.findByRole("dialog", { name: "Add tile in free space (12 × 1)" });
    const name = within(dlg).getByRole("button", { name: "Add Name and hidden duck here" });
    expect(name.getAttribute("aria-disabled")).toBe("true");
    expect(within(name).getByText(/Already on the desktop board/)).toBeTruthy();
    await userEvent.click(name);
    expect(data.createDraft).not.toHaveBeenCalled();
    await userEvent.click(within(dlg).getByRole("button", { name: "Add Listening here" }));
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect((data.createDraft as any).mock.calls[0][1]).toMatchObject({
      type: "Listening", layout_name: "desktop", layout: { desktop: { position: 13, size: "wide", span: { cols: 12, rows: 1 } } },
    });
  });

  test("on the Phone board a pick makes a phone record only", async () => {
    render(<Home route={home} />);
    await screen.findByRole("button", { name: /^Name/ });
    await userEvent.click(screen.getByRole("button", { name: "Phone" }));
    await userEvent.click(await screen.findByRole("button", { name: "Add tile in free space (2 × 1)" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByRole("button", { name: "Add Name and hidden duck here" }).getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(within(dlg).getByRole("button", { name: "Add Clock here" }));
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    const f = (data.createDraft as any).mock.calls[0][1];
    expect(f).toMatchObject({ type: "Clock", layout_name: "phone", layout: { phone: { size: "wide", span: { cols: 2, rows: 1 } } } });
    expect(f.layout).not.toHaveProperty("desktop");
  });
});

// ------------------------------------------------------------------ the gallery

async function openGallery() {
  await userEvent.click(await screen.findByRole("button", { name: "+ Add tile" }));
  return screen.findByRole("region", { name: "Add tile" });
}

describe("Add a tile: the gallery", () => {
  test("search narrows the cards and the presets", async () => {
    render(<Home route={home} />);
    const lib = await openGallery();
    expect(typesIn(lib).length).toBe(34 + 7 + 1); // Contact (2026-12-07); tiles B: 8 more, tiles A: 7 more (2026-12-05); Audiobook folded into Reading (2026-12-04); 14 + the 4 step 5 templates + Working hours + Top artist; Photo split in two (2026-12-05); the 5 Hugo tiles (2026-12-05)
    expect(presetsIn(lib)).toEqual(["pc", "pn"]);
    await userEvent.type(within(lib).getByLabelText("Search tiles"), "clock");
    expect(typesIn(lib)).toEqual(["Clock"]);
    expect(presetsIn(lib)).toEqual(["pc"]);
    await userEvent.clear(within(lib).getByLabelText("Search tiles"));
    await userEvent.type(within(lib).getByLabelText("Search tiles"), "filler");
    expect(typesIn(lib)).toEqual(["Duck"]);
    await userEvent.type(within(lib).getByLabelText("Search tiles"), " zzz");
    expect(within(lib).getByText(/No tile matches/)).toBeTruthy();
  });

  test("Name on the board: the card is disabled with the reason", async () => {
    render(<Home route={home} />);
    const lib = await openGallery();
    const card = within(lib).getByRole("button", { name: "Add Name and hidden duck" });
    expect(card.getAttribute("aria-disabled")).toBe("true");
    expect(within(card).getByText("Already on the desktop board. Each board shows this tile once.")).toBeTruthy();
    await userEvent.click(card);
    expect(data.createDraft).not.toHaveBeenCalled();
  });

  test("desktop: a card dragged onto a hole fills that hole in its shape", async () => {
    render(<Home route={home} />);
    const lib = await openGallery();
    const card = within(lib).getByRole("button", { name: "Add My photo" });
    expect(card.getAttribute("draggable")).toBe("true");
    const dt = { setData: () => {}, getData: () => "template:MyPhoto", effectAllowed: "", dropEffect: "" };
    fireEvent.dragStart(card, { dataTransfer: dt });
    const hole = await screen.findByRole("button", { name: "Fill this gap (3 × 2)" });
    fireEvent.dragOver(hole, { dataTransfer: dt });
    await waitFor(() => expect(hole.className).toContain("over"));
    fireEvent.drop(hole, { dataTransfer: dt });
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect((data.createDraft as any).mock.calls[0][1]).toMatchObject({
      type: "MyPhoto", settings: { focus: "50% 50%" }, layout_name: "desktop",
      layout: { desktop: { position: 2.5, size: "tall", span: { cols: 3, rows: 2 } } },
    });
  });

  test("desktop: a card dropped on a tile's edge goes there in its own shape (one write)", async () => {
    render(<Home route={home} />);
    const lib = await openGallery();
    const card = within(lib).getByRole("button", { name: "Add Duck" });
    const dt = { setData: () => {}, getData: () => "template:Duck", effectAllowed: "", dropEffect: "" };
    fireEvent.dragStart(card, { dataTransfer: dt });
    // jsdom has no layout: the zone falls back to the tile's left edge (before it)
    const clock = blockAt("clock")!;
    fireEvent.dragOver(clock, { dataTransfer: dt });
    fireEvent.drop(clock, { dataTransfer: dt });
    await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
    expect((data.createDraft as any).mock.calls[0][1]).toMatchObject({ type: "Duck", layout_name: "desktop", position: 1.5, layout: { desktop: { position: 1.5, size: "small" } } });
    expect(data.save).not.toHaveBeenCalled();
  });
});
