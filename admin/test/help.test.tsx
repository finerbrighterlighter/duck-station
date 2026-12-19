/**
 * Compact help (2026-12-06): a "How this works" disclosure, closed by default, its state kept
 * per id; the board notes line "n notes ▸" opens the list. Nothing is removed, only folded.
 */
import { cleanup, render, screen } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { Help, Notes } from "../src/ui/Help";
import { resetDismissedCache } from "../src/dismiss";

beforeEach(() => { localStorage.clear(); resetDismissedCache(); });
afterEach(() => cleanup());

describe("Help", () => {
  test("closed by default; the button opens it, and the choice is kept per id", async () => {
    render(<Help id="t1">Drag a tile to swap it.</Help>);
    const btn = screen.getByRole("button", { name: "How this works" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Drag a tile to swap it.").closest("[hidden]")).toBeTruthy();
    await userEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Drag a tile to swap it.").closest("[hidden]")).toBeNull();
    expect(btn.getAttribute("aria-controls")).toBe(screen.getByText("Drag a tile to swap it.").id);
    cleanup();
    render(<><Help id="t1">Again.</Help><Help id="t2" label="About colour">Other.</Help></>);
    expect(screen.getByRole("button", { name: "How this works" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "About colour" }).getAttribute("aria-expanded")).toBe("false");
  });
});

describe("Notes", () => {
  test("one line with the count; it opens the list, each note with Dismiss", async () => {
    render(<Notes items={[{ key: "tiles:a:no-image", text: "Photo has no image." }, { key: "tiles:a+b:pair-differs", text: "Clock: Desktop and Phone differ." }]} />);
    const btn = await screen.findByRole("button", { name: /^2 warnings/ });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Dismiss warning: Photo has no image." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dismiss warning: Clock: Desktop and Phone differ." })).toBeTruthy();
  });

  test("no notes: nothing", async () => {
    const { container } = render(<Notes items={[]} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
});
