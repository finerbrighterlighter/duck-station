/**
 * Auto colour on the Home board (plan docs/plans/done/2026-12-06-auto-colour.md): the button and style
 * menu, the preview (board colours, the line, the change list), Next, Apply (one batch, one Undo,
 * successors come along), Cancel, the pin lock and the Inspector pin. In-memory data layer
 * (test/home-data.ts) with the live desktop board (web/test/fixtures/auto-colour-boards.json).
 */
import { cleanup, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { TileRec } from "../src/records";
import * as data from "../src/data";
import Home from "../src/screens/Home";
import { Toast } from "../src/ui/Toast";
import live from "../../web/test/fixtures/auto-colour-boards.json";
import { resetStore, store } from "./home-data";

vi.mock("../src/data", async () => (await import("./home-data")).dataMock());

const NOW = new Date("2026-12-06T12:00:00Z");
const home = { screen: "home" as const, params: [] };
const board = (): TileRec[] =>
  (live.tiles as any[]).map((t) => {
    const base = { ...structuredClone(t), show_from: t.show_from ?? "", show_until: t.show_until ?? "" };
    return { ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
  });
const colourOf = (id: string) => store.tiles.find((t) => t.id === id)!.settings?.colour;
/** The tile as the board's stage draws it (the site look-alike in the iframe). */
const staged = (id: string) =>
  (document.querySelector("iframe.stage-frame") as HTMLIFrameElement).contentDocument!.querySelector(`[data-tile-id="${id}"]`) as HTMLElement;

describe("auto colour", () => {
  beforeEach(() => {
    resetStore({ live: true, lists: (c) => (c === "works" ? [] : undefined) });
    store.tiles = board();
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  const start = async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Auto colour" }));
    await waitFor(() => expect(document.querySelector(".home-auto-line")!.textContent).not.toBe(""));
  };

  test("live dot rings on the board as on the site: a navy live tile rings every dot", async () => {
    render(<Home route={home} />);
    await waitFor(() => expect(staged("c9a5ba5bb7b15ac").className).toContain("c-navy")); // Listening, navy
    expect(staged("c9a5ba5bb7b15ac").closest(".tiles")!.classList.contains("rings")).toBe(true);
  });

  test("the preview shows the suggestion on the board and names it; nothing is saved", async () => {
    render(<Home route={home} />);
    const group = await screen.findByRole("group", { name: "Auto colour style" });
    expect(within(group).getByRole("button", { name: "Bands" }).getAttribute("aria-pressed")).toBe("true");
    await start();
    expect(document.activeElement?.textContent).toBe("Next suggestion"); // the focus follows the preview
    const line = document.querySelector(".home-auto-line")!.textContent!;
    expect(line).toMatch(/^Preview 1 of \d+\. Bands: \d+ bands \(\d split\), strong \d+ %, navy 1 per screen, \d+ tiles change\.$/);
    // Listening has a live dot: never navy; the board draws the suggestion and marks the change
    await waitFor(() => expect(staged("c9a5ba5bb7b15ac").className).not.toContain("c-navy"));
    expect(document.querySelector('.tile-block[data-tile-id="c9a5ba5bb7b15ac"]')!.className).toContain("auto-mark");
    expect(screen.getByText(/^Listening: Navy → /)).toBeTruthy();
    expect(data.save).not.toHaveBeenCalled();
    // Cancel: the stored colours again
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(staged("c9a5ba5bb7b15ac").className).toContain("c-navy"));
    expect(document.querySelector(".auto-mark")).toBeNull();
    expect(data.save).not.toHaveBeenCalled();
  });

  test("Next shows the next suggestion; a style change starts again at 1", async () => {
    render(<Home route={home} />);
    await start();
    const first = document.querySelector(".home-auto-list")!.textContent;
    await userEvent.click(screen.getByRole("button", { name: "Next suggestion" }));
    expect(document.querySelector(".home-auto-line")!.textContent).toMatch(/^Preview 2 of/);
    expect(document.querySelector(".home-auto-list")?.textContent).not.toBe(first);
    await userEvent.click(screen.getByRole("button", { name: "Split" }));
    expect(document.querySelector(".home-auto-line")!.textContent).toMatch(/^Preview 1 of \d+\. Split:/);
  });

  test("Apply saves every change at once with one Undo; the successor takes its predecessor's colour", async () => {
    render(<><Home route={home} /><Toast /></>);
    await start();
    const n = Number(screen.getByRole("button", { name: /^Apply \(\d+\)$/ }).textContent!.match(/\d+/)![0]);
    // Next stop changes, so its queued successor is in the list and in the count
    expect(screen.getByText(/^Text \(replaces Next stop\): Yellow → /)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /^Apply/ }));
    await screen.findByText(/^Bands colours applied to \d+ tile\(s\)\./);
    const calls = (data.save as any).mock.calls;
    expect(calls.length).toBe(n);
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Auto colour")); // the focus goes back to the button
    expect(colourOf("c9a5ba5bb7b15ac")).not.toBe("navy");
    // auto colours are not pinned
    for (const c of calls) expect(c[2].settings.colour_pin).toBeUndefined();
    // the queued Text after Next stop has Next stop's colour
    expect(colourOf("aj08uli147azre0")).toBe(colourOf("7173e5a85ad7376"));
    expect(screen.queryByRole("button", { name: "Next suggestion" })).toBeNull(); // the preview ended
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(colourOf("c9a5ba5bb7b15ac")).toBe("navy"));
    expect(store.tiles.find((t) => t.id === "c9a5ba5bb7b15ac")!.settings).toEqual({ colour: "navy", source: "listenbrainz" });
    expect(colourOf("7173e5a85ad7376")).toBe("yellow");
    expect(colourOf("aj08uli147azre0")).toBe("yellow");
  });

  test("a pinned tile keeps its colour, shows a lock, and the lock unpins it", async () => {
    store.tiles.find((t) => t.id === "c9a5ba5bb7b15ac")!.settings.colour_pin = true; // Listening, navy, pinned
    render(<><Home route={home} /><Toast /></>);
    expect(await screen.findByText(/1 pinned tile keep their colour/)).toBeTruthy();
    await start();
    expect(screen.queryByText(/^Listening:/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Unpin the colour of Listening" }));
    await screen.findByText(/Listening unpinned/);
    expect(store.tiles.find((t) => t.id === "c9a5ba5bb7b15ac")!.settings).toEqual({ colour: "navy", source: "listenbrainz" });
    expect(screen.queryByRole("button", { name: /^Unpin the colour/ })).toBeNull();
  });

  test("Inspector: a colour button pins; Default clears the colour and the pin; Unpin keeps the colour", async () => {
    render(<Home route={home} />);
    await userEvent.click(await screen.findByRole("button", { name: /^Quack/ }));
    const insp = await screen.findByRole("complementary", { name: /Tile settings/ });
    await userEvent.click(within(insp).getByRole("button", { name: "White" }));
    await waitFor(() => expect(store.tiles.find((t) => t.id === "joe3azek1z1t53i")!.settings).toMatchObject({ colour: "white", colour_pin: true }));
    await userEvent.click(within(insp).getByRole("button", { name: "Unpin" }));
    await waitFor(() => expect(store.tiles.find((t) => t.id === "joe3azek1z1t53i")!.settings.colour_pin).toBeUndefined());
    expect(colourOf("joe3azek1z1t53i")).toBe("white");
    await userEvent.click(within(insp).getByRole("button", { name: "Navy" }));
    await waitFor(() => expect(store.tiles.find((t) => t.id === "joe3azek1z1t53i")!.settings.colour_pin).toBe(true));
    await userEvent.click(within(insp).getByRole("button", { name: /^Default/ }));
    await waitFor(() => expect(store.tiles.find((t) => t.id === "joe3azek1z1t53i")!.settings).not.toHaveProperty("colour"));
    expect(store.tiles.find((t) => t.id === "joe3azek1z1t53i")!.settings).not.toHaveProperty("colour_pin");
  });
});
