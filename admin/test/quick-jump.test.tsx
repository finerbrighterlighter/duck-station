/** Quick Jump command palette (Admin overhaul, 2026-12-27): Cmd/Ctrl+K or Find button. */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/preact";
import { contentJumpItems, matchJump, staticJumpItems } from "../src/ui/jump";
import { QuickJump } from "../src/ui/QuickJump";

vi.mock("../src/data", () => ({
  listCached: vi.fn(async (coll: string) => {
    if (coll === "posts") return [{ id: "p1", title: "Leaving CEB", url: "/posts/leaving-ceb/", pending: true, published: { title: "Leaving CEB" } }];
    if (coll === "works") return [{ id: "w1", title: "Hypertension Multi-State", short_title: "RHT multi-state", doi: "10.1000/rht", type: "journal", pending: false, published: { title: "Hypertension Multi-State" } }];
    if (coll === "tiles") return [{ id: "t1", type: "Contact", layout_name: "phone", settings: { label: "Contact" }, pending: false, published: { type: "Contact" } }];
    return [];
  }),
}));

beforeEach(() => {
  location.hash = "#/station";
});

afterEach(() => {
  cleanup();
});

describe("jump index and matching", () => {
  it("finds Settings tabs by plain-English keywords without hunting menus", () => {
    const all = staticJumpItems(2);
    expect(matchJump(all, "phone")[0]?.to).toBe("#/settings");
    expect(matchJump(all, "based in")[0]?.to).toBe("#/settings/schedule");
    expect(matchJump(all, "aurora")[0]?.to).toBe("#/settings/ducks");
    expect(matchJump(all, "github")[0]?.to).toBe("#/settings/github");
    expect(matchJump(all, "publish")[0]?.title).toBe("Publish (2)");
  });

  it("matches content items across posts, works, and tiles in any word order", () => {
    const items = [
      ...staticJumpItems(1),
      ...contentJumpItems({
        posts: [{ id: "p1", title: "Leaving CEB", url: "/posts/leaving-ceb/", pending: true, published: { title: "Leaving CEB" } } as any],
        works: [{ id: "w1", title: "Apparent Resistant Hypertension", short_title: "RHT study", doi: "10.1000/xyz", type: "journal", published: { title: "Apparent Resistant Hypertension" } } as any],
        tiles: [{ id: "t1", type: "Contact", layout_name: "phone", settings: { label: "Reach me" }, published: { type: "Contact" } } as any],
      }),
    ];
    expect(matchJump(items, "ceb leaving")[0]?.to).toBe("#/posts/p1");
    expect(matchJump(items, "10.1000/xyz")[0]?.to).toBe("#/works/w1");
    expect(matchJump(items, "reach phone")[0]?.to).toBe("#/home/tile/t1");
  });
});

describe("QuickJump dialog", () => {
  it("filters live items, supports keyboard navigation, and jumps on Enter", async () => {
    const onClose = vi.fn();
    render(<QuickJump open={true} count={1} onClose={onClose} />);
    const input = await screen.findByPlaceholderText(/Jump to a screen/i);
    await waitFor(() => expect(screen.getByText(/Leaving CEB/)).toBeTruthy());

    fireEvent.input(input, { target: { value: "rht" } });
    await waitFor(() => expect(screen.getByText("RHT multi-state")).toBeTruthy());

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe("#/works/w1");
  });

  it("closes on a single Escape press even with text in the search box", async () => {
    const onClose = vi.fn();
    render(<QuickJump open={true} count={0} onClose={onClose} />);
    const input = await screen.findByPlaceholderText(/Jump to a screen/i);
    fireEvent.input(input, { target: { value: "phone" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows Clear search when nothing matches", async () => {
    render(<QuickJump open={true} count={0} onClose={() => {}} />);
    const input = await screen.findByPlaceholderText(/Jump to a screen/i);
    fireEvent.input(input, { target: { value: "zzzz-no-match" } });
    expect(await screen.findByText(/Nothing matched/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect((input as HTMLInputElement).value).toBe("");
  });
});
