/**
 * The Home board's stage and layouts with the in-memory data layer (test/home-data.ts): stage geometry,
 * drag and resize, tile rounds 2 and 3, the v3 grid cells, colours and forms. One describe block per
 * earlier test file (plan B4).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { asker } from "../src/ui/ask";
import { merged, type FileRec, type TileRec, type WorkRec } from "../src/records";
import * as data from "../src/data";
import Home from "../src/screens/Home";
import { pb } from "../src/pb";
import { resizeSpan, spanStep, stageCss, stageOf } from "../src/screens/Home/stage";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { holes, tileWarnings, copyArrangement, layout, movable, swapPositions, holeAreas, spanFor, withSlot } from "../src/screens/Home/layout";
import { headlineFor } from "../src/screens/Home/Inspector";
import { previewLine } from "../src/screens/Home/Board";
import { addable } from "../src/screens/Home/Library";
import { fieldsFor } from "../src/screens/Home/fields";
import { freeHomePath, imageFiles, photoUrl, randomPick } from "../src/screens/Home/photo";
import { setImageDeps } from "../src/media/image";
import { buildLibrary, type LibraryData } from "../src/media/library";
import { BURMESE_ON, resetStore, store } from "./home-data";
import { PORTRAITS } from "@site/lib/portraits";

vi.mock("../src/data", async () => (await import("./home-data")).dataMock());

describe("home-board", () => {
  /**
   * Deterministic Home board (owner request 2026-12-03): the stage geometry (the site's row
   * height at the reference width), drag and Shift+Arrow resize with live reflow and a pending
   * save, and the inspector's unsaved fields on the board at once. In-memory data layer.
   */
  beforeEach(() => resetStore({ lists: (c) => (c === "works" ? [{ id: "w1", title: "Resistant hypertension in Thailand", date: "2026-01-01", published: {} }] : c === "files" ? store.files : undefined) }));

  /** Q3: no Save button; Ctrl+S saves what waits at once (the autosave would after 800 ms). */
  const saveNow = async () => { await userEvent.keyboard("{Control>}s{/Control}"); await new Promise((r) => setTimeout(r, 10)); };

  const NOW = new Date("2026-12-03T12:00:00Z");

  /** The tile as the board's stage (the site look-alike in the iframe) draws it. */
  function staged(container: Element, id: string): HTMLElement {
    const doc = (container.querySelector("iframe.stage-frame") as HTMLIFrameElement).contentDocument!;
    return doc.querySelector(`[data-tile-id="${id}"]`) as HTMLElement;
  }
  type Span = { cols: number; rows: number };
  type Slot = { position: number; size: string; span?: Span };

  function tile(id: string, type: string, desktop: Slot, phone: Slot, settings: Record<string, unknown> = {}): TileRec {
    const base = {
      type, size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings,
      label_mm: "", show_from: "", show_until: "", successor: "",
    };
    return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  }

  /** `t` as two records of one layout each (`id` on desktop, `id-p` on the phone), each with its own settings. */
  function perLayout(t: TileRec, desktop: Record<string, unknown>, phone: Record<string, unknown>): TileRec[] {
    return (["desktop", "phone"] as const).map((lay) => {
      const slot = t.layout![lay]!;
      const base = {
        type: t.type, size: slot.size, position: slot.position, layout_name: lay, layout: { [lay]: slot }, settings: lay === "phone" ? phone : desktop,
        label_mm: "", show_from: "", show_until: "", successor: "", pair: lay === "phone" ? t.id : "",
      };
      return { id: lay === "phone" ? `${t.id}-p` : t.id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
    });
  }

  const home = { screen: "home" as const, params: [] };

  /**
   * desktop (12 grid columns): name 5x2 | me 7x2 ; works 7x1.5 | posts 5x1.5 -> 12 x 7 grid rows, full
   * phone (2 columns): name 2x2 ; works 2x1.5 ; posts 1x1.5 | me 1x1.5   -> 2 x 10 grid rows, full
   */
  function board(): TileRec[] {
    return [
      tile("name", "Name", { position: 10, size: "large", span: { cols: 5, rows: 2 } }, { position: 1, size: "large", span: { cols: 2, rows: 2 } }),
      tile("me", "MyPhoto", { position: 20, size: "large", span: { cols: 7, rows: 2 } }, { position: 5, size: "small", span: { cols: 1, rows: 1.5 } },
        { src: "/docs/home/me.webp", alt: "", tint: "navy", focus: "50% 38%" }),
      tile("works", "Text", { position: 30, size: "large", span: { cols: 7, rows: 1.5 } }, { position: 2, size: "large", span: { cols: 2, rows: 1.5 } },
        { title: "Works", text: "{count} papers", feed: "works", href: "/works/", colour: "white" }),
      tile("posts", "Text", { position: 40, size: "large", span: { cols: 5, rows: 1.5 } }, { position: 4, size: "large", span: { cols: 1, rows: 1.5 } },
        { title: "Posts", feed: "posts", colour: "yellow" }),
    ];
  }
  const files = () => [
    { id: "f1", collectionId: "files", collectionName: "files", path: "/docs/home/me.webp", file: "me_abc.webp", pending: true, published: null, unpublish: false },
    { id: "f2", collectionId: "files", collectionName: "files", path: "/docs/home/leaf.webp", file: "leaf_x.webp", pending: false, published: { path: "/docs/home/leaf.webp" }, unpublish: false },
    { id: "f3", collectionId: "files", collectionName: "files", path: "/docs/cv.pdf", file: "cv.pdf", pending: false, published: {}, unpublish: false },
  ] as unknown as FileRec[];

  beforeEach(() => {
    store.tiles = board();
    store.files = files();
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
  const lastSave = () => (data.save as any).mock.calls.at(-1)[2];
  const block = (name: RegExp) => screen.getByRole("button", { name }) as HTMLElement;

  describe("stage geometry: the site's rows at the reference width", () => {
    test("desktop 1440: 270 px rows (135 px grid rows), 120 px grid columns; 1920: 360 px rows; phone 190 px", () => {
      expect(stageOf("desktop", 1440)).toMatchObject({ cols: 12, colPx: 120, row: 270, cell: 135 });
      expect(stageOf("desktop", 1920)).toMatchObject({ cols: 12, colPx: 160, row: 360, cell: 180 });
      expect(stageOf("phone", 390)).toMatchObject({ cols: 2, colPx: 195, row: 190, cell: 95 });
    });
    test("vh becomes px of the reference height; vw stays (the iframe is the reference width)", () => {
      const css = stageCss(".a { min-height: 62vh; width: 21vw; }", stageOf("phone", 390));
      expect(css).toContain("min-height: 523.28px");
      expect(css).toContain("width: 21vw");
    });
    test("spans snap to whole columns and half rows, in range", () => {
      expect(resizeSpan({ cols: 5, rows: 2 }, 2, 1, "desktop")).toEqual({ cols: 7, rows: 2.5 });
      expect(resizeSpan({ cols: 11, rows: 0.5 }, 5, -3, "desktop")).toEqual({ cols: 12, rows: 0.5 });
      expect(resizeSpan({ cols: 1, rows: 5.5 }, 4, 9, "phone")).toEqual({ cols: 2, rows: 6 });
      expect(spanStep({ cols: 3, rows: 1 }, "ArrowRight", "desktop")).toEqual({ cols: 4, rows: 1 });
      expect(spanStep({ cols: 3, rows: 1 }, "ArrowUp", "desktop")).toEqual({ cols: 3, rows: 0.5 });
      expect(spanStep({ cols: 3, rows: 1 }, "Enter", "desktop")).toBeUndefined();
    });
  });

  describe("resize on the board", () => {
    test("drag the right edge: whole columns, live span, reflow, then one pending save", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const name = block(/^Name and hidden duck, large · 5 × 2/);
      const edge = name.querySelector(".rs-e") as HTMLElement;
      // jsdom has no layout: the board scales 1440 px to its 960 px fallback, so a grid column is 80 px
      fireEvent.pointerDown(edge, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
      fireEvent.pointerMove(edge, { clientX: 100 + 2 * 80 + 20, clientY: 100, pointerId: 1 });
      expect(container.querySelector(".board")!.className).toContain("resizing");
      expect(name.querySelector(".resize-live")!.textContent).toBe("7 × 2");
      expect(name.style.gridColumn).toBe("1 / span 7");
      // the 7-column photo no longer fits beside it: it reflows below, as the site's grid; the gap shows
      expect(block(/^My photo, large · 7 × 2/).style.gridRow).not.toBe("1 / span 4");
      expect(container.querySelectorAll(".hole").length).toBeGreaterThan(0);
      // the stage follows
      expect(staged(container, "name").style.gridColumn).toBe("1 / span 7");
      expect(data.save).not.toHaveBeenCalled();
      fireEvent.pointerUp(edge, { clientX: 280, clientY: 100, pointerId: 1 });
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1));
      expect((data.save as any).mock.calls[0][1]).toBe("name");
      expect(lastSave().layout.desktop).toEqual({ position: 10, size: "large", span: { cols: 7, rows: 2 } });
      expect(lastSave().layout.phone).toEqual({ position: 1, size: "large", span: { cols: 2, rows: 2 } }); // the phone stays
    });

    test("the corner changes both; letting go where it started saves nothing", async () => {
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const corner = block(/^My photo, large · 7 × 2/).querySelector(".rs-se") as HTMLElement;
      fireEvent.pointerDown(corner, { button: 0, clientX: 500, clientY: 300, pointerId: 1 });
      // a grid row is 135 px at 1440, 90 px on the scaled board: half a row down, one column narrower
      fireEvent.pointerMove(corner, { clientX: 500 - 80, clientY: 300 + 90, pointerId: 1 });
      expect(block(/^My photo, large · 6 × 2.5/).querySelector(".resize-live")!.textContent).toBe("6 × 2.5");
      fireEvent.pointerMove(corner, { clientX: 505, clientY: 310, pointerId: 1 });
      fireEvent.pointerUp(corner, { pointerId: 1 });
      await new Promise((r) => setTimeout(r, 50));
      expect(data.save).not.toHaveBeenCalled();
    });

    test("keyboard: Shift+arrows on a focused tile, saved after a short pause", async () => {
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const me = block(/^My photo, large · 7 × 2/);
      me.focus();
      fireEvent.keyDown(me, { key: "ArrowLeft", shiftKey: true });
      fireEvent.keyDown(me, { key: "ArrowLeft", shiftKey: true });
      fireEvent.keyDown(me, { key: "ArrowDown", shiftKey: true });
      expect(me.querySelector(".resize-live")!.textContent).toBe("5 × 2.5");
      expect(screen.getByText("My photo: 5 columns × 2.5 rows")).toBeTruthy(); // the screen reader hears the shape
      expect(data.save).not.toHaveBeenCalled();
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1), { timeout: 3000 });
      expect(lastSave().layout.desktop.span).toEqual({ cols: 5, rows: 2.5 });
    });

    test("Escape drops a resize that is not saved yet", async () => {
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const me = block(/^My photo, large · 7 × 2/);
      fireEvent.keyDown(me, { key: "ArrowRight", shiftKey: true });
      fireEvent.keyDown(me, { key: "Escape" });
      expect(me.querySelector(".resize-live")).toBeNull();
      await new Promise((r) => setTimeout(r, 1200));
      expect(data.save).not.toHaveBeenCalled();
    });

    test("a resize of the open tile updates its Width and Height, and the form stays clean", async () => {
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^My photo, large · 7 × 2/);
      expect((within(insp).getByRole("combobox", { name: /Width/ }) as HTMLSelectElement).value).toBe("7");
      const me = block(/^My photo, large · 7 × 2/);
      fireEvent.keyDown(me, { key: "ArrowRight", shiftKey: true });
      fireEvent.blur(me); // the focus leaves: saved at once
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1));
      await waitFor(() => expect((within(insp).getByRole("combobox", { name: /Width/ }) as HTMLSelectElement).value).toBe("8"));
      // nothing else changed: picking another tile does not ask about unsaved changes
      const ask = vi.spyOn(asker, "ask");
      await userEvent.click(block(/^Name and hidden duck/));
      expect(ask).not.toHaveBeenCalled();
    });
  });

  describe("tile labels toggle (owner request 2026-12-04)", () => {
    const chips = () => document.querySelectorAll(".board .tile-chip").length;

    test("on by default; off hides every chip, keeps the aria-labels, and is remembered", async () => {
      const r = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const on = screen.getByRole("button", { name: "Labels: on" });
      expect(on.getAttribute("aria-pressed")).toBe("true");
      expect(chips()).toBe(document.querySelectorAll(".tile-block").length);
      expect(chips()).toBeGreaterThan(0);
      await userEvent.click(on);
      expect(chips()).toBe(0);
      expect(block(/^Name and hidden duck, large · 5 × 2/)).toBeTruthy(); // the name stays for screen readers
      expect(localStorage.getItem("htb-board-labels")).toBe("off");
      r.unmount();
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      expect(chips()).toBe(0);
      expect(screen.getByRole("button", { name: "Labels: off" }).getAttribute("aria-pressed")).toBe("false");
      await userEvent.click(screen.getByRole("button", { name: "Labels: off" }));
      expect(chips()).toBeGreaterThan(0);
      expect(localStorage.getItem("htb-board-labels")).toBe("on");
    });

    test("with labels off, the live span still shows during a resize", async () => {
      localStorage.setItem("htb-board-labels", "off");
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const name = block(/^Name and hidden duck, large · 5 × 2/);
      expect(name.querySelector(".tile-chip")).toBeNull();
      const edge = name.querySelector(".rs-e") as HTMLElement;
      fireEvent.pointerDown(edge, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
      fireEvent.pointerMove(edge, { clientX: 100 + 2 * 80 + 20, clientY: 100, pointerId: 1 });
      expect(name.querySelector(".resize-live")!.textContent).toBe("7 × 2");
      expect(name.querySelector(".tile-chip")).toBeNull();
      fireEvent.pointerUp(edge, { clientX: 280, clientY: 100, pointerId: 1 });
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1));
    });
  });

  describe("room to grow under the last row (owner report 2026-12-04)", () => {
    const rowsOf = (el: HTMLElement) => (el.style.gridTemplateRows.match(/repeat\((\d+),/) ?? [])[1];
    test("the board ends with one empty board row (2 grid rows) under the last tile", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const b = container.querySelector(".board") as HTMLElement;
      expect(rowsOf(b)).toBe("9"); // 7 grid rows of tiles + 2 of room
      const room = container.querySelector(".board-room") as HTMLElement;
      expect(room.style.gridRow).toBe("8 / span 2");
      expect(room.textContent).toMatch(/Free space/);
      // the room is not a hole: no "Empty" warning for it
      expect(container.querySelectorAll(".hole").length).toBe(0);
      await userEvent.click(screen.getByRole("button", { name: "Phone" }));
      expect(rowsOf(container.querySelector(".board") as HTMLElement)).toBe("12"); // 10 + 2
    });

    test("drag the bottom edge of a last-row tile into the room: it grows, the room moves down, one save", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const posts = block(/^Text, large · 5 × 1.5/);
      expect(posts.style.gridRow).toBe("5 / span 3"); // the last row
      const edge = posts.querySelector(".rs-s") as HTMLElement;
      // jsdom: 1440 px board at 960 px, so a grid row (135 px) is 90 px
      fireEvent.pointerDown(edge, { button: 0, clientX: 600, clientY: 500, pointerId: 1 });
      fireEvent.pointerMove(edge, { clientX: 600, clientY: 500 + 2 * 90 + 10, pointerId: 1 });
      expect(posts.querySelector(".resize-live")!.textContent).toBe("5 × 2.5");
      expect(posts.style.gridRow).toBe("5 / span 5");
      expect((container.querySelector(".board-room") as HTMLElement).style.gridRow).toBe("10 / span 2");
      expect(rowsOf(container.querySelector(".board") as HTMLElement)).toBe("11");
      fireEvent.pointerUp(edge, { pointerId: 1 });
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1));
      expect((data.save as any).mock.calls[0][1]).toBe("posts");
      expect(lastSave().layout.desktop.span).toEqual({ cols: 5, rows: 2.5 });
    });

    test("Shift+ArrowDown on a last-row tile makes it taller", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const posts = block(/^Text, large · 5 × 1.5/);
      posts.focus();
      fireEvent.keyDown(posts, { key: "ArrowDown", shiftKey: true });
      fireEvent.keyDown(posts, { key: "ArrowDown", shiftKey: true });
      expect(posts.querySelector(".resize-live")!.textContent).toBe("5 × 2.5");
      expect((container.querySelector(".board-room") as HTMLElement).style.gridRow).toBe("10 / span 2");
      fireEvent.blur(posts);
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1));
      expect(lastSave().layout.desktop.span).toEqual({ cols: 5, rows: 2.5 });
    });

    test("drag the right edge of a last-row tile into the empty columns at the end", async () => {
      store.tiles[3].layout.desktop.span = { cols: 3, rows: 1.5 };
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const posts = block(/^Text, large · 3 × 1.5/);
      expect(container.querySelectorAll(".hole").length).toBeGreaterThan(0); // 2 empty columns at the end
      const edge = posts.querySelector(".rs-e") as HTMLElement;
      fireEvent.pointerDown(edge, { button: 0, clientX: 800, clientY: 500, pointerId: 1 });
      fireEvent.pointerMove(edge, { clientX: 800 + 2 * 80 + 10, clientY: 500, pointerId: 1 });
      expect(posts.querySelector(".resize-live")!.textContent).toBe("5 × 1.5");
      expect(container.querySelectorAll(".hole").length).toBe(0);
      fireEvent.pointerUp(edge, { pointerId: 1 });
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1));
      expect(lastSave().layout.desktop.span).toEqual({ cols: 5, rows: 1.5 });
    });

    test("a drag near the bottom of the window scrolls the page, and the scroll counts", async () => {
      const scrollBy = vi.fn((_x: number, y: number) => { (window as any).scrollY += y; });
      const keep = { scrollBy: window.scrollBy, scrollY: window.scrollY };
      Object.defineProperty(window, "scrollY", { value: 0, writable: true, configurable: true });
      window.scrollBy = scrollBy as any;
      try {
        render(<Home route={home} />);
        await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
        const posts = block(/^Text, large · 5 × 1.5/);
        const edge = posts.querySelector(".rs-s") as HTMLElement;
        const y = innerHeight - 45;
        fireEvent.pointerDown(edge, { button: 0, clientX: 600, clientY: y, pointerId: 1 });
        fireEvent.pointerMove(edge, { clientX: 600, clientY: innerHeight - 5, pointerId: 1 }); // at the edge: scroll 24 px
        expect(scrollBy).toHaveBeenCalled();
        // 40 px of pointer alone rounds to no change; with the 24 px scroll (64 px) it is one grid row (90 px)
        expect(posts.querySelector(".resize-live")!.textContent).toBe("5 × 2");
        fireEvent.pointerCancel(edge, { pointerId: 1 });
      } finally {
        window.scrollBy = keep.scrollBy;
        Object.defineProperty(window, "scrollY", { value: keep.scrollY, writable: true, configurable: true });
      }
    });
  });

  /** The tile as a record of layout `lay` only (tile templates): layout_name and that one slot. */
  function onlyOn(t: TileRec, lay: "desktop" | "phone"): TileRec {
    const slot = t.layout![lay]!;
    const f = { layout_name: lay, layout: { [lay]: slot }, size: slot.size, position: slot.position };
    return { ...t, ...f, published: { ...t.published, ...structuredClone(f) } } as TileRec;
  }

  describe("own tiles per layout (one record per layout)", () => {
    test("a phone tile is not on the Desktop board; Add tiles from Phone adds a copy at the end", async () => {
      store.tiles = store.tiles.map((t) => (t.id === "posts" ? onlyOn(t, "phone") : t));
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      expect(screen.queryByRole("button", { name: /^Text, large · 5 × 1.5/ })).toBeNull();
      expect(staged(container, "posts")).toBeNull();
      const from = screen.getByRole("region", { name: "Add from phone board" });
      expect(within(from).getAllByRole("listitem")).toHaveLength(1);
      await userEvent.click(within(from).getByRole("button", { name: /^Add duplicate of / }));
      await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
      expect(data.save).not.toHaveBeenCalled();
      const [coll, f] = (data.createDraft as any).mock.calls[0];
      expect(coll).toBe("tiles");
      // phone 1 x 1.5 becomes 3 x 1.5 on the 12-column desktop grid, after the last desktop tile (30)
      expect(f).toMatchObject({
        type: "Text", layout_name: "desktop", layout: { desktop: { position: 40, size: "large", span: { cols: 3, rows: 1.5 } } },
        size: "large", position: 40, successor: "", pair: "posts", settings: { title: "Posts", feed: "posts" },
      });
      // the phone record is untouched
      expect(store.tiles.find((t) => t.id === "posts")!.layout).toEqual({ phone: { position: 4, size: "large", span: { cols: 1, rows: 1.5 } } });
    });

    test("Add all keeps the other board's order", async () => {
      store.tiles = store.tiles.map((t) => (t.id === "posts" || t.id === "works" ? onlyOn(t, "desktop") : t));
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Phone" }));
      const from = screen.getByRole("region", { name: "Add from desktop board" });
      await userEvent.click(within(from).getByRole("button", { name: "Add all (2)" }));
      await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(2));
      const calls = (data.createDraft as any).mock.calls;
      expect(calls.map((c: any) => c[1].pair)).toEqual(["works", "posts"]);
      expect(calls.map((c: any) => c[1].layout_name)).toEqual(["phone", "phone"]);
      expect(calls[1][1].layout.phone.position).toBeGreaterThan(calls[0][1].layout.phone.position);
    });
  });

  describe("Name tile: Show the duck hint", () => {
    test("unticking it drops the hint line on the stage at once and saves show_hint false", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Name and hidden duck/);
      expect(staged(container, "name").querySelector(".hint")).toBeTruthy();
      const box = within(insp).getByRole("checkbox", { name: "Show the duck hint" }) as HTMLInputElement;
      expect(box.checked).toBe(true);
      await userEvent.click(box);
      await waitFor(() => expect(staged(container, "name").querySelector(".hint")).toBeNull());
      expect(staged(container, "name").querySelector(".name-in")!.className).toContain("no-hint");
      expect(staged(container, "name").querySelector(".hide-duck")).toBeTruthy();
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(lastSave().settings.show_hint).toBe(false);
    });
  });

  describe("Name tile: Role line (2026-12-12)", () => {
    test("the field sits under Line; typing shows the bold line on the stage and saves role", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Name and hidden duck/);
      const boxes = within(insp).getAllByRole("textbox").map((b) => b.getAttribute("aria-label") ?? (b as HTMLInputElement).labels?.[0]?.textContent ?? "");
      const field = within(insp).getByLabelText("Role line") as HTMLInputElement;
      // owner 2026-12-12 ("the line should be a text box too"): Line and Role line are both text boxes
      expect(field.tagName).toBe("TEXTAREA");
      expect(within(insp).getByLabelText("Line").tagName).toBe("TEXTAREA");
      expect(boxes.findIndex((l) => l.startsWith("Role line"))).toBe(boxes.findIndex((l) => l.startsWith("Line")) + 1);
      expect(staged(container, "name").querySelector(".role")).toBeNull();
      await userEvent.type(field, "Graduate Research Assistant, Mahidol University");
      await waitFor(() => expect(staged(container, "name").querySelector(".role")!.textContent).toBe("Graduate Research Assistant, Mahidol University"));
      await saveNow();
      await waitFor(() => expect(lastSave().settings.role).toBe("Graduate Research Assistant, Mahidol University"));
    });
  });

  describe("Name tile: Show line and Show role line ticks (2026-12-12)", () => {
    test("unticking hides the line on the stage and saves false; the text stays; ticking again drops the key", async () => {
      store.tiles = store.tiles.map((t) => (t.id === "name" ? { ...t, settings: { ...t.settings, line: "My line", role: "My role" } } : t));
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Name and hidden duck/);
      const stage = () => staged(container, "name");
      await waitFor(() => expect(stage().querySelector(".role")!.textContent).toBe("My role"));
      const showRole = within(insp).getByRole("checkbox", { name: "Show role line" }) as HTMLInputElement;
      const showLine = within(insp).getByRole("checkbox", { name: "Show line" }) as HTMLInputElement;
      expect(showRole.checked && showLine.checked).toBe(true);
      await userEvent.click(showRole);
      await userEvent.click(showLine);
      await waitFor(() => expect(stage().querySelector(".role")).toBeNull());
      expect(stage().querySelector(".line")).toBeNull();
      expect((within(insp).getByLabelText("Role line") as HTMLInputElement).value).toBe("My role");
      await saveNow();
      await waitFor(() => expect(lastSave().settings).toMatchObject({ show_role: false, show_line: false, role: "My role", line: "My line" }));
      await userEvent.click(showRole);
      await waitFor(() => expect(stage().querySelector(".role")!.textContent).toBe("My role"));
      await saveNow();
      await waitFor(() => expect(lastSave().settings).not.toHaveProperty("show_role"));
    });
  });

  describe("list tile caps follow the span (spancaps.json)", () => {
    const showMax = (insp: HTMLElement) => {
      const sel = within(insp).getByRole("combobox", { name: "Items" }) as HTMLSelectElement;
      return Math.max(...[...sel.options].map((o) => Number(o.value)).filter((n) => n > 0));
    };

    test("Works 7x2 on desktop: Show goes to 8; a live resize moves the cap at once, before the save", async () => {
      // the Text "works" tile becomes a Works list tile, 7 x 2 on desktop, 2 x 1.5 on the phone
      store.tiles[2] = tile("works", "Works", { position: 30, size: "tall", span: { cols: 7, rows: 2 } }, { position: 2, size: "tall", span: { cols: 2, rows: 1.5 } });
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Works, tall · 7 × 2/);
      expect(showMax(insp)).toBe(8); // desktop 7x2: 8; phone 2x1.5: 2 -> the larger
      // the stage draws the 8 entries' plan: two columns, 3-line titles
      const ul = staged(container, "works").querySelector("ul.entries") as HTMLElement;
      expect(ul.className).toContain("c2-d");
      expect(ul.getAttribute("data-dn")).toBe("8");
      // shrink by drag: 3 columns x 2 rows holds 4 (1 column of 3-line titles); the Show list follows at once
      const edge = block(/^Works, tall · 7 × 2/).querySelector(".rs-e") as HTMLElement;
      fireEvent.pointerDown(edge, { button: 0, clientX: 600, clientY: 100, pointerId: 1 });
      fireEvent.pointerMove(edge, { clientX: 600 - 4 * 80, clientY: 100, pointerId: 1 });
      expect(block(/^Works, tall · 3 × 2/).querySelector(".resize-live")!.textContent).toBe("3 × 2");
      await waitFor(() => expect(showMax(insp)).toBe(4));
      expect(data.save).not.toHaveBeenCalled();
      expect(staged(container, "works").querySelector("ul.entries")!.getAttribute("data-dn")).toBe("4");
      fireEvent.pointerUp(edge, { pointerId: 1 });
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(showMax(insp)).toBe(4));
    });
  });

  describe("desktop: focus on the selected tile (owner 2026-12-06)", () => {
    test("Show tile scrolls the board to the tile; a mini preview sits in the inspector", async () => {
      const seen: Element[] = [];
      const proto = HTMLElement.prototype as any;
      const old = proto.scrollIntoView;
      proto.scrollIntoView = function (this: Element) { seen.push(this); };
      try {
        render(<Home route={home} />);
        await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
        const insp = await openTile(/^Text, large · 7 × 1.5/);
        expect(within(insp).getByRole("img", { name: /^Preview: Text/ })).toBeTruthy();
        // jsdom: every box is 0 × 0 at the top, so "Show tile" counts it as out of view
        // the scroll on select runs 60 ms after it (a timer): wait it out before counting
        await waitFor(() => expect(seen.length).toBeGreaterThan(0));
        const id = seen[0].getAttribute("data-tile-id");
        seen.length = 0;
        await userEvent.click(within(insp).getByRole("button", { name: "Show tile" }));
        expect(seen.map((e) => e.getAttribute("data-tile-id"))).toEqual([id]);
        expect(seen[0].classList.contains("tile-block")).toBe(true);
      } finally {
        proto.scrollIntoView = old;
      }
    });
  });

  describe("the board shows the inspector's fields before Save", () => {
    test("a new Text title shows on the stage at once", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Text, large · 7 × 1.5/);
      const title = within(insp).getByRole("textbox", { name: "Title" });
      await userEvent.clear(title);
      await userEvent.type(title, "Papers");
      await waitFor(() => expect(within(staged(container, "works")).getByText("Papers")).toBeTruthy());
      expect(data.save).not.toHaveBeenCalled();
    });

    test("a colour change shows on the stage at once", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Text, large · 5 × 1.5/);
      await userEvent.click(within(insp).getByRole("button", { name: "Navy" }));
      await waitFor(() => expect(staged(container, "posts").className).toContain("c-navy"));
      // one colour class per tile; no per-layout colour or darkness classes any more
      expect(staged(container, "posts").className.split(" ").filter((c) => /^(c|cp|dk)-/.test(c))).toEqual(["c-navy"]);
    });

    test("each board draws its own colour: yellow on desktop, navy on the phone", async () => {
      // one record per layout, each with its own colour: the Phone board draws the phone record's
      const posts = { title: "Posts", feed: "posts" };
      store.tiles.splice(3, 1, ...perLayout(store.tiles[3], { ...posts, colour: "yellow" }, { ...posts, colour: "navy" }));
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Phone" }));
      await waitFor(() => expect(staged(container, "posts-p").className).toContain("c-navy"));
      const cls = staged(container, "posts-p").className.split(" ");
      expect(cls).toContain("sp-large");
      expect(cls.filter((c) => /^(c|cp|dk)-/.test(c))).toEqual(["c-navy"]);
      // the board block takes the colour of the board on screen
      expect(container.querySelector('.tile-block[data-tile-id="posts-p"]')!.className).toContain("c-navy");
      await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
      await waitFor(() => expect(container.querySelector('.tile-block[data-tile-id="posts"]')!.className).toContain("c-yellow"));
    });

    test("the Desktop width switch draws the board at 1920 px", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      expect((container.querySelector(".board") as HTMLElement).dataset.width).toBe("1440");
      await userEvent.click(screen.getByRole("button", { name: "1920 px" }));
      expect((container.querySelector(".board") as HTMLElement).dataset.width).toBe("1920");
      expect((container.querySelector("iframe.stage-frame") as HTMLElement).style.width).toBe("1920px");
    });
  });

  describe("Photo tint strength and live tiles on the stage", () => {
    test("Tint strength shows only with the navy tint, and the stage draws it at once", async () => {
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^My photo, large · 7 × 2/);
      const strength = within(insp).getByRole("combobox", { name: "Tint strength" }) as HTMLSelectElement;
      expect(strength.value).toBe("");
      await userEvent.selectOptions(strength, "texture");
      await waitFor(() => expect(staged(container, "me").querySelector("img.ph-bleed")!.className).toBe("ph-img ph-bleed ph-tint ph-tint-texture"));
      await saveNow();
      await waitFor(() => expect(lastSave().settings).toMatchObject({ tint: "navy", tint_strength: "texture" }));
      // no tint: no strength (the field goes, and the setting with it); Save made a new inspector
      const again = await screen.findByRole("complementary", { name: /Tile settings/ });
      await userEvent.selectOptions(within(again).getByRole("combobox", { name: "Tint" }), "");
      expect(within(again).queryByRole("combobox", { name: "Tint strength" })).toBeNull();
      await saveNow();
      await waitFor(() => expect(lastSave().settings).not.toHaveProperty("tint_strength"));
    });

    test("Listening and Reading show now.json data (GET /api/now)", async () => {
      vi.spyOn(pb, "send").mockImplementation((async (path: string) => {
        if (path === "/api/now") return {
          listening: { data: { track: "Ceremony", artist: "QWER" } },
          reading: { data: { items: [{ href: "https://anilist.co/manga/1", image: "https://s4.anilist.co/a.jpg", title: "One Piece", meta: "Chapter 1200" }] } },
        };
        return { photos: [] };
      }) as any);
      store.tiles = [
        ...board(),
        tile("song", "Listening", { position: 50, size: "wide" }, { position: 50, size: "wide" }),
        tile("manga", "Reading", { position: 60, size: "wide" }, { position: 60, size: "wide" }),
      ];
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      await waitFor(() => expect(staged(container, "song").textContent).toContain("Ceremony, QWER"));
      const manga = staged(container, "manga");
      expect(manga.querySelector(".cov")!.className).toContain("is-filled");
      expect(within(manga).getByText("One Piece")).toBeTruthy();
      expect(manga.querySelector(".cover img")!.getAttribute("src")).toBe("https://s4.anilist.co/a.jpg");
    });

    test("a stored tile type the registry lacks: the board still loads and lists it as \"Unknown type\"", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { narrow } = await import("../src/records");
      const raw = { id: "bogus", collectionId: "", collectionName: "tiles", type: "Bogus", size: "small", position: 70, settings: {} };
      expect(narrow("tiles", raw).id).toBe("bogus"); // kept, not thrown
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('unknown tile type "Bogus"'));
      warn.mockRestore();
      store.tiles = [...board(), tile("bogus", "Bogus", { position: 70, size: "small" }, { position: 70, size: "small" })];
      const { container } = render(<Home route={home} />);
      const card = await screen.findByRole("link", { name: "Unknown type: Bogus" });
      expect(card.getAttribute("href")).toBe("#/home/tile/bogus");
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      await waitFor(() => expect(staged(container, "posts")).toBeTruthy()); // the rest of the board draws
      cleanup();
      // the link opens it in the inspector, which offers Remove
      render(<Home route={{ ...home, params: ["tile", "bogus"] }} />);
      await screen.findByText("Unknown tile type “Bogus”. Remove this tile.");
      expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
    });
  });

  describe("top bar strip (decisions.md \"Top bar follows the first block\")", () => {
    test("the strip above the board takes the first tile's colour in each layout", async () => {
      (store.tiles[0] as any).settings = { colour: "navy" };
      render(<Home route={home} />);
      expect(await screen.findByRole("img", { name: /Top bar on the desktop site: navy/ })).toBeTruthy();
      await userEvent.click(await screen.findByRole("button", { name: "Phone" }));
      expect(await screen.findByRole("img", { name: /Top bar on the phone site: navy/ })).toBeTruthy();
      cleanup();
      store.tiles.splice(0, 1, ...perLayout(store.tiles[0], { colour: "yellow" }, { colour: "white" }));
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Phone" }));
      expect(await screen.findByRole("img", { name: /Top bar on the phone site: white/ })).toBeTruthy();
    });
  });
});

