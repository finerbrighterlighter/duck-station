/**
 * Owner-efficiency plan (2026-12-05) on the Publish screen:
 *   A7  "Nothing changed since the last failed publish" (retry.ts): same commit, same record stamps;
 *   C2  the progress box sits above the change list;
 *   C9  waitForPublish takes the row from realtime and reads it only as a slow safety net.
 */
import { cleanup, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { PendingItem, PublishRec, Rec } from "../src/data";
import { pb } from "../src/pb";

vi.mock("../src/data", async (orig) => ({
  ...(await orig<typeof import("../src/data")>()),
  pendingInfo: vi.fn(),
}));
vi.mock("../src/screens/Publish/api", () => ({ startPublish: vi.fn(), lastPublish: vi.fn() }));
vi.mock("../src/station", async (orig) => ({
  ...(await orig<typeof import("../src/station")>()),
  stationInfo: vi.fn(),
}));

import { pendingInfo } from "../src/data";
import { stationInfo } from "../src/station";
import { lastPublish } from "../src/screens/Publish/api";
import Publish from "../src/screens/Publish";
import { firstFailure, sameAsLastFailure } from "../src/screens/Publish/retry";
import { SAFETY_EVERY, waitForPublish } from "../src/screens/Publish/poll";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const item = (id: string, updated: string): PendingItem =>
  ({ coll: "posts", rec: { id, updated, title: id, url: `/posts/${id}/` } as unknown as Rec, status: "Changed", label: `/posts/${id}/` });
const failed = (over: Partial<PublishRec> = {}) => ({
  id: "f1", kind: "publish", finished: "2026-12-05 10:00:30.000Z", ok: false, step: "layout", commit: SHA,
  changes: [{ collection: "posts", id: "a", updated: "2026-12-05 09:59:00.000Z" }, { collection: "posts", id: "b", updated: "2026-12-05 09:58:00.000Z" }],
  checks: { urls: [], layout: ["390px: 1 hole(s) in the 2-column tile grid: row 3 col 2"] },
  ...over,
} as unknown as PublishRec);
const same = [item("a", "2026-12-05 09:59:00.000Z"), item("b", "2026-12-05 09:58:00.000Z")];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("sameAsLastFailure (A7)", () => {
  test("same commit and the same records with the same stamps", () => {
    expect(sameAsLastFailure(failed(), SHA, same)).toBe(true);
    expect(sameAsLastFailure(failed(), SHA, [...same].reverse())).toBe(true); // order does not matter
  });
  test("a new commit, an edited record, another selection or a new record: no warning", () => {
    expect(sameAsLastFailure(failed(), "f".repeat(40), same)).toBe(false);
    expect(sameAsLastFailure(failed(), SHA, [same[0], item("b", "2026-12-05 10:05:00.000Z")])).toBe(false);
    expect(sameAsLastFailure(failed(), SHA, [same[0]])).toBe(false);
    expect(sameAsLastFailure(failed(), SHA, [same[0], item("c", "2026-12-05 09:58:00.000Z")])).toBe(false);
  });
  test("no warning after a good publish, a running one, a rollback, or a failure a retry can pass", () => {
    expect(sameAsLastFailure(null, SHA, same)).toBe(false);
    expect(sameAsLastFailure(failed({ ok: true }), SHA, same)).toBe(false);
    expect(sameAsLastFailure(failed({ finished: "" }), SHA, same)).toBe(false);
    expect(sameAsLastFailure(failed({ kind: "rollback" }), SHA, same)).toBe(false);
    expect(sameAsLastFailure(failed({ step: "deploy" }), SHA, same)).toBe(false);
    expect(sameAsLastFailure(failed({ step: "lock" }), SHA, same)).toBe(false);
    for (const step of ["build", "cv", "commit", "swap"]) expect(sameAsLastFailure(failed({ step }), SHA, same)).toBe(false);
    // a check that broke rather than found a problem
    expect(sameAsLastFailure(failed({ step: "a11y", checks: { a11y: ["a11y.js timed out after 600 s"] } }), SHA, same)).toBe(false);
    expect(sameAsLastFailure(failed({ step: "a11y", checks: { a11y: ["a11y check crashed: x"] } }), SHA, same)).toBe(false);
    expect(sameAsLastFailure(failed({ step: "a11y", checks: { a11y: ["390px /: [axe] color-contrast: low"] } }), SHA, same)).toBe(true);
  });
  test("unknown: no head, no commit, rows from before the stamps", () => {
    expect(sameAsLastFailure(failed(), "", same)).toBe(false);
    expect(sameAsLastFailure(failed({ commit: "" }), SHA, same)).toBe(false);
    expect(sameAsLastFailure(failed({ changes: [{ id: "a" }, { id: "b" }] }), SHA, same)).toBe(false);
  });
  test("firstFailure names the check and its first message", () => {
    expect(firstFailure(failed(), { layout: "Tile layout has no holes" }))
      .toBe("Tile layout has no holes: 390px: 1 hole(s) in the 2-column tile grid: row 3 col 2");
    expect(firstFailure(null, {})).toBe("");
  });
});

describe("Publish screen", () => {
  beforeEach(() => {
    vi.mocked(pendingInfo).mockResolvedValue({ count: 2, items: same, scheduled: [] });
  });

  test("warns before a retry that would fail the same way; the button still works", async () => {
    vi.mocked(lastPublish).mockResolvedValue(failed());
    vi.mocked(stationInfo).mockResolvedValue({ backup: { found: true, lines: [] }, releases: [], current: "", publish: null, head: SHA });
    render(<Publish route={{ screen: "publish", params: [] }} />);
    expect(await screen.findByText(/Nothing changed since Publish failed last time/)).toBeTruthy();
    expect(screen.getByText(/Board has no gaps: 390px/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Publish 2 changes" }) as HTMLButtonElement).disabled).toBe(false);
  });

  test("no warning when the code changed", async () => {
    vi.mocked(lastPublish).mockResolvedValue(failed());
    vi.mocked(stationInfo).mockResolvedValue({ backup: { found: true, lines: [] }, releases: [], current: "", publish: null, head: "f".repeat(40) });
    render(<Publish route={{ screen: "publish", params: [] }} />);
    await screen.findByText("2 changes not live yet");
    expect(screen.queryByText(/Nothing changed since/)).toBeNull();
  });

  test("the progress box comes before the change list (C2)", async () => {
    vi.mocked(lastPublish).mockResolvedValue(null);
    vi.mocked(stationInfo).mockRejectedValue(new Error("offline"));
    render(<Publish route={{ screen: "publish", params: [] }} />);
    const list = await screen.findByRole("list", { name: "Changes that are not live yet" });
    const status = document.querySelector('.publish [role="status"]')!;
    expect(status.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("waitForPublish with realtime (C9)", () => {
  test("takes rows from the subscription and reads the row only once at the start", async () => {
    vi.stubGlobal("EventSource", class {});
    let push!: (e: { record: Record<string, unknown> }) => void;
    const unsub = vi.fn(async () => {});
    const getOne = vi.fn(async () => ({ id: "pub1", finished: "", step: "build" }));
    const subscribe = vi.fn(async (_id: string, cb: typeof push) => { push = cb; return unsub; });
    vi.spyOn(pb, "collection").mockImplementation((() => ({ getOne, subscribe })) as any);
    const rows: unknown[] = [];
    const wait = waitForPublish("pub1", 2000, 60000, pb, (r) => rows.push(r.step));
    await vi.waitFor(() => expect(getOne).toHaveBeenCalledTimes(1));
    push({ record: { id: "pub1", finished: "", step: "a11y" } });
    push({ record: { id: "pub1", finished: "2026-12-05 10:00:00.000Z", ok: true, step: "done", checks: { urls: [] } } });
    await expect(wait).resolves.toEqual({ ok: true, checks: { urls: [] } });
    expect(subscribe.mock.calls[0][0]).toBe("pub1");
    expect(getOne).toHaveBeenCalledTimes(1); // no 2 s poll while realtime works
    expect(rows).toEqual(["build", "a11y", "done"]);
    expect(unsub).toHaveBeenCalled();
    expect(SAFETY_EVERY).toBeGreaterThanOrEqual(10000);
  });

  test("does not wait for a subscription that hangs (a reconnecting event stream)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.stubGlobal("EventSource", class {});
      let n = 0;
      const getOne = vi.fn(async () => (++n < 2 ? { finished: "" } : { finished: "x", ok: true, checks: {} }));
      const subscribe = vi.fn(() => new Promise(() => {}));
      vi.spyOn(pb, "collection").mockImplementation((() => ({ getOne, subscribe })) as any);
      const wait = waitForPublish("pub1", 5, 60000, pb);
      await vi.advanceTimersByTimeAsync(3100);
      await expect(wait).resolves.toEqual({ ok: true, checks: {} });
    } finally {
      vi.useRealTimers();
    }
  });

  test("falls back to reading every `every` ms when the subscription fails", async () => {
    vi.stubGlobal("EventSource", class {});
    let n = 0;
    const getOne = vi.fn(async () => (++n < 3 ? { finished: "" } : { finished: "x", ok: false, checks: { a11y: ["e"] } }));
    const subscribe = vi.fn(async () => { throw new Error("no realtime"); });
    vi.spyOn(pb, "collection").mockImplementation((() => ({ getOne, subscribe })) as any);
    await expect(waitForPublish("pub1", 1, 5000, pb)).resolves.toEqual({ ok: false, checks: { a11y: ["e"] } });
    expect(getOne).toHaveBeenCalledTimes(3);
  });
});
