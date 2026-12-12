/**
 * About timeline settings (owner, 2026-12-05), unit tests of the pure helpers: lib/about.ts over
 * the automatic timeline and lib/duck-map.ts section ducks. The built page: about-timeline.test.ts.
 */
import { describe, expect, it } from "vitest";
import type { Tile } from "../src/lib/pb";
import {
  NEXT_ID, candidates, chosenDucks, moveTimelineRow, patchTimeline, placeNowId, removeTimelineRow, timeline, timelineConfig, timelineTable, timelineWarnings,
} from "../src/lib/about";
import { markSections, sectionDucks, zoneDuck } from "../src/lib/duck-map";
import { renderWithToc } from "../src/lib/markdown-core";
const NOW = "2026-12-03T05:00:00Z";
const ALL = new Set(["dentist", "epidemiologist", "data-engineer", "norway", "thai", "burmese", "researcher", "phd-student"]);

const BODY = [
  "## Yangon, 2012–2019", "", "I trained as a dentist.", "",
  "## Bangkok, 2019–2021", "", "Data work.", "",
  "## What I am working on", "", "Things.", "",
].join("\n");
const next: Tile = {
  id: "ns", collectionId: "c", collectionName: "tiles", published_at: null, type: "NextStop", size: "wide", position: 1,
  settings: { place: "TRONDHEIM", when: "JAN 2027" }, label_mm: "", show_from: null, show_until: "2027-01-15T00:00:00.000Z", successor: "",
} as Tile;
const { headings, html } = renderWithToc(BODY);
const now = new Date(NOW);