describe("home-round2", () => {
  /** Home board, tile round 2: Show count per size, the FeaturedPaper picker and headline, warnings, no gaps. */
  beforeEach(() => resetStore({ lists: (c) => (c === "works" ? store.works : undefined) }));

  /** Q3: no Save button; Ctrl+S saves what waits at once (the autosave would after 800 ms). */
  const saveNow = async () => { await userEvent.keyboard("{Control>}s{/Control}"); await new Promise((r) => setTimeout(r, 10)); };

  const NOW = new Date("2026-12-03T12:00:00Z");

  function tile(id: string, type: string, size: string, position: number, settings: Record<string, unknown> = {}): TileRec {
    const base = { type, size, position, settings, label_mm: "", show_from: "", show_until: "", successor: "" };
    return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  }
  function work(id: string, title: string, extra: Record<string, unknown> = {}, flags: Record<string, unknown> = {}): WorkRec {
    const base = { title, short_title: "", date: "2025-01-01 00:00:00.000Z", render: true, ...extra };
    return { id, collectionId: "", collectionName: "works", ...base, pending: false, unpublish: false, published: structuredClone(base), ...flags } as unknown as WorkRec;
  }

  const home = { screen: "home" as const, params: [] };

  beforeEach(() => {
    store.works = [
      work("w1", "Incidence and Prognosis of Apparent Treatment-Resistant Hypertension: A Multi-State Analysis", { date: "2026-02-01 00:00:00.000Z" }),
      work("w2", "Factors Associated with New-Onset Atrial Fibrillation", { short_title: "Atrial fibrillation" }),
      work("hidden", "A hidden work", { render: false }),
      work("gone", "A work marked for removal", {}, { unpublish: true, pending: true }),
    ];
    store.tiles = [
      tile("name", "Name", "large", 10),
      tile("works", "Works", "tall", 20),
      tile("posts", "Posts", "tall", 30),
      tile("fp", "FeaturedPaper", "small", 40, { work: "w2", headline: "Atrial fibrillation" }),
      tile("duck", "Duck", "small", 50),
      tile("listen", "Listening", "wide", 60),
    ];
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  async function openTile(name: RegExp) {
    await userEvent.click(await screen.findByRole("button", { name }));
    return screen.findByRole("complementary", { name: /Tile settings/ });
  }

  describe("Show count", () => {
    test("offers 1 to the size's maximum, and empty for all that fit", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Posts, tall/);
      const show = within(insp).getByLabelText("Items") as HTMLSelectElement;
      // tile templates: the inspector edits the tile's own layout (an older record: the board in view, Desktop 5)
      expect([...show.options].map((o) => o.value)).toEqual(["", "1", "2", "3", "4", "5"]);
      expect(show.options[0].textContent).toBe("All that fit (5)");
      expect(within(insp).getByText(/Now shows 5 on the desktop board/)).toBeTruthy();
      await userEvent.selectOptions(show, "4");
      expect(within(insp).getByText(/Now shows 4 on the desktop board/)).toBeTruthy();
      await userEvent.selectOptions(show, "2");
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect((data.save as any).mock.calls.at(-1)[2].settings).toMatchObject({ count: 2 });
    });

    test("the options follow the picked size; a count above the maximum warns", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Works, tall/);
      expect([...(within(insp).getByLabelText("Items") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["", "1", "2", "3"]);
      await userEvent.click(within(insp).getByRole("button", { name: "Large" }));
      expect([...(within(insp).getByLabelText("Items") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["", "1", "2", "3", "4", "5", "6"]);
      await userEvent.selectOptions(within(insp).getByLabelText("Items"), "4");
      // 4 fits the desktop maximum (6): no warning
      expect(within(insp).queryByText(/but the tile holds/)).toBeNull();
      await userEvent.click(within(insp).getByRole("button", { name: "Small" }));
      // desktop small holds 1: Show 4 is above it
      expect(within(insp).getByText(/Items is 4, but the tile holds 1\. The site shows 1 on desktop\./)).toBeTruthy();
    });

    test("tiles without a list have no Show control", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Listening, wide/);
      expect(within(insp).queryByLabelText("Items")).toBeNull();
    });
  });

  describe("FeaturedPaper", () => {
    test("headlineFor: short title, else the title cut at a word", () => {
      expect(headlineFor(store.works[1])).toBe("Atrial fibrillation");
      const h = headlineFor(store.works[0]);
      expect(h.endsWith("…")).toBe(true);
      expect(h.length).toBeLessThanOrEqual(48);
      expect(String(store.works[0].title).startsWith(h.slice(0, -1))).toBe(true);
    });

    test("the picker lists works that stay on the site; picking one prefills an empty headline", async () => {
      store.tiles.find((t) => t.id === "fp")!.settings = { work: "w2", headline: "" };
      render(<Home route={home} />);
      const insp = await openTile(/^Featured paper, small/);
      const headline = within(insp).getByLabelText("Headline") as HTMLInputElement;
      expect(headline.value).toBe("Atrial fibrillation"); // prefilled on open
      const pick = within(insp).getByLabelText("Work") as HTMLSelectElement;
      const values = [...pick.options].map((o) => o.value);
      expect(values).toContain("w1");
      expect(values).toContain("hidden");
      expect(values).not.toContain("gone");
      await userEvent.clear(headline);
      await userEvent.selectOptions(pick, "w1");
      expect((within(insp).getByLabelText("Headline") as HTMLInputElement).value).toMatch(/^Incidence and Prognosis.*…$/);
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      const saved = (data.save as any).mock.calls.at(-1)[2].settings;
      expect(saved.work).toBe("w1");
      expect(saved.headline).toMatch(/^Incidence and Prognosis/);
    });

    test("a typed headline is kept when the work changes", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^Featured paper, small/);
      await userEvent.selectOptions(within(insp).getByLabelText("Work"), "w1");
      expect((within(insp).getByLabelText("Headline") as HTMLInputElement).value).toBe("Atrial fibrillation");
    });

    test("warnings for a removed or missing work, and the board leaves the tile out", async () => {
      const t = (w: string) => ({ ...store.tiles.find((x) => x.id === "fp")!, settings: { work: w } }) as TileRec;
      // the render flag is retired: an old render=false work still shows (every work has a page)
      expect(tileWarnings(t("hidden"), store.works, "Featured paper")).toEqual([]);
      expect(tileWarnings(t("gone"), store.works, "Featured paper")[0]).toMatch(/marked for removal/);
      expect(tileWarnings(t("nope"), store.works, "Featured paper")[0]).toMatch(/the work was deleted/);
      expect(tileWarnings(t("w1"), store.works, "Featured paper")).toEqual([]);
      const draft = work("draft", "A draft", {}, { published: null, pending: true });
      expect(tileWarnings(t("draft"), [...store.works, draft], "Featured paper")[0]).toMatch(/is not live/);

      store.tiles.find((x) => x.id === "fp")!.settings = { work: "gone" };
      const { container } = render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck/ });
      expect((await screen.findAllByText(/marked for removal/)).length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: /^Featured paper, small/ })).toBeNull();
      // the site leaves the tile out, so the preview shows the hole it leaves
      expect(holes(store.tiles as TileRec[], 4, NOW, store.works as WorkRec[]).length).toBe(1);
      expect(container.querySelectorAll(".board .hole").length).toBeGreaterThan(0);
    });

    test("a long headline warns that the small tile cuts it", () => {
      const t = { ...store.tiles.find((x) => x.id === "fp")!, settings: { work: "w1", headline: "x".repeat(60) } } as TileRec;
      expect(tileWarnings(t, store.works, "Featured paper")[0]).toMatch(/60 characters/);
    });
  });

  describe("no gaps", () => {
    test("the board preview has gap 0, as the site", () => {
      const css = readFileSync(resolve(__dirname, "../src/screens/Home/home.css"), "utf-8");
      const board = css.match(/\n\.board \{([^}]*)\}/)![1];
      expect(board).toMatch(/\bgap: 0;/);
    });

    test("the admin page allows content under the safe-area insets", () => {
      const html = readFileSync(resolve(__dirname, "../index.html"), "utf-8");
      expect(html).toMatch(/viewport-fit=cover/);
      const css = readFileSync(resolve(__dirname, "../src/styles.css"), "utf-8");
      expect(css).toMatch(/\.fab \{ position: fixed; bottom: max\(1rem, var\(--safe-b\)\); right: max\(1rem, var\(--safe-r\)\);/);
    });
  });
});

