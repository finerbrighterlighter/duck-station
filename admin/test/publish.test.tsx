/** Publish screen (Task 5): data layer and the publish API are mocked. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { PendingItem, PostRec, PublishRec, Rec, RedirectRec, ResearcherRec, TileRec, WorkRec } from "../src/data";
import { pb } from "../src/pb";

vi.mock("../src/data", async (orig) => ({
  ...(await orig<typeof import("../src/data")>()),
  pendingInfo: vi.fn(),
  discard: vi.fn(),
}));
vi.mock("../src/screens/Publish/api", () => ({
  startPublish: vi.fn(),
  startPromote: vi.fn(),
  lastPublish: vi.fn(),
}));
vi.mock("../src/station", async (orig) => ({
  ...(await orig<typeof import("../src/station")>()),
  stationInfo: vi.fn(async () => null),
}));

import { discard, pendingInfo } from "../src/data";
import { lastPublish, startPromote, startPublish } from "../src/screens/Publish/api";
import { stationInfo, type StationInfo } from "../src/station";
import Publish from "../src/screens/Publish";
import { changedFields } from "../src/screens/Publish/ChangeRow";
import { waitForPublish } from "../src/screens/Publish/poll";
import { publishWarnings } from "../src/screens/Publish/warnings";

const route = { screen: "publish" as const, params: [] };

function rec<T extends Rec>(fields: Record<string, unknown>): T {
  const r: unknown = { id: "r" + Math.random().toString(36).slice(2, 8), collectionId: "c", collectionName: "posts", ...fields };
  return r as T;
}

const post = rec<PostRec>({
  id: "p1", title: "New title", url: "/posts/261201-x/", body: "same", pending: true,
  published: { title: "Old title", url: "/posts/261201-x/", body: "same", image_names: ["a.png"] },
});
const tile = rec<TileRec>({ id: "t1", collectionName: "tiles", type: "NextStop", size: "small", pending: true, published: null });
const gone = rec<RedirectRec>({ id: "g1", collectionName: "redirects", from: "/a/", to: "/b/", pending: true, unpublish: true, published: { from: "/a/", to: "/b/" } });

let items: PendingItem[];

/** A fake `publishes` collection for waitForPublish (it polls pb.collection("publishes").getOne). */
function fakePublishes(rows: Partial<PublishRec>[]) {
  let i = 0;
  const getOne = vi.fn(async () => rows[Math.min(i++, rows.length - 1)]);
  vi.spyOn(pb, "collection").mockImplementation(((name: string) => {
    if (name !== "publishes") throw new Error("unexpected collection " + name);
    return { getOne } as any;
  }) as any);
  return getOne;
}

beforeEach(() => {
  items = [
    { coll: "posts", rec: post, status: "Changed", label: post.url },
    { coll: "tiles", rec: tile, status: "New", label: "NextStop small" },
    { coll: "redirects", rec: gone, status: "Leaving", label: "/a/ → /b/" },
  ];
  vi.mocked(pendingInfo).mockImplementation(async () => ({ count: items.length, items: items.slice(), scheduled: [] }));
  vi.mocked(discard).mockImplementation(async (coll, id) => {
    items = items.filter((it) => it.rec.id !== id);
  });
  vi.mocked(lastPublish).mockResolvedValue(null);
  vi.mocked(startPublish).mockResolvedValue("pub1");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(pendingInfo).mockReset();
  vi.mocked(discard).mockReset();
  vi.mocked(lastPublish).mockReset();
  vi.mocked(startPublish).mockReset();
});

describe("changedFields", () => {
  test("lists editable fields that differ from the snapshot", () => {
    expect(changedFields(post)).toEqual(["title"]);
  });
  test("empty values count as equal; nested values compare deeply", () => {
    const r = rec({ a: "", b: { x: [1, 2] }, c: 3, published: { a: null, b: { x: [1, 2] }, c: 4 } });
    expect(changedFields(r)).toEqual(["c"]);
  });
});

