/**
 * The Home board screen with the in-memory data layer (test/home-data.ts): the board, the gallery,
 * the inspector, the phone tile screen, Insert. One describe block per earlier test file (plan B4).
 */
import { cleanup, render, screen, waitFor, within, fireEvent } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { TileRec } from "../src/records";
import * as data from "../src/data";
import Home from "../src/screens/Home";
import { holes, insertOrder, reorderFields } from "../src/screens/Home/layout";
import { Shell } from "../src/ui/Shell";
import { readDraft } from "../src/ui/safety";
import { Toast } from "../src/ui/Toast";
import { slotOf } from "@site/lib/tiles";
import { BURMESE_ON, resetStore, store } from "./home-data";

vi.mock("../src/data", async () => (await import("./home-data")).dataMock());

describe("home", () => {
  /** Home board screen (Task 2). The data layer is an in-memory mock; PocketBase is not used. */
  beforeEach(() => resetStore({ live: true, lists: (c) => (c === "works" ? [] : undefined) }));

  // ---------------------------------------------------------------- in-memory data layer

  /** Q3: no Save button; Ctrl+S saves what waits at once (the autosave would after 800 ms). */
  const saveNow = async () => { await userEvent.keyboard("{Control>}s{/Control}"); await new Promise((r) => setTimeout(r, 10)); };

  // ---------------------------------------------------------------- fixture

  const NOW = new Date("2026-12-03T12:00:00Z");

  function tile(id: string, type: string, size: string, position: number, extra: Record<string, unknown> = {}): TileRec {
    const base = { type, size, position, settings: {}, label_mm: "", show_from: "", show_until: "", successor: "", ...extra };
    return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  }

  /** Fills 4 columns x 3 rows and 2 columns x 6 rows exactly. */
  function fullBoard(): TileRec[] {
    return [
      tile("name", "Name", "large", 10),
      tile("works", "Works", "tall", 20),
      tile("clock", "Clock", "small", 30, { settings: { zone: "Asia/Bangkok" } }), // pinned (Based in, 2026-12-05): the City name field shows
      tile("duck", "Duck", "small", 40),
      tile("posts", "Posts", "wide", 50),
      tile("listen", "Listening", "wide", 60),
      // expired: not shown ("When it ends": nothing; unset, a blank block would hold its place)
      tile("stop", "NextStop", "small", 70, { show_until: "2026-11-01 00:00:00.000Z", settings: { on_end: "none" } }),
    ];
  }

  const home = { screen: "home" as const, params: [] };

  beforeEach(() => {
    store.tiles = fullBoard();
    store.n = 0;
    store.listeners.clear();
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  async function openTile(name: RegExp) {
    await userEvent.click(await screen.findByRole("button", { name }));
    return screen.findByRole("complementary", { name: /Tile settings/ });
  }

  // ---------------------------------------------------------------- tests

  /** Tile templates step 4: "+ Add a tile" opens the gallery (the panel beside the board on desktop). */
  async function openGallery() {
    await userEvent.click(await screen.findByRole("button", { name: "+ Add tile" }));
    return screen.findByRole("region", { name: "Add tile" });
  }

  describe("layout.holes", () => {
    test("a full board has no holes; a removed tile leaves one at each width", () => {
      expect(holes(fullBoard(), 4, NOW)).toEqual([]);
      expect(holes(fullBoard(), 2, NOW)).toEqual([]);
      const removed = fullBoard().map((t) => (t.id === "clock" ? { ...t, unpublish: true } : t));
      // v3: grid cells (desktop 12 columns, phone 2; a grid row is half a board row); one area each
      const r = { row: 2, col: 9, w: 3, h: 2 };
      expect(holes(removed, 4, NOW)).toEqual([{ ...r, cells: 6, rects: [r] }]);
      const p = { row: 6, col: 1, w: 1, h: 2 };
      expect(holes(removed, 2, NOW)).toEqual([{ ...p, cells: 2, rects: [p] }]);
    });

    test("Duck fillers are ignored", () => {
      const filler = tile("f", "Duck", "small", 999, { settings: { filler: 4 } });
      const removed = fullBoard().filter((t) => t.id !== "clock");
      expect(holes([...removed, filler], 4, NOW)).toHaveLength(1);
    });
  });

  describe("Home board", () => {
    test("marks holes at 2 and 4 columns", async () => {
      store.tiles.find((t) => t.id === "clock")!.unpublish = true;
      store.tiles.find((t) => t.id === "clock")!.pending = true;
      const { container } = render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck/ });
      await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
      const at4 = holes(store.tiles as TileRec[], 4, NOW).length;
      expect(at4).toBeGreaterThan(0);
      expect(container.querySelectorAll(".board .hole-first")).toHaveLength(at4);
      expect(container.querySelector(".board .hole")!.textContent).toContain("Gap");

      await userEvent.click(screen.getByRole("button", { name: "Phone" }));
      const at2 = holes(store.tiles as TileRec[], 2, NOW).length;
      expect(at2).toBeGreaterThan(0);
      await waitFor(() => expect(container.querySelectorAll(".board .hole-first")).toHaveLength(at2));
      expect(screen.getByRole("button", { name: "Phone" }).getAttribute("aria-pressed")).toBe("true");
    });

    test("tiles that are not on the board now are listed separately", async () => {
      render(<Home route={home} />);
      const off = await screen.findByRole("region", { name: "Not on the board now" });
      expect(within(off).getByRole("button", { name: /Next stop/ })).toBeTruthy();
    });

    test("size buttons only allow registry sizes", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Clock/); // Clock: small, wide, tall
      const btn = (n: string) => within(insp).getByRole("button", { name: n }) as HTMLButtonElement;
      expect(btn("Small").disabled).toBe(false);
      expect(btn("Wide").disabled).toBe(false);
      expect(btn("Tall").disabled).toBe(false);
      expect(btn("Large").disabled).toBe(true);
      expect(btn("Small").getAttribute("aria-pressed")).toBe("true");
      expect(within(insp).getByText("This tile has no large design.")).toBeTruthy();
      await userEvent.click(btn("Wide"));
      expect(btn("Wide").getAttribute("aria-pressed")).toBe("true");
    });

    test("split-flap field refuses 13th character", async () => {
      store.tiles.push(tile("stop2", "NextStop", "wide", 80, { settings: { place: "" } }));
      render(<Home route={home} />);
      const insp = await openTile(/^Next stop.*wide/);
      const place = within(insp).getByLabelText("Place") as HTMLInputElement;
      await userEvent.type(place, "TRONDHEIMXYZW"); // 13 characters
      expect(place.value).toBe("TRONDHEIMXYZ");
      expect(within(insp).getByText("12 of 12 characters")).toBeTruthy();
    });

    test("colour choice: Default shows the category, a pick saves settings.colour, Default removes it", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Clock/);
      const def = within(insp).getByRole("button", { name: "Default (Personal)" });
      expect(def.getAttribute("aria-pressed")).toBe("true");
      expect(within(insp).queryByLabelText("colour")).toBeNull(); // not a plain extra field
      await userEvent.click(within(insp).getByRole("button", { name: "Navy" }));
      expect(within(insp).getByRole("button", { name: "Navy" }).getAttribute("aria-pressed")).toBe("true");
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect((data.save as any).mock.calls.at(-1)[2].settings).toMatchObject({ colour: "navy" });
      // the board block takes the new colour
      await waitFor(() => expect(screen.getByRole("button", { name: /^Clock, small/ }).className).toContain("c-navy"));

      const again = await screen.findByRole("complementary", { name: /Tile settings/ });
      await userEvent.click(within(again).getByRole("button", { name: /^Default/ }));
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect((data.save as any).mock.calls.at(-1)[2].settings).not.toHaveProperty("colour");
    });

    test("save sets pending and badge count increments", async () => {
      render(<Shell route={home}><Home route={home} /></Shell>);
      const badge = () => screen.getByRole("link", { name: /^Publish, \d+ change/ }).getAttribute("aria-label");
      await waitFor(() => expect(badge()).toBe("Publish, 0 changes"));
      const insp = await openTile(/^Clock/);
      await userEvent.clear(within(insp).getByLabelText("City name"));
      await userEvent.type(within(insp).getByLabelText("City name"), "OSLO");
      await userEvent.click(within(insp).getByRole("button", { name: "Wide" }));
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      const [coll, id, fields] = (data.save as any).mock.calls.at(-1);
      expect(coll).toBe("tiles");
      expect(id).toBe("clock");
      expect(fields).toMatchObject({ size: "wide", settings: { city: "OSLO" } });
      // tile templates: the inspector edits the tile's own layout (an older record counts as the
      // board in view, Desktop): one slot, and the position from the tile as it is now
      const before = store.tiles.find((t) => t.id === "clock")!;
      expect(fields.layout_name).toBe("desktop");
      expect(fields.layout).toEqual({ desktop: { position: before.position, size: "wide" } });
      expect(fields.position).toBe(fields.layout.desktop.position);
      expect(store.tiles.find((t) => t.id === "clock")!.pending).toBe(true);
      await waitFor(() => expect(badge()).toBe("Publish, 1 change"));
      // the board shows the saved tile with the Changed status
      await waitFor(() => expect(screen.getByRole("button", { name: /^Clock, wide, Changed/ })).toBeTruthy());
    });

    test("move later swaps positions", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Clock/);
      await userEvent.click(within(insp).getByRole("button", { name: "Move later" }));
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      const pos = (id: string) => store.tiles.find((t) => t.id === id)!.position;
      expect(pos("clock")).toBe(40);
      expect(pos("duck")).toBe(30);
      // round 3: the desktop slot moves (size and position mirror it); the phone slot stays
      for (const [, , f] of (data.save as any).mock.calls) expect(Object.keys(f).sort()).toEqual(["layout", "position", "size"]);
      const clock = store.tiles.find((t) => t.id === "clock")!;
      expect(clock.layout.desktop.position).toBe(40);
      expect(clock.layout.phone.position).toBe(30);
      // Name is first: it cannot move earlier
      const insp2 = await openTile(/^Name and hidden duck/);
      expect((within(insp2).getByRole("button", { name: "Move earlier" }) as HTMLButtonElement).disabled).toBe(true);
    });

    test("drag one tile onto another swaps their positions", async () => {
      render(<Home route={home} />);
      const clock = await screen.findByRole("button", { name: /^Clock/ });
      const posts = screen.getByRole("button", { name: /^Posts/ });
      const dt = { setData: () => {}, getData: () => "clock", effectAllowed: "", dropEffect: "" };
      fireEvent.dragStart(clock, { dataTransfer: dt });
      fireEvent.dragOver(posts, { dataTransfer: dt });
      fireEvent.drop(posts, { dataTransfer: dt });
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(store.tiles.find((t) => t.id === "clock")!.position).toBe(50);
      expect(store.tiles.find((t) => t.id === "posts")!.position).toBe(30);
    });

    test("library adds a draft tile of a missing type", async () => {
      render(<Home route={home} />);
      const lib = await openGallery();
      expect(within(lib).getByRole("button", { name: /^Add Name/ }).getAttribute("aria-disabled")).toBe("true"); // single, already on the board
      expect(within(lib).getByRole("button", { name: /^Add Works/ })).toBeTruthy(); // multi-instance
      await userEvent.click(within(lib).getByRole("button", { name: /^Add Photos/ }));
      await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
      expect((data.createDraft as any).mock.calls[0]).toEqual(["tiles", {
        type: "Photos", size: "small", position: 80, settings: {},
        // tile templates: a record of the board being viewed (Desktop) only
        layout_name: "desktop", layout: { desktop: { position: 80, size: "small" } },
      }]);
      expect(await screen.findByRole("complementary", { name: /Tile settings: Photos/ })).toBeTruthy();
    });

    test("remove and discard", async () => {
      store.tiles.find((t) => t.id === "duck")!.settings = { line: "changed" };
      store.tiles.find((t) => t.id === "duck")!.pending = true;
      render(<Home route={home} />);
      let insp = await openTile(/^Duck/);
      await userEvent.click(within(insp).getByRole("button", { name: "Discard changes" }));
      await waitFor(() => expect(data.discard).toHaveBeenCalledWith("tiles", "duck"));
      insp = await openTile(/^Listening/);
      expect(within(insp).queryByRole("button", { name: "Discard changes" })).toBeNull();
      // tile templates: each record is on one board, so Remove marks it for removal
      await userEvent.click(within(insp).getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(data.markRemove).toHaveBeenCalledWith("tiles", "listen"));
    });
  });
});

