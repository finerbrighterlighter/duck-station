// @pb
/**
 * Live tiles from the oslo feeds (2026-12-04) in the admin:
 *   - fit.ts: Top artist in the Fun group with a line; the fit rule (a whole board row; small, wide,
 *     tall, large); the hole picker lists it. The separate Audiobook template is gone (2026-12-04:
 *     audiobooks are Reading items), so the picker does not list it.
 *   - TileView: the site's markup from the site's models (lib/live-tiles.ts) on now.json; the quiet line
 *   - Reading: the sources checkboxes, the merged list with audiobooks, the kind marks and names,
 *     the one-item kind label, the cover rule (text row, no <img>; a cover view with a coverless
 *     item draws as a List)
 *   - SchemaForm: the new options (period, list length with `when`, sources checkboxes)
 */
import { cleanup, render, screen } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { useState } from "preact/hooks";
import { afterEach, describe, expect, test } from "vitest";
import { REGISTRY } from "@site/lib/tiles";
import type { TileRec } from "../src/records";
import { CATEGORIES, WHAT, categoryOf, fits, starterSettings } from "../src/screens/Home/fit";
import { HolePicker } from "../src/screens/Home/Picker";
import { SchemaForm } from "../src/screens/Home/SchemaForm";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { dotOn, kText } from "./live-dot-kit";