describe("timeline settings (unit)", () => {
  it("scan: one candidate per h2 in body order, then the Next stop; ids are the site's heading ids", () => {
    const c = candidates(headings, [next], now);
    expect(c.map((x) => [x.id, x.show])).toEqual([
      ["yangon-2012-2019", true], ["bangkok-2019-2021", true], ["what-i-am-working-on", false], [NEXT_ID, true],
    ]);
    expect(c[2].stop).toEqual({ place: "What I am working on", when: "", href: "#what-i-am-working-on" });
    expect(c[3].stop).toEqual({ place: "Trondheim", when: "from January 2027", next: true });
  });

  it("empty or missing config: the automatic timeline", () => {
    const auto = timeline(headings, [next], now);
    expect(auto.map((s) => s.place)).toEqual(["Yangon", "Bangkok", "Trondheim"]);
    for (const c of [undefined, null, [], "junk", [{ id: "" }, 3, null]]) expect(timeline(headings, [next], now, c)).toEqual(auto);
  });

  it("hide a stop, show a heading that is no stop, custom sup / label / sub", () => {
    const out = timeline(headings, [next], now, [
      { id: "bangkok-2019-2021", show: false },
      { id: "what-i-am-working-on", show: true, sup: " now ", label: "Work", sub: "Mostly code" },
      { id: "yangon-2012-2019", label: "Yangon (dentistry)" },
      { id: NEXT_ID, sub: "Moving soon" },
    ]);
    expect(out).toEqual([
      { place: "Yangon (dentistry)", when: "2012–2019", href: "#yangon-2012-2019" },
      { place: "Work", when: "now", href: "#what-i-am-working-on", sub: "Mostly code" },
      { place: "Trondheim", when: "from January 2027", next: true, sub: "Moving soon" },
    ]);
  });

  it("custom duck: data-duck of the section; auto, unknown and the Next stop row are left out", () => {
    const cfg = [
      { id: "yangon-2012-2019", duck: "book" }, { id: "bangkok-2019-2021", duck: "auto" },
      { id: "what-i-am-working-on", duck: "no-such-duck" }, { id: NEXT_ID, duck: "suitcase" },
    ];
    expect(Object.fromEntries(chosenDucks(cfg))).toEqual({ "yangon-2012-2019": "book" });
    const marked = sectionDucks(markSections(html, ALL, chosenDucks(cfg)));
    expect(Object.fromEntries(marked)).toEqual({ "yangon-2012-2019": "book", "bangkok-2019-2021": "data-engineer", "what-i-am-working-on": "duck" });
    expect(sectionDucks(markSections(html, ALL)).get("yangon-2012-2019")).toBe("dentist");
    expect(timelineWarnings(cfg)).toEqual(["page /about/: timeline duck “no-such-duck” of “what-i-am-working-on” is not a kit duck; using Automatic"]);
  });

  it("table: candidates with their rows, then saved rows whose heading is gone", () => {
    const rows = timelineTable(candidates(headings, [next], now), [{ id: "gone", label: "Old" }, { id: "bangkok-2019-2021", show: false }]);
    expect(rows.map((r) => [r.id, !!r.candidate, r.row?.label ?? r.row?.show ?? null])).toEqual([
      ["yangon-2012-2019", true, null], ["bangkok-2019-2021", true, false], ["what-i-am-working-on", true, null], [NEXT_ID, true, null], ["gone", false, "Old"],
    ]);
    expect(removeTimelineRow([{ id: "gone" }, { id: "x", sup: "a" }], "gone")).toEqual([{ id: "x", sup: "a" }]);
  });

  it("patch: keeps only what differs from automatic, and drops rows back at automatic", () => {
    let c = patchTimeline([], "a", { show: true }, true);
    expect(c).toEqual([]);
    c = patchTimeline(c, "a", { sup: "2019" }, true);
    expect(c).toEqual([{ id: "a", sup: "2019" }]);
    c = patchTimeline(c, "a", { show: false, duck: "book" }, true);
    expect(c).toEqual([{ id: "a", show: false, sup: "2019", duck: "book" }]);
    c = patchTimeline(c, "a", { show: true, sup: "", duck: "auto" }, true);
    expect(c).toEqual([]);
    expect(timelineConfig(patchTimeline([{ id: "b", label: "B" }], "a", { label: "A" }, false))).toEqual([{ id: "b", label: "B" }, { id: "a", label: "A" }]);
  });

  it("ids that are Object.prototype names (\"## Constructor\", \"## toString\") get their own ducks, not prototype members", () => {
    const r = renderWithToc("## Constructor\n\nText.\n\n## toString\n\nMore.\n\n## __proto__\n\nEnd.\n");
    expect(r.headings.map((h) => h.id)).toEqual(["constructor", "tostring", "proto"]);
    const auto = sectionDucks(markSections(r.html, ALL));
    expect([...auto.values()]).toEqual(["duck", "duck", "duck"]);
    expect(sectionDucks(markSections(r.html, ALL, chosenDucks([{ id: "constructor", duck: "book" }]))).get("constructor")).toBe("book");
    expect(chosenDucks([]).get("constructor")).toBeUndefined();
    expect(sectionDucks("").get("constructor")).toBeUndefined();
    expect(zoneDuck("constructor")).toBe("");
    expect(zoneDuck("toString")).toBe("");
    expect(zoneDuck("Europe/Oslo")).toBe("norway");
    expect(timeline(r.headings, [], now, [{ id: "constructor", show: true }]).map((s) => s.place)).toEqual(["Constructor"]);
  });

  it("whitespace: stored values are trimmed; whitespace-only values are not stored", () => {
    expect(patchTimeline([], "a", { sup: "  2019 ", label: "   ", sub: "\t" }, true)).toEqual([{ id: "a", sup: "2019" }]);
    expect(patchTimeline([{ id: "a", label: "X" }], "a", { label: "  " }, true)).toEqual([]);
    expect(timeline(headings, [], now, [{ id: "yangon-2012-2019", sup: "   ", label: " ", sub: "  " }])[0])
      .toEqual({ place: "Yangon", when: "2012–2019", href: "#yangon-2012-2019" });
  });

  it("two headings name the Next stop's place: the last one takes the Next stop", () => {
    const two = renderWithToc("## Trondheim, 2015–2016\n\nA.\n\n## Bangkok, 2019–2021\n\nB.\n\n## Trondheim, from 2027\n\nC.\n").headings;
    const out = timeline(two, [next], now);
    expect(out.map((s) => [s.place, s.when, !!s.next])).toEqual([
      ["Trondheim", "2015–2016", false], ["Bangkok", "2019–2021", false], ["Trondheim", "from January 2027", true],
    ]);
  });

  it("the owner hides the heading that took the Next stop: the Next stop stays as its own stop", () => {
    const withT = renderWithToc(BODY + "\n## Trondheim, from 2027\n\nNext.\n").headings;
    expect(candidates(withT, [next], now).map((c) => c.id)).not.toContain(NEXT_ID);
    const cfg = [{ id: "trondheim-from-2027", show: false }, { id: NEXT_ID, sub: "Soon" }];
    expect(candidates(withT, [next], now, cfg).map((c) => c.id)).toContain(NEXT_ID);
    const out = timeline(withT, [next], now, cfg);
    expect(out.map((s) => [s.place, s.when, s.href ?? "", s.sub ?? ""])).toEqual([
      ["Yangon", "2012–2019", "#yangon-2012-2019", ""], ["Bangkok", "2019–2021", "#bangkok-2019-2021", ""], ["Trondheim", "from January 2027", "", "Soon"],
    ]);
    expect(out.at(-1)!.next).toBe(true);
  });

  it("move settings to a renamed heading", () => {
    expect(moveTimelineRow([{ id: "old", label: "L" }, { id: "x", sup: "s" }], "old", "new")).toEqual([{ id: "new", label: "L" }, { id: "x", sup: "s" }]);
    expect(moveTimelineRow([{ id: "old", label: "L" }, { id: "new", sup: "s" }], "old", "new")).toEqual([{ id: "new", label: "L" }]);
  });

  it("a hidden Next stop row stays hidden when its place matches a heading; the heading shows as a plain stop", () => {
    const withT = renderWithToc(BODY + "\n## Trondheim, from 2027\n\nNext.\n").headings;
    const out = timeline(withT, [next], now, [{ id: NEXT_ID, show: false }]);
    expect(out.map((s) => [s.place, s.when, !!s.next])).toEqual([
      ["Yangon", "2012–2019", false], ["Bangkok", "2019–2021", false], ["Trondheim", "from 2027", false],
    ]);
  });

  it("the Next stop row's sup and sub flow into the merged heading stop; the heading row wins", () => {
    const withT = renderWithToc(BODY + "\n## Trondheim, from 2027\n\nNext.\n").headings;
    const nx = { id: NEXT_ID, sup: "early 2027", sub: "Moving" };
    expect(timeline(withT, [next], now, [nx]).at(-1)).toEqual({ place: "Trondheim", when: "early 2027", href: "#trondheim-from-2027", next: true, sub: "Moving" });
    expect(timeline(withT, [next], now, [nx, { id: "trondheim-from-2027", sup: "Jan", sub: "PhD" }]).at(-1))
      .toEqual({ place: "Trondheim", when: "Jan", href: "#trondheim-from-2027", next: true, sub: "PhD" });
  });

  it("place now: the last \"Place, years\" stop before the Next stop, also when the owner hides its line", () => {
    expect(placeNowId(headings, [next], now)).toBe("bangkok-2019-2021");
    const withT = renderWithToc(BODY + "\n## Trondheim, from 2027\n\nNext.\n").headings;
    expect(placeNowId(withT, [next], now)).toBe("bangkok-2019-2021");
    expect(placeNowId(withT, [], now)).toBe("trondheim-from-2027");
    expect(placeNowId(renderWithToc("## Off duty\n\nx\n").headings, [next], now)).toBe("");
  });

  it("Burmese \"Place, years\" headings: the Burmese comma and Myanmar digits", () => {
    const mm = renderWithToc("## ရန်ကုန်၊ ၂၀၁၂–၂၀၁၉\n\nက\n\n## ဘန်ကောက်, ၂၀၁၉-၂၀၂၁\n\nခ\n\n## Trondheim၊ from ၂၀၂၇\n\nဂ\n\n## အလုပ်မဟုတ်တာတွေ\n\nဃ\n").headings;
    expect(candidates(mm, [], now).map((c) => [c.stop.place, c.stop.when, c.show])).toEqual([
      ["ရန်ကုန်", "၂၀၁၂–၂၀၁၉", true], ["ဘန်ကောက်", "၂၀၁၉–၂၀၂၁", true], ["Trondheim", "from ၂၀၂၇", true], ["အလုပ်မဟုတ်တာတွေ", "", false],
    ]);
    // the Burmese Trondheim heading takes the Next stop like the English one
    expect(timeline(mm, [next], now).at(-1)).toMatchObject({ place: "Trondheim", when: "from January 2027", next: true });
    // and its country duck: duck-map reads the same rule
    expect(sectionDucks(markSections(renderWithToc("## Trondheim၊ ၂၀၂၇–၂၀၃၁\n\nဂ\n").html, ALL)).get("trondheim-၂၀၂၇-၂၀၃၁")).toBe("norway");
  });
});
