// @pb
/**
 * Dismissed warnings (2026-12-06) against the throwaway PocketBase: the Dismiss button on the
 * Station saves at once (a `dismissed_warnings` row, nothing pending), the count drops, Undo in
 * the toast and "Show again" in the "Dismissed (n)" list bring it back, and a stale key goes.
 */
import PocketBase, { BaseAuthStore } from "pocketbase";
import { cleanup, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, inject, test } from "vitest";
import { createDraft, pendingCount, save } from "../src/data";
import { dismissWarning, loadDismissed, resetDismissedCache, undismissWarning } from "../src/dismiss";
import { login, pb } from "../src/pb";
import { Station } from "../src/screens/Station/Station";
import { Toast } from "../src/ui/Toast";
import { EDITOR, SUPERUSER } from "./creds";

const su = new PocketBase(inject("pbUrl"), new BaseAuthStore());
let n = 0;
const uniq = (p: string) => `${p}${Date.now().toString(36)}${n++}`;

beforeAll(async () => {
  await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
});
beforeEach(async () => {
  localStorage.clear();
  if (!pb.authStore.isValid) await login(EDITOR.email, EDITOR.password);
  for (const r of await su.collection("dismissed_warnings").getFullList()) await su.collection("dismissed_warnings").delete(r.id);
  resetDismissedCache();
});
afterEach(() => { cleanup(); location.hash = ""; });

const count = async () => Number((await screen.findByRole("heading", { name: /^Warnings \d+$/ })).textContent!.replace(/\D/g, ""));

describe("dismissed warnings: store", () => {
  test("dismiss is saved at once, makes no pending change, twice keeps one row; show again removes it", async () => {
    const before = await pendingCount(true);
    await dismissWarning("works:abc:no-pmid");
    await dismissWarning("works:abc:no-pmid");
    expect((await su.collection("dismissed_warnings").getFullList()).map((r) => r.key)).toEqual(["works:abc:no-pmid"]);
    expect(await pendingCount(true)).toBe(before);
    resetDismissedCache();
    expect((await loadDismissed()).map((d) => d.key)).toEqual(["works:abc:no-pmid"]);
    await undismissWarning("works:abc:no-pmid");
    expect(await su.collection("dismissed_warnings").getFullList()).toEqual([]);
  });
});

describe("dismissed warnings: Station", () => {
  test("Dismiss hides the warning and lowers the count; Undo and Show again bring it back", async () => {
    const wt = uniq("Conf paper");
    const work = await createDraft("works", { type: "journal", title: wt, url: `/works/journal/${uniq("d")}/` });
    render(<><Station /><Toast /></>);
    await screen.findByRole("link", { name: `${wt}: no PMID` });
    const total = await count();

    const btn = screen.getByRole("button", { name: `Dismiss warning: ${wt}: no PMID` });
    await userEvent.click(btn);
    await waitFor(() => expect(screen.queryByRole("link", { name: `${wt}: no PMID` })).toBeNull());
    // the other issue of the same work still shows
    expect(screen.getByRole("link", { name: `${wt}: no DOI yet` })).toBeTruthy();
    expect(await count()).toBe(total - 1);
    expect((await su.collection("dismissed_warnings").getFullList()).map((r) => r.key)).toEqual([`works:${work.id}:no-pmid`]);

    // Undo in the toast
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByRole("link", { name: `${wt}: no PMID` });
    expect(await count()).toBe(total);

    // dismiss again, then "Dismissed (1)" → Show again
    await userEvent.click(screen.getByRole("button", { name: `Dismiss warning: ${wt}: no PMID` }));
    const summary = await screen.findByText("Dismissed (1)");
    await userEvent.click(summary);
    const list = summary.closest("details")!;
    expect(within(list as HTMLElement).getByText(`${wt}: no PMID`)).toBeTruthy();
    await userEvent.click(within(list as HTMLElement).getByRole("button", { name: `Show again: ${wt}: no PMID` }));
    await screen.findByRole("link", { name: `${wt}: no PMID` });
    expect(screen.queryByText(/^Dismissed \(/)).toBeNull();
    expect(await su.collection("dismissed_warnings").getFullList()).toEqual([]);
  });

  test("a dismissed issue that is gone (a PMID was added) is dropped", async () => {
    const work = await createDraft("works", { type: "journal", title: uniq("Stale"), url: `/works/journal/${uniq("s")}/` });
    await dismissWarning(`works:${work.id}:no-pmid`);
    await save("works", work.id, { pmid: "12345678" });
    resetDismissedCache();
    render(<Station />);
    await count();
    await waitFor(async () => expect(await su.collection("dismissed_warnings").getFullList()).toEqual([]));
  });
});

describe("dismissed warnings: board notes", () => {
  test("a dismissed note leaves the count; Show again brings it back", async () => {
    const { Notes } = await import("../src/ui/Help");
    const items = [{ key: "tiles:n1:no-image", text: "Photo has no image." }, { key: "tiles:n1:no-alt", text: "Photo has no alt text." }];
    render(<Notes items={items} />);
    await userEvent.click(await screen.findByRole("button", { name: /^2 warnings/ }));
    await userEvent.click(screen.getByRole("button", { name: "Dismiss warning: Photo has no image." }));
    const line = await screen.findByRole("button", { name: /^1 warning · 1 dismissed/ });
    expect(line).toBeTruthy();
    await userEvent.click(screen.getByText("Dismissed (1)"));
    await userEvent.click(screen.getByRole("button", { name: "Show again: Photo has no image." }));
    expect(await screen.findByRole("button", { name: /^2 warnings/ })).toBeTruthy();
  });
});