const NOW = new Date("2026-12-04T05:00:00Z");
const LIVE = {
  top_artists: { data: { source: "koito", href: "https://music.htunteza.com", week: [
    { name: "QWER", count: 40, href: "https://music.htunteza.com/artist/16", image: "https://music.htunteza.com/image/a/300x300.webp" },
    { name: "HANRORO", count: 1, href: "https://music.htunteza.com/artist/17" }], month: [], year: [] } },
  reading: { data: { items: [
    { source: "book", href: "", image: "", title: "Tokyo Dreaming", meta: "35 % · Emiko Jean", at: "2026-12-04T04:00:00Z" },
    { source: "audiobook", href: "", image: "https://covers.openlibrary.org/b/id/1-M.jpg?default=false", title: "Project Hail Mary", meta: "45 % listened · Andy Weir", at: "2026-12-04T03:00:00Z" },
    { source: "anilist", href: "https://anilist.co/manga/1", image: "https://s4.anilist.co/1.jpg", title: "One Piece", meta: "Chapter 1201", at: "2026-12-03T14:20:18Z" },
    { source: "book", href: "https://hardcover.app/books/mickey7", image: "https://covers.openlibrary.org/b/id/2-M.jpg", title: "Mickey7", meta: "1 % · Edward Ashton", at: "2026-11-27T11:35:01Z" }] } },
};
const SITE: SiteData = { works: [], posts: [], files: [], unsplash: [], live: LIVE as any, now: NOW, seed: 1, tiles: [] };
const tile = (type: string, settings: Record<string, unknown>, size = "wide") =>
  ({ id: "lv", type, size, position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;

function view(t: TileRec, data: SiteData = SITE): HTMLElement {
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
  return container.querySelector(".tile") as HTMLElement;
}

afterEach(cleanup);

describe("fit rule, group and picker", () => {
  test("Top artist is in Fun with a line; it needs a whole row and fits every size; no Audiobook template", () => {
    for (const t of ["TopArtist"]) {
      expect(categoryOf(t)).toBe("fun");
      expect(CATEGORIES.find((c) => c.id === "fun")!.types).toContain(t);
      expect(WHAT[t]).toBeTruthy();
      expect(starterSettings(t, SITE)).toEqual({});
      for (const shape of [{ cols: 3, rows: 1 }, { cols: 6, rows: 1 }, { cols: 3, rows: 2 }, { cols: 6, rows: 2 }]) expect(fits(t, shape, "desktop")).toBe(true);
      expect(fits(t, { cols: 6, rows: 0.5 }, "desktop")).toBe(false);
    }
    expect(REGISTRY.TopArtist.label).toBe("Top artist");
    expect(REGISTRY.Audiobook).toBeUndefined();
    expect(CATEGORIES.some((c) => c.types.includes("Audiobook"))).toBe(false);
    expect(WHAT.Audiobook).toBeUndefined();
    expect(WHAT.Reading).toMatch(/manga, books and audiobooks/);
  });

  test("the hole picker offers Top artist and Reading, not Audiobook", async () => {
    const picks: string[] = [];
    render(<HolePicker which="desktop" can={new Set(Object.keys(REGISTRY))} presets={[]} data={SITE} busy={false} phone={false}
      onPick={(c: { type: string }) => picks.push(c.type)} onClose={() => {}} shape={{ cols: 6, rows: 1 }} />);
    await userEvent.click(screen.getByRole("button", { name: /Add Top artist here/ }));
    expect(screen.queryByRole("button", { name: /audiobook\) here/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Listening to/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Add Reading here/ }));
    expect(picks).toEqual(["TopArtist", "Reading"]);
  });
});

describe("TileView: the site's markup", () => {
  test("Top artist single: the label names the period, the name, the plays and the photo; small: no photo", () => {
    let el = view(tile("TopArtist", {}));
    expect(kText(el)).toBe("Most played this week");
    expect(el.querySelector(".ta-big")!.textContent).toBe("QWER");
    expect(el.querySelector(".ta-plays")!.textContent).toBe("40 plays");
    expect(el.querySelector("img.ta-img")!.getAttribute("src")).toBe("https://music.htunteza.com/image/a/300x300.webp");
    cleanup();
    el = view(tile("TopArtist", {}, "small"));
    expect(el.querySelector("img")).toBeNull();
  });

  test("Top artist list, split-flap, an empty period: the quiet line", () => {
    let el = view(tile("TopArtist", { view: "list", length: 5, count: false }, "large"));
    expect([...el.querySelectorAll(".ta-list li")].map((li) => li.textContent)).toEqual(["QWER", "HANRORO"]);
    cleanup();
    el = view(tile("TopArtist", { flap: true }));
    expect(el.querySelector(".flap")!.getAttribute("aria-label")).toBe("QWER");
    cleanup();
    el = view(tile("TopArtist", { period: "month" }));
    expect((el.querySelector(".ta-quiet") as HTMLElement).hidden).toBe(false);
    expect(el.querySelector(".ta")!.classList.contains("is-empty")).toBe(true);
  });

  test("Reading: the merged list newest first, a text row for the coverless book; sources; a grid with it draws as a List", () => {
    let el = view(tile("Reading", { count: 4 }, "large"));
    expect([...el.querySelectorAll(".cover-title")].map((t) => t.textContent)).toEqual(["Tokyo Dreaming", "Project Hail Mary", "One Piece", "Mickey7"]);
    expect(el.querySelector("li.cover.no-img img")).toBeNull();
    expect(el.querySelectorAll("img").length).toBe(3);
    expect(kText(el)).toBe("Live now: Reading"); // a book read an hour ago: the red dot (decisions "Red dot")
    // the kind: a screen-reader name first, a symbol (CSS content) before the title
    const lis = [...el.querySelectorAll("li.cover")];
    expect(lis.map((li) => li.querySelector(".sr-only")!.textContent)).toEqual(["Book: ", "Audiobook: ", "Manga: ", "Book: "]);
    expect(lis.map((li) => li.querySelector(".cover-title")!.getAttribute("data-mark"))).toEqual(["\u00B6", "\u266A", "\u25A4", "\u00B6"]);
    expect(lis[1].querySelector(".cov-badge")!.getAttribute("aria-hidden")).toBe("true");
    expect(lis[1].querySelector(".cover-meta")!.textContent).toBe("45 % listened · Andy Weir");
    cleanup();
    el = view(tile("Reading", { sources: ["audiobooks"], view: "single" }, "large"));
    expect(kText(el)).toBe("Live now: Listening to"); // one item: the kind's verb
    expect(el.querySelector(".cov")!.classList.contains("cov-big")).toBe(true);
    cleanup();
    el = view(tile("Reading", { sources: ["audiobooks"], view: "single", label: "Ears" }, "large"));
    expect(kText(el)).toBe("Live now: Ears"); // the owner's label wins
    cleanup();
    el = view(tile("Reading", { sources: ["books"], view: "single" }, "large"));
    expect(kText(el)).toBe("Live now: Reading");
    expect(el.querySelector(".cov")!.classList.contains("cov-posters")).toBe(true); // coverless book: a List
    cleanup();
    el = view(tile("Reading", { sources: "manga", count: 4 }, "large")); // an older text value
    expect([...el.querySelectorAll(".cover-title")].map((t) => t.textContent)).toEqual(["One Piece"]);
    cleanup();
    el = view(tile("Reading", { view: "grid" }, "large"));
    expect(el.querySelector(".cov")!.classList.contains("cov-posters")).toBe(true);
    expect(el.querySelector(".cov")!.classList.contains("cov-big")).toBe(false);
    cleanup();
    el = view(tile("Reading", { view: "grid", sources: "manga" }, "large"));
    expect(el.querySelector(".cov")!.classList.contains("cov-big")).toBe(true);
  });
});

describe("SchemaForm: the new options", () => {
  function Host({ type, out }: { type: string; out: { s: Record<string, unknown> } }) {
    const [s, set] = useState<Record<string, unknown>>({});
    out.s = s;
    return (
      <div>
        <SchemaForm part="view" type={type} settings={s} onChange={set} burmese={false} />
        <SchemaForm part="options" type={type} settings={s} onChange={set} burmese={false} />
      </div>
    );
  }

  test("Top artist: period; the list length shows only in the List view and stores a number", async () => {
    const out = { s: {} as Record<string, unknown> };
    render(<Host type="TopArtist" out={out} />);
    expect(screen.queryByLabelText("Artists in the list")).toBeNull();
    expect(screen.getByLabelText("Split-flap")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Period"), "year");
    await userEvent.selectOptions(screen.getByLabelText("View"), "list");
    const len = screen.getByLabelText("Artists in the list") as HTMLInputElement;
    await userEvent.clear(len);
    await userEvent.type(len, "3");
    expect(out.s).toEqual({ period: "year", view: "list", length: 3 });
    await userEvent.clear(len);
    await userEvent.type(len, "9");
    expect(screen.getByText(/Artists in the list: “9” is not a number from 1 to 5/)).toBeTruthy();
  });

  test("Reading: sources are checkboxes, all on; the last one cannot be unchecked; all three removes the key", async () => {
    const out = { s: {} as Record<string, unknown> };
    render(<Host type="Reading" out={out} />);
    const group = screen.getByRole("group", { name: "Sources" });
    const box = (name: RegExp) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
    expect(group).toBeTruthy();
    expect([box(/Manga/), box(/Books/), box(/Audiobooks/)].map((b) => b.checked)).toEqual([true, true, true]);
    await userEvent.click(box(/Manga/));
    expect(out.s).toEqual({ sources: ["books", "audiobooks"] });
    await userEvent.click(box(/^Books/));
    expect(out.s).toEqual({ sources: ["audiobooks"] });
    expect(box(/Audiobooks/).disabled).toBe(true);
    await userEvent.click(box(/Manga/));
    await userEvent.click(box(/^Books/));
    expect(out.s).toEqual({});
    expect(screen.queryByRole("combobox", { name: "Sources" })).toBeNull();
  });

  test("Reading: an older text value shows as its boxes", () => {
    render(<SchemaForm part="options" type="Reading" settings={{ sources: "books" }} onChange={() => {}} burmese={false} />);
    const box = (name: RegExp) => (screen.getByRole("checkbox", { name }) as HTMLInputElement).checked;
    expect([box(/Manga/), box(/^Books/), box(/Audiobooks/)]).toEqual([false, true, false]);
  });
});