describe("roundA-home", () => {
  /** Round A, phone: the tile inspector is its own screen (#/home/tile/<id>) with a back link. In-memory data layer as home.test.tsx. */
  beforeEach(() => resetStore({ live: true, lists: (c) => (c === "works" ? [] : c === "settings" ? BURMESE_ON : undefined) }));

  // ---------------------------------------------------------------- in-memory data layer

  // ---------------------------------------------------------------- fixture

  const NOW = new Date("2026-12-03T12:00:00Z");

  function tile(id: string, type: string, size: string, position: number, extra: Record<string, unknown> = {}): TileRec {
    const base = { type, size, position, settings: {}, label_mm: "", show_from: "", show_until: "", successor: "", ...extra };
    return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  }

  /** Fills 4 columns x 3 rows and 2 columns x 6 rows exactly. */
  function fullBoard(): TileRec[] {
    return [
      tile("name", "Name", "large", 10),
      tile("works", "Works", "tall", 20),
      tile("clock", "Clock", "small", 30, { settings: { zone: "Asia/Bangkok" } }), // pinned (Based in, 2026-12-05): the City name field shows
      tile("duck", "Duck", "small", 40),
      tile("posts", "Posts", "wide", 50),
      tile("listen", "Listening", "wide", 60),
      tile("stop", "NextStop", "small", 70, { show_until: "2026-11-01 00:00:00.000Z" }), // expired: not shown
    ];
  }

  const home = { screen: "home" as const, params: [] };

  function phone(on: boolean) {
    (window as any).matchMedia = (q: string) => ({ matches: on && q.includes("760"), media: q, addEventListener() {}, removeEventListener() {} });
  }

  beforeEach(() => {
    store.tiles = fullBoard();
    store.n = 0;
    store.listeners.clear();
    vi.clearAllMocks();
    localStorage.clear();
    location.hash = "";
  });
  afterEach(() => { cleanup(); delete (window as any).matchMedia; });

  describe("phone tile inspector", () => {
    test("a tap opens the tile as its own screen; Back returns to the board", async () => {
      phone(true);
      const r = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: /^Clock/ }));
      await waitFor(() => expect(location.hash).toBe("#/home/tile/clock"));
      expect(await screen.findByRole("complementary", { name: /Tile settings: Clock/ })).toBeTruthy();
      expect(document.querySelector(".board")).toBeNull(); // the board is not under or above it
      const back = screen.getByRole("link", { name: "← Board" });
      expect(back.getAttribute("href")).toBe("#/home");

      // the route alone opens it too (a reload, or Back from another screen)
      r.unmount();
      render(<Home route={{ screen: "home", params: ["tile", "duck"] }} />);
      expect(await screen.findByRole("complementary", { name: /Tile settings: Duck/ })).toBeTruthy();
      expect(document.querySelector(".board")).toBeNull();
    });

    test("desktop keeps the board beside the inspector", async () => {
      phone(false);
      render(<Home route={{ screen: "home", params: ["tile", "clock"] }} />);
      expect(await screen.findByRole("complementary", { name: /Tile settings: Clock/ })).toBeTruthy();
      expect(document.querySelector(".board")).toBeTruthy();
    });

    test("inspector: typing saves by itself after a pause; the local draft key is per tile and goes after the save", async () => {
      phone(true);
      render(<Home route={{ screen: "home", params: ["tile", "clock"] }} />);
      await screen.findByRole("complementary", { name: /Tile settings: Clock/ });
      await userEvent.type(await screen.findByLabelText("Burmese label"), "နာရီ"); // shows once the Burmese switch has loaded
      expect(data.save).not.toHaveBeenCalled(); // typing waits 800 ms
      await waitFor(() => expect((store.tiles.find((t) => t.id === "clock") as any).i18n?.mm?.label).toBe("နာရီ"), { timeout: 3000 });
      expect(readDraft("tiles/clock")).toBeNull();
    });
  });
});

