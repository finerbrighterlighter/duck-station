// @pb
/** App shell: login gate, hash routes, Publish badge (throwaway PocketBase). */
import { cleanup, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { App } from "../src/App";
import { createDraft, pendingCount } from "../src/data";
import { logout } from "../src/pb";
import { parseHash } from "../src/route";
import { EDITOR } from "./creds";

beforeEach(() => { logout(); location.hash = ""; });
afterEach(() => { cleanup(); logout(); });

describe("parseHash", () => {
  test("screens and params", () => {
    expect(parseHash("#/text/pages/abc")).toEqual({ screen: "text", params: ["pages", "abc"] });
    expect(parseHash("#/posts/x1")).toEqual({ screen: "posts", params: ["x1"] });
    expect(parseHash("#/works")).toEqual({ screen: "works", params: [] });
    expect(parseHash("")).toEqual({ screen: "station", params: [] });
    expect(parseHash("#/")).toEqual({ screen: "station", params: [] });
    expect(parseHash("#/home")).toEqual({ screen: "home", params: [] });
    expect(parseHash("#/nope/1")).toEqual({ screen: "station", params: [] });
    expect(parseHash("#/posts?q=dengue%20fever&kind=essay&lang=")).toEqual({ screen: "posts", params: [], query: { q: "dengue fever", kind: "essay" } });
  });
});

describe("App", () => {
  test("wrong password shows the error", async () => {
    render(<App />);
    await userEvent.type(await screen.findByLabelText("Email"), EDITOR.email);
    await userEvent.type(screen.getByLabelText("Password"), "nope");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Email or password is wrong.")).toBeTruthy();
  });

  test("grouped desktop menu and 5 phone tabs (Q2)", async () => {
    const { Nav, GROUPS } = await import("../src/ui/Nav");
    render(<Nav current="posts" count={3} />);
    expect(GROUPS.map((g) => g.name).filter(Boolean)).toEqual(["Content", "Site", "Advanced"]);
    const tabs = document.querySelector(".nav-tabs")!;
    const top = [...tabs.children].map((c) => (c.tagName === "DETAILS" ? c.querySelector("summary")!.textContent : c.textContent)!.replace(/\(.*$/, "").trim().replace(/\d+$/, ""));
    expect(top).toEqual(["Station", "Board", "New", "Publish", "More"]);
    // Posts is under More on the phone: "More" is marked as the current tab
    expect(tabs.querySelector(".tab-more")!.className).toContain("on");
  });

  test("log in, route by hash, badge counts pending, refreshes after save", async () => {
    render(<App />);
    await userEvent.type(await screen.findByLabelText("Email"), EDITOR.email);
    await userEvent.type(screen.getByLabelText("Password"), EDITOR.password);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(document.querySelector('[data-screen="station"]')).toBeTruthy());

    for (const s of ["home", "posts", "works", "publish", "text", "station"]) {
      location.hash = `#/${s}`;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      await waitFor(() => expect(document.querySelector(`[data-screen="${s}"]`)).toBeTruthy());
    }

    const badge = () => screen.getByRole("link", { name: /^Publish, \d+ changes?$/ }).getAttribute("aria-label")!;
    await waitFor(() => expect(badge()).toMatch(/\d+/));
    const shown = () => Number(badge().match(/\d+/)![0]);
    // other test files write to the same PocketBase in parallel: compare with a fresh count
    await createDraft("redirects", { from: `/app-test-${Date.now()}/`, to: "/", code: 301 });
    await waitFor(async () => expect(shown()).toBe(await pendingCount(true)), { timeout: 5000 });
    expect(shown()).toBeGreaterThan(0);
  });
});