describe("home-round3", () => {
  /**
   * Home board, tile round 3: a separate arrangement per layout. The Phone / Desktop
   * switch picks the layout that drag, Move and Size change; "Copy this arrangement
   * to the other layout"; the inspector names the size per layout. In-memory data layer.
   */
  beforeEach(() => resetStore({ lists: (c) => (c === "works" ? [] : undefined) }));

  /** Q3: no Save button; Ctrl+S saves what waits at once (the autosave would after 800 ms). */
  const saveNow = async () => { await userEvent.keyboard("{Control>}s{/Control}"); await new Promise((r) => setTimeout(r, 10)); };

  const NOW = new Date("2026-12-03T12:00:00Z");
  type Slot = { position: number; size: string };

  /** A record of one layout (tile templates): layout_name, one slot, size and position mirror it. */
  function one(id: string, type: string, lay: "desktop" | "phone", slot: Slot, settings: Record<string, unknown> = {}, pair = ""): TileRec {
    const base = {
      type, size: slot.size, position: slot.position, layout_name: lay, layout: { [lay]: slot }, settings, pair,
      label_mm: "", show_from: "", show_until: "", successor: "",
    };
    return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  }
  /** A desktop record `id` and its phone counterpart `id-p` (pair = id). */
  function tile(id: string, type: string, desktop: Slot, phone: Slot, settings: Record<string, unknown> = {}): TileRec[] {
    return [one(id, type, "desktop", desktop, settings), one(`${id}-p`, type, "phone", phone, structuredClone(settings), id)];
  }

  const home = { screen: "home" as const, params: [] };

  // desktop: Name large, Works small, Posts small, Clock wide -> 4 x 2, no hole
  // phone:   Posts small, Clock small, Name wide, Works wide   -> 2 x 3, no hole
  function board(): TileRec[] {
    return [
      ...tile("name", "Name", { position: 1, size: "large" }, { position: 3, size: "wide" }),
      ...tile("works", "Works", { position: 2, size: "small" }, { position: 4, size: "wide" }),
      ...tile("posts", "Posts", { position: 3, size: "small" }, { position: 1, size: "small" }, { count: 2 }),
      ...tile("clock", "Clock", { position: 4, size: "wide" }, { position: 2, size: "small" }),
    ];
  }

  beforeEach(() => {
    store.tiles = board();
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  const blocks = () => screen.getAllByRole("button", { name: /, (small|wide|tall|large)/ }).map((b) => b.getAttribute("aria-label")!.split(",").slice(0, 2).join(","));
  async function openTile(name: RegExp) {
    await userEvent.click(await screen.findByRole("button", { name }));
    return screen.findByRole("complementary", { name: /Tile settings/ });
  }
  const toPhone = () => userEvent.click(screen.getByRole("button", { name: "Phone" }));
  const rec = (id: string) => store.tiles.find((x) => x.id === id)!;

  describe("layout helpers", () => {
    test("each width places its own records, order and sizes; no holes in either", () => {
      const t = board();
      expect(layout(t, 4, NOW).places.map((p) => `${p.tile.id}:${p.tile.size}`)).toEqual(["name:large", "works:small", "posts:small", "clock:wide"]);
      expect(layout(t, 2, NOW).places.map((p) => `${p.tile.id}:${p.tile.size}`)).toEqual(["posts-p:small", "clock-p:small", "name-p:wide", "works-p:wide"]);
      expect(holes(t, 4, NOW)).toEqual([]);
      expect(holes(t, 2, NOW)).toEqual([]);
    });

    test("movable and swapPositions use the layout's records and positions", () => {
      const t = board();
      expect(movable(t, "phone").map((x) => x.id)).toEqual(["posts-p", "clock-p", "name-p", "works-p"]);
      expect(movable(t, "desktop").map((x) => x.id)).toEqual(["name", "works", "posts", "clock"]);
      expect(swapPositions(rec("posts-p"), rec("clock-p"), 1, "phone")).toEqual([2, 1]);
      expect(swapPositions(rec("posts"), rec("clock"), 1, "desktop")).toEqual([4, 3]);
    });

    test("copyArrangement moves each counterpart to this layout's place and shape", () => {
      const t = board();
      const toPhone = copyArrangement(t, "desktop");
      expect(toPhone.creates).toEqual([]);
      expect(toPhone.updates.map((c) => c.id)).toEqual(["name-p", "works-p", "posts-p", "clock-p"]);
      expect(toPhone.updates[0].fields).toEqual({ layout_name: "phone", layout: { phone: { position: 1, size: "large" } }, size: "large", position: 1 });
      const toDesk = copyArrangement(t, "phone");
      const name = toDesk.updates.find((c) => c.id === "name")!.fields;
      expect(name.layout).toEqual({ desktop: { position: 3, size: "wide" } });
      expect(name.size).toBe("wide");
      expect(name.position).toBe(3);
      // equal places: nothing to copy
      const same = t.map((x) => (x.layout_name === "phone" ? merged(x, { layout: { phone: rec(x.pair!).layout!.desktop } }) : x));
      expect(copyArrangement(same, "desktop")).toEqual({ updates: [], creates: [] });
    });
  });

  describe("Home board (round 3, one record per layout)", () => {
    test("the switch shows each layout's order and sizes", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck, large/ });
      expect(blocks()).toEqual(["Name and hidden duck, large", "Works, small", "Posts, small", "Clock, wide"]);
      await toPhone();
      expect(blocks()).toEqual(["Posts, small", "Clock, small", "Name and hidden duck, wide", "Works, wide"]);
      expect(screen.getByRole("button", { name: "Phone" }).getAttribute("aria-pressed")).toBe("true");
    });

    test("Size at Phone width changes the phone record only", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Posts/ });
      await toPhone();
      const insp = await openTile(/^Clock, small/);
      expect(within(insp).getByText("Size on Phone")).toBeTruthy();
      expect(within(insp).getByText(/^On the phone board only\./)).toBeTruthy();
      await userEvent.click(within(insp).getByRole("button", { name: "Tall" }));
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(1));
      const [, id, f] = (data.save as any).mock.calls[0];
      expect(id).toBe("clock-p");
      expect(f.layout).toEqual({ phone: { position: 2, size: "tall" } });
      expect(f.layout_name).toBe("phone");
      expect(f.size).toBe("tall");
      expect(f.position).toBe(2);
      expect(rec("clock").layout).toEqual({ desktop: { position: 4, size: "wide" } }); // desktop untouched
    });

    test("Move at Phone width reorders the phone records only", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Posts/ });
      await toPhone();
      const insp = await openTile(/^Posts, small/);
      expect(within(insp).getByText("Order on Phone")).toBeTruthy();
      expect((within(insp).getByRole("button", { name: "Move earlier" }) as HTMLButtonElement).disabled).toBe(true);
      await userEvent.click(within(insp).getByRole("button", { name: "Move later" }));
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(2));
      expect(rec("posts-p").layout.phone.position).toBe(2);
      expect(rec("clock-p").layout.phone.position).toBe(1);
      expect(rec("posts").layout.desktop.position).toBe(3); // desktop untouched
      expect(rec("posts").position).toBe(3);
    });

    test("drag at Desktop width swaps the desktop records only", async () => {
      render(<Home route={home} />);
      const clock = await screen.findByRole("button", { name: /^Clock/ });
      const works = screen.getByRole("button", { name: /^Works/ });
      const dt = { setData: () => {}, getData: () => "clock", effectAllowed: "", dropEffect: "" };
      fireEvent.dragStart(clock, { dataTransfer: dt });
      fireEvent.dragOver(works, { dataTransfer: dt });
      fireEvent.drop(works, { dataTransfer: dt });
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(2));
      expect(rec("clock").layout.desktop.position).toBe(2);
      expect(rec("works").layout.desktop.position).toBe(4);
      expect(rec("clock-p").layout.phone.position).toBe(2);
      expect(rec("works-p").layout.phone.position).toBe(4);
    });

    test("Copy this arrangement to the other layout", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Posts/ });
      expect(screen.getByText("4 tile(s) move on the phone board.")).toBeTruthy();
      await userEvent.click(screen.getByRole("button", { name: "Duplicate board to phone" }));
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(4));
      expect(data.createDraft).not.toHaveBeenCalled();
      for (const t of store.tiles.filter((x) => x.layout_name === "phone")) expect(t.layout.phone).toEqual(rec(t.pair).layout.desktop);
      await toPhone();
      await waitFor(() => expect(blocks()).toEqual(["Name and hidden duck, large", "Works, small", "Posts, small", "Clock, wide"]));
      expect(screen.getByText("The desktop board has the same order.")).toBeTruthy();
      expect((screen.getByRole("button", { name: "Duplicate board to desktop" }) as HTMLButtonElement).disabled).toBe(true);
    });

    test("Show: up to the tile's own maximum, with the count of its layout", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Posts/ });
      let insp = await openTile(/^Posts, small/);
      // Posts small: desktop holds 2
      expect(within(insp).getByText(/Now shows 2 on the desktop board/)).toBeTruthy();
      expect([...(within(insp).getByLabelText("Items") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["", "1", "2"]);
      // the phone record (small: phone holds 1)
      await toPhone();
      insp = await screen.findByRole("complementary", { name: /Tile settings/ });
      await waitFor(() => expect(within(insp).getByText(/Now shows 1 on the phone board/)).toBeTruthy());
      // switching boards selected the Posts counterpart; its stored Show 2 is above the phone maximum
      expect(within(insp).getByRole("heading", { name: "Posts" })).toBeTruthy();
      expect([...(within(insp).getByLabelText("Items") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["All that fit (1)", "1", "2 (too many for this shape)"]);
    });
  });
});

