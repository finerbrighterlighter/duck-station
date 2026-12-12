/** "Why not on the site?" and the page-weight headroom (streamline 2026-12-08, audit C Q3, Q7). */
import { cleanup, render, screen } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { pb } from "../src/pb";
import { WhyButton } from "../src/ui/Why";
import { homeLine, loadWeight, postLine, resetWeight, type Weight } from "../src/weight";

afterEach(() => { cleanup(); vi.restoreAllMocks(); resetWeight(); });

const W: Weight = {
  release: "20261207-174828", budgets: { home: 38, post: 24, page: 25 },
  home: { url: "/", bytes: 37678 }, posts: { "/posts/a/": 14016, "/posts/big/": 23962 }, heaviest_post: { url: "/posts/big/", bytes: 23962 },
};

describe("weight lines", () => {
  test("home and post headroom from the last release", () => {
    expect(homeLine(W)).toBe("Home page: 36.8 of 38 KB at the last release (1.2 KB free).");
    expect(postLine(W, "/posts/a/")).toBe("This post: 13.7 of 24 KB at the last release (10.3 KB free).");
    expect(postLine(W, "/posts/new/")).toBe("Heaviest post: 23.4 of 24 KB at the last release (0.6 KB free).");
    expect(homeLine({ ...W, home: { url: "/", bytes: 39219 } })).toBe("Home page: 38.3 of 38 KB at the last release (0.3 KB over).");
    expect(homeLine(null)).toBe("");
  });

  test("one request per session; a failure answers null and tries again later", async () => {
    const send = vi.spyOn(pb, "send").mockResolvedValue(W as any);
    expect(await loadWeight()).toEqual(W);
    expect(await loadWeight()).toEqual(W);
    expect(send).toHaveBeenCalledTimes(1);
    resetWeight();
    send.mockRejectedValueOnce(new Error("down"));
    expect(await loadWeight()).toBeNull();
    expect(await loadWeight()).toEqual(W);
  });
});

describe("WhyButton", () => {
  test("asks the server and shows the first cause", async () => {
    const send = vi.spyOn(pb, "send").mockResolvedValue({ id: "abcdefghijklmno", coll: "tiles", label: "Contact tile",
      causes: [{ code: "waiting", text: "It waits for the tile before it (NextStop) to end on 18 Jan 2027, 07:00 (Bangkok time)." }] } as any);
    render(<WhyButton id="abcdefghijklmno" />);
    await userEvent.click(screen.getByRole("button", { name: "Why not on the site?" }));
    expect((await screen.findByRole("status")).textContent).toBe("It waits for the tile before it (NextStop) to end on 18 Jan 2027, 07:00 (Bangkok time).");
    expect(send).toHaveBeenCalledWith("/api/why/abcdefghijklmno", { method: "GET" });
  });

  test("an error says so; an unsaved item has no button", async () => {
    vi.spyOn(pb, "send").mockRejectedValue(new Error("The site CLI is missing"));
    render(<WhyButton id="abcdefghijklmno" />);
    await userEvent.click(screen.getByRole("button", { name: "Why not on the site?" }));
    expect((await screen.findByRole("status")).textContent).toBe("Could not check: The site CLI is missing");
    cleanup();
    const { container } = render(<WhyButton id="new3" />);
    expect(container.innerHTML).toBe("");
  });
});
