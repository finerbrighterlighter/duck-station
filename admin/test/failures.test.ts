/** Owner help for publish failures (streamline 2026-12-08, audit C F6): meaning, next step, who fixes it. */
import { describe, expect, test } from "vitest";
import { failureHelp, helpLine, warningHelp } from "../src/screens/Publish/failures";
import { stationWarnings } from "../src/screens/Station/warnings";

describe("failureHelp", () => {
  test("the lock: wait and publish again, the owner can do it", () => {
    const h = failureHelp("lock", ["locked: another publish is running"])!;
    expect(h.who).toBe("You");
    expect(h.todo).toMatch(/^Wait one minute and publish again\./);
  });
  test("page weight: untick or ask an agent; the budget is the owner's decision", () => {
    const h = failureHelp("weight", ["Home page / 38.3 KB, budget 38 KB: remove bytes or raise the budget in py/htb/publish/checks.py (PAGE_BUDGETS)"])!;
    expect(h.who).toBe("You or an agent");
    expect(h.todo).toContain("Untick the change");
    expect(h.todo).toContain("budget is your decision");
  });
  test("the Name role line does not fit: make the tile one row taller on that board (2026-12-12)", () => {
    const msg = "1440px: overflow: Role line does not fit. Make the Name tile one row taller on the Desktop board. Name large (x) content is 45 px taller than the tile (405 px)";
    const h = failureHelp("layout", [msg])!;
    expect(h.who).toBe("You");
    expect(h.todo).toBe("Open the Board, select Desktop, and make the Name tile one row taller. Then publish again.");
    expect(failureHelp("layout", [msg.replace(/Desktop/g, "Phone")])!.todo).toContain("select Phone");
    expect(failureHelp("layout", ["1440px: overflow: Works large (x) content is 9 px taller than the tile (405 px)"])!.todo).toMatch(/^Open the Board, fill the gap/);
  });
  test("a stopped job and a code error", () => {
    expect(failureHelp("build", ["stopped: the publish process ended without finishing"])!.who).toBe("You, then an agent");
    expect(failureHelp("build", ["KeyError: 'ducks'"])!.who).toBe("An agent");
    // an unknown tile type stops the build (lib/tile-types.ts asTile): the owner fixes the tile
    const bad = failureHelp("build", ['Error: tiles record t123: unknown tile type "Bogus"'])!;
    expect(bad.who).toBe("You");
    expect(bad.means).toContain('"Bogus", tile t123');
    expect(failureHelp("ducks", ["KeyError: 'ducks'"])!.who).toBe("An agent");
  });
  test("synced sources: a warning that never blocks; the agent runs the sync", () => {
    const h = warningHelp("stamps: duck-mascot: behind (resync): run python3 ops/sync_ducks.py")!;
    expect(h).toBe(failureHelp("stamps"));
    expect(h.todo).toMatch(/^You can publish\./);
    expect(warningHelp("ducks: ducks: the kit changed (a -> b); run python3 ops/sync_ducks.py")).toBe(h);
    expect(warningHelp("check_layout.js: 820px: same colour clump")).toBeNull();
    expect(warningHelp("exhibition: /works/journal/x/: no exhibition label; the poster shows “X”")!.who).toBe("You or an agent");
    expect(warningHelp("images: /posts/x/a.webp 782.4 KB, over 300 KB: make a smaller copy")!.means).toMatch(/300 KB/);
    expect(helpLine(h)).toMatch(/Who fixes it: An agent\.$/);
  });
  test("an unknown check has no note", () => {
    expect(failureHelp("only", ["half a pair"])).toBeNull();
  });
});

test("Station: a failed publish says the next step and who fixes it", () => {
  const publish = { id: "p1", finished: "2026-12-07 17:49:21.000Z", ok: false, kind: "publish",
    checks: { stamps: [], weight: ["Home page / 38.3 KB, budget 38 KB: remove bytes"] } };
  const w = stationWarnings({ publish } as any).find((x) => x.group === "Last release")!;
  expect(w.text).toMatch(/^Publish failed \(weight: Home page .*\)\. The site did not change\. Untick the change .* Who fixes it: You or an agent\.$/);
});