describe("home-v3", () => {
  /**
   * Home board, v3 "OsloMet pass": the board in grid cells with free spans, empty areas,
   * per-layout colours, Copy arrangement with spans, the inspector's Shape and
   * Colour (desktop) / Colour (phone) controls, and the Photo and Text forms. In-memory data layer.
   */
  beforeEach(() => resetStore({ lists: (c) => (c === "works" ? [{ id: "w1", title: "Resistant hypertension in Thailand", date: "2026-01-01", published: {} }] : c === "files" ? store.files : c === "settings" ? BURMESE_ON : undefined) }));

  /** Q3: no Save button; Ctrl+S saves what waits at once (the autosave would after 800 ms). */
  const saveNow = async () => { await userEvent.keyboard("{Control>}s{/Control}"); await new Promise((r) => setTimeout(r, 10)); };

  const NOW = new Date("2026-12-03T12:00:00Z");

  /** The tile as the board's stage (the site look-alike in the iframe) draws it. */
  function staged(container: Element, id: string): HTMLElement {
    const doc = (container.querySelector("iframe.stage-frame") as HTMLIFrameElement).contentDocument!;
    return doc.querySelector(`[data-tile-id="${id}"]`) as HTMLElement;
  }
  type Span = { cols: number; rows: number };
  type Slot = { position: number; size: string; span?: Span };

  function tile(id: string, type: string, desktop: Slot, phone: Slot, settings: Record<string, unknown> = {}): TileRec {
    const base = {
      type, size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings,
      label_mm: "", show_from: "", show_until: "", successor: "",
    };
    return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  }

  const home = { screen: "home" as const, params: [] };

  /**
   * Tile templates: each two-layout tile as two records of one layout each, as the split migration
   * makes them: `id` on desktop, `id-p` on the phone (pair = id); the phone record of a tile in
   * PHONE_COLOUR has that colour.
   */
  const PHONE_COLOUR: Record<string, string> = { posts: "white" };
  function split(ts: TileRec[]): TileRec[] {
    return ts.flatMap((t) => (["desktop", "phone"] as const).map((lay) => {
      const rest = (t.settings ?? {}) as Record<string, unknown>;
      const settings = lay === "phone" && PHONE_COLOUR[t.id] ? { ...rest, colour: PHONE_COLOUR[t.id] } : rest;
      const slot = t.layout![lay]!;
      const base = {
        type: t.type, size: slot.size, position: slot.position, layout_name: lay, layout: { [lay]: slot }, settings,
        label_mm: "", show_from: "", show_until: "", successor: "", pair: lay === "phone" ? t.id : "",
      };
      return { id: lay === "phone" ? `${t.id}-p` : t.id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
    }));
  }

  /**
   * desktop (12 grid columns): name 5x2 | me 7x2 ; works 7x1.5 | posts 5x1.5 -> 12 x 7 grid rows, full
   * phone (2 columns): name 2x2 ; works 2x1.5 ; posts 1x1.5 | me 1x1.5   -> 2 x 10 grid rows, full
   */
  function board(): TileRec[] {
    return [
      tile("name", "Name", { position: 10, size: "large", span: { cols: 5, rows: 2 } }, { position: 1, size: "large", span: { cols: 2, rows: 2 } }),
      tile("me", "MyPhoto", { position: 20, size: "large", span: { cols: 7, rows: 2 } }, { position: 5, size: "small", span: { cols: 1, rows: 1.5 } },
        { src: "/docs/home/me.webp", alt: "", tint: "navy", focus: "50% 38%" }),
      tile("works", "Text", { position: 30, size: "large", span: { cols: 7, rows: 1.5 } }, { position: 2, size: "large", span: { cols: 2, rows: 1.5 } },
        { title: "Works", text: "{count} papers", feed: "works", href: "/works/", colour: "white" }),
      tile("posts", "Text", { position: 40, size: "large", span: { cols: 5, rows: 1.5 } }, { position: 4, size: "large", span: { cols: 1, rows: 1.5 } },
        { title: "Posts", feed: "posts", colour: "yellow" }),
    ];
  }
  const files = () => [
    { id: "f1", collectionId: "files", collectionName: "files", path: "/docs/home/me.webp", file: "me_abc.webp", pending: true, published: null, unpublish: false },
    { id: "f2", collectionId: "files", collectionName: "files", path: "/docs/home/leaf.webp", file: "leaf_x.webp", pending: false, published: { path: "/docs/home/leaf.webp" }, unpublish: false },
    { id: "f3", collectionId: "files", collectionName: "files", path: "/docs/cv.pdf", file: "cv.pdf", pending: false, published: {}, unpublish: false },
  ] as unknown as FileRec[];

  beforeEach(() => {
    store.tiles = board();
    store.files = files();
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
  const lastSave = () => (data.save as any).mock.calls.at(-1)[2];

  // ------------------------------------------------------------------ layout model

  /** Tile templates step 4: "+ Add a tile" opens the gallery (the panel beside the board on desktop). */
  async function openGallery() {
    await userEvent.click(await screen.findByRole("button", { name: "+ Add tile" }));
    return screen.findByRole("region", { name: "Add tile" });
  }

  describe("v3 layout model", () => {
    test("spans place tiles in grid cells at both widths, with no empty area", () => {
      const d = layout(board(), 4, NOW);
      expect(d.cols).toBe(12);
      expect(d.places.map((p) => [p.tile.id, p.row, p.col, p.w, p.h])).toEqual([
        ["name", 0, 0, 5, 4], ["me", 0, 5, 7, 4], ["works", 4, 0, 7, 3], ["posts", 4, 7, 5, 3],
      ]);
      expect(d.holes).toEqual([]);
      const p = layout(board(), 2, NOW);
      expect(p.cols).toBe(2);
      expect(p.places.map((x) => [x.tile.id, x.row, x.col, x.w, x.h])).toEqual([
        ["name", 0, 0, 2, 4], ["works", 4, 0, 2, 3], ["posts", 7, 0, 1, 3], ["me", 7, 1, 1, 3],
      ]);
      expect(p.holes).toEqual([]);
    });

    test("a narrower tile leaves one empty area, covered by rectangles", () => {
      const t = board().map((x) => (x.id === "posts" ? merged(x, { layout: { ...x.layout, desktop: { ...x.layout!.desktop, span: { cols: 4, rows: 1 } } } }) : x));
      // posts 4 x 1 at row 4: an L-shaped area right of it and below it
      const h = holes(t, 4, NOW);
      expect(h).toHaveLength(1);
      expect(h[0]).toMatchObject({ row: 4, col: 11, cells: 7 });
      expect(h[0].rects.reduce((n, r) => n + r.w * r.h, 0)).toBe(7);
      // two separate gaps are two areas
      expect(holeAreas([[true, false, true], [true, true, true], [false, false, true]]).map((a) => a.cells)).toEqual([1, 2]);
    });

    test("withSlot keeps both spans; span: undefined drops one", () => {
      const me = board()[1];
      const moved = withSlot(me, "desktop", { position: 99 });
      expect(moved.desktop).toEqual({ position: 99, size: "large", span: { cols: 7, rows: 2 } });
      expect(moved.phone!.span).toEqual({ cols: 1, rows: 1.5 });
      expect(withSlot(me, "phone", { span: undefined }).phone).toEqual({ position: 5, size: "small" });
      // tile templates: a record of one layout keeps its one slot
      const mine = split(board())[3]; // me-p
      expect(withSlot(mine, "phone", { position: 3 })).toEqual({ phone: { position: 3, size: "small", span: { cols: 1, rows: 1.5 } } });
    });

    test("copyArrangement carries the span, converting columns between the grids", () => {
      expect(spanFor({ cols: 7, rows: 2 }, "phone")).toEqual({ cols: 2, rows: 2 });
      expect(spanFor({ cols: 5, rows: 1.5 }, "phone")).toEqual({ cols: 1, rows: 1.5 });
      expect(spanFor({ cols: 1, rows: 1 }, "desktop")).toEqual({ cols: 3, rows: 1 });
      expect(spanFor({ cols: 2, rows: 6 }, "desktop")).toEqual({ cols: 6, rows: 6 });
      // tile templates: the phone counterpart (me-p) moves to the desktop place, its span converted
      const c = copyArrangement(split(board()), "desktop");
      expect(c.creates).toEqual([]);
      const me = c.updates.find((x) => x.id === "me-p")!;
      expect(me.fields.layout).toEqual({ phone: { position: 20, size: "large", span: { cols: 2, rows: 2 } } });
      expect(me.fields.layout_name).toBe("phone");
      // a tile without a span copies without one
      const plain = split([tile("a", "Clock", { position: 1, size: "small" }, { position: 2, size: "wide", span: { cols: 2, rows: 1 } })]);
      expect(copyArrangement(plain, "desktop").updates[0]).toEqual({ id: "a-p", fields: { layout_name: "phone", layout: { phone: { position: 1, size: "small" } }, size: "small", position: 1 } });
      expect(copyArrangement(plain, "phone").updates[0].fields.layout).toEqual({ desktop: { position: 2, size: "wide", span: { cols: 6, rows: 1 } } });
    });

    test("Photo and Text: many allowed, own settings never listed as raw fields", () => {
      expect(addable(board())).toEqual(expect.arrayContaining(["MyPhoto", "Unsplash", "Text"]));
      expect(fieldsFor("MyPhoto", { src: "/x.webp", alt: "", tint: "navy", caption: "c", caption_href: "", focus: "50% 50%" })).toEqual([]);
      expect(fieldsFor("Unsplash", { source: "unsplash", user_url: "", photo_url: "", style: "instant" })).toEqual([]);
      expect(fieldsFor("Text", { title: "t", text: "x", href: "/", title_href: "/a/", text_href: "tel:+1 234", link_on: "tile", feed: "works", work: "w", headline: "h", more: "m" })).toEqual([]);
      expect(fieldsFor("Watching", { view: "big" }).map((f) => f.key)).not.toContain("view");
    });

    test("preview line and photo helpers", () => {
      const [, me, works, posts] = board();
      expect(previewLine(works)).toBe("Works");
      expect(previewLine(posts)).toBe("Posts");
      expect(previewLine(merged(works, { settings: { text: "A **bold** [link](/x/) here" } }))).toBe("A bold link here");
      expect(previewLine(merged(works, { settings: {} }))).toBe("Blank tile");
      expect(previewLine(me)).toBe("");
      expect(photoUrl("/docs/home/me.webp", files())).toContain("/api/files/files/f1/me_abc.webp");
      expect(photoUrl("https://example.org/a.jpg", files())).toBe("https://example.org/a.jpg");
      expect(imageFiles(files()).map((f) => f.id)).toEqual(["f2", "f1"]);
      expect(freeHomePath("Me.JPG", files())).toBe("/docs/home/me_2.webp");
      expect(freeHomePath("new one.png", files())).toBe("/docs/home/new_one.webp");
    });

    test("media library: a Photo tile is a use of its file (not site code)", () => {
      const d: LibraryData = { files: files() as any, posts: [], pages: [], works: [], tiles: board() as any, redirects: [], profile: [], settings: [], cv_entries: [], blood_centres: [], researchers: [], institutions: [] };
      const me = buildLibrary(d).find((i) => i.path === "/docs/home/me.webp")!;
      expect(me.usedBy).toEqual([expect.objectContaining({ coll: "tiles", id: "me", label: "Tile: My photo", where: "Photo tile image" })]);
      expect(me.owner).toBe("tile");
      expect(me.usedBy.some((u) => u.label === "Site code")).toBe(false);
    });
  });

  // ------------------------------------------------------------------ screen

  describe("Home board v3", () => {
    test("the board draws grid cells: 12 columns on Desktop, 2 on Phone; Text and Photo previews", async () => {
      store.tiles = split(board());
      const { container } = render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck/ });
      await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
      const b = container.querySelector(".board") as HTMLElement;
      expect(b.dataset.cols).toBe("12");
      const me = screen.getByRole("button", { name: /^My photo, large · 7 × 2/ }) as HTMLElement;
      expect(me.style.gridColumn).toBe("6 / span 7");
      expect(me.style.gridRow).toBe("1 / span 4");
      expect(me.className).toContain("c-navy");
      const meStage = staged(container, me.dataset.tileId!);
      expect(meStage.className).toContain("t-Photo");
      expect(meStage.style.gridColumn).toBe("6 / span 7");
      expect(meStage.querySelector("img.ph-bleed")!.getAttribute("src")).toContain("me_abc.webp");
      const works = screen.getByRole("button", { name: /^Text, large · 7 × 1.5/ }) as HTMLElement;
      expect(works.className).toContain("c-white");
      const worksStage = staged(container, works.dataset.tileId!);
      expect(worksStage.className).toContain("c-white");
      expect(within(worksStage).getByText("Works")).toBeTruthy();
      // Posts: yellow on desktop, white on the phone
      expect(screen.getByRole("button", { name: /^Text, large · 5 × 1.5/ }).className).toContain("c-yellow");
      await userEvent.click(screen.getByRole("button", { name: "Phone" }));
      await waitFor(() => expect((container.querySelector(".board") as HTMLElement).dataset.cols).toBe("2"));
      expect(screen.getByRole("button", { name: /^Text, large · 1 × 1.5/ }).className).toContain("c-white");
      expect(container.querySelectorAll(".hole")).toHaveLength(0);
    });

    test("one Empty label per empty area, and the warning counts areas", async () => {
      store.tiles = board().map((x) => (x.id === "posts" ? merged(x, { layout: { ...x.layout, desktop: { ...x.layout!.desktop, span: { cols: 4, rows: 1 } } } }) : x));
      const { container } = render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck/ });
      await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
      expect(container.querySelectorAll(".hole").length).toBeGreaterThan(1); // an L shape: more than one rectangle
      expect(container.querySelectorAll(".hole-first")).toHaveLength(1);
      expect([...container.querySelectorAll(".hole")].filter((h) => h.textContent === "Gap")).toHaveLength(1);
      expect(screen.getByText(/Gaps: 0 gaps on the phone board, 1 gap on the desktop board/)).toBeTruthy();
    });

    test("Shape: Width and Height set this layout's span; the other span stays; reset drops it", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck/ });
      await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Name and hidden duck/);
      expect(within(insp).getByText("Shape on Desktop")).toBeTruthy();
      const width = within(insp).getByRole("combobox", { name: /Width/ }) as HTMLSelectElement;
      const height = within(insp).getByRole("combobox", { name: /Height/ }) as HTMLSelectElement;
      expect(width.options).toHaveLength(12);
      expect(height.options).toHaveLength(12);
      expect(width.value).toBe("5");
      await userEvent.selectOptions(width, "6");
      await userEvent.selectOptions(height, "1.5");
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      // tile templates: the inspector writes the record's one slot (an older record: the board in view)
      expect(lastSave().layout).toEqual({ desktop: { position: 10, size: "large", span: { cols: 6, rows: 1.5 } } });
      expect(lastSave().layout_name).toBe("desktop");
      const again = await screen.findByRole("complementary", { name: /Tile settings/ });
      await userEvent.click(within(again).getByRole("button", { name: "Use the size's shape" }));
      expect((within(again).getByRole("combobox", { name: /Width/ }) as HTMLSelectElement).value).toBe("6"); // large = 6 x 2
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(lastSave().layout).toEqual({ desktop: { position: 10, size: "large" } });
    });

    test("Shape on Phone offers 2 columns; Move keeps the spans", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck/ });
      await userEvent.click(screen.getByRole("button", { name: "Phone" }));
      const insp = await openTile(/^My photo/);
      expect((within(insp).getByRole("combobox", { name: /Width/ }) as HTMLSelectElement).options).toHaveLength(2);
      await userEvent.click(within(insp).getByRole("button", { name: "Move earlier" }));
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      const me = store.tiles.find((t) => t.id === "me")!;
      expect(me.layout.phone).toEqual({ position: 4, size: "small", span: { cols: 1, rows: 1.5 } });
      expect(me.layout.desktop.span).toEqual({ cols: 7, rows: 2 });
    });

    test("Copy this arrangement copies spans and says how columns convert", async () => {
      store.tiles = split(board());
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck/ });
      await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
      expect(screen.getByText(/A shape 6 or more columns wide becomes full width/)).toBeTruthy();
      await userEvent.click(screen.getByRole("button", { name: "Duplicate board to phone" }));
      await waitFor(() => expect(data.save).toHaveBeenCalledTimes(4));
      const t = (id: string) => store.tiles.find((x) => x.id === id)!;
      expect(t("me-p").layout).toEqual({ phone: { position: 20, size: "large", span: { cols: 2, rows: 2 } } });
      expect(t("posts-p").layout).toEqual({ phone: { position: 40, size: "large", span: { cols: 1, rows: 1.5 } } });
      expect(t("posts-p").settings.colour).toBe("white"); // content and colour stay: only the place moves
      expect(t("me").layout.desktop.span).toEqual({ cols: 7, rows: 2 });
    });

    test("Colour per board: each layout's record has its own colour, any colour on either", async () => {
      store.tiles = split(board());
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      let insp = await openTile(/^Text, large · 7 × 1.5/);
      const desk = within(insp).getByRole("group", { name: "Colour on Desktop" });
      expect(within(insp).queryByRole("group", { name: "Colour on Phone" })).toBeNull();
      expect(within(desk).getByRole("button", { name: "White" }).getAttribute("aria-pressed")).toBe("true");
      await userEvent.click(within(desk).getByRole("button", { name: "Yellow" }));
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect((data.save as any).mock.calls.at(-1)[1]).toBe("works");
      expect(lastSave().settings.colour).toBe("yellow");
      expect(lastSave().settings).not.toHaveProperty("colour_phone");
      // the Phone board opens the counterpart, with its own colour: a dark phone colour on a light desktop colour is fine
      await userEvent.click(screen.getByRole("button", { name: "Phone" }));
      insp = await screen.findByRole("complementary", { name: /Tile settings/ });
      const phone = within(insp).getByRole("group", { name: "Colour on Phone" });
      expect(within(insp).queryByRole("group", { name: "Colour on Desktop" })).toBeNull();
      expect(within(phone).getAllByRole("button").map((b) => b.textContent)).toEqual(["Default (Personal)", "Yellow", "Navy", "Light", "White"]);
      expect(within(phone).getByRole("button", { name: "White" }).getAttribute("aria-pressed")).toBe("true");
      await userEvent.click(within(phone).getByRole("button", { name: "Navy" }));
      await saveNow();
      await waitFor(() => expect((data.save as any).mock.calls.at(-1)[1]).toBe("works-p"));
      expect(lastSave().settings.colour).toBe("navy");
      // the desktop record keeps its colour
      expect(store.tiles.find((t) => t.id === "works")!.settings.colour).toBe("yellow");
    });

    test("Photo form: pick from the library, decorative alt, tint, caption, focus", async () => {
      render(<Home route={home} />);
      const insp = await openTile(/^My photo/);
      expect(within(insp).getByText("/docs/home/me.webp")).toBeTruthy();
      const alt = within(insp).getByLabelText("Alt text") as HTMLTextAreaElement;
      const deco = within(insp).getByRole("checkbox", { name: "Decorative (no alt text)" }) as HTMLInputElement;
      expect(deco.checked).toBe(true);
      expect(alt.disabled).toBe(true);
      await userEvent.click(deco);
      await userEvent.type(alt, "A man in a navy shirt");
      await userEvent.click(within(insp).getByRole("button", { name: "Choose from Media" }));
      const pick = within(insp).getByRole("list", { name: "Images in Media" });
      expect(within(pick).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Use /docs/home/leaf.webp", "Use /docs/home/me.webp"]);
      await userEvent.click(within(pick).getByRole("button", { name: "Use /docs/home/leaf.webp" }));
      await userEvent.selectOptions(within(insp).getByLabelText("Tint"), "");
      await userEvent.type(within(insp).getByLabelText("Caption"), "Photo: Htun Teza");
      await userEvent.click(within(insp).getByRole("button", { name: "Bottom" }));
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(lastSave().settings).toEqual({ src: "/docs/home/leaf.webp", alt: "A man in a navy shirt", caption: "Photo: Htun Teza", focus: "50% 80%" });
      // decorative again stores alt ""
      const again = await screen.findByRole("complementary", { name: /Tile settings/ });
      await userEvent.click(within(again).getByRole("checkbox", { name: "Decorative (no alt text)" }));
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(lastSave().settings.alt).toBe("");
    });

    test("Photo form: upload makes a WebP Draft files record at /docs/home/ and uses it", async () => {
      const old = setImageDeps({
        decode: async () => ({ width: 4000, height: 3000, source: {} as CanvasImageSource }),
        encode: async () => new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], { type: "image/webp" }),
      });
      try {
        render(<Home route={home} />);
        const insp = await openTile(/^My photo/);
        await userEvent.upload(within(insp).getByLabelText("Upload image"), new File([new Uint8Array(100)], "Me.JPG", { type: "image/jpeg" }));
        const dlg = await screen.findByRole("dialog", { name: "Upload tile image" });
        expect(within(dlg).getByText(/Saves as \/docs\/home\/me_2\.webp \(New\)/)).toBeTruthy();
        await userEvent.click(within(dlg).getByRole("button", { name: "Upload" }));
        await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
        const [coll, fields, up] = (data.createDraft as any).mock.calls[0];
        expect(coll).toBe("files");
        expect(fields).toEqual({ path: "/docs/home/me_2.webp" });
        expect(up.file.name).toBe("me_2.webp");
        expect(up.file.type).toBe("image/webp");
        await waitFor(() => expect(within(insp).getByText("/docs/home/me_2.webp")).toBeTruthy());
        await saveNow();
        await waitFor(() => expect(data.save).toHaveBeenCalled());
        expect(lastSave().settings.src).toBe("/docs/home/me_2.webp");
      } finally {
        setImageDeps(old);
      }
    });

    test("Text form: fields saved, title and text links (mailto, tel), Burmese fields, featured work, padder", async () => {
      render(<Home route={home} />);
      await screen.findByRole("button", { name: /^Name and hidden duck/ });
      await userEvent.click(screen.getByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Text, large · 7 × 1.5/);
      expect(within(insp).queryByLabelText("Items")).toBeNull();
      expect(within(insp).queryByLabelText("Link applies to")).toBeNull();
      // a whole-tile link turns the title and text links off, and the form says why
      const titleLink = within(insp).getByLabelText("Title link") as HTMLInputElement;
      expect(titleLink.disabled).toBe(true);
      expect((within(insp).getByLabelText("Text link") as HTMLInputElement).disabled).toBe(true);
      expect(within(insp).getAllByText(/^Off: the whole tile is a link/)).toHaveLength(2);
      expect((within(insp).getByLabelText("Whole-tile link") as HTMLInputElement).value).toBe("/works/");
      await userEvent.selectOptions(within(insp).getByLabelText("Featured work"), "w1");
      await userEvent.type(within(insp).getByLabelText("Featured headline"), "resistant hypertension");
      await userEvent.clear(within(insp).getByLabelText("Whole-tile link"));
      expect((within(insp).getByLabelText("Title link") as HTMLInputElement).disabled).toBe(false);
      expect(within(insp).getByText(/^Makes the title a link\./)).toBeTruthy();
      // inline errors: http, a bad mailto, a bad Markdown link
      await userEvent.type(within(insp).getByLabelText("Title link"), "http://example.org/");
      expect(within(insp).getByText(/Use https:\/\/, not http:\/\//)).toBeTruthy();
      expect(within(insp).getByLabelText("Title link").getAttribute("aria-invalid")).toBe("true");
      await userEvent.clear(within(insp).getByLabelText("Title link"));
      await userEvent.type(within(insp).getByLabelText("Title link"), "mailto:nobody");
      expect(within(insp).getByText(/Write mailto: and an email address/)).toBeTruthy();
      await userEvent.clear(within(insp).getByLabelText("Title link"));
      await userEvent.type(within(insp).getByLabelText("Title link"), "mailto:you@example.com");
      expect(within(insp).queryByText(/Write mailto:/)).toBeNull();
      await userEvent.type(within(insp).getByLabelText("Text link"), "tel:+66 2 201 0833");
      await userEvent.type(within(insp).getByLabelText("Text"), " [[x](javascript:x)");
      expect(within(insp).getByText(/The link “x” \(javascript:x\) shows as plain text/)).toBeTruthy();
      await userEvent.clear(within(insp).getByLabelText("Text"));
      await userEvent.type(within(insp).getByLabelText("Text"), "{{count} papers");
      await userEvent.type(within(insp).getByLabelText("Burmese title"), "စာတမ်းများ");
      await userEvent.type(within(insp).getByLabelText("Burmese text"), "စာ");
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(lastSave().settings).toEqual({
        title: "Works", text: "{count} papers", feed: "works", colour: "white", title_href: "mailto:you@example.com",
        text_href: "tel:+66 2 201 0833", work: "w1", headline: "resistant hypertension",
      });
      // the Burmese title and text are stored in i18n (localisation S3), not in settings
      expect(lastSave().i18n).toEqual({ mm: { title: "စာတမ်းများ", text: "စာ" } });

      // empty = padder
      const again = await screen.findByRole("complementary", { name: /Tile settings/ });
      await userEvent.clear(within(again).getByLabelText("Title"));
      await userEvent.clear(within(again).getByLabelText("Text"));
      await userEvent.selectOptions(within(again).getByLabelText("Data line"), "");
      expect(within(again).getByText(/^Blank tile: no title, text or data line/)).toBeTruthy();
      expect(within(again).queryByLabelText("Featured work")).toBeNull();
    });

    test("Watching: the Grid view (the v3 big covers) sets settings.view", async () => {
      store.tiles.push(tile("watch", "Watching", { position: 50, size: "large", span: { cols: 12, rows: 2 } }, { position: 9, size: "tall" }, {}));
      render(<Home route={home} />);
      const insp = await openTile(/^Watching/);
      // step 3: the generated View replaces the Covers select (an older view "big" is Grid)
      await userEvent.selectOptions(within(insp).getByLabelText("View"), "grid");
      expect(within(insp).getByText(/Now shows 6 on the desktop board/)).toBeTruthy();
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(lastSave().settings).toEqual({ view: "grid" });
    });

    test("Add a tile: Photo and Text can be added many times, with defaults", async () => {
      render(<Home route={home} />);
      const lib = await openGallery();
      await userEvent.click(within(lib).getByRole("button", { name: "Add Text" }));
      await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(1));
      expect((data.createDraft as any).mock.calls[0][1].settings).toEqual({ title: "New text", link_on: "tile" });
      // the new tile opens in the inspector; the gallery opens again from "+ Add a tile"
      await screen.findByRole("complementary", { name: /Tile settings: Text/ });
      const lib2 = await openGallery();
      await userEvent.click(within(lib2).getByRole("button", { name: "Add My photo" }));
      await waitFor(() => expect(data.createDraft).toHaveBeenCalledTimes(2));
      expect((data.createDraft as any).mock.calls[1][1]).toMatchObject({ type: "MyPhoto", settings: { focus: "50% 50%" } });
      expect((await openGallery()).querySelector('[data-type="MyPhoto"] .pk-card')!.getAttribute("aria-disabled")).toBeNull();
    });
  });

  // ------------------------------------------------------------------ random Unsplash source, instant style

  const UNSPLASH = [
    { raw: "https://images.unsplash.com/photo-land?ixid=1", href: "https://unsplash.com/photos/land", alt: "A wide lake", date: "2023-07-14", width: 3000, height: 2000 },
    { raw: "https://images.unsplash.com/photo-tall?ixid=2", href: "https://unsplash.com/photos/tall", alt: "A tall tower", date: "2024-01-02", width: 2000, height: 3000 },
  ];
  function mockUnsplash(photos: unknown[]) {
    return vi.spyOn(pb, "send").mockImplementation((async (path: string) => {
      if (path === "/api/now") return { photos: { fetched_at: "2026-12-03T10:00:00Z", data: { items: photos } } };
      throw new Error(`unexpected ${path}`);
    }) as any);
  }
  /** desktop: a landscape random instant photo (12 x 2 rows) and a portrait bleed one (3 x 3 rows) */
  function randomBoard(): TileRec[] {
    return [
      tile("rnd", "Unsplash", { position: 1, size: "large", span: { cols: 12, rows: 2 } }, { position: 1, size: "wide", span: { cols: 2, rows: 2 } }, { source: "unsplash" }),
      tile("tall", "Unsplash", { position: 2, size: "tall", span: { cols: 3, rows: 3 } }, { position: 2, size: "small", span: { cols: 1, rows: 2 } }, { source: "unsplash", style: "bleed" }),
      tile("rest", "Text", { position: 3, size: "large", span: { cols: 9, rows: 3 } }, { position: 3, size: "small", span: { cols: 1, rows: 2 } }, { title: "Rest" }),
    ];
  }

  describe("Photo: random Unsplash source and instant style", () => {
    afterEach(() => vi.restoreAllMocks());

    test("warnings: a random Photo needs no image and no alt text", () => {
      const [rnd] = randomBoard();
      expect(tileWarnings(rnd, [], "Unsplash")).toEqual([]);
      // one photo with no link yet: an empty frame until one is pasted
      expect(tileWarnings({ ...rnd, settings: {} }, [], "Unsplash")).toEqual([expect.stringMatching(/no photo link/)]);
    });

    test("Unsplash form: the source radio, the pasted link checked per source, instant by default", async () => {
      mockUnsplash(UNSPLASH);
      store.tiles = randomBoard();
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      const insp = await openTile(/^Unsplash, large · 12 × 2/);
      expect(within(insp).getAllByRole("radio").map((r) => r.parentElement!.textContent!.trim())).toEqual(["One photo", "Random from my Unsplash"]);
      expect((within(insp).getByRole("radio", { name: "Random from my Unsplash" }) as HTMLInputElement).checked).toBe(true);
      expect(within(insp).queryByRole("button", { name: "Choose from Media" })).toBeNull();
      expect(within(insp).queryByLabelText("Alt text")).toBeNull();
      expect(within(insp).queryByLabelText("Caption link")).toBeNull();
      expect([...(within(insp).getByLabelText("Style") as HTMLSelectElement).options][0].textContent).toBe("Default (Instant photo)");
      expect(within(insp).queryByLabelText("Tint")).toBeNull(); // instant by default
      expect((within(insp).getByLabelText("Caption") as HTMLInputElement).placeholder).toBe("Photo: Htun Teza, Unsplash");
      expect(within(within(insp).getByRole("group", { name: "Colour on Desktop" })).getByRole("button", { name: /^Default/ }).textContent).toBe("Default (White)");
      // a photo link in the profile field: a clear message
      await userEvent.type(within(insp).getByLabelText("Unsplash profile"), "https://unsplash.com/photos/abcdefghijk");
      expect(within(insp).getByText(/^This is a photo link\. Paste a profile link/)).toBeTruthy();
      await userEvent.clear(within(insp).getByLabelText("Unsplash profile"));
      await userEvent.type(within(insp).getByLabelText("Unsplash profile"), "https://unsplash.com/@jane");
      expect(within(insp).queryByText(/^This is a photo link/)).toBeNull();
      // one photo: the photo link, checked the other way round
      await userEvent.click(within(insp).getByRole("radio", { name: "One photo" }));
      expect(within(insp).getByText(/^Paste the link of an Unsplash photo/)).toBeTruthy();
      await userEvent.type(within(insp).getByLabelText("Photo link"), "https://unsplash.com/@jane");
      expect(within(insp).getByText(/^This is a profile link/)).toBeTruthy();
      await userEvent.clear(within(insp).getByLabelText("Photo link"));
      await userEvent.type(within(insp).getByLabelText("Photo link"), "https://unsplash.com/photos/a-boat-abcdefghijk");
      expect(within(insp).queryByText(/^This is a profile link|^Paste the link/)).toBeNull();
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(lastSave().settings).toMatchObject({ photo_url: "https://unsplash.com/photos/a-boat-abcdefghijk", user_url: "https://unsplash.com/@jane" });
      expect(lastSave().settings).not.toHaveProperty("source");
    });

    test("My photo form: This image or Random portrait; Tint for full bleed", async () => {
      mockUnsplash(UNSPLASH);
      render(<Home route={home} />);
      const insp = await openTile(/^My photo, large · 7 × 2/);
      expect(within(insp).getAllByRole("radio").map((r) => r.parentElement!.textContent!.trim())).toEqual(["This image", "Random portrait"]);
      const style = within(insp).getByLabelText("Style") as HTMLSelectElement;
      expect([...style.options].map((o) => o.textContent)).toEqual(["Default (Full bleed)", "Full bleed", "Instant photo"]);
      expect(within(insp).getByLabelText("Tint")).toBeTruthy();
      expect(within(insp).queryByLabelText("Caption link")).toBeNull();
      expect(within(insp).getByText(/^Plain text, bottom left\. Empty: no caption\./)).toBeTruthy();
    });

    test("board: a random instant block shows a sized photo of its orientation in a turned print frame", async () => {
      const send = mockUnsplash(UNSPLASH);
      store.tiles = randomBoard();
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      expect(send).toHaveBeenCalledWith("/api/now", expect.objectContaining({ method: "GET" }));
      const rnd = await screen.findByRole("button", { name: /^Unsplash, large · 12 × 2/ });
      expect(rnd.className).toContain("instant");
      expect(rnd.className).toContain("c-white");
      const frame = staged(container, "rnd").querySelector(".ph-frame") as HTMLElement;
      expect(frame.className).toContain("ph-od-l"); // 12 x 2 rows: landscape
      await waitFor(() => expect(staged(container, "rnd").querySelector(".ph-window img")?.getAttribute("src")).toMatch(/^https:\/\/images\.unsplash\.com\/photo-land\?.*w=\d+.*h=\d+.*fit=crop/));
      expect(within(staged(container, "rnd")).getByText("Photo: Htun Teza, Unsplash")).toBeTruthy();
      // a portrait full-bleed block: the portrait photo fills the tile, no frame
      const tall = staged(container, "tall");
      expect(tall.querySelector(".ph-frame")).toBeNull();
      expect(tall.querySelector("img.ph-bleed")!.getAttribute("src")).toContain("photo-tall");
    });

    test("board: with no Unsplash photos a random block shows an empty print, as the site", async () => {
      mockUnsplash([]);
      store.tiles = randomBoard();
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      await screen.findByRole("button", { name: /^Unsplash, large · 12 × 2/ });
      // as the site: an empty print window, and a plain colour block for full bleed
      expect(staged(container, "rnd").querySelector(".ph-window")).toBeTruthy();
      expect(staged(container, "rnd").querySelector("img")).toBeNull();
      expect(staged(container, "tall").querySelector("img")).toBeNull();
    });

    test("Text and Photo tiles have no Burmese label field; others keep it", async () => {
      mockUnsplash([]);
      render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      let insp = await openTile(/^Text, large · 7 × 1.5/);
      expect(within(insp).queryByLabelText("Burmese label")).toBeNull();
      expect(within(insp).getByLabelText("Burmese title")).toBeTruthy();
      await userEvent.click(within(insp).getByRole("button", { name: "Close tile settings" }));
      insp = await openTile(/^Name and hidden duck/);
      expect(await within(insp).findByLabelText("Burmese label")).toBeTruthy(); // once the Burmese switch has loaded
    });
  });

  describe("Photo: portrait art source (plan 2026-12-05-portrait-tile)", () => {
    afterEach(() => vi.restoreAllMocks());

    test("warnings: a portrait Photo needs no image and no alt text", () => {
      const t = tile("pt", "MyPhoto", { position: 1, size: "tall", span: { cols: 3, rows: 3 } }, { position: 1, size: "tall", span: { cols: 1, rows: 4 } }, { source: "portrait" });
      expect(tileWarnings(t, [], "MyPhoto")).toEqual([]);
    });

    test("Source: Random portrait hides the image, alt, tint and focus fields; the colour default is yellow", async () => {
      mockUnsplash(UNSPLASH);
      render(<Home route={home} />);
      const insp = await openTile(/^My photo, large · 7 × 2/);
      expect(within(insp).getAllByRole("radio").map((r) => r.parentElement!.textContent!.trim())).toEqual(["This image", "Random portrait"]);
      await userEvent.click(within(insp).getByRole("radio", { name: "Random portrait" }));
      expect(within(insp).getByText(/A random engraved portrait on each page load/)).toBeTruthy();
      expect(within(insp).queryByRole("button", { name: "Choose from Media" })).toBeNull();
      expect(within(insp).queryByLabelText("Alt text")).toBeNull();
      expect(within(insp).queryByLabelText("Tint")).toBeNull();
      expect(within(insp).queryByLabelText("Focus point")).toBeNull();
      expect(within(within(insp).getByRole("group", { name: "Colour on Desktop" })).getByRole("button", { name: /^Default/ }).textContent).toBe("Default (Yellow)");
      // Ink: only inks that read on yellow (WCAG 4.5): no yellow, no white
      const ink = within(insp).getByLabelText("Ink") as HTMLSelectElement;
      expect([...ink.options].map((o) => o.textContent)).toEqual(["Automatic", "Navy (#00205B)", "Pencil (graphite) (#3A3A3A)", "Black (#111111)"]);
      await userEvent.selectOptions(ink, "pencil");
      // on navy the light inks only; the stored pencil no longer reads, so the form says so
      await userEvent.click(within(within(insp).getByRole("group", { name: "Colour on Desktop" })).getByRole("button", { name: "Navy" }));
      const ink2 = within(insp).getByLabelText("Ink") as HTMLSelectElement;
      expect([...ink2.options].map((o) => o.value)).toEqual(["", "yellow", "white"]);
      expect(ink2.value).toBe("");
      expect(within(insp).getByText(/^Pencil \(graphite\) is hard to read on this colour/)).toBeTruthy();
      await saveNow();
      await waitFor(() => expect(data.save).toHaveBeenCalled());
      expect(lastSave().settings).toMatchObject({ source: "portrait", ink: "pencil", colour: "navy" });
    });

    // the portraits are copied in from the private kit (ops/sync_private_assets.py): skip without them
    test.skipIf(!PORTRAITS.length)("board: the portrait is a mask from the admin's copy, of the tile's shape, style and colour", async () => {
      mockUnsplash([]);
      store.tiles = [
        tile("ptall", "MyPhoto", { position: 1, size: "tall", span: { cols: 3, rows: 3 } }, { position: 1, size: "tall", span: { cols: 1, rows: 4 } }, { source: "portrait" }),
        tile("pwide", "MyPhoto", { position: 2, size: "wide", span: { cols: 9, rows: 1.5 } }, { position: 2, size: "wide", span: { cols: 2, rows: 1 } }, { source: "portrait", colour: "navy" }),
      ];
      const { container } = render(<Home route={home} />);
      await userEvent.click(await screen.findByRole("button", { name: "Desktop" }));
      await screen.findByRole("button", { name: /^My photo, tall/ });
      const tall = staged(container, "ptall").querySelector(".ph-pt.ph-pt-bleed") as HTMLElement;
      expect(tall.getAttribute("aria-label")).toBe("Engraved portrait of Htun Teza");
      expect(tall.getAttribute("style")).toMatch(/^--pt: ?url\(\/(admin\/)?portraits\/engraving\/(closeup|eyes|pout)\.svg\);?$/);
      const wide = staged(container, "pwide").querySelector(".ph-pt") as HTMLElement;
      expect(wide.getAttribute("style")).toMatch(/^--pt: ?url\(\/(admin\/)?portraits\/engraving_bold-dark\/(laugh|hood|boat|steps|calton)\.svg\);?$/);
      expect(staged(container, "ptall").querySelector("img")).toBeNull();
    });
  });

  describe("random Unsplash photo on an instant print (strict orientation, as the site)", () => {
    const ph = (id: string, width: number, height: number) => ({ raw: `https://images.unsplash.com/photo-${id}`, href: "", alt: id, date: "", width, height });
    const pool = [ph("l", 1600, 900), ph("p", 900, 1600), ph("nsl", 1040, 1000), ph("nsp", 1000, 1040), ph("sq", 1000, 1000)];
    test("landscape tile: landscape only; portrait and near-square tiles: portrait only, over many seeds", () => {
      for (let seed = 0; seed < 100; seed++) {
        expect(randomPick(pool, "l", seed, true)!.alt).toBe("l");
        expect(randomPick(pool, "p", seed, true)!.alt).toBe("p");
        expect(randomPick(pool, "s", seed, true)!.alt).toBe("p");
      }
      // full bleed keeps the loose rule: a near-square box takes any photo
      expect(new Set(Array.from({ length: 10 }, (_, i) => randomPick(pool, "s", i)!.alt)).size).toBe(5);
    });
  });

  describe("copyArrangement with an own set of tiles per layout", () => {
    const rec = (id: string, lay: "desktop" | "phone", position: number, pair = "", type = "Clock") =>
      ({ id, type, size: "small", position, layout_name: lay, layout: { [lay]: { position, size: "small" } }, settings: {}, pair }) as unknown as TileRec;
    test("a source tile without a counterpart gets a copy; a matched one moves; tiles only on the other layout stay", () => {
      // a: desktop only; b: a phone-only Duck (another type: it matches nothing); c and c-p: a keyed pair in the same place
      const tiles = [rec("a", "desktop", 10), rec("c", "desktop", 30), rec("c-p", "phone", 30, "c"), rec("b", "phone", 1, "", "Duck")];
      const out = copyArrangement(tiles, "desktop");
      expect(out.updates).toEqual([]);
      expect(out.creates).toHaveLength(1);
      expect(out.creates[0]).toMatchObject({ type: "Clock", pair: "a", successor: "", layout_name: "phone", layout: { phone: { position: 10, size: "small" } } });
    });
  });
});
