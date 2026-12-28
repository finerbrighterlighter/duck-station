/**
 * "Coming up" (owner requests 2026-12-04; decisions "Coming up", "When it ends") and the red dot on
 * the admin board (decisions "Red dot").
 *   - coming.ts comingUp: the rows (starts, replaces, ends) of the layout later, in date order, by
 *     the site's rules; each one is on the site's board (lib/tiles.ts homeBoard) from its date
 *   - comingText: each row says what happens, with the tile's own name (tileLabel)
 *   - queueActions / matchSize: "Remove…" and "Match the size of …" as pending edits with Undo
 *   - Home: the "then" badge, the list (Open, Preview, Remove…), "Not on the board now", Undo
 *   - Inspector: "When it ends" (successor, else settings.on_end)
 *   - TileView: the dot follows the site's rule (lib/live-dot.ts liveNow), "Live now: " for screen readers
 * In-memory data layer, as templates-step2.test.tsx.
 */
import { cleanup, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { asker } from "../src/ui/ask";
import { merged, type TileRec } from "../src/records";
import { homeBoard } from "@site/lib/tiles";

const store = vi.hoisted(() => ({ tiles: [] as any[] }));

vi.mock("../src/data", () => ({
  onChange: () => () => {},
  listCached: vi.fn(async (c: string, o?: unknown) => ((await import("../src/data")) as any).list(c, o)),
  list: vi.fn(async (c: string) => (c === "works" ? [] : [...store.tiles].sort((a, b) => a.position - b.position).map((t) => structuredClone(t)))),
  save: vi.fn(async (_c: string, id: string, fields: Record<string, unknown>) =>
    structuredClone(Object.assign(store.tiles.find((t) => t.id === id), structuredClone(fields), { pending: true }))),
  createDraft: vi.fn(),
  markRemove: vi.fn(async (_c: string, id: string) => {
    const t = store.tiles.find((x) => x.id === id);
    if (t.published == null) store.tiles = store.tiles.filter((x) => x.id !== id);
    else Object.assign(t, { unpublish: true, pending: true });
    return structuredClone(t);
  }),
  discard: vi.fn(),
  pendingCount: vi.fn(async () => 0),
}));
vi.mock("../src/screens/Home/presets", async (orig) => ({ ...((await orig()) as Record<string, unknown>), listPresets: vi.fn(async () => []) }));

import * as data from "../src/data";
import Home from "../src/screens/Home";
import { comingText, comingUp, matchSize, queueActions, tileLabel, type Coming } from "../src/screens/Home/coming";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { Toast } from "../src/ui/Toast";
import { dotMay, dotOn, kText } from "./live-dot-kit";

const NOW = new Date("2026-12-04T12:00:00Z");
type Slot = { position: number; size: string; span?: { cols: number; rows: number } };

function one(id: string, type: string, slot: Slot, settings: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): TileRec {
  const base = {
    type, size: slot.size, position: slot.position, layout_name: "desktop", layout: { desktop: slot }, settings,
    label_mm: "", show_from: "", show_until: "", successor: "", pair: "", ...extra,
  };
  return { id, collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
}

// desktop: Name, then Next stop (ends 18 Jan 2027, then Working on: same size and span), a Countdown
// that hides after 20 Dec (then a Text of another size: the duck until the next publish), a Clock
// that starts on 10 Dec; Working on ends 1 Feb 2027, then Listening (a chain); a Text "Bye" that
// ends on 1 Mar 2027 with no successor ("When it ends" unset: a blank block).
function board(): TileRec[] {
  const s6 = { cols: 6, rows: 1 };
  return [
    one("name", "Name", { position: 1, size: "large", span: { cols: 12, rows: 2 } }, { name: "Htun Teza", line: "data" }),
    one("next", "NextStop", { position: 2, size: "wide", span: s6 }, { place: "TRONDHEIM", when: "JAN 2027" },
      { show_until: "2027-01-18 00:00:00.000Z", successor: "arrived" }),
    one("arrived", "WorkingOn", { position: 90, size: "wide", span: s6 }, { text: "TRONDHEIM", status: "Arrived" },
      { show_until: "2027-02-01 00:00:00.000Z", successor: "song" }),
    one("song", "Listening", { position: 91, size: "wide", span: s6 }),
    one("cd", "Countdown", { position: 3, size: "wide", span: s6 }, { date: "2026-12-20", after: "hide" }, { successor: "txt" }),
    one("txt", "Text", { position: 92, size: "small", span: { cols: 3, rows: 1 } }, { title: "Hello" }),
    one("clock", "Clock", { position: 4, size: "wide", span: s6 }, {}, { show_from: "2026-12-10 00:00:00.000Z" }),
    one("bye", "Text", { position: 5, size: "wide", span: s6 }, { title: "Bye", colour: "navy" }, { show_until: "2027-03-01 00:00:00.000Z" }),
  ];
}

const home = { screen: "home" as const, params: [] };
const row = (q: Coming[], id: string, kind?: Coming["kind"]) => q.find((c) => c.tile.id === id && (!kind || c.kind === kind))!;

beforeEach(() => {
  store.tiles = board();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("comingUp (coming.ts)", () => {
  test("in date order, by the site's rules: starts, successors, chains, ends; the stand-in a site built now shows", () => {
    const q = comingUp(board(), "desktop", NOW);
    expect(q.map((c) => [c.kind, c.tile.id, c.from, c.replaces?.id ?? "", c.standIn])).toEqual([
      ["starts", "clock", "2026-12-10T00:00:00.000Z", "", null],
      ["replaces", "txt", "2026-12-21T00:00:00.000Z", "cd", "duck"], // the Countdown ends at the next midnight after its day
      ["replaces", "arrived", "2027-01-18T00:00:00.000Z", "next", "same"],
      ["replaces", "song", "2027-02-01T00:00:00.000Z", "arrived", null], // a chain: Working on is not on the board now
      ["ends", "bye", "2027-03-01T00:00:00.000Z", "", null],
    ]);
    expect(comingUp(board(), "phone", NOW)).toEqual([]); // the other layout's tiles only
    // a removed tile and one past every date do not come
    const gone = board().map((t) => (t.id === "clock" ? { ...t, unpublish: true } : t));
    expect(comingUp(gone, "desktop", NOW).map((c) => c.tile.id)).not.toContain("clock");
    expect(comingUp(board(), "desktop", new Date("2027-03-02T00:00:00Z"))).toEqual([]);
  });

  test("each tile that comes is on the site's board (homeBoard) from its date, and not a moment before; an ended one leaves", () => {
    const tiles = board() as any[];
    const ids = (t: number) => homeBoard(tiles, [], new Date(t)).desktop.tiles.map((x) => x.id);
    for (const c of comingUp(board(), "desktop", NOW)) {
      const at = Date.parse(c.from);
      if (c.kind === "ends") {
        expect(ids(at - 1)).toContain(c.tile.id);
        expect(ids(at)).not.toContain(c.tile.id);
        expect(ids(at)).toContain(`end-${c.tile.id}`); // the blank block in its place
        continue;
      }
      expect(ids(at), c.tile.id).toContain(c.tile.id);
      expect(ids(at - 1), c.tile.id).not.toContain(c.tile.id);
    }
  });
});

describe("the words of each row (comingText, tileLabel)", () => {
  const q = () => comingUp(board(), "desktop", NOW);
  test("each tile by its own name; a successor names the tile it replaces", () => {
    expect(["next", "arrived", "txt", "song", "clock"].map((id) => tileLabel(board().find((t) => t.id === id)!)))
      .toEqual(["Next stop: TRONDHEIM", "Working on: Arrived", "Text: Hello", "Listening", "Clock"]);
    expect(comingText(row(q(), "arrived"), "desktop")).toBe("replaces Next stop: TRONDHEIM (wide); nothing else moves.");
    expect(comingText(row(q(), "txt"), "desktop")).toBe("replaces Countdown (wide).");
  });

  test("a start says where it appears and what moves; one into an empty area says it pushes nothing", () => {
    expect(comingText(row(q(), "clock"), "desktop")).toBe("starts at place 4, after Countdown; 1 other tile moves.");
    // the last tile of a board that ends in a gap: the Clock fills it, nothing moves
    const gap = board().filter((t) => t.id !== "bye").map((t) => (t.id === "clock" ? merged(t, { layout: { desktop: { position: 99, size: "wide", span: { cols: 6, rows: 1 } } } }) : t));
    gap.push(one("half", "Text", { position: 50, size: "wide", span: { cols: 6, rows: 1 } }, { title: "Half" }));
    expect(comingText(row(comingUp(gap, "desktop", NOW), "clock"), "desktop")).toBe("starts: it fills the gap at row 4, column 3; nothing else moves.");
  });

  test("an end without a successor says what takes the place, per \"When it ends\"", () => {
    const with_ = (on_end?: string) => board().map((t) => (t.id === "bye" ? merged(t, { settings: { ...t.settings, ...(on_end ? { on_end } : {}) } }) : t));
    const text = (on_end?: string) => comingText(row(comingUp(with_(on_end), "desktop", NOW), "bye", "ends"), "desktop");
    expect(text()).toBe("ends: a blank navy tile takes its place (same size); nothing else moves.");
    expect(text("duck")).toBe("ends: the duck takes its place (same size); nothing else moves.");
    expect(text("none")).toBe("ends: nothing takes its place; the tiles after it move up (nothing else moves).");
  });
});

describe("Remove from queue and Match the size (pending edits with Undo)", () => {
  const q = () => comingUp(board(), "desktop", NOW);
  test("a successor: cancel the link (the tile stays), or cancel and remove it (asks first)", () => {
    const [unlink, remove] = queueActions(row(q(), "arrived"));
    expect([unlink.label, unlink.edits, unlink.undo, unlink.confirm]).toEqual(["Cancel replacement", [{ id: "next", fields: { successor: "" } }], [{ id: "next", fields: { successor: "arrived" } }], undefined]);
    expect(unlink.done).toContain("Working on: Arrived no longer replaces Next stop: TRONDHEIM");
    expect([remove.label, remove.edits, remove.undo]).toEqual(["Cancel and remove Working on: Arrived",
      [{ id: "next", fields: { successor: "" } }, { id: "arrived", remove: true }],
      [{ id: "next", fields: { successor: "arrived" } }, { id: "arrived", fields: { unpublish: false } }]]);
    expect(remove.confirm).toContain("Remove Working on: Arrived?");
  });

  test("a start: cancel the start date (shows now) or remove the tile; an end: cancel the end date", () => {
    const [start, remove] = queueActions(row(q(), "clock"));
    expect([start.label, start.edits, start.undo]).toEqual(["Cancel start date", [{ id: "clock", fields: { show_from: "" } }],
      [{ id: "clock", fields: { show_from: "2026-12-10 00:00:00.000Z" } }]]);
    expect([remove.label, remove.edits, !!remove.confirm]).toEqual(["Remove tile", [{ id: "clock", remove: true }], true]);
    const [end] = queueActions(row(q(), "bye"));
    expect([end.label, end.edits, end.undo]).toEqual(["Cancel end date", [{ id: "bye", fields: { show_until: "" } }], [{ id: "bye", fields: { show_until: "2027-03-01 00:00:00.000Z" } }]]);
  });

  test("Match the size: the successor gets the size and span of the place on this layout; Undo gives its own back", () => {
    const m = matchSize(row(q(), "txt"), "desktop")!;
    expect(m.edit).toEqual({ id: "txt", fields: { layout_name: "desktop", layout: { desktop: { position: 92, size: "wide", span: { cols: 6, rows: 1 } } }, size: "wide", position: 92 } });
    expect(m.undo).toEqual({ id: "txt", fields: { layout_name: "desktop", layout: { desktop: { position: 92, size: "small", span: { cols: 3, rows: 1 } } }, size: "small", position: 92 } });
    // a type without that size (Clock has no large, the Name tile's size): no fix
    const c = row(q(), "txt");
    expect(matchSize({ ...c, tile: { ...c.tile, type: "Clock" } as TileRec, replaces: board()[0] }, "desktop")).toBeNull();
  });
});

describe("Home: the badge, the list, Open, Preview, Remove…, Match the size, Undo", () => {
  test("a replaced tile shows \"then\" on the board; the list is in date order with the tile names, Open and Preview", async () => {
    render(<Home route={home} />);
    const block = await waitFor(() => {
      const b = document.querySelector('.board [data-tile-id="next"]') as HTMLElement | null;
      if (!b) throw new Error("no board yet");
      return b;
    });
    expect(block.querySelector(".tile-then")!.textContent).toBe("⇢ then: Working on: Arrived (from 18 Jan 2027)");
    expect(block.getAttribute("aria-label")).toContain("then: Working on: Arrived (from 18 Jan 2027)");
    expect(document.querySelector('.board [data-tile-id="cd"] .tile-then')!.textContent).toBe("⇢ then: Text: Hello (from 21 Dec 2026)");
    expect(document.querySelector('.board [data-tile-id="name"] .tile-then')).toBeNull();

    const list = screen.getByRole("heading", { name: "Coming up" }).closest("section")!;
    const rows = [...list.querySelectorAll("li.home-coming-row")];
    expect(rows.map((r) => r.getAttribute("data-tile-id"))).toEqual(["clock", "txt", "arrived", "song", "bye"]);
    expect(rows.map((r) => r.querySelector(".home-coming-when")!.textContent)).toEqual(["10 Dec 2026", "21 Dec 2026", "18 Jan 2027", "1 Feb 2027", "1 Mar 2027"]);
    expect(rows[2].querySelector(".home-coming-what")!.textContent).toBe("Working on: Arrived (wide) replaces Next stop: TRONDHEIM (wide); nothing else moves.");
    expect(rows[1].textContent).toContain("The sizes differ (small for wide). The duck stands in until you publish after that date.");
    expect(rows[4].querySelector(".home-coming-what")!.textContent).toBe("Text: Bye (wide) ends: a blank navy tile takes its place (same size); nothing else moves.");

    // Preview: the board on that date (the site's resolve): Working on in Next stop's place
    await userEvent.click(within(rows[2] as HTMLElement).getByRole("button", { name: "Preview the board on 18 Jan 2027" }));
    expect(document.querySelector(".home-preview-at")!.textContent).toContain("Preview: the desktop board on 18 Jan 2027");
    await waitFor(() => expect(document.querySelector('.board [data-tile-id="arrived"]')).toBeTruthy());
    expect(document.querySelector('.board [data-tile-id="next"]')).toBeNull();
    expect(document.querySelector('.board [data-tile-id="clock"]')).toBeTruthy(); // started on 10 Dec
    expect(document.querySelector('.board [data-tile-id="txt"]')).toBeTruthy();
    expect(document.querySelector(".board .tile-then")).toBeNull(); // no badges in a preview
    await userEvent.click(screen.getByRole("button", { name: "Back to now" }));
    await waitFor(() => expect(document.querySelector('.board [data-tile-id="next"]')).toBeTruthy());
    expect(document.querySelector(".home-preview-at")).toBeNull();

    // Open: the tile's settings (it is not on the board now)
    await userEvent.click(within(rows[2] as HTMLElement).getByRole("button", { name: "Open Working on: Arrived" }));
    await waitFor(() => expect(location.hash).toContain("arrived"));
  });

  test("Remove… > Cancel the replacement: one pending edit, the row goes, Undo puts it back (no confirm)", async () => {
    const ask = vi.spyOn(asker, "ask");
    render(<><Home route={home} /><Toast /></>);
    const list = (await screen.findByRole("heading", { name: "Coming up" })).closest("section")!;
    const r = () => list.querySelector('li[data-tile-id="arrived"]') as HTMLElement | null;
    // "Remove…" is a details disclosure (the browser opens it with Enter or Space); Escape closes it
    // and the focus goes back to it (jsdom does not toggle details by key, so a click opens it here)
    await userEvent.click(within(r()!).getByText("Change…"));
    expect(r()!.querySelector("details")!.open).toBe(true);
    within(r()!).getByRole("button", { name: "Cancel replacement" }).focus();
    await userEvent.keyboard("{Escape}");
    expect(r()!.querySelector("details")!.open).toBe(false);
    expect(document.activeElement).toBe(r()!.querySelector("summary"));
    await userEvent.click(within(r()!).getByText("Change…"));
    await userEvent.click(within(r()!).getByRole("button", { name: "Cancel replacement" }));
    await screen.findByText(/Working on: Arrived no longer replaces Next stop: TRONDHEIM/);
    expect(ask).not.toHaveBeenCalled();
    expect(data.save).toHaveBeenCalledWith("tiles", "next", { successor: "" });
    await waitFor(() => expect(r()).toBeNull());
    // Next stop now ends on its own: a blank block takes its place
    expect(list.querySelector('li[data-tile-id="next"][data-kind="ends"]')).toBeTruthy();
    // the unused tile is listed under "Not on the board now"
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "next", { successor: "arrived" }));
    await waitFor(() => expect(r()).toBeTruthy());
  });

  test("Remove… > Remove tile asks first; No keeps it; Yes marks it, Undo takes the removal back", async () => {
    const ask = vi.spyOn(asker, "ask").mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<><Home route={home} /><Toast /></>);
    const list = (await screen.findByRole("heading", { name: "Coming up" })).closest("section")!;
    const r = () => list.querySelector('li[data-tile-id="clock"]') as HTMLElement | null;
    await userEvent.click(within(r()!).getByText("Change…"));
    await userEvent.click(within(r()!).getByRole("button", { name: "Remove tile" }));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(data.markRemove).not.toHaveBeenCalled();
    await userEvent.click(within(r()!).getByText("Change…"));
    await userEvent.click(within(r()!).getByRole("button", { name: "Remove tile" }));
    await waitFor(() => expect(data.markRemove).toHaveBeenCalledWith("tiles", "clock"));
    await screen.findByText(/Clock removed\. It leaves the site when you publish/);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "clock", { unpublish: false }));
  });

  test("Cancel the start date and Cancel the end date are pending edits with Undo", async () => {
    render(<><Home route={home} /><Toast /></>);
    const list = (await screen.findByRole("heading", { name: "Coming up" })).closest("section")!;
    const r = (id: string) => list.querySelector(`li[data-tile-id="${id}"]`) as HTMLElement;
    await userEvent.click(within(r("bye")).getByText("Change…"));
    await userEvent.click(within(r("bye")).getByRole("button", { name: "Cancel end date" }));
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "bye", { show_until: "" }));
    await screen.findByText(/End date cancelled for Text: Bye/);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "bye", { show_until: "2027-03-01 00:00:00.000Z" }));
    await waitFor(() => expect(r("clock")).toBeTruthy());
    await userEvent.click(within(r("clock")).getByText("Change…"));
    await userEvent.click(within(r("clock")).getByRole("button", { name: "Cancel start date" }));
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "clock", { show_from: "" }));
    await waitFor(() => expect(document.querySelector('.board [data-tile-id="clock"]')).toBeTruthy()); // on the board now
  });

  test("Match the size of …: the successor takes the size of the place; the note goes; Undo", async () => {
    render(<><Home route={home} /><Toast /></>);
    const list = (await screen.findByRole("heading", { name: "Coming up" })).closest("section")!;
    const r = () => list.querySelector('li[data-tile-id="txt"]') as HTMLElement;
    await userEvent.click(within(r()).getByRole("button", { name: "Match the size of Countdown" }));
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "txt", expect.objectContaining({ size: "wide", layout: { desktop: { position: 92, size: "wide", span: { cols: 6, rows: 1 } } } })));
    await waitFor(() => expect(r().querySelector(".home-coming-note")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "txt", expect.objectContaining({ size: "small" })));
    await waitFor(() => expect(r().querySelector(".home-coming-note")).toBeTruthy());
  });

  test("Not on the board now: the same words and choices", async () => {
    render(<Home route={home} />);
    const off = await screen.findByRole("region", { name: "Not on the board now" });
    const r = (id: string) => off.querySelector(`li[data-tile-id="${id}"]`) as HTMLElement;
    expect(r("arrived").textContent).toContain("18 Jan 2027: replaces Next stop: TRONDHEIM (wide); nothing else moves.");
    expect(r("clock").textContent).toContain("10 Dec 2026: starts at place 4");
    expect(within(r("arrived")).getByRole("button", { name: "Cancel replacement" })).toBeTruthy();
    expect(within(r("clock")).getByRole("button", { name: "Cancel start date" })).toBeTruthy();
  });

  test("no waiting tile: a plain line", async () => {
    store.tiles = board().filter((t) => ["name"].includes(t.id));
    render(<Home route={home} />);
    await screen.findByRole("heading", { name: "Coming up" });
    expect(screen.getByText("Nothing coming up.")).toBeTruthy();
  });
});