describe("home-ux", () => {
  /** UX redesign (2026-12-03) on the Home board: fitted board + zoom, grid lines, gone tiles hidden, parallel optimistic swap, the add-tile picker grid, inspector autosave + Undo. In-memory data layer as home.test.tsx. */
  beforeEach(() => resetStore({ lists: () => [] }));

  // ---------------------------------------------------------------- in-memory data layer

  const NOW = new Date("2026-12-03T12:00:00Z");

  function tile(id: string, type: string, size: string, position: number, extra: Record<string, unknown> = {}): TileRec {
    const base = { type, size, position, settings: {}, label_mm: "", show_from: "", show_until: "", successor: "", ...extra };
    return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  }

  function board(): TileRec[] {
    return [
      tile("name", "Name", "large", 10),
      tile("works", "Works", "tall", 20),
      tile("clock", "Clock", "small", 30, { settings: { zone: "Asia/Bangkok" } }), // pinned (Based in, 2026-12-05): the City name field shows
      tile("duck", "Duck", "small", 40),
      tile("posts", "Posts", "wide", 50),
      tile("listen", "Listening", "wide", 60),
    ];
  }

  const home = { screen: "home" as const, params: [] };
  const blocks = () => [...document.querySelectorAll(".tile-block")].map((b) => b.getAttribute("data-tile-id"));
  const lastSave = () => (data.save as any).mock.calls.at(-1)[2];

  beforeEach(() => {
    store.tiles = board();
    store.n = 0;
    store.gate = null;
    localStorage.clear();
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  /** Tile templates step 4: "+ Add a tile" opens the gallery (the panel beside the board on desktop). */
  async function openGallery() {
    await userEvent.click(await screen.findByRole("button", { name: "+ Add tile" }));
    return screen.findByRole("region", { name: "Add tile" });
  }
  async function openTile(name: RegExp) {
    await userEvent.click(await screen.findByRole("button", { name }));
    return screen.findByRole("complementary", { name: /Tile settings/ });
  }

  describe("Q5 board view", () => {
    test("opens fitted to the screen; Real size shows 100 %, Fit to screen goes back", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      const frame = () => (document.querySelector(".board-frame") as HTMLElement).style.width;
      // jsdom has no layout: the height is unknown, so the board fits a 960 px column (1440 px desktop -> 67 %)
      expect(screen.getByText("Fitted to width (67 %). Scroll for more.")).toBeTruthy();
      expect(frame()).toBe("960px");
      await userEvent.click(screen.getByRole("button", { name: "Actual size" }));
      expect(frame()).toBe("1440px");
      expect(screen.getByText(/Actual size \(100 %\)/)).toBeTruthy();
      await userEvent.click(screen.getByRole("button", { name: "Fit to screen" }));
      expect(frame()).toBe("960px");
    });

    test("grid lines are on by default with column numbers; the off switch is remembered", async () => {
      const r = render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      expect(screen.getByTestId("board-grid")).toBeTruthy();
      expect(within(screen.getByRole("list", { name: "Column numbers" })).getAllByRole("listitem")).toHaveLength(12);
      await userEvent.click(screen.getByRole("button", { name: "Grid lines: on" }));
      expect(screen.queryByTestId("board-grid")).toBeNull();
      expect(localStorage.getItem("htb-board-grid")).toBe("off");
      r.unmount();
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      expect(screen.queryByTestId("board-grid")).toBeNull();
      expect(screen.getByRole("button", { name: "Grid lines: off" }).getAttribute("aria-pressed")).toBe("false");
    });

    test("with the grid off, the lines show during a swap drag", async () => {
      localStorage.setItem("htb-board-grid", "off");
      render(<Home route={home} />);
      const clock = await screen.findByRole("button", { name: /^Clock/ });
      expect(screen.queryByTestId("board-grid")).toBeNull();
      fireEvent.dragStart(clock, { dataTransfer: { setData: () => {}, effectAllowed: "" } });
      expect(screen.getByTestId("board-grid")).toBeTruthy();
      fireEvent.dragEnd(clock);
      expect(screen.queryByTestId("board-grid")).toBeNull();
    });
  });

  describe("Q4 status words, gone tiles", () => {
    test("a published removal (gone) shows nowhere; a pending tile says Changed; a live tile has no chip", async () => {
      store.tiles.push({ ...tile("gone", "NextStop", "small", 70), published: null, pending: false, unpublish: false } as TileRec);
      store.tiles.find((t) => t.id === "clock")!.pending = true;
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock, small, .*Changed/ });
      expect(blocks()).not.toContain("gone");
      expect(screen.queryByRole("region", { name: "Not on the board now" })).toBeNull();
      const duck = screen.getByRole("button", { name: /^Duck/ });
      expect(duck.querySelector(".pill")).toBeNull(); // Live: no chip
      expect(screen.getByRole("button", { name: /^Clock/ }).querySelector(".pill")!.textContent).toBe("Changed");
    });
  });

  describe("Q1 swap", () => {
    test("both saves start at once and the board shows the new order before the server answers; Undo puts it back", async () => {
      render(<><Home route={home} /><Toast /></>);
      const insp = await openTile(/^Clock/);
      expect(blocks().indexOf("clock")).toBeLessThan(blocks().indexOf("duck"));
      let open!: () => void;
      store.gate = new Promise<void>((r) => { open = r; });
      await userEvent.click(within(insp).getByRole("button", { name: "Move later" }));
      // both requests are out, neither has answered, and the board already shows Duck first
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(2));
      expect((data.save as any).mock.calls.map((c: any[]) => c[1]).sort()).toEqual(["clock", "duck"]);
      expect(blocks().indexOf("duck")).toBeLessThan(blocks().indexOf("clock"));
      store.gate = null;
      open();
      await screen.findByText(/Order saved/);
      expect(blocks().indexOf("duck")).toBeLessThan(blocks().indexOf("clock"));
      // Undo stores the old positions of both
      await userEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(4));
      await waitFor(() => expect(blocks().indexOf("clock")).toBeLessThan(blocks().indexOf("duck")));
      expect(store.tiles.find((t) => t.id === "clock")!.layout.desktop.position).toBe(30);
      expect(store.tiles.find((t) => t.id === "duck")!.layout.desktop.position).toBe(40);
    });

    test("a failed save puts the board back and says why", async () => {
      render(<><Home route={home} /><Toast /></>);
      const insp = await openTile(/^Clock/);
      const fail = async () => { throw new Error("offline"); };
      (data.save as any).mockImplementationOnce(fail).mockImplementationOnce(fail);
      await userEvent.click(within(insp).getByRole("button", { name: "Move later" }));
      await screen.findByText("Could not save: offline");
      expect(blocks().indexOf("clock")).toBeLessThan(blocks().indexOf("duck"));
    });
  });

  describe("Add a tile: the gallery (tile templates step 4)", () => {
    test("one card per type with a live preview and what it shows, by category; Name on the board is disabled with the reason", async () => {
      render(<Home route={home} />);
      const lib = await openGallery();
      const cards = within(lib).getAllByRole("listitem");
      expect(cards.length).toBe(34 + 7 + 1); // Contact (2026-12-07); tiles B: 8 more, tiles A: 7 more (2026-12-05); 14 + the 4 step 5 templates + Working hours + Top artist (Audiobook folded into Reading, 2026-12-04); Photo split in two (2026-12-05); the 5 Hugo tiles (2026-12-05)
      expect(within(lib).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Presets", "Work", "Real time", "Personal", "Fun", "Filler"]);
      const name = cards.find((c) => c.getAttribute("data-type") === "Name")!;
      expect(within(name).getByText("Already on the desktop board. Each board shows this tile once.")).toBeTruthy();
      expect(within(name).getByRole("button").getAttribute("aria-disabled")).toBe("true");
      const flap = cards.find((c) => c.getAttribute("data-type") === "NextStop")!;
      expect(within(flap).getByText(/split-flap/)).toBeTruthy();
      expect(flap.querySelector(".pk-prev .tile-preview")).toBeTruthy(); // the live preview (decorative: the card names it)
    });

    test("a card adds the template at its typical size, last on the board", async () => {
      store.tiles = store.tiles.filter((t) => t.id !== "clock");
      render(<Home route={home} />);
      const lib = await openGallery();
      await userEvent.click(within(lib).getByRole("button", { name: "Add Clock" }));
      await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
      expect((data.createDraft as any).mock.calls[0][1]).toMatchObject({ type: "Clock", size: "small" });
    });
  });

  describe("Q3 + Q6 inspector", () => {
    test("Look (colour) near the top, content next, Layout folded; no Save button", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Clock/);
      expect(within(insp).queryByRole("button", { name: "Save" })).toBeNull();
      const group = within(insp).getByRole("region", { name: "Look" });
      expect(within(group).getByRole("group", { name: /^Colour on (Desktop|Phone)$/ })).toBeTruthy();
      const look = insp.querySelector("details.home-look") as HTMLDetailsElement;
      expect(look.open).toBe(false);
      expect(look.querySelector("summary")!.textContent).toMatch(/^Size and place/);
      // Look, then the City field (content), then the folded Layout
      const city = within(insp).getByLabelText("City name");
      expect(group.compareDocumentPosition(city) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(city.compareDocumentPosition(look) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(insp).queryByText(/saves by itself/)).toBeNull(); // global fact: the status line says Saved
    });

    test("a pick saves at once with Undo; Undo saves the value before", async () => {
      render(<><Home route={home} /><Toast /></>);
      const insp = await openTile(/^Clock/);
      await userEvent.click(within(insp).getByRole("button", { name: "Navy" }));
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1), { timeout: 300 }); // at once, not after the typing pause
      expect(lastSave().settings).toMatchObject({ colour: "navy" });
      await within(insp).findByText(/^Saved \d\d:\d\d$/);
      expect(screen.queryByText("Saved. Not live until you publish.")).toBeNull(); // the save line has Undo, no toast
      await userEvent.click(within(insp).getByRole("button", { name: "Undo the last save" }));
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(2));
      expect(lastSave().settings).not.toHaveProperty("colour");
      expect(within(insp).getByRole("button", { name: /^Default/ }).getAttribute("aria-pressed")).toBe("true");
    });

    test("typing waits, then saves once", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Clock/);
      await userEvent.type(within(insp).getByLabelText("City name"), "Oslo");
      expect(data.save).not.toHaveBeenCalled();
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1), { timeout: 2000 });
      expect(lastSave().settings).toMatchObject({ city: "Oslo" });
    });
  });

  describe("#/home?add=1", () => {
    test("opens the gallery", async () => {
      const spy = vi.fn();
      Element.prototype.scrollIntoView = spy;
      render(<Home route={{ screen: "home", params: [], query: { add: "1" } }} />);
      const lib = await screen.findByRole("region", { name: "Add tile" });
      await waitFor(() => expect(spy).toHaveBeenCalled());
      expect(lib.id).toBe("home-library");
    });
  });

  describe("Q6 phone tile screen", () => {
    test("a small live preview of the tile sits at the top and follows the form", async () => {
      const mm = window.matchMedia;
      window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as any;
      try {
        render(<Home route={{ screen: "home", params: ["tile", "clock"] }} />);
        const insp = await screen.findByRole("complementary", { name: /Tile settings: Clock/ });
        const bar = insp.querySelector(".home-preview-bar") as HTMLElement;
        expect(within(bar).getByRole("img", { name: "Preview: Clock" })).toBeTruthy();
        expect(bar.compareDocumentPosition(within(insp).getByLabelText("City name")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      } finally {
        window.matchMedia = mm;
      }
    });
  });
});

