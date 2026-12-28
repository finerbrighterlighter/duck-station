/** Admin layout (owner request 2026-12-03): the burger hides the desktop nav; right panels resize. */
import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../src/data", () => ({ onChange: () => () => {}, pendingCount: vi.fn(async () => 0) }));

import { Shell } from "../src/ui/Shell";
import { PANEL_DEFAULT, PANEL_MIN, SplitHandle } from "../src/ui/layout";

beforeEach(() => { localStorage.clear(); document.documentElement.style.removeProperty("--panel-w"); });
afterEach(() => cleanup());

describe("burger", () => {
  test("hides and shows the nav, says so, and remembers it", async () => {
    const { container } = render(<Shell route={{ screen: "home", params: [] }}><p>work</p></Shell>);
    const burger = screen.getByRole("button", { name: "Hide the menu" });
    expect(burger.getAttribute("aria-controls")).toBe("admin-nav");
    expect(burger.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("admin-nav")).toBeTruthy();
    await userEvent.click(burger);
    expect(container.querySelector(".shell")!.className).toContain("nav-off");
    expect(screen.getByRole("button", { name: "Show the menu" }).getAttribute("aria-expanded")).toBe("false");
    cleanup();
    const again = render(<Shell route={{ screen: "home", params: [] }}><p>work</p></Shell>);
    expect(again.container.querySelector(".shell")!.className).toContain("nav-off"); // remembered
  });
});

describe("side panel handle", () => {
  const width = () => document.documentElement.style.getPropertyValue("--panel-w");
  test("arrow keys widen and narrow, within 280 px and 60 % of the window; double-click resets", () => {
    Object.defineProperty(window, "innerWidth", { value: 1440, configurable: true });
    render(<div class="split"><div /><aside /><SplitHandle /></div>);
    const h = screen.getByRole("separator", { name: "Side panel width" });
    expect(h.getAttribute("aria-valuenow")).toBe(String(PANEL_DEFAULT));
    fireEvent.keyDown(h, { key: "ArrowLeft" });
    expect(width()).toBe(`${PANEL_DEFAULT + 16}px`);
    expect(localStorage.getItem("htb.admin.panel-width")).toBe(String(PANEL_DEFAULT + 16));
    fireEvent.keyDown(h, { key: "End" });
    expect(width()).toBe("864px"); // 60 % of 1440
    fireEvent.keyDown(h, { key: "Home" });
    expect(width()).toBe(`${PANEL_MIN}px`);
    fireEvent.keyDown(h, { key: "ArrowRight" });
    expect(width()).toBe(`${PANEL_MIN}px`); // never under the minimum
    fireEvent.dblClick(h);
    expect(width()).toBe("");
    expect(h.getAttribute("aria-valuenow")).toBe(String(PANEL_DEFAULT));
  });
  test("drag: the width is the distance from the pointer to the panel's right edge", () => {
    render(<div class="split"><div /><aside /><SplitHandle /></div>);
    const h = screen.getByRole("separator");
    (h.parentElement as HTMLElement).getBoundingClientRect = () => ({ right: 1400 }) as DOMRect;
    fireEvent.pointerDown(h, { button: 0, clientX: 1070, pointerId: 1 });
    fireEvent.pointerMove(h, { clientX: 900, pointerId: 1 });
    expect(width()).toBe("500px");
    fireEvent.pointerUp(h, { pointerId: 1 });
    fireEvent.pointerMove(h, { clientX: 700, pointerId: 1 });
    expect(width()).toBe("500px");
  });
});
