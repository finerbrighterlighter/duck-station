// @pb
/**
 * UX redesign 2026-12-03, media library (Q1 + Q10), with the library and its writes
 * mocked (no PocketBase records needed):
 *   pages of 40 files ("Show more", "Show all"); search covers every file;
 *   images load lazily with a size; on a phone: a compact list, actions in a "⋯" menu,
 *   Delete asks first and names the file and where it is stored.
 */
import { cleanup, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { MediaItem } from "../src/media/library";

const ITEMS: MediaItem[] = Array.from({ length: 95 }, (_, i) => {
  const name = `file_${String(i).padStart(3, "0")}.${i < 5 ? "png" : "pdf"}`;
  const rec = { id: `f${i}`, collectionId: "c", collectionName: "files", path: `/docs/${name}`, file: name } as any;
  return {
    key: `files/f${i}/${name}`, coll: "files", recId: rec.id, rec, field: "file", stored: name, name,
    path: `/docs/${name}`, mdRef: `/docs/${name}`, type: i < 5 ? "image" : "pdf", owner: "site",
    status: "Live", size: 2048, usedBy: i === 1 ? [{ coll: "works", id: "w1", label: "A paper", where: "PDF", href: "#/works/w1" }] : [],
  } as MediaItem;
});

vi.mock("../src/media/library", async (orig) => ({
  ...(await orig<typeof import("../src/media/library")>()),
  loadLibrary: vi.fn(async () => ({ items: ITEMS, data: {} })),
}));
const deleteItem = vi.fn(async () => "Removed. It leaves the site when you publish.");
vi.mock("../src/media/actions", async (orig) => ({
  ...(await orig<typeof import("../src/media/actions")>()),
  deleteItem: (...a: unknown[]) => (deleteItem as any)(...a),
}));

const { default: Media, PAGE } = await import("../src/screens/Media");

const setPhone = (on: boolean) => {
  (window as any).matchMedia = (q: string) => ({ matches: on && q.includes("760"), media: q, addEventListener() {}, removeEventListener() {} });
};
const files = () => within(screen.getByRole("list", { name: "Files" })).queryAllByRole("listitem").filter((li) => li.parentElement?.getAttribute("aria-label") === "Files");

beforeEach(() => deleteItem.mockClear());
afterEach(() => { cleanup(); location.hash = ""; delete (window as any).matchMedia; });

describe("media pages (Q1)", () => {
  test("40 files at first, more on demand; the search covers every file", async () => {
    expect(PAGE).toBe(40);
    render(<Media route={{ screen: "media", params: [] }} />);
    await screen.findByText(/^95 of 95 files/);
    expect(files()).toHaveLength(40);
    expect(screen.getByText("Showing 40 of 95.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Show 40 more" }));
    expect(files()).toHaveLength(80);
    await userEvent.click(screen.getByRole("button", { name: "Show 15 more" }));
    expect(files()).toHaveLength(95);
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
    // a search finds a file past the first page
    await userEvent.type(screen.getByLabelText("Search"), "file_090");
    expect(files()).toHaveLength(1);
    expect(screen.getByText(/^1 of 95 files/)).toBeTruthy();
  });

  test("thumbnails load lazily, with a size", async () => {
    render(<Media route={{ screen: "media", params: [] }} />);
    await screen.findByText(/^95 of 95 files/);
    const img = document.querySelector(".mi-thumb img") as HTMLImageElement;
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("decoding")).toBe("async");
    expect(img.getAttribute("width")).toBeTruthy();
    expect(img.getAttribute("height")).toBeTruthy();
  });

  test("a link from the work PDF control opens the library searched for the file", async () => {
    render(<Media route={{ screen: "media", params: [], query: { q: "file_001.png" } }} />);
    await screen.findByText(/^1 of 95 files/);
    expect(screen.getByRole("link", { name: "A paper" }).getAttribute("href")).toBe("#/works/w1");
  });
});

describe("media on a phone (Q10)", () => {
  test("a compact list; the actions sit in a ⋯ menu; Delete asks first", async () => {
    setPhone(true);
    render(<Media route={{ screen: "media", params: [], query: { q: "file_007" } }} />);
    await screen.findByText(/^1 of 95 files/);
    expect(document.querySelector(".media-rows")).toBeTruthy();
    expect(document.querySelector(".media-grid")).toBeNull();
    expect(screen.queryByRole("group", { name: "View" })).toBeNull(); // no grid/list switch on a phone
    const row = files()[0];
    expect(within(row).getByText("file_007.pdf")).toBeTruthy();
    expect(within(row).getByText(/PDF · 2 KB/)).toBeTruthy();
    expect(within(row).queryByRole("button", { name: /^Delete/ })).toBeNull(); // folded
    const more = within(row).getByRole("button", { name: "Actions for file_007.pdf" });
    expect(more.textContent).toBe("⋯");
    await userEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(within(row).getByRole("button", { name: "Delete file_007.pdf" }));
    let dlg = await screen.findByRole("dialog", { name: "Delete this file?" });
    expect(within(dlg).getByText("file_007.pdf")).toBeTruthy();
    expect(within(dlg).getByText(/Saved in the site files/)).toBeTruthy();
    await userEvent.click(within(dlg).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deleteItem).not.toHaveBeenCalled();

    await userEvent.click(within(row).getByRole("button", { name: "Delete file_007.pdf" }));
    dlg = await screen.findByRole("dialog", { name: "Delete this file?" });
    await userEvent.click(within(dlg).getByRole("button", { name: "Delete file_007.pdf" }));
    await waitFor(() => expect(deleteItem).toHaveBeenCalledTimes(1));
  });

  test("a file in use cannot be deleted: the dialog lists its users", async () => {
    setPhone(true);
    render(<Media route={{ screen: "media", params: [], query: { q: "file_001" } }} />);
    await screen.findByText(/^1 of 95 files/);
    const row = files()[0];
    expect(within(row).getByRole("link", { name: "A paper" })).toBeTruthy(); // the row links to the work
    await userEvent.click(within(row).getByRole("button", { name: "Actions for file_001.png" }));
    await userEvent.click(within(row).getByRole("button", { name: "Delete file_001.png" }));
    const dlg = await screen.findByRole("dialog", { name: "This file is in use" });
    expect(within(dlg).getByRole("link", { name: "A paper" })).toBeTruthy();
    expect(deleteItem).not.toHaveBeenCalled();
  });
});