describe("Inspector: When it ends", () => {
  test("a blank block by default; the duck, nothing, or a tile; the hint says what happens", async () => {
    render(<Home route={home} />);
    await userEvent.click(await screen.findByRole("button", { name: /^Text, .*ends 1 Mar 2027/ }));
    const insp = await screen.findByRole("complementary", { name: /Tile settings/ });
    const sel = within(insp).getByLabelText("When it ends") as HTMLSelectElement;
    expect(sel.value).toBe("blank");
    expect(insp.textContent).toContain("A blank tile in this colour holds the place. Nothing moves.");
    await userEvent.selectOptions(sel, "none");
    expect(insp.textContent).toContain("The tiles after it move up to close the gap.");
    await waitFor(() => expect(data.save).toHaveBeenCalledWith("tiles", "bye", expect.objectContaining({ settings: expect.objectContaining({ on_end: "none" }), successor: "" })), { timeout: 4000 });
    await userEvent.selectOptions(sel, "song");
    expect(sel.value).toBe("song");
    expect(within(insp).queryByLabelText("on_end")).toBeNull(); // never a plain field
  });
});

describe("TileView: the red dot as the site (decisions \"Red dot\")", () => {
  const AT = new Date("2026-12-04T05:00:00Z");
  const live = { listening: { fetched_at: "2026-12-04T04:58:00Z", data: { track: "Song", artist: "Band", now_playing: true } } };
  const SITE: SiteData = { works: [], posts: [], files: [], unsplash: [], live: live as any, now: AT, seed: 1, tiles: [] };
  const tile = (type: string, settings: Record<string, unknown>, size = "wide") =>
    ({ id: "lv", type, size, position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;
  const view = (t: TileRec, data: SiteData = SITE) =>
    render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />).container.firstElementChild as HTMLElement;

  test("Listening while a song plays (status \"Playing\"); not after 10 minutes", () => {
    let el = view(tile("Listening", {}));
    expect([dotOn(el), kText(el), el.querySelector(".status")!.textContent]).toEqual([true, "Live now: Listening", "Playing"]);
    expect(el.querySelector("[data-live-dot] .live")!.getAttribute("aria-hidden")).toBe("true");
    cleanup();
    el = view(tile("Listening", {}), { ...SITE, now: new Date("2026-12-04T05:20:00Z") });
    expect([dotMay(el), dotOn(el), kText(el), el.querySelector(".status")!.textContent]).toEqual([true, false, "Listening", "Last played"]);
  });

  test("Countdown on its day only; Next stop never", () => {
    let el = view(tile("Countdown", { date: "2026-12-04" }));
    expect([dotOn(el), kText(el)]).toEqual([true, "Live now: Days to go"]);
    cleanup();
    el = view(tile("Countdown", { date: "2026-12-05" }));
    expect([dotMay(el), dotOn(el)]).toEqual([true, false]);
    cleanup();
    el = view(tile("Countdown", { date: "2026-12-04", live_dot: false }));
    expect(dotMay(el)).toBe(false);
    cleanup();
    el = view(tile("NextStop", { place: "OSLO", when: "SOON" }));
    expect([dotMay(el), !!el.querySelector(".live")]).toEqual([false, false]);
  });
});