describe("waitForPublish", () => {
  test("polls until finished and returns ok and checks", async () => {
    const getOne = fakePublishes([
      { id: "pub1", finished: "" },
      { id: "pub1", finished: "" },
      { id: "pub1", finished: "2026-12-03 10:00:00.000Z", ok: false, checks: { urls: ["missing /x/"], a11y: [] } },
    ]);
    const res = await waitForPublish("pub1", 1, 5000);
    expect(res).toEqual({ ok: false, checks: { urls: ["missing /x/"], a11y: [] } });
    expect(getOne).toHaveBeenCalledTimes(3);
  });
  test("gives up after the timeout", async () => {
    fakePublishes([{ id: "pub1", finished: "" }]);
    await expect(waitForPublish("pub1", 1, 30)).rejects.toThrow(/still running/i);
  });
});

describe("Publish screen", () => {
  test("lists pending with changed fields", async () => {
    render(<Publish route={route} />);
    expect(await screen.findByText("3 changes not live yet")).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText(/Post: \/posts\/261201-x\//)).toBeTruthy();
    expect(within(rows[0]).getByText("Changed: title")).toBeTruthy();
    expect(within(rows[0]).getByText("Changed")).toBeTruthy();
    expect(within(rows[1]).getByText("Not live yet")).toBeTruthy();
    expect(within(rows[2]).getByText("Leaves the site")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Publish 3 changes" }) as HTMLButtonElement).disabled).toBe(false);
    // every change starts ticked (Q7)
    const list = screen.getByRole("list", { name: "Changes that are not live yet" });
    expect(within(list).getAllByRole("checkbox").every((b) => (b as HTMLInputElement).checked)).toBe(true);
    // Beta only starts off (crossover C2)
    expect((screen.getByRole("checkbox", { name: /Beta site only/ }) as HTMLInputElement).checked).toBe(false);
  });

  test("no publish button with no changes", async () => {
    items = [];
    render(<Publish route={route} />);
    expect(await screen.findByText("No changes.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Publish \d/ })).toBeNull();
  });

  test("discard removes item from list", async () => {
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Discard Post: /posts/261201-x/" }));
    expect(discard).not.toHaveBeenCalled(); // asks first
    await userEvent.click(screen.getByRole("button", { name: "Yes, discard" }));
    expect(discard).toHaveBeenCalledWith("posts", "p1");
    expect(await screen.findByText("2 changes not live yet")).toBeTruthy();
    expect(screen.queryByText(/Post: \/posts\/261201-x\//)).toBeNull();
  });

  test("shows failed checks and keeps pending", async () => {
    fakePublishes([{ id: "pub1", finished: "2026-12-03 10:00:00.000Z", ok: false, checks: { urls: ["missing /x/"], layout: [] } }]);
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Publish 3 changes" }));
    expect(startPublish).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Nothing was published. The beta site did not change.")).toBeTruthy();
    expect(screen.getByText(/missing \/x\//)).toBeTruthy();
    expect(screen.queryByText(/Tile layout/)).toBeNull(); // passed checks are not listed as failures
    expect(screen.getByText("3 changes not live yet")).toBeTruthy(); // still pending
    expect(discard).not.toHaveBeenCalled();
  });

  test("run warnings show after ok and are not failures", async () => {
    fakePublishes([{ id: "pub1", finished: "2026-12-03 10:00:00.000Z", ok: true,
      checks: { urls: [], layout: [], warnings: ["check_layout.js: 390px: example warning"] } }]);
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Publish 3 changes" }));
    expect(await screen.findByText("Published to the beta site.")).toBeTruthy();
    expect(screen.getByText("Warning: check_layout.js: 390px: example warning")).toBeTruthy();
    expect(screen.queryByText("Publish failed")).toBeNull();
  });

  test("success message after ok", async () => {
    fakePublishes([{ id: "pub1", finished: "2026-12-03 10:00:00.000Z", ok: true, checks: { urls: [] } }]);
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    items = []; // the publish cleared pending
    await userEvent.click(screen.getByRole("button", { name: "Publish 3 changes" }));
    expect(await screen.findByText("Published to the beta site.")).toBeTruthy();
    expect(await screen.findByText("No changes.")).toBeTruthy();
  });

  test("shows progress while the publish runs", async () => {
    let finish!: () => void;
    const done = new Promise<void>((r) => (finish = r));
    let calls = 0;
    vi.spyOn(pb, "collection").mockImplementation((() => ({
      getOne: async () => {
        calls++;
        if (calls === 1) await done;
        return { id: "pub1", finished: "x", ok: true, checks: {} };
      },
    })) as any);
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Publish 3 changes" }));
    expect((await screen.findByRole("progressbar", { name: "Publish progress" })).getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getByText("Starting")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Publishing…" }) as HTMLButtonElement).disabled).toBe(true);
    finish();
    expect(await screen.findByText("Published to the beta site.")).toBeTruthy();
  });

  test("last publish time and result at the top", async () => {
    vi.mocked(lastPublish).mockResolvedValue(
      rec({ id: "old", started: "2026-12-01 09:00:00.000Z", finished: "2026-12-01 09:01:00.000Z", ok: false, checks: { a11y: ["x"] } }),
    );
    render(<Publish route={route} />);
    expect(await screen.findByText(/Last release: .*1 Dec 2026.*failed/)).toBeTruthy();
  });

  test("POST refused shows the error and stays usable", async () => {
    vi.mocked(startPublish).mockRejectedValue(new Error("The site CLI is missing"));
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Publish 3 changes" }));
    expect(await screen.findByText(/The site CLI is missing/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Publish 3 changes" }) as HTMLButtonElement).disabled).toBe(false));
  });
});

describe("publishWarnings", () => {
  test("an author with no affiliation in a pending work is a warning", () => {
    const people = [
      { id: "p1", key: "a", name: "Ann Rama", affiliations: [{ key: "rama", text: "Ramathibodi" }] },
      { id: "p2", key: "b", name: "Bo None", affiliations: [] },
    ] as unknown as ResearcherRec[];
    const works = [
      { id: "w1", title: "Preprint", pending: true, authors: [
        { person: "a", affiliations: ["rama"], highlight: true },
        { person: "b", affiliations: [], highlight: false },
        { id: "a", highlight: false }, // old shape: every affiliation of the person
      ] },
      { id: "w2", title: "Live, no change", pending: false, authors: [{ person: "b", affiliations: [] }] },
      { id: "w3", title: "Going away", pending: true, unpublish: true, authors: [{ person: "b", affiliations: [] }] },
    ] as unknown as WorkRec[];
    expect(publishWarnings({ works, researchers: people })).toEqual([
      "Work “Preprint”: Bo None has no affiliation for this work.",
    ]);
  });

  test("no input: no warnings", () => {
    expect(publishWarnings({})).toEqual([]);
  });
});

describe("bulk discard", () => {
  test("untick one, discard the two ticked with one confirmation", async () => {
    const user = userEvent.setup();
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await user.click(screen.getByLabelText(/Publish Redirect:/));
    expect(screen.getByText("1 unticked: kept for later.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Discard (2)" }));
    await user.click(screen.getByRole("button", { name: "Yes, discard 2" }));
    await screen.findByText("1 change not live yet");
    expect(vi.mocked(discard)).toHaveBeenCalledTimes(2);
    expect(items.map((it) => it.rec.id)).toEqual(["g1"]);
  });

  test("Untick all, Tick all; Cancel stops a discard", async () => {
    const user = userEvent.setup();
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await user.click(screen.getByRole("button", { name: "Untick all" }));
    expect((screen.getByRole("button", { name: "Publish 0 changes" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Tick all" }));
    await user.click(screen.getByRole("button", { name: "Discard (3)" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(vi.mocked(discard)).not.toHaveBeenCalled();
    expect(screen.getByText("3 changes not live yet")).toBeTruthy();
  });
});

describe("select publish (dependencies)", () => {
  const work = rec<WorkRec>({ id: "w1", collectionName: "works", url: "/works/journal/new/", title: "New paper", pending: true, published: null });
  const paper = rec<TileRec>({ id: "tf", collectionName: "tiles", type: "FeaturedPaper", size: "wide", settings: { work: "w1" }, pending: true, published: null });
  const clock = rec({ id: "tc", collectionName: "tiles", type: "Clock", size: "small", successor: "tg", pending: true, published: { type: "Clock" } });
  const goneTile = rec({ id: "tg", collectionName: "tiles", type: "Duck", size: "small", pending: true, unpublish: true, published: { type: "Duck" } });

  beforeEach(() => {
    items = [
      { coll: "posts", rec: post, status: "Changed", label: post.url },
      { coll: "tiles", rec: paper, status: "New", label: "FeaturedPaper wide" },
      { coll: "works", rec: work, status: "New", label: work.url },
    ];
  });
  const box = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;

  test("unticking a needed change unticks what needs it, with a note", async () => {
    const user = userEvent.setup();
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await user.click(box(/Publish Work:/));
    expect(box(/Publish Tile: FeaturedPaper/).checked).toBe(false);
    expect(box(/Publish Post:/).checked).toBe(true);
    expect(screen.getByText("Unticked: it needs Work: /works/journal/new/")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish 1 change" })).toBeTruthy();
  });

  test("ticking a change ticks what it needs, with a note", async () => {
    const user = userEvent.setup();
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await user.click(screen.getByRole("button", { name: "Untick all" }));
    await user.click(box(/Publish Tile: FeaturedPaper/));
    expect(box(/Publish Work:/).checked).toBe(true);
    expect(box(/Publish Post:/).checked).toBe(false);
    expect(screen.getByText("Needed by Tile: FeaturedPaper wide")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish 2 changes" })).toBeTruthy();
  });

  test("some unticked: the one button sends the ticked ids", async () => {
    const user = userEvent.setup();
    fakePublishes([{ id: "pub1", finished: "2026-12-03 10:00:00.000Z", ok: true, checks: {} }]);
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await user.click(box(/Publish Post:/));
    await user.click(screen.getByRole("button", { name: "Publish 2 changes" }));
    expect(vi.mocked(startPublish).mock.calls[0][0]!.slice().sort()).toEqual(["tf", "w1"]);
    expect(await screen.findByText("Published to the beta site.")).toBeTruthy();
  });

  test("all ticked sends no ids (everything)", async () => {
    fakePublishes([{ id: "pub1", finished: "2026-12-03 10:00:00.000Z", ok: true, checks: {} }]);
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Publish 3 changes" }));
    expect(startPublish).toHaveBeenCalledWith(undefined, false);
  });

  test("Discard ticked also ticks the changes that break without it", async () => {
    const user = userEvent.setup();
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await user.click(screen.getByRole("button", { name: "Untick all" }));
    await user.click(box(/Publish Work:/));
    expect(box(/Publish Tile: FeaturedPaper/).checked).toBe(false); // the work needs nothing
    await user.click(screen.getByRole("button", { name: "Discard (1)" }));
    expect(box(/Publish Tile: FeaturedPaper/).checked).toBe(true);
    expect(screen.getAllByText(/Breaks without Work: \/works\/journal\/new\//).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Yes, discard 2" }));
    await screen.findByText("1 change not live yet");
    expect(vi.mocked(discard).mock.calls.map((c) => c[1]).sort()).toEqual(["tf", "w1"]);
  });

  test("a removal still used by an unticked change cannot be published", async () => {
    const user = userEvent.setup();
    items = [
      { coll: "tiles", rec: clock, status: "Changed", label: "Clock small" },
      { coll: "tiles", rec: goneTile, status: "Leaving", label: "Duck small" },
    ];
    render(<Publish route={route} />);
    await screen.findByText("2 changes not live yet");
    await user.click(box(/Publish Tile: Clock/));
    expect(screen.getByRole("alert").textContent).toMatch(/Cannot publish: Tile: Clock small uses Tile: Duck small, which is leaving/);
    expect((screen.getByRole("button", { name: "Publish 1 change" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(box(/Publish Tile: Clock/));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("button", { name: "Publish 2 changes" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("two targets (crossover C2, R8)", () => {
  const info = (over: Partial<StationInfo>): StationInfo => ({
    backup: { found: true, lines: [] }, releases: [], current: "r2", current_beta: "r2", current_main: "r1",
    main_enabled: true, publish: null, head: "", ...over,
  });
  afterEach(() => { vi.mocked(stationInfo).mockReset(); vi.mocked(stationInfo).mockResolvedValue(null as unknown as StationInfo); vi.mocked(startPromote).mockReset(); });

  test("Beta only sends beta_only; a publish to both says so", async () => {
    fakePublishes([{ id: "pub1", finished: "2026-12-05 10:00:00.000Z", ok: true, checks: {},
      targets: { beta: { state: "ok" }, main: { state: "skipped", note: "beta only (--beta-only)" } } }]);
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await userEvent.click(screen.getByRole("checkbox", { name: /Beta site only/ }));
    await userEvent.click(screen.getByRole("button", { name: "Publish 3 changes" }));
    expect(startPublish).toHaveBeenCalledWith(undefined, true);
    expect(await screen.findByText("Published to the beta site.")).toBeTruthy();
    expect(screen.getByText("The main site did not change: beta only (--beta-only).")).toBeTruthy();
  });

  test("a failed main upload shows a partial failure and points at Send to main site", async () => {
    vi.mocked(stationInfo).mockResolvedValue(info({}));
    fakePublishes([{ id: "pub1", finished: "2026-12-05 10:00:00.000Z", ok: true, checks: {},
      targets: { beta: { state: "ok", release: "r3" }, main: { state: "failed", previous: "r1", note: "DeployError: 503" } } }]);
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    await userEvent.click(screen.getByRole("button", { name: "Publish 3 changes" }));
    expect(await screen.findByText("Published to the beta site only")).toBeTruthy();
    expect(screen.getByText(/DeployError: 503/)).toBeTruthy();
    expect(screen.queryByText("Published to the beta site.")).toBeNull();
  });

  test("Send to main site asks first, then runs and reports", async () => {
    vi.mocked(stationInfo).mockResolvedValue(info({}));
    vi.mocked(startPromote).mockResolvedValue("pro1");
    fakePublishes([{ id: "pro1", finished: "2026-12-05 10:00:00.000Z", ok: true, checks: {}, kind: "promote" }]);
    render(<Publish route={route} />);
    const btn = await screen.findByRole("button", { name: "Send to main site" });
    expect(screen.getByText(/Beta site: release/).textContent).toContain("r2");
    await userEvent.click(btn);
    expect(startPromote).not.toHaveBeenCalled();
    expect(screen.getByText("Send release r2 to the main site?")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(startPromote).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Sent to main site.")).toBeTruthy();
  });

  test("Send to main site is off when main serves beta's release, and hidden while main is off", async () => {
    vi.mocked(stationInfo).mockResolvedValue(info({ current_main: "r2" }));
    render(<Publish route={route} />);
    expect(((await screen.findByRole("button", { name: "Send to main site" })) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    vi.mocked(stationInfo).mockResolvedValue(info({ main_enabled: false }));
    render(<Publish route={route} />);
    await screen.findByText("3 changes not live yet");
    expect(screen.queryByRole("button", { name: "Send to main site" })).toBeNull();
  });
});