describe("home-insert", () => {
  /** Insert on the Home board (owner request 2026-12-03): drop on a tile edge puts the tile there, the middle swaps, the strip under the board puts it last; Alt+Arrow; touch hold-and-drag; one Undo. */
  beforeEach(() => resetStore({ lists: () => [] }));

  // ---------------------------------------------------------------- in-memory data layer

  const NOW = new Date("2026-12-03T12:00:00Z");

  function tile(id: string, type: string, size: string, position: number, extra: Record<string, unknown> = {}): TileRec {
    const base = { type, size, position, settings: {}, label_mm: "", show_from: "", show_until: "", successor: "", ...extra };
    return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  }

  function board(): TileRec[] {
    return [
      tile("name", "Name", "large", 10),
      tile("works", "Works", "tall", 20),
      tile("clock", "Clock", "small", 30, { settings: { zone: "Asia/Bangkok" } }), // pinned (Based in, 2026-12-05): the City name field shows
      tile("duck", "Duck", "small", 40),
      tile("posts", "Posts", "wide", 50),
      tile("listen", "Listening", "wide", 60),
    ];
  }

  const home = { screen: "home" as const, params: [] };
  const blocks = () => [...document.querySelectorAll(".tile-block")].map((b) => b.getAttribute("data-tile-id"));
  const lastSave = () => (data.save as any).mock.calls.at(-1)[2];

  beforeEach(() => {
    store.tiles = board();
    store.n = 0;
    store.gate = null;
    localStorage.clear();
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  async function openTile(name: RegExp) {
    await userEvent.click(await screen.findByRole("button", { name }));
    return screen.findByRole("complementary", { name: /Tile settings/ });
  }

  const pos = (id: string, w: "desktop" | "phone" = "desktop") => {
    const t = store.tiles.find((x) => x.id === id)!;
    return t.layout?.[w]?.position ?? t.position;
  };
  const block = (id: string) => document.querySelector(`.tile-block[data-tile-id="${id}"]`) as HTMLElement;

  /** Every element is 100 × 100 px at (0, 0): x 5 is the left edge, 95 the right edge, 50 the middle. */
  const realRect = Element.prototype.getBoundingClientRect;
  beforeEach(() => {
    Element.prototype.getBoundingClientRect = function () {
      return { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON() {} } as DOMRect;
    };
  });
  afterEach(() => { Element.prototype.getBoundingClientRect = realRect; });

  function fire(el: Element, type: string, init: Record<string, unknown> = {}) {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, init);
    fireEvent(el, e);
  }
  const dt = (id: string) => ({ getData: () => id, setData: () => {}, effectAllowed: "" });
  /** Mouse drag of `from` onto `to` at x (5: left edge, 50: middle, 95: right edge). */
  function dragTo(from: string, to: string, x: number) {
    fire(block(from), "dragstart", { dataTransfer: dt(from) });
    fire(block(to), "dragover", { clientX: x, clientY: 50, dataTransfer: dt(from) });
    fire(block(to), "drop", { clientX: x, clientY: 50, dataTransfer: dt(from) });
  }

  describe("insertOrder / reorderFields", () => {
    const order = board();
    const ids = (o: TileRec[]) => o.map((t) => t.id);
    test("before, after and last", () => {
      expect(ids(insertOrder(order, "listen", "clock", "before"))).toEqual(["name", "works", "listen", "clock", "duck", "posts"]);
      expect(ids(insertOrder(order, "name", "duck", "after"))).toEqual(["works", "clock", "duck", "name", "posts", "listen"]);
      expect(ids(insertOrder(order, "works", null, "after"))).toEqual(["name", "clock", "duck", "posts", "listen", "works"]);
    });
    test("only the tiles between the old and the new place get a new position; the other layout stays", () => {
      const next = insertOrder(order, "listen", "clock", "before");
      const ch = reorderFields(order, next, "desktop");
      expect(ch.map((c) => [c.tile.id, c.fields.layout.desktop!.position])).toEqual([["listen", 30], ["clock", 40], ["duck", 50], ["posts", 60]]);
      expect(ch[0].fields.layout.phone!.position).toBe(slotPhone(order[5]));
    });
    test("shared positions: the order is numbered 10, 20, 30 again", () => {
      const dup = board().map((t) => (t.id === "duck" ? tile("duck", "Duck", "small", 30) : t));
      const ch = reorderFields(dup, insertOrder(dup, "name", null, "after"), "desktop");
      expect(ch.find((c) => c.tile.id === "name")!.fields.layout.desktop!.position).toBe(60);
    });
  });
  const slotPhone = (t: TileRec) => slotOf(t as any, "phone").position;

  describe("insert on the board", () => {
    test("drop on the left edge inserts before; the bar names the place; later tiles move on; one Undo puts all back", async () => {
      render(<><Home route={home} /><Toast /></>);
      await screen.findByRole("button", { name: /^Clock/ });
      fire(block("listen"), "dragstart", { dataTransfer: dt("listen") });
      fire(block("clock"), "dragover", { clientX: 5, clientY: 50, dataTransfer: dt("listen") });
      expect(within(block("clock")).getByText("Insert at 3")).toBeTruthy();
      expect(block("clock").className).not.toContain("over"); // not the swap outline
      expect(screen.getByTestId("board-grid")).toBeTruthy(); // guides during the drag
      fire(block("clock"), "drop", { clientX: 5, clientY: 50, dataTransfer: dt("listen") });
      await screen.findByText(/Listening moved to place 3/);
      expect(data.save).toHaveBeenCalledTimes(4);
      expect(["listen", "clock", "duck", "posts"].map((id) => pos(id))).toEqual([30, 40, 50, 60]);
      expect([pos("name"), pos("works")]).toEqual([10, 20]);
      expect(blocks().indexOf("listen")).toBeLessThan(blocks().indexOf("clock"));
      await userEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(8));
      expect(["clock", "duck", "posts", "listen"].map((id) => pos(id))).toEqual([30, 40, 50, 60]);
    });

    test("drop on the right edge inserts after", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      dragTo("name", "duck", 95);
      await waitFor(() => expect(pos("name")).toBe(40));
      expect([pos("works"), pos("clock"), pos("duck")]).toEqual([10, 20, 30]);
      expect([pos("posts"), pos("listen")]).toEqual([50, 60]);
      expect(data.save).toHaveBeenCalledTimes(4);
    });

    test("the strip under the board puts the tile last", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      fire(block("works"), "dragstart", { dataTransfer: dt("works") });
      const end = document.querySelector(".insert-end") as HTMLElement;
      expect(end.textContent).toBe("Drop here to put the tile last");
      fire(end, "dragover", { dataTransfer: dt("works") });
      expect(end.textContent).toBe("Insert at 6 (last)");
      fire(end, "drop", { dataTransfer: dt("works") });
      await waitFor(() => expect(pos("works")).toBe(60));
      expect(pos("listen")).toBe(50);
    });

    test("the middle of a tile still swaps the two", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      fire(block("clock"), "dragstart", { dataTransfer: dt("clock") });
      fire(block("posts"), "dragover", { clientX: 50, clientY: 50, dataTransfer: dt("clock") });
      expect(block("posts").className).toContain("over");
      expect(within(block("posts")).getByText("Swap")).toBeTruthy();
      fire(block("posts"), "drop", { clientX: 50, clientY: 50, dataTransfer: dt("clock") });
      await waitFor(() => expect([pos("clock"), pos("posts")]).toEqual([50, 30]));
      expect(pos("duck")).toBe(40);
      expect(data.save).toHaveBeenCalledTimes(2);
    });

    test("Phone (2 columns): only the phone order changes", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      await userEvent.click(screen.getByRole("button", { name: "Phone" }));
      const phone0 = Object.fromEntries(store.tiles.map((t) => [t.id, slotPhone(t)]));
      dragTo("listen", "works", 5);
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      await waitFor(() => expect(pos("listen", "phone")).toBe(phone0.works));
      expect(pos("works", "phone")).toBe(phone0.clock);
      // the desktop order stays
      expect(store.tiles.map((t) => t.layout?.desktop?.position ?? t.position)).toEqual([10, 20, 30, 40, 50, 60]);
    });

    test("Alt+Arrow moves the focused tile one place", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      block("clock").focus();
      await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
      await waitFor(() => expect([pos("clock"), pos("duck")]).toEqual([40, 30]));
      block("clock").focus();
      await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
      await waitFor(() => expect([pos("clock"), pos("duck")]).toEqual([30, 40]));
    });

    test("touch: hold, drag to an edge, let go inserts", async () => {
      const realFrom = document.elementFromPoint;
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      document.elementFromPoint = () => block("works");
      try {
        fire(block("posts"), "pointerdown", { pointerType: "touch", clientX: 50, clientY: 50, button: 0 });
        await new Promise((r) => setTimeout(r, 400));
        fire(block("posts"), "pointermove", { pointerType: "touch", clientX: 5, clientY: 50 });
        expect(within(block("works")).getByText("Insert at 2")).toBeTruthy();
        fire(block("posts"), "pointerup", { pointerType: "touch", clientX: 5, clientY: 50 });
        await waitFor(() => expect(pos("posts")).toBe(20));
        expect([pos("works"), pos("clock"), pos("duck")]).toEqual([30, 40, 50]);
      } finally {
        document.elementFromPoint = realFrom;
      }
    });

    test("touch: a short move is a scroll, not a drag", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Clock/ });
      fire(block("posts"), "pointerdown", { pointerType: "touch", clientX: 50, clientY: 50, button: 0 });
      fire(block("posts"), "pointermove", { pointerType: "touch", clientX: 50, clientY: 80 });
      await new Promise((r) => setTimeout(r, 400));
      expect(document.querySelector(".insert-end")).toBeNull();
      expect(data.save).not.toHaveBeenCalled();
    });
  });
});
