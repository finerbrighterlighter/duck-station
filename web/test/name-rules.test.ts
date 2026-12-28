// @vitest-environment jsdom
/**
 * More ducks pass (2026-12-04): the Name tile duck rules (lib/name-rules.ts) and the runtime
 * copy of the pick (public/js/tiles-runtime.js nameRuleDuck), which must agree.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { BASE_SEED, SEED, WEATHER_SEED, baseProblems, dayIn, settleBase, zoneAt, duckHref, duckLinkError, duckLinkName, packRules, packText, rareProblem, ruleDuck, rulePick, ruleProblem, storedRules, swapDuck, unpackLink, withFixed, type Packed } from "../src/lib/name-rules";
import { readFileSync } from "node:fs";
import { textHref } from "../src/lib/text-tile";
import { KIT_DUCKS } from "../src/lib/tile-options";
// @ts-ignore plain JS module
import * as rt from "../public/js/tiles-runtime.js";

const at = (iso: string) => new Date(`${iso}T12:00:00`); // local noon

describe("Name tile duck rules", () => {
  const [B, A] = SEED.rules;

  it("no duck_rules key: the seed rules; a stored empty list: only the fixed rows, switched off", () => {
    expect(storedRules({})).toBe(SEED);
    expect(storedRules(undefined)).toBe(SEED);
    expect(storedRules({ duck_rules: { rules: [] } }).rules).toEqual([{ ...B, off: true }, { ...A, off: true }]);
    expect(storedRules({ duck_rules: { rules: [null, 3, { from: "01-01", until: "01-01", duck: "santa", group: "event" }], rare: "x" } }))
      .toEqual({ rules: [B, A, { from: "01-01", until: "01-01", duck: "santa", group: "event" }], rare: null, weather: WEATHER_SEED });
    expect(SEED.rules.map((r) => r.group)).toEqual([
      "birthday", "aurora", "th", "global", "mm", "mm", "mm", "mm", "mm", "no", "no", "no", "no", "no", "no", "no",
      "global", "global", "global", "global", "global", "global", "global", "global", "global", "global", "global"]);
    expect(SEED.rules.some((r) => r.duck === "thanksgiving")).toBe(false);
    for (const r of SEED.rules) expect([r.duck, ruleProblem(r)]).toEqual([r.duck, ""]);
    for (const r of SEED.rules) expect(r.label).toBeTruthy();
  });

  it("migration: the old seed becomes the new seed; an edited old list keeps its order (once rules on top, the rest after the fixed rows)", () => {
    const old = [
      { from: "12-20", until: "12-31", duck: "santa", note: "Christmas" },
      { from: "10-31", until: "10-31", duck: "halloween", note: "Halloween" },
      { from: "05-17", until: "05-17", duck: "syttende-mai", note: "Norway's national day" },
      { from: "04-13", until: "04-16", duck: "thingyan", note: "Thingyan, the Burmese new year" },
    ];
    expect(withFixed(old)).toEqual(SEED.rules);
    const edited = [old[1], { date_from: "2027-03-01", date_until: "2027-03-03", duck: "party-hat" }, old[0]];
    const got = withFixed(edited);
    expect(got.slice(0, 4)).toEqual([
      { date_from: "2027-03-01", date_until: "2027-03-03", duck: "party-hat", group: "dates", label: undefined },
      B, A,
      // it sat before the seed's nisse (shared days), so it wins over it (first)
      { ...old[0], group: "event", label: "Christmas", first: true }]);
    // halloween shares no day with a seed rule: it stays at the end of Your events
    expect(got.at(-1)).toEqual({ ...old[1], group: "event", label: "Halloween" });
    // the new seed holidays whose duck the old list does not use come too
    expect(new Set(got.map((r) => r.duck))).toEqual(new Set(["party-hat", ...SEED.rules.map((r) => r.duck)]));
    // the fixed rows move up, keeping their edits; once rules (in their order) stay above them
    const off = { ...A, off: true, label: "Lights!" };
    const d1 = { date_from: "2027-01-01", date_until: "2027-01-01", duck: "published", group: "dates" as const };
    const d2 = { ...d1, duck: "speaker" };
    expect(withFixed([SEED.rules[5], d1, off, B, d2])).toEqual([d1, d2, B, off, SEED.rules[5]]);
  });

  it("every seed duck has the filled duck and both line renders on the site and in the admin", () => {
    for (const r of SEED.rules) for (const style of ["", "blueprint/", "blueprint-yellow/"]) {
      expect(existsSync(join(__dirname, "..", "public", "ducks", `${style}${r.duck}.svg`))).toBe(true);
      expect(existsSync(join(__dirname, "..", "..", "admin", "public", "ducks", `${style}${r.duck}.svg`))).toBe(true);
    }
  });

  it("rule problems: bad days, end before start, unknown ducks", () => {
    expect(ruleProblem({ from: "12-20", until: "01-05", duck: "santa" })).toBe(""); // wraps the year end
    expect(ruleProblem({ from: "13-01", until: "12-31", duck: "santa" })).toMatch(/MM-DD/);
    expect(ruleProblem({ from: "12-20", duck: "santa" } as any)).toMatch(/MM-DD/);
    expect(ruleProblem({ from: "02-30", until: "03-01", duck: "santa" })).toMatch(/does not have/);
    expect(ruleProblem({ from: "02-29", until: "02-29", duck: "santa" })).toBe(""); // leap years only
    expect(ruleProblem({ from: "04-31", until: "04-31", duck: "santa" })).toMatch(/does not have/);
    expect(ruleProblem({ date_from: "2027-01-05", date_until: "2027-01-01", duck: "party-hat" })).toMatch(/before/);
    expect(ruleProblem({ date_from: "2027-1-5", date_until: "2027-01-06", duck: "party-hat" })).toMatch(/YYYY-MM-DD/);
    expect(ruleProblem({ from: "01-01", until: "01-01", duck: "no-such-duck" })).toMatch(/not a kit duck/);
    expect(ruleProblem({ kind: "holiday", id: "thanksgiving", duck: "thanksgiving" })).toMatch(/not a holiday/);
    expect(ruleProblem({ kind: "holiday", id: "easter", duck: "easter" })).toBe("");
    expect(ruleProblem({ kind: "aurora", duck: "aurora" })).toBe("");
    expect(ruleProblem({ kind: "aurora", duck: "aurora", label: "a|b" })).toMatch(/cannot hold/);
    expect(rareProblem(null)).toBe("");
    expect(rareProblem({ duck: "sceptic", one_in: 1 })).toMatch(/2 or more/);
    expect(rareProblem({ duck: "x", one_in: 20 })).toMatch(/not a kit duck/);
  });

  it("packRules drops bad rules with a warning and leaves the notes out", () => {
    const { packed, warnings } = packRules({
      rules: [
        { from: "12-20", until: "12-31", duck: "santa", note: "Christmas" },
        { from: "05-17", until: "05-17", duck: "no-such-duck" },
        { date_from: "2027-03-01", date_until: "2027-03-03", duck: "party-hat", note: "paper", label: "Paper out" },
        { date_from: "2026-11-01", date_until: "2026-11-02", duck: "party-hat" }, // ended: left out
      ],
      rare: { duck: "sceptic", one_in: 20 },
    }, undefined, at("2026-12-05"));
    expect(packed).toEqual({ r: [["12-20", "12-31", "santa"], ["2027-03-01", "2027-03-03", "party-hat", "Paper out"]], x: ["sceptic", 20] });
    expect(warnings).toEqual([expect.stringMatching(/rule 2: .*no-such-duck.* Dropped/)]);
    expect(JSON.stringify(packed)).not.toContain("Christmas");
    expect(packRules({ rules: [] }).packed).toBeNull();
    expect(packRules({ rules: [], rare: { duck: "nope", one_in: 5 } }).packed).toBeNull();
  });

  const P: Packed = {
    r: [["12-20", "01-05", "santa"], ["2027-01-01", "2027-01-02", "party-hat"], ["05-17", "05-17", "syttende-mai"], ["01-01", "01-31", "winter"]],
    x: ["sceptic", 20],
  };
  const cases: [string, number, string][] = [
    ["2026-12-04", 0.99, ""],
    ["2026-12-20", 0.99, "santa"],
    ["2026-12-31", 0.99, "santa"],
    ["2027-01-02", 0.99, "santa"], // first match wins over the once rule
    ["2027-01-06", 0.99, "winter"],
    ["2027-05-17", 0.99, "syttende-mai"],
    ["2027-05-18", 0.99, ""],
    ["2027-05-18", 0.04, "sceptic"], // rare: roll * 20 < 1
    ["2027-05-18", 0.05, ""],
    ["2026-12-25", 0.0, "santa"], // a rule beats the rare duck
  ];

  it("ruleDuck: year wrap, first match wins, once rules, the rare duck after the rules", () => {
    for (const [d, roll, want] of cases) expect([d, roll, ruleDuck(P, at(d), roll)]).toEqual([d, roll, want]);
    expect(ruleDuck({ r: [["2027-01-01", "2027-01-02", "party-hat"]] }, at("2027-01-02"), 0.5)).toBe("party-hat");
    expect(ruleDuck({ r: [["2027-01-01", "2027-01-02", "party-hat"]] }, at("2028-01-02"), 0.5)).toBe("");
    expect(ruleDuck(null, at("2026-12-25"), 0)).toBe("");
  });

  it("the runtime picks the same duck as the build library", () => {
    for (const [d, roll, want] of cases) expect(rt.nameRuleDuck(packText(P), at(d), roll)).toEqual([want, "", ""]);
    expect(packText({ r: [["04-13", "04-13", "songkran", "Songkran"], ["a", "a", "aurora"]], x: ["sceptic", 20] }))
      .toBe("04-13~04-13~songkran~Songkran|a~a~aurora|x~20~sceptic");
  });

  it("packs the seed: birthday, aurora flag, holidays expanded for two years, labels", () => {
    const { packed, warnings } = packRules(SEED, undefined, at("2026-12-05"));
    expect(warnings).toEqual([]);
    const r = packed!.r;
    expect(r[0]).toEqual(["10-05", "10-05", "birthday", "Birthday duck. Another lap around the sun."]);
    expect(r[1]).toEqual(["a", "a", "aurora", "Maybe we see the northern lights now.", "w:Aurora"]);
    // Myanmar full-moon festivals: fixed every-year days; Easter: 2026 passed, 2027 kept
    expect(r.filter((e) => e[2] === "thadingyut")).toEqual([["10-14", "10-16", "thadingyut", "Thadingyut, the festival of lights", "w:Thadingyut_Festival"]]);
    expect(r.filter((e) => e[2] === "easter").map((e) => e[0])).toEqual(["2027-03-28"]);
    expect(r.filter((e) => e[2] === "lunar-new-year").map((e) => e[0])).toEqual(["2027-02-06"]);
    // off rules are left out
    const off = { rules: SEED.rules.map((x) => (x.kind ? { ...x, off: true } : x)) };
    expect(packRules(off, undefined, at("2026-12-05")).packed!.r.some((e) => e[0] === "a" || e[2] === "birthday")).toBe(false);
  });

  it("priority: a dated event over birthday over aurora over Thingyan over 17 May over global; labels", () => {
    const own = { date_from: "2027-10-05", date_until: "2027-10-05", duck: "published", label: "Paper out", group: "dates" as const };
    // based in Oslo, so the aurora rule can match (based in Bangkok it never does: "Based in" below)
    const p = packRules({ rules: withFixed([...SEED.rules, own]), base: { zone: "Europe/Oslo" } }, undefined, at("2027-01-01")).packed!;
    const full = (d: string, au = false) => rulePick(p, at(d), 1, au);
    const pick = (d: string, au = false) => full(d, au).slice(0, 2);
    expect(pick("2027-10-05", true)).toEqual(["published", "Paper out"]); // the owner's dated event wins over all
    expect(pick("2028-10-05", true)).toEqual(["birthday", "Birthday duck. Another lap around the sun."]);
    expect(pick("2027-04-14", true)).toEqual(["aurora", "Maybe we see the northern lights now."]);
    expect(pick("2027-04-13")).toEqual(["songkran", "Songkran, the Thai new year"]); // the one Thailand-over-Myanmar day
    expect(pick("2027-04-14")).toEqual(["thingyan", "Thingyan, the Myanmar water festival"]);
    expect(pick("2027-04-16")).toEqual(["thingyan", "Thingyan, the Myanmar water festival"]);
    expect(pick("2028-11-13")[0]).toBe("tazaungdaing");
    expect(pick("2028-02-20")[0]).toBe("htamane");
    expect(pick("2027-04-17")).toEqual(["mont-lone-yay-baw", "Myanmar New Year: mont lone yay baw"]);
    expect(pick("2027-05-17")).toEqual(["syttende-mai", "17 May, Norway's Constitution Day"]); // over russ
    expect(pick("2027-04-22")).toEqual(["earth-day", "Earth Day"]); // russ starts on 1 May
    expect(pick("2027-05-02")).toEqual(["russ", "Russ season in Norway"]);
    expect(pick("2027-03-28")).toEqual(["paaske", "Påske: Easter at the cabin"]); // over Easter
    expect(pick("2027-02-14")).toEqual(["mothers-day", "Morsdag"]); // Norway's Mother's Day over Valentine's
    // the global Mother's Day (2nd Sunday of May) always falls in russ season: Norway first
    expect(pick("2027-05-09")).toEqual(["russ", "Russ season in Norway"]);
    expect(pick("2027-06-20")).toEqual(["fathers-day", "Father's Day"]);
    expect(pick("2027-12-23")).toEqual(["nisse", "God jul"]);
    expect(pick("2027-12-24")).toEqual(["santa", "Christmas Eve"]); // the second exception: over nisse
    expect(pick("2027-12-25")).toEqual(["nisse", "God jul"]);
    expect(pick("2027-12-26")).toEqual(["nisse", "God jul"]);
    expect(pick("2027-12-27")).toEqual(["", ""]);
    expect(pick("2027-12-31")).toEqual(["new-year", "Happy new year"]);
    expect(pick("2028-01-01")).toEqual(["sleep", "Sleeping off the new year"]);
    expect(pick("2027-10-31")).toEqual(["halloween", "Halloween"]);
    expect(pick("2027-07-01")).toEqual(["", ""]);
    expect(pick("2027-07-01", true)[0]).toBe("aurora");
    // the runtime agrees, with the aurora flag too
    for (const [d, au] of [["2027-10-05", true], ["2028-10-05", true], ["2027-04-14", true], ["2027-04-14", false], ["2027-02-14", false], ["2027-07-01", false]] as const)
      expect(rt.nameRuleDuck(packText(p), at(d), 1, au)).toEqual(full(d, au));
    // links: the seed's Wikipedia pages; the birthday and the owner's event have none
    expect(full("2027-04-14")[2]).toBe("https://en.wikipedia.org/wiki/Thingyan");
    expect(full("2027-07-01", true)[2]).toBe("https://en.wikipedia.org/wiki/Aurora");
    expect(full("2028-10-05")[2]).toBe("");
    expect(full("2027-10-05")[2]).toBe("");
    expect(full("2027-07-01")).toEqual(["", "", ""]);
    // April Fools' Day (owner, 2026-12-05): the wink duck and its rickroll, packed in full (not Wikipedia)
    expect(full("2027-04-01")).toEqual(["wink", "April Fools' Day", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"]);
    expect(rt.nameRuleDuck(packText(p), at("2027-04-01"), 1)).toEqual(full("2027-04-01"));
    expect(packText(p)).toContain("04-01~04-01~wink~April Fools' Day~https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("swapDuck: the filled kit duck next to the line renders", () => {
    expect(swapDuck("/ducks/blueprint/duck.svg", "santa")).toBe("/ducks/santa.svg");
    expect(swapDuck("/admin/ducks/blueprint-yellow/duck.svg", "thingyan")).toBe("/admin/ducks/thingyan.svg");
    expect(swapDuck("/ducks/santa.svg", "aurora")).toBe("/ducks/aurora.svg");
    expect(swapDuck("/ducks/blueprint/duck.svg", "")).toBe("/ducks/blueprint/duck.svg");
  });

  it("kit ducks have a blueprint-yellow render for navy Name tiles", () => {
    for (const v of KIT_DUCKS) expect(existsSync(join(__dirname, "..", "public", "ducks", "blueprint-yellow", `${v}.svg`))).toBe(true);
  });
});

describe("Name tile duck links (owner, 2026-12-05)", () => {
  const cases = JSON.parse(readFileSync(join(__dirname, "..", "..", "py", "tests", "fixtures", "text_links_cases.json"), "utf8"));

  it("the Text tile allow list, https only: shared cases", () => {
    for (const [input, href] of cases.allowed as [string, string][]) {
      expect(textHref(input)).toBe(href);
      expect([input, duckHref(input)]).toEqual([input, href.startsWith("https://") ? href : ""]);
      expect(duckLinkError(input) === "").toBe(href.startsWith("https://"));
    }
    for (const input of cases.refused as string[]) {
      expect([input, duckHref(input)]).toEqual([input, ""]);
      expect(duckLinkError(input)).not.toBe("");
    }
    expect(duckLinkError("")).toBe("");
    expect(duckLinkError("http://example.org/")).toMatch(/https/);
    expect(ruleProblem({ from: "01-01", until: "01-01", duck: "santa", link: "javascript:alert(1)" })).toMatch(/https/);
    expect(ruleProblem({ from: "01-01", until: "01-01", duck: "santa", link: "/about/" })).toMatch(/https/);
    expect(ruleProblem({ from: "01-01", until: "01-01", duck: "santa", link: " https://x.org/a " })).toBe("");
    // the packed text uses | and ~: they travel escaped (the same address)
    expect(duckHref("https://x.org/a|b~c")).toBe("https://x.org/a%7Cb%7Ec");
    // an upper-case scheme is written in lower case, so the runtime keeps it (review)
    expect(duckHref("HTTPS://x.org/A")).toBe("https://x.org/A");
    const up = packRules({ rules: [{ from: "01-01", until: "01-01", duck: "santa", link: "HTTPS://x.org/A" }] }).packed!;
    expect(rt.nameRuleDuck(packText(up), at("2027-01-01"), 1)).toEqual(["santa", "", "https://x.org/A"]);
  });

  it("seed links: English Wikipedia, valid, none for the birthday; packed short as w:<page>", () => {
    for (const r of SEED.rules) {
      if (r.kind === "birthday") expect(r.link).toBeUndefined();
      else expect([r.duck, duckHref(r.link)]).toEqual([r.duck, r.link]);
      if (r.link && r.duck !== "wink") expect(r.link).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\//);
    }
    expect(unpackLink("w:Earth_Day")).toBe("https://en.wikipedia.org/wiki/Earth_Day");
    expect(unpackLink("https://x.org/")).toBe("https://x.org/");
    const { packed } = packRules({ rules: [{ from: "01-01", until: "01-01", duck: "santa", link: "https://x.org/" },
      { from: "01-02", until: "01-02", duck: "santa", label: "L", link: "https://en.wikipedia.org/wiki/Halloween" }] });
    expect(packText(packed!)).toBe("01-01~01-01~santa~~https://x.org/|01-02~01-02~santa~L~w:Halloween");
    expect(rulePick(packed, at("2027-01-01"), 1)).toEqual(["santa", "", "https://x.org/"]);
    expect(rt.nameRuleDuck(packText(packed!), at("2027-01-02"), 1)).toEqual(["santa", "L", "https://en.wikipedia.org/wiki/Halloween"]);
  });

  it("stored rules without links keep working (no migration)", () => {
    const old = { duck_rules: { rules: [{ from: "07-01", until: "07-02", duck: "summer", label: "Summer", group: "event" }] } };
    const { packed, warnings } = packRules(storedRules(old), undefined, at("2026-12-05"));
    expect(warnings).toEqual([]);
    expect(packed!.r.find((e) => e[2] === "summer")).toEqual(["07-01", "07-02", "summer", "Summer"]);
    expect(rulePick(packed, at("2027-07-01"), 1)).toEqual(["summer", "Summer", ""]);
  });

  it("the link name: the label, else the duck's name", () => {
    expect(duckLinkName("Thingyan, the Myanmar water festival", "thingyan")).toBe("Thingyan, the Myanmar water festival — about this day");
    expect(duckLinkName("", "earth-day")).toBe("earth day — about this day");
  });
});

describe("Name tile runtime: the duck of the day", () => {
  afterEach(() => { rt.stop(); vi.useRealTimers(); document.body.innerHTML = ""; });
  const tile = (rules?: string, colour = "blueprint") =>
    `<div data-name-tile${rules ? ` data-duck-rules='${rules}'` : ""}><span class="hide-duck"><img src="/ducks/${colour}/duck.svg" alt=""></span><p class="hint">Something</p></div>`;
  const duck = () => document.querySelector<HTMLElement>(".hide-duck")!;

  it("a rule with a link: the duck is a link (new tab, noopener, named by the label), tinted, label in bubble and hint", () => {
    vi.useFakeTimers({ now: at("2026-12-24"), toFake: ["Date"] });
    document.body.innerHTML = tile("12-20~12-31~santa~God jul~w:Christmas_in_Norway", "blueprint-yellow");
    rt.init(document);
    expect(document.querySelector("img")!.getAttribute("src")).toBe("/ducks/santa.svg");
    expect(document.querySelector("[data-name-tile]")!.classList.contains("duck-rule")).toBe(true);
    const a = duck();
    expect(a.tagName).toBe("A");
    expect(document.querySelectorAll(".hide-duck").length).toBe(1);
    expect([a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel"), a.getAttribute("aria-label")])
      .toEqual(["https://en.wikipedia.org/wiki/Christmas_in_Norway", "_blank", "noopener", "God jul — about this day (opens in a new tab)"]);
    expect(a.dataset.duckLabel).toBe("God jul");
    expect(document.querySelector(".hint")!.textContent).toBe("God jul");
    a.focus();
    expect(document.activeElement).toBe(a);
  });

  it("a rule without a link: no link, not focusable; the label still shows", () => {
    vi.useFakeTimers({ now: at("2026-12-24"), toFake: ["Date"] });
    document.body.innerHTML = tile("12-20~12-31~santa~God jul");
    rt.init(document);
    expect(document.querySelector("a")).toBeNull();
    expect(duck().tagName).toBe("SPAN");
    expect(duck().dataset.duckLabel).toBe("God jul");
    expect(duck().hasAttribute("tabindex")).toBe(false);
    duck().focus();
    expect(document.activeElement).not.toBe(duck());
  });

  it("no rule: no link and not focusable, also after the reveal (20 s or 3 moves)", () => {
    vi.useFakeTimers({ now: at("2026-12-04") });
    document.body.innerHTML = tile("12-20~12-31~santa~God jul~w:Christmas");
    rt.init(document);
    const t = document.querySelector("[data-name-tile]")!;
    vi.advanceTimersByTime(20_000);
    expect(t.classList.contains("duck-seen")).toBe(true);
    expect(document.querySelector("a")).toBeNull();
    expect(duck().tagName).toBe("SPAN");
    duck().focus();
    expect(document.activeElement).not.toBe(duck());
    expect(document.querySelector(".hint")!.textContent).toBe("Something");
  });

  it("the swap: a built rule day (link) goes back to the blueprint duck and span on a visitor's plain day, and the other way", () => {
    // the build chose santa with a link (data-art, data-hint); the visitor's date has no rule
    vi.useFakeTimers({ now: at("2026-12-04"), toFake: ["Date"] });
    document.body.innerHTML = `<div class="name-in duck-rule" data-name-tile data-duck-rules="12-05~12-31~santa~God jul~w:Christmas" data-art="/ducks/blueprint/duck.svg">
      <a class="hide-duck" data-duck-label="God jul" href="https://en.wikipedia.org/wiki/Christmas" target="_blank" rel="noopener" aria-label="God jul — about this day"><img src="/ducks/santa.svg" alt=""></a><p class="hint">Something</p></div>`;
    rt.init(document);
    const t = document.querySelector<HTMLElement>("[data-name-tile]")!;
    expect(document.querySelector("a")).toBeNull();
    expect(duck().tagName).toBe("SPAN");
    for (const a of ["href", "target", "rel", "aria-label", "data-duck-label"]) expect(duck().hasAttribute(a)).toBe(false);
    expect(document.querySelector("img")!.getAttribute("src")).toBe("/ducks/blueprint/duck.svg");
    expect(t.classList.contains("duck-rule")).toBe(false);
    expect(document.querySelector(".hint")!.textContent).toBe("Something");
    rt.stop();
    // and the other way: built plain, the visitor's date has a rule with a link
    vi.setSystemTime(at("2026-12-06"));
    document.body.innerHTML = tile("12-05~12-31~santa~God jul~w:Christmas");
    rt.init(document);
    expect(duck().tagName).toBe("A");
    expect(duck().getAttribute("href")).toBe("https://en.wikipedia.org/wiki/Christmas");
    // the duck element changes: the pointer moves still find it
    const e = new Event("pointermove") as any;
    Object.defineProperties(e, { clientX: { value: 0 }, clientY: { value: 0 }, timeStamp: { value: 1000 } });
    expect(() => document.querySelector("[data-name-tile]")!.dispatchEvent(e)).not.toThrow();
  });

  it("init twice on one page keeps the built hint under a rule without a label", () => {
    vi.useFakeTimers({ now: at("2026-12-24"), toFake: ["Date"] });
    document.body.innerHTML = tile("12-24~12-24~santa~God jul|12-20~12-31~nisse");
    rt.init(document);
    expect(document.querySelector(".hint")!.textContent).toBe("God jul");
    rt.init(document);
    vi.setSystemTime(at("2026-12-25"));
    rt.init(document);
    expect(document.querySelector(".hint")!.textContent).toBe("Something");
  });

  it("the runtime refuses a packed link that is not https", () => {
    expect(rt.nameRuleDuck("01-01~01-01~santa~L~javascript:alert(1)", at("2027-01-01"), 1)).toEqual(["santa", "L", ""]);
  });

  it("the aurora flag: fresh, ok and likely only", () => {
    const t = new Date().toISOString();
    expect(rt.auroraOn({ aurora: { ok: true, fetched_at: t, data: { likely: true } } })).toBe(true);
    expect(rt.auroraOn({ aurora: { ok: false, fetched_at: t, data: { likely: true } } })).toBe(false);
    expect(rt.auroraOn({ aurora: { ok: true, fetched_at: t, data: { likely: false } } })).toBe(false);
    expect(rt.auroraOn({ aurora: { ok: true, fetched_at: "2020-01-01T00:00:00Z", data: { likely: true } } })).toBe(false);
    expect(rt.auroraOn(null)).toBe(false);
    // a slow visitor clock: an old value an hour or more "ahead" does not count
    expect(rt.auroraOn({ aurora: { ok: true, fetched_at: new Date(Date.now() + 2 * 36e5).toISOString(), data: { likely: true } } })).toBe(false);
  });

  it("no match, no rules or bad rules: the built duck", () => {
    vi.useFakeTimers({ now: at("2026-12-04"), toFake: ["Date"] });
    for (const r of ["12-20~12-31~santa", undefined, "{oops"]) {
      document.body.innerHTML = tile(r);
      rt.init(document);
      expect(document.querySelector("img")!.getAttribute("src")).toBe("/ducks/blueprint/duck.svg");
      rt.stop();
    }
  });
});

describe("Based in: the owner's base zone, not the visitor's date (owner 2026-12-05)", () => {
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });
  const xmas = { rules: [{ from: "12-24", until: "12-24", duck: "santa", label: "Christmas Eve", group: "global" as const }] };
  // 2026-12-24 03:00 UTC: 10:00 on the 24th in Bangkok, 19:00 on the 23rd in Los Angeles (UTC-8)
  const t = new Date("2026-12-24T03:00:00Z");

  it("a date rule matches the base-zone date across a day boundary: visitor in UTC-8, base Asia/Bangkok", () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      expect(t.getDate()).toBe(23); // the visitor's local date is the 23rd
      const p = packRules(xmas, undefined, t).packed!;
      expect(p.z).toBeUndefined(); // the default base (Bangkok) packs to nothing
      expect(rulePick(p, t, 1)[0]).toBe("santa");
      expect(rt.nameRuleDuck(packText(p), t, 1)[0]).toBe("santa");
      // base Los Angeles: the 23rd, no santa
      const la = packRules({ ...xmas, base: { zone: "America/Los_Angeles" } }, undefined, t).packed!;
      expect(packText(la)).toBe("z~~America/Los_Angeles|12-24~12-24~santa~Christmas Eve");
      expect(rulePick(la, t, 1)[0]).toBe("");
      expect(rt.nameRuleDuck(packText(la), t, 1)[0]).toBe("");
      // the build's no-JS choice uses the same zone (rulePick at the build clock)
      expect(rulePick(p, new Date("2026-12-23T18:00:00Z"), 1)[0]).toBe("santa"); // 01:00 on the 24th in Bangkok
      expect(rulePick(p, new Date("2026-12-23T16:00:00Z"), 1)[0]).toBe(""); // 23:00 on the 23rd in Bangkok
    } finally {
      if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    }
  });

  it("the runtime page: a UTC-8 visitor sees the base-zone duck", () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      vi.useFakeTimers({ now: t, toFake: ["Date"] });
      document.body.innerHTML = `<div data-name-tile data-duck-rules="12-24~12-24~santa~Christmas Eve"><span class="hide-duck"><img src="/ducks/blueprint/duck.svg" alt=""></span><p class="hint">Something</p></div>`;
      rt.init(document);
      expect(document.querySelector("img")!.getAttribute("src")).toBe("/ducks/santa.svg");
      rt.stop();
    } finally {
      if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    }
  });

  it("a scheduled move switches the zone on its date (at midnight in the zone before it)", () => {
    const p = packRules({ ...xmas, base: BASE_SEED }, undefined, at("2026-12-05")).packed!;
    expect(p.z).toEqual([["", "Asia/Bangkok"], ["2027-01-19", "Europe/Oslo"]]);
    expect(packText(p).startsWith("z~~Asia/Bangkok|z~~Europe/Oslo~2027-01-19|")).toBe(true);
    // a runtime from before the base zones (a cached copy) matches no zone entry as a rule (review)
    const oldRt = readFileSync(join(__dirname, "fixtures", "name-rule-duck-v1.js"), "utf8");
    const oldPick = new Function(`${oldRt}; return nameRuleDuck;`)();
    for (const d of ["2026-12-05", "2027-01-05", "2027-12-31", "2028-06-01"]) expect(oldPick(packText(p), at(d), 1, false)[0]).not.toMatch(/\//);
    // the admin folds the moves that already happened into the zone now (review: a past move kept in the list would win over an edit of the zone)
    expect(settleBase(BASE_SEED, new Date("2027-01-10T12:00:00Z"))).toBe(BASE_SEED);
    expect(settleBase(BASE_SEED, new Date("2027-01-20T12:00:00Z"))).toEqual({ zone: "Europe/Oslo", moves: [] });
    const two = { zone: "Asia/Bangkok", moves: [{ from: "2028-01-01", zone: "Asia/Yangon" }, { from: "2027-01-19", zone: "Europe/Oslo" }, { from: "bad", zone: "UTC" }] };
    expect(settleBase(two, new Date("2027-06-01T12:00:00Z"))).toEqual({ zone: "Europe/Oslo", moves: [two.moves[0], two.moves[2]] });
    expect(zoneAt(p.z, new Date("2027-01-18T16:59:00Z"))).toBe("Asia/Bangkok"); // 23:59 on the 18th in Bangkok
    expect(zoneAt(p.z, new Date("2027-01-18T17:00:00Z"))).toBe("Europe/Oslo"); // 00:00 on the 19th in Bangkok
    expect(zoneAt(p.z, new Date("2028-06-01T12:00:00Z"))).toBe("Europe/Oslo");
    expect(zoneAt(undefined, new Date())).toBe("Asia/Bangkok");
    // moves are sorted by date; a bad move is dropped with a warning; a bad base zone falls back to Bangkok
    const { packed, warnings } = packRules({ ...xmas, base: { zone: "Mars/Base", moves: [{ from: "2028-01-01", zone: "Asia/Yangon" }, { from: "2027-01-19", zone: "Europe/Oslo" }, { from: "2027-13-01", zone: "UTC" }] } });
    expect(packed!.z).toEqual([["", "Asia/Bangkok"], ["2027-01-19", "Europe/Oslo"], ["2028-01-01", "Asia/Yangon"]]);
    expect(warnings).toEqual([expect.stringMatching(/based_in: .*Mars\/Base.* Using Asia\/Bangkok/), expect.stringMatching(/move 3: .*YYYY-MM-DD.* Dropped/)]);
    expect(baseProblems(BASE_SEED)).toEqual({});
    // dayIn: the date in a zone at an instant
    expect(dayIn(new Date("2027-01-18T23:30:00Z"), "Europe/Oslo")).toBe("2027-01-19");
    expect(dayIn(new Date("2027-01-18T23:30:00Z"), "America/Los_Angeles")).toBe("2027-01-18");
    expect(rt.dayIn(new Date("2027-01-18T23:30:00Z"), "Europe/Oslo")).toBe("2027-01-19");
  });

  it("aurora: off while based in Bangkok, on (given the conditions) once based in Oslo", () => {
    const p = packRules({ rules: SEED.rules, base: BASE_SEED }, undefined, at("2026-12-05")).packed!;
    const noon = (d: string) => new Date(`${d}T12:00:00Z`);
    for (const [d, au, want] of [
      ["2026-12-10", true, ""], // Bangkok: likely, but no aurora duck
      ["2027-01-18", true, ""], // the day before the move
      ["2027-01-19", true, "aurora"], // based in Oslo from the move date
      ["2027-01-19", false, ""], // in Oslo, but now.json does not say likely
      ["2027-02-01", true, "aurora"],
    ] as const) {
      expect([d, au, rulePick(p, noon(d), 1, au)[0]]).toEqual([d, au, want]);
      expect([d, au, rt.nameRuleDuck(packText(p), noon(d), 1, au)[0]]).toEqual([d, au, want]);
    }
    // Svalbard counts as Norway; another European zone does not
    for (const [zone, want] of [["Arctic/Longyearbyen", "aurora"], ["Europe/Stockholm", ""]]) {
      const q = packRules({ rules: SEED.rules, base: { zone } }, undefined, at("2027-07-01")).packed!;
      expect(rulePick(q, at("2027-07-01"), 1, true)[0]).toBe(want);
      expect(rt.nameRuleDuck(packText(q), at("2027-07-01"), 1, true)[0]).toBe(want);
    }
  });

  it("old stored rules (no base) keep working: Asia/Bangkok, nothing extra packed", () => {
    const old = { duck_rules: { rules: [{ from: "07-01", until: "07-02", duck: "summer", label: "Summer", group: "event" }] } };
    const r = storedRules(old);
    expect(r.base).toBeUndefined();
    const { packed, warnings } = packRules(r, undefined, at("2026-12-05"));
    expect(warnings).toEqual([]);
    expect(packed!.z).toBeUndefined();
    expect(packText(packed!).startsWith("z~")).toBe(false);
    expect(rulePick(packed, new Date("2027-06-30T18:00:00Z"), 1)[0]).toBe("summer"); // 01:00 on 1 July in Bangkok
    // a stored based_in goes through (zones only); the older duck_rules.base has no reader; Bangkok with no moves packs to nothing
    expect(storedRules({ duck_rules: old.duck_rules, based_in: BASE_SEED }).base).toEqual(BASE_SEED);
    expect(storedRules({ duck_rules: { ...old.duck_rules, base: BASE_SEED } }).base).toBeUndefined();
    expect(packRules({ ...r, base: { zone: "Asia/Bangkok", moves: [] } }).packed!.z).toBeUndefined();
  });
});
