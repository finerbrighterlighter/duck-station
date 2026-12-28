/**
 * Dismissed warnings (2026-12-06), pure parts: stable keys, the shown/hidden split, stale keys,
 * the button text, and the keys every warning source gives.
 */
import { describe, expect, test } from "vitest";
import { shortText, splitDismissed, staleKeys, warnKey } from "../src/dismiss";
import { stationCovers, stationWarnings } from "../src/screens/Station/warnings";
import { publishWarningItems, publishWarnings } from "../src/screens/Publish/warnings";
import { backupWarningItems } from "../src/station";
import { idBadges } from "../src/screens/Works/WorksList";
import type { PostRec, ResearcherRec, TileRec, WorkRec } from "../src/data";

const work = (o: Record<string, unknown>) => ({ id: "w1", title: "Paper", url: "/works/journal/p/", type: "journal", doi: "", pmid: "", ...o }) as unknown as WorkRec;
const D = "10.1186/s40537-025-01136-3";

describe("keys", () => {
  test("source:record:kind, colons inside a part never split it", () => {
    expect(warnKey("works", "abc", "no-pmid")).toBe("works:abc:no-pmid");
    expect(warnKey("works", "abc", "no-affiliation", "a:b")).toBe("works:abc:no-affiliation:a_b");
  });

  test("works: one warning per issue, keyed by the issue, not the words", () => {
    const w = stationWarnings({ works: [work({ short_title: "Short" })] });
    expect(w.map((x) => [x.key, x.text])).toEqual([
      ["works:w1:no-doi", "Short: no DOI yet"],
      ["works:w1:no-pmid", "Short: no PMID"],
    ]);
    // a new title: same keys
    expect(stationWarnings({ works: [work({ short_title: "Renamed" })] }).map((x) => x.key)).toEqual(["works:w1:no-doi", "works:w1:no-pmid"]);
    // a malformed DOI is another kind of issue: another key
    expect(stationWarnings({ works: [work({ doi: "10.1/x", pmid: "1" })] }).map((x) => x.key)).toEqual(["works:w1:bad-doi"]);
  });

  test("tiles, board gaps, last publish and backups have keys", () => {
    const tiles = [{ id: "t1", type: "MyPhoto", size: "huge", position: 1, settings: { source: "" } }] as unknown as TileRec[];
    const keys = stationWarnings({ works: [], tiles, publish: { id: "p1", finished: "x", ok: false, checks: {} } as any }).map((x) => x.key);
    expect(keys).toContain("tiles:t1:bad-size");
    expect(keys).toContain("publishes:p1:failed");
    expect(keys.every((k) => k.split(":").length >= 3)).toBe(true);
    const now = new Date("2026-12-10T00:00:00Z");
    expect(backupWarningItems(undefined).map((x) => x.key)).toEqual(["backup:server:unknown"]);
    expect(backupWarningItems({ found: false, lines: [] }).map((x) => x.key)).toEqual(["backup:log:missing"]);
    const failed = backupWarningItems({ found: true, lines: ["2026-12-09T03:00:00+07:00\ta.zip\t100\tfail:upload"] }, now);
    expect(failed.map((x) => x.key)).toEqual(["backup:2026-12-09T03_00_00+07_00:failed", "backup:log:none-worked"]);
  });

  test("publish warnings keep their texts and get keys", () => {
    const works = [work({ pending: true, doi: "bad", authors: [{ person: "b", affiliations: [] }] })];
    const people = [{ id: "p", key: "b", name: "Bo", affiliations: [] }] as unknown as ResearcherRec[];
    const posts = [{ id: "x1", title: "P", body: "![Uploading…](pending-3)" }] as unknown as PostRec[];
    expect(publishWarningItems({ works, researchers: people, posts, uploading: 1 }).map((x) => x.key)).toEqual([
      "works:w1:no-affiliation:b", "works:w1:bad-doi", "uploads:now:running", "posts:x1:upload-unfinished",
    ]);
    expect(publishWarnings({ works, researchers: people })[0]).toBe("Work “Paper”: Bo has no affiliation for this work.");
  });
});

describe("dismiss and show again", () => {
  const warns = [{ key: "works:w1:no-doi", text: "a" }, { key: "works:w1:no-pmid", text: "b" }];

  test("a dismissed key hides only its own warning; a new kind on the same work shows", () => {
    const { shown, hidden } = splitDismissed(warns, [{ key: "works:w1:no-pmid" }]);
    expect(shown.map((w) => w.text)).toEqual(["a"]);
    expect(hidden.map((w) => w.text)).toEqual(["b"]);
    const bad = [...warns, { key: "works:w1:bad-doi", text: "c" }];
    expect(splitDismissed(bad, [{ key: "works:w1:no-pmid" }]).shown.map((w) => w.text)).toEqual(["a", "c"]);
  });

  test("show again (the key gone): every warning shows", () => {
    expect(splitDismissed(warns, []).shown).toHaveLength(2);
  });

  test("the count counts only undismissed warnings", () => {
    const w = stationWarnings({ works: [work({})] });
    expect(splitDismissed(w, [{ key: "works:w1:no-pmid" }]).shown).toHaveLength(1);
  });
});

describe("stale keys", () => {
  test("a PMID was added: its key is stale; keys the data cannot judge stay", () => {
    const works = [work({ pmid: "12345678" }), work({ id: "w2" })];
    const now = stationWarnings({ works, tiles: [] });
    const covers = stationCovers({ works, tiles: [] });
    const dismissed = [
      { key: "works:w1:no-pmid" }, // condition gone: stale
      { key: "works:w2:no-pmid" }, // still true: stays
      { key: "works:w9:no-pmid" }, // a work not in the list: cannot judge
      { key: "works:w1:no-affiliation:b" }, // only judged while the work is pending: stays
      { key: "backup:log:missing" }, // backups were not loaded: stays
      { key: "tiles:gone:no-image" }, // a tile not in the list
      { key: "home:board:gaps" }, // the board has no gaps now: stale
    ];
    expect(staleKeys(dismissed, now, covers)).toEqual(["works:w1:no-pmid", "home:board:gaps"]);
  });

  test("nothing loaded: nothing is stale", () => {
    expect(staleKeys([{ key: "works:w1:no-pmid" }, { key: "home:board:gaps" }], [], stationCovers({}))).toEqual([]);
  });
});

describe("type rules (owner 2026-12-06: conference papers too; dismiss what does not apply)", () => {
  test("no DOI: journal, review, preprint, conference; no PMID: journal, review, conference", () => {
    const rules = ["journal", "review", "preprint", "conference", "dissertation", "report"].map((type) => [type, idBadges(work({ type }))]);
    expect(rules).toEqual([
      ["journal", ["no DOI yet", "no PMID"]],
      ["review", ["no DOI yet", "no PMID"]],
      ["preprint", ["no DOI yet"]],
      ["conference", ["no DOI yet", "no PMID"]],
      ["dissertation", []],
      ["report", []],
    ]);
    expect(idBadges(work({ doi: D, pmid: "12345678" }))).toEqual([]);
  });
});

describe("button text", () => {
  test("long warnings are cut at a word", () => {
    expect(shortText("Short one")).toBe("Short one");
    const s = shortText("Uncertainty Aware Approach for Multiple Imputation Using Conformal Prediction and Friends: no PMID");
    expect(s.length).toBeLessThanOrEqual(71);
    expect(s.endsWith("…")).toBe(true);
  });
});
