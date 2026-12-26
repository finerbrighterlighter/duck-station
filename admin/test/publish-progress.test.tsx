/** Publish progress (owner, 2026-12-03): bar, step, time and log from the polled `publishes` row. */
import { act, cleanup, render, screen, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { PublishRec, Rec } from "../src/data";
import { pb } from "../src/pb";

vi.mock("../src/data", async (orig) => ({
  ...(await orig<typeof import("../src/data")>()),
  pendingInfo: vi.fn(),
}));
vi.mock("../src/screens/Publish/api", () => ({ startPublish: vi.fn(), lastPublish: vi.fn() }));

import { pendingInfo } from "../src/data";
import { lastPublish, startPublish } from "../src/screens/Publish/api";
import Publish from "../src/screens/Publish";
import { duration, PublishProgress } from "../src/screens/Publish/Progress";

const T0 = new Date("2026-12-03T10:00:00Z").getTime();
const at = (s: number) => new Date(T0 + s * 1000).toISOString().replace("T", " ");

const log = [
  { time: at(0), text: "Collect changes" },
  { time: at(1), text: "3 change(s); release 20261203-100001" },
  { time: at(2), text: "Astro build" },
];
const running = { id: "pub1", started: at(0), finished: "", ok: false, step: "build", progress: 10, log } as unknown as PublishRec;
const failedRow = {
  ...running, finished: at(80), step: "urls", progress: 50,
  log: [...log, { time: at(80), text: "Failed: Check: old addresses: missing URL: /x/" }],
  checks: { urls: ["missing URL: /x/"], layout: [] },
} as unknown as PublishRec;
const okRow = { ...running, finished: at(72), ok: true, step: "done", progress: 100, checks: { urls: [] } } as unknown as PublishRec;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("duration", () => {
  test("seconds, then minutes and seconds", () => {
    expect(duration(42_000)).toBe("42 s");
    expect(duration(65_000)).toBe("1 min 05 s");
  });
});

describe("PublishProgress", () => {
  test("running: percent, step, ticking time and the log", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0 + 65_000);
    render(<PublishProgress row={running} state="running" since={0} />);
    const bar = screen.getByRole("progressbar", { name: "Publish progress" });
    expect(bar.getAttribute("aria-valuenow")).toBe("10");
    expect(bar.getAttribute("aria-valuetext")).toBe("10%: Making the site");
    expect(screen.getByText("Making the site")).toBeTruthy();
    expect(screen.getByText("10%")).toBeTruthy();
    expect(screen.getByText("1 min 05 s so far")).toBeTruthy();
    await act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByText("1 min 07 s so far")).toBeTruthy();
    const details = screen.getByText("Log (3 lines)").closest("details")!;
    expect(details.open).toBe(false); // folded until opened
    expect(within(details).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Collect changes$/),
      expect.stringMatching(/release 20261203-100001$/),
      expect.stringMatching(/Astro build$/),
    ]);
  });

  test("before the first row: Starting at 0 %", () => {
    render(<PublishProgress row={null} state="running" since={Date.now()} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getByText("Starting")).toBeTruthy();
    expect(screen.queryByText(/^Log/)).toBeNull();
  });

  test("failed: red at the failed step, below 100 %, with the stop time", () => {
    const { container } = render(<PublishProgress row={failedRow} state="failed" since={0} />);
    expect(container.querySelector(".pub-progress")!.classList.contains("is-failed")).toBe(true);
    expect(screen.getByText("Failed at: Checking old addresses")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText("Stopped after 1 min 20 s")).toBeTruthy();
  });

  test("success: 100 % and the total time", () => {
    render(<PublishProgress row={okRow} state="ok" since={0} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
    expect(screen.getByText("All steps done")).toBeTruthy();
    expect(screen.getByText("Took 1 min 12 s")).toBeTruthy();
  });
});

describe("Publish screen with progress", () => {
  beforeEach(() => {
    vi.mocked(pendingInfo).mockResolvedValue({ count: [].length, items: [], scheduled: [] });
    vi.mocked(lastPublish).mockResolvedValue(null);
    vi.mocked(startPublish).mockResolvedValue("pub1");
  });

  /** getOne returns `first` at once, then waits for release() and returns `last`
   * (the screen polls every 2 s, so the second row shows after about 2 s). */
  function twoPolls(first: PublishRec, last: PublishRec) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let n = 0;
    vi.spyOn(pb, "collection").mockImplementation((() => ({
      getOne: async () => (n++ === 0 ? first : (await gate, last)),
    })) as any);
    return () => release();
  }

  test("shows the running row, then the failed step and the check messages once", async () => {
    vi.mocked(pendingInfo).mockResolvedValue({ count: [{ coll: "posts", rec: { id: "p1" } as Rec, status: "Changed", label: "/x/" }].length, items: [{ coll: "posts", rec: { id: "p1" } as Rec, status: "Changed", label: "/x/" }], scheduled: [] });
    const release = twoPolls(running, failedRow);
    render(<Publish route={{ screen: "publish", params: [] }} />);
    await screen.findByText("1 change not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Publish 1 change" }));
    expect(await screen.findByText("Making the site")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("10");
    release();
    expect(await screen.findByText("Failed at: Checking old addresses", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("Publish failed")).toBeTruthy();
    expect(screen.getAllByText(/missing URL: \/x\//).filter((el) => el.tagName === "LI" && !el.closest("details"))).toHaveLength(1);
    expect(screen.getByText("Log (4 lines)")).toBeTruthy();
  });

  test("success shows 100 % and the total time under the message", async () => {
    vi.mocked(pendingInfo).mockResolvedValue({ count: [{ coll: "posts", rec: { id: "p1" } as Rec, status: "Changed", label: "/x/" }].length, items: [{ coll: "posts", rec: { id: "p1" } as Rec, status: "Changed", label: "/x/" }], scheduled: [] });
    const release = twoPolls(running, okRow);
    render(<Publish route={{ screen: "publish", params: [] }} />);
    await screen.findByText("1 change not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Publish 1 change" }));
    await screen.findByText("Making the site");
    release();
    expect(await screen.findByText("Published to the beta site.", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("Took 1 min 12 s")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });
});
