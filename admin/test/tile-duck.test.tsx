// @pb
/**
 * Tile duck option (2026-12-04): the Duck switch and the duck picker in the generated form
 * (SchemaForm + DuckPicker), and the board look-alike's corner duck (TileView).
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { afterEach, describe, expect, test } from "vitest";
import { SchemaForm } from "../src/screens/Home/SchemaForm";
import { KIT, duckGroups } from "../src/screens/Home/DuckPicker";
import { TileView, boardNameDuck, boardNameRule } from "../src/screens/Home/TileView";
import { DuckRulesSection, duckRuleProblems, nextDates, todayLine } from "../src/screens/Settings/DuckRules";
import { BASE_SEED, SEED } from "@site/lib/name-rules";
import { BASED_SEED } from "@site/lib/based-in";
import { BasedFields, basedErrors, basedForm, withCoords } from "../src/screens/Settings/BasedIn";

afterEach(cleanup);

function form(type: string, init: Record<string, unknown>) {
  let now = init;
  function Harness() {
    const [s, setS] = useState<Record<string, unknown>>(init);
    now = s;
    return <SchemaForm part="options" type={type} settings={s} onChange={setS} burmese={false} />;
  }
  render(<Harness />);
  return () => now;
}

describe("duck option form", () => {
  test("the switch is off by default; the picker shows only while it is on", () => {
    const got = form("Listening", {});
    const box = screen.getByRole("checkbox", { name: "Duck" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(document.querySelector(".duck-pick")).toBeNull();
    fireEvent.click(box);
    expect(got()).toEqual({ duck: true });
    expect(screen.getByText("Automatic (headphones)")).toBeTruthy();
    fireEvent.click(box);
    expect(got()).toEqual({});
  });

  test("picker: Automatic first, grouped grid, search, pick, Esc closes and returns focus", () => {
    const got = form("Listening", { duck: true });
    const open = screen.getByRole("button", { name: /Which duck/ });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(open);
    const panel = screen.getByRole("group", { name: "Pick a duck" });
    const buttons = within(panel).getAllByRole("button").filter((b) => b.classList.contains("duck-pick-b"));
    expect(buttons[0].dataset.duck).toBe("auto");
    expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
    expect(buttons.length).toBe(KIT.length + 1);
    expect([...panel.querySelectorAll("h4")].map((h) => h.textContent)).toContain("Places");
    expect(document.activeElement).toBe(within(panel).getByRole("searchbox"));
    fireEvent.input(within(panel).getByRole("searchbox"), { target: { value: "norway" } });
    const shown = [...panel.querySelectorAll<HTMLButtonElement>(".duck-pick-b")].map((b) => b.dataset.duck);
    expect(shown).toContain("viking"); // the role says "Norway, for fun"
    expect(shown).not.toContain("book");
    fireEvent.click(panel.querySelector<HTMLButtonElement>('[data-duck="viking"]')!);
    expect(got()).toEqual({ duck: true, duck_variant: "viking" });
    expect(screen.queryByRole("group", { name: "Pick a duck" })).toBeNull();
    expect(document.activeElement).toBe(open);
    fireEvent.click(open);
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Pick a duck" })).toBeNull();
    expect(document.activeElement).toBe(open);
  });

  test("arrow keys move between ducks; choosing Automatic removes the key", () => {
    const got = form("Posts", { duck: true, duck_variant: "book" });
    fireEvent.click(screen.getByRole("button", { name: /Which duck/ }));
    const auto = document.querySelector<HTMLButtonElement>('[data-duck="auto"]')!;
    auto.focus();
    fireEvent.keyDown(auto, { key: "ArrowRight" });
    expect((document.activeElement as HTMLElement).dataset.duck).toBe(KIT[0].name);
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-duck="auto"]')!);
    expect(got()).toEqual({ duck: true });
  });

  test("an unknown stored name shows the error; Duck tile has the picker without the switch; Name has neither", () => {
    form("Posts", { duck: true, duck_variant: "dragon" });
    expect(screen.getByText(/“dragon” is not a kit duck; the site uses Automatic/)).toBeTruthy();
    cleanup();
    form("Duck", {});
    expect(screen.queryByRole("checkbox", { name: "Duck" })).toBeNull();
    expect(screen.getByText("Automatic (duck)")).toBeTruthy();
    cleanup();
    form("Name", {});
    expect(document.querySelector(".duck-pick")).toBeNull();
  });

  test("duckGroups keeps kit order and matches tags", () => {
    expect(duckGroups("")[0][0]).toBe("Master");
    expect(duckGroups("country:th").flatMap(([, d]) => d.map((x) => x.name))).toEqual(expect.arrayContaining(["thai", "songkran"]));
  });
});

describe("board look-alike", () => {
  const view = (settings: Record<string, unknown>, colour: string) => {
    const t: any = { id: "t1", type: "Posts", layout: "desktop", size: "wide", settings: { ...settings, colour }, position: 0 };
    const data: any = { works: [], posts: [], feeds: {}, settings: {} };
    return render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
  };
  test("the same background duck as the site: tinted to the tile colour, none while off", () => {
    const a = view({ duck: true }, "yellow");
    const img = a.container.querySelector<HTMLImageElement>(".tduck")!;
    expect(img.getAttribute("src")).toMatch(/ducks\/writer\.svg$/);
    expect(img.getAttribute("style")).toMatch(/z-index:\s*-1/);
    expect(img.getAttribute("style")).toMatch(/sepia\(1\)/);
    expect(a.container.querySelector("style")!.textContent).toContain(".t-TopArtist:has(.ta-quiet:not([hidden])) .tduck");
    expect(a.container.querySelector<HTMLImageElement>(".tduck")!.getAttribute("alt")).toBe("");
    cleanup();
    const b = view({}, "navy");
    expect(b.container.querySelector(".tduck")).toBeNull();
  });
});

describe("Name tile duck rules in the admin (more ducks pass)", () => {
  const base = import.meta.env.BASE_URL;
  test("the board look-alike shows the filled rule duck of the board's date, tinted (duck-rule); never the rare duck", () => {
    const rules = { duck_rules: { rules: [{ from: "12-20", until: "12-31", duck: "santa", label: "Jul", group: "event" }], rare: { duck: "sceptic", one_in: 2 } } };
    expect(boardNameDuck("navy", { settings: rules, now: new Date(2026, 11, 24) })).toBe(`${base}ducks/santa.svg`);
    expect(boardNameDuck("yellow", { settings: rules, now: new Date(2026, 11, 4) })).toBe(`${base}ducks/blueprint/duck.svg`);
    // settings not loaded: the plain duck; no duck_rules key: the seed rules
    expect(boardNameDuck("yellow", { settings: undefined, now: new Date(2026, 11, 24) })).toBe(`${base}ducks/blueprint/duck.svg`);
    expect(boardNameDuck("yellow", { settings: {}, now: new Date(2027, 4, 17) })).toBe(`${base}ducks/syttende-mai.svg`);
    // the aurora: off on the board unless the live now.json says likely
    const live = { aurora: { ok: true, fetched_at: new Date().toISOString(), data: { likely: true } } } as any;
    expect(boardNameRule({ settings: {}, now: new Date(2027, 6, 1) })[0]).toBe("");
    // based in Bangkok (no stored base): no aurora even when likely; based in Oslo: the aurora
    expect(boardNameRule({ settings: {}, now: new Date(2027, 6, 1), live })[0]).toBe("");
    const oslo = { duck_rules: { rules: SEED.rules }, based_in: { zone: "Europe/Oslo" } };
    expect(boardNameRule({ settings: oslo, now: new Date(2027, 6, 1), live })[0]).toBe("aurora");
    // the weather duck (2026-12-06): from the live now.json, fresh and in the current base city
    const at = new Date(2026, 11, 10, 12);
    const wet = { weather: { ok: true, fetched_at: new Date(at.getTime() - 6e5).toISOString(), data: { city: "Bangkok", t: 27, cond: "rain", day: true, wind: 5 } } } as any;
    expect(boardNameRule({ settings: {}, now: at, live: wet })).toEqual(["rain", "Raining.", "https://www.yr.no/en/forecast/daily-table/13.775,100.524"]); // the board carries the link as data
    expect(boardNameRule({ settings: {}, now: at })[0]).toBe("");
    expect(boardNameRule({ settings: { duck_rules: { rules: [], weather: { off: true, rules: [] } } }, now: at, live: wet })[0]).toBe("");
    const t = { id: "n1", type: "Name", size: "large", settings: { name: "Htun Teza" } } as any;
    const data: any = { works: [], posts: [], feeds: {}, settings: rules, now: new Date(2026, 11, 25) };
    render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
    expect(document.querySelector(".hide-duck img")!.getAttribute("src")).toMatch(/\/ducks\/santa\.svg$/);
    expect(document.querySelector(".name-in")!.classList.contains("duck-rule")).toBe(true);
    expect(document.querySelector(".hide-duck")!.getAttribute("data-duck-label")).toBe("Jul");
    expect(document.querySelector(".hint")!.textContent).toBe("Jul");
  });

  test("the board look-alike: a rule link shows as data (no navigation inside the board tile); no link, none", () => {
    const rules = { duck_rules: { rules: [
      { from: "12-20", until: "12-23", duck: "santa", label: "Jul", group: "event", link: "https://en.wikipedia.org/wiki/Christmas_in_Norway" },
      { from: "12-24", until: "12-31", duck: "nisse", label: "Nisse", group: "event" }] } };
    expect(boardNameRule({ settings: rules, now: new Date(2026, 11, 21) })).toEqual(["santa", "Jul", "https://en.wikipedia.org/wiki/Christmas_in_Norway"]);
    const t = { id: "n1", type: "Name", size: "large", settings: { name: "Htun Teza" } } as any;
    const show = (d: Date) => render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={{ works: [], posts: [], feeds: {}, settings: rules, now: d } as any} />);
    show(new Date(2026, 11, 21));
    let duck = document.querySelector(".hide-duck")!;
    expect(duck.tagName).toBe("SPAN");
    expect(duck.getAttribute("data-duck-link")).toBe("https://en.wikipedia.org/wiki/Christmas_in_Norway");
    expect(duck.getAttribute("title")).toBe("Jul — about this day: https://en.wikipedia.org/wiki/Christmas_in_Norway");
    expect(document.querySelector(".name-in a")).toBeNull();
    cleanup();
    for (const d of [new Date(2026, 11, 25), new Date(2026, 6, 1)]) {
      show(d);
      duck = document.querySelector(".hide-duck")!;
      expect(duck.hasAttribute("data-duck-link")).toBe(false);
      expect(duck.hasAttribute("title")).toBe(false);
      cleanup();
    }
  });

  test("the Ducks form: a Link field beside the Label saves the link; a bad link is an error; the folded line shows a link icon", () => {
    let saved: any = null;
    const data = { duck_rules: { rules: [{ from: "07-01", until: "07-02", duck: "summer", label: "Summer", group: "event" }] } };
    const { container } = render(<DuckRulesSection data={data} errors={{}} now={new Date(2026, 11, 5)} onChange={(r) => { saved = r; }} />);
    // an old rule without a link: no icon
    fireEvent.click(screen.getByRole("button", { name: /^Your events / }));
    const row = () => container.querySelector('[data-group="event"]') as HTMLElement;
    expect(row().querySelector("[data-link]")).toBeNull();
    fireEvent.click(within(row()).getByRole("button", { name: /^Edit rule 3\b/ }));
    const link = within(row()).getByLabelText("Link") as HTMLInputElement;
    expect(link.closest(".dr-link")!.previousElementSibling!.classList.contains("dr-note")).toBe(true); // beside the Label
    fireEvent.input(link, { target: { value: "https://en.wikipedia.org/wiki/Summer" } });
    expect(saved.rules[2]).toMatchObject({ duck: "summer", link: "https://en.wikipedia.org/wiki/Summer" });
    expect(duckRuleProblems({ duck_rules: saved })).toEqual({});
    expect(duckRuleProblems({ duck_rules: { rules: [{ ...data.duck_rules.rules[0], link: "http://x.org/" }] } }))
      .toEqual({ "duck_rules.2": expect.stringMatching(/https/) });
    // clearing the field drops the key
    fireEvent.input(link, { target: { value: "" } });
    expect("link" in saved.rules[2] && saved.rules[2].link !== undefined).toBe(false);
    // saved with a link and folded: the small icon, named for screen readers
    cleanup();
    const withLink = { duck_rules: { rules: [{ ...data.duck_rules.rules[0], link: "https://en.wikipedia.org/wiki/Summer" }] } };
    const r2 = render(<DuckRulesSection data={withLink} errors={{}} now={new Date(2026, 11, 5)} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /^Your events / }));
    const icon = r2.container.querySelector('[data-group="event"] .dr-line [data-link]')!;
    expect(icon.getAttribute("aria-label")).toBe("Has a link");
    expect(icon.getAttribute("title")).toBe("https://en.wikipedia.org/wiki/Summer");
  });

  test("todayLine, the next dates and the rule errors", () => {
    expect(todayLine(SEED, new Date(2026, 11, 24))).toBe("Today, 24 December in Asia/Bangkok, the Name tile shows santa (Christmas Eve).");
    expect(todayLine(SEED, new Date(2026, 11, 4))).toMatch(/no rule matches/);
    expect(nextDates("easter", new Date(2026, 11, 5))).toBe("next: 2027-03-28");
    expect(nextDates("paaske", new Date(2026, 11, 5))).toBe("next: 2027-03-21 – 03-29");
    expect(nextDates("lunar-new-year", new Date(2026, 11, 5))).toBe("next: 2027-02-06 – 02-07");
    expect(duckRuleProblems({})).toEqual({});
    // an old list migrates: a rule that shares a day with a seed rule after it wins over it (form row 2,
    // after the fixed rows); a rule with bad days matches no day, so it goes to the end of Your events
    expect(duckRuleProblems({ duck_rules: { rules: [{ from: "1-1", until: "01-02", duck: "santa" }, { from: "01-01", until: "01-02", duck: "nope" }], rare: { duck: "sceptic", one_in: 0 } } }))
      .toEqual({ "duck_rules.2": expect.stringMatching(/not a kit duck/), "duck_rules.27": expect.stringMatching(/MM-DD/), "duck_rules.rare": expect.stringMatching(/2 or more/) });
  });

  test("Based in (2026-12-05: one site-wide setting): Ducks shows one line with a link to Profile; the rules saved here carry no base; the Today line in the base zone", () => {
    let saved: any = null;
    const { container } = render(<DuckRulesSection data={{}} errors={{}} now={new Date(2026, 11, 5)} onChange={(r) => { saved = r; }} />);
    expect(container.querySelector("[data-base]")).toBeNull(); // the box is in Profile now
    const line = container.querySelector("[data-based-line]")!;
    expect(line.textContent).toBe("Based in: Bangkok (Asia/Bangkok), moving to Trondheim on 19 Jan 2027 (default, not saved: the site uses Bangkok) — change in Schedule");
    expect(within(line as HTMLElement).getByRole("link", { name: "change in Schedule" }).getAttribute("href")).toBe("#/settings/schedule");
    // a change to a rule saves the rules without a base
    fireEvent.click(screen.getAllByRole("button", { name: /^Northern lights / })[0]);
    fireEvent.click(screen.getByRole("button", { name: /^Edit rule 2\b/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Show" }));
    expect(saved).not.toHaveProperty("base");
    expect(saved.rules[1]).toMatchObject({ kind: "aurora", off: true });
    expect("weather" in saved).toBe(false); // the weather defaults stay unsaved (2026-12-06)
    cleanup();
    // a stored based_in: the line follows it (after the move: Trondheim); the Today line uses it too
    const data = { based_in: { zone: "Asia/Bangkok", city: "Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" }] } };
    const r2 = render(<DuckRulesSection data={data} errors={{}} now={new Date("2027-01-25T12:00:00Z")} onChange={() => {}} />);
    expect(r2.container.querySelector("[data-based-line]")!.textContent).toBe("Based in: Trondheim (Europe/Oslo) — change in Schedule");
    expect(r2.container.querySelector("[data-today]")!.textContent).toMatch(/in Europe\/Oslo/);
    cleanup();
    // the Today line: the date where the owner is based
    expect(todayLine({ ...SEED, base: BASE_SEED }, new Date("2027-01-20T12:00:00Z"))).toMatch(/^Today, 20 January in Europe\/Oslo,/);
    expect(todayLine({ ...SEED, base: BASE_SEED }, new Date("2027-01-17T12:00:00Z"))).toMatch(/^Today, 17 January in Asia\/Bangkok,/);
    cleanup();
    // no stored base: the Today line is what the site does (Bangkok), also after the starting move date
    const r4 = render(<DuckRulesSection data={{}} errors={{}} now={new Date("2027-01-25T12:00:00Z")} onChange={() => {}} />);
    expect(r4.container.querySelector("[data-today]")!.textContent).toMatch(/in Asia\/Bangkok/);
  });

  test("Based in fields (Profile): zone, city, moves with a city each; errors by part; the time there", () => {
    let got: any = null;
    const b = { zone: "Asia/Bangkok", city: "Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" }] };
    const { container } = render(<BasedFields based={b} errors={{}} now={new Date("2026-12-05T12:00:00Z")} onChange={(x) => { got = x; }} onPick={(x) => { got = x; }} />);
    const box = container.querySelector("[data-base]") as HTMLElement;
    expect((within(box).getByLabelText("Time zone") as HTMLInputElement).value).toBe("Asia/Bangkok");
    expect((within(box).getByLabelText("City name") as HTMLInputElement).value).toBe("Bangkok");
    expect((within(box).getByLabelText("Move on") as HTMLInputElement).value).toBe("2027-01-19");
    expect((within(box).getByLabelText("To time zone") as HTMLInputElement).value).toBe("Europe/Oslo");
    expect((within(box).getByLabelText("City") as HTMLInputElement).value).toBe("Trondheim");
    expect(box.querySelectorAll("[data-tz-now]").length).toBe(2);
    expect(box.textContent).toMatch(/Used by duck rules, clocks and working hours/);
    fireEvent.input(within(box).getByLabelText("City"), { target: { value: "Oslo" } });
    expect(got.moves[0]).toEqual({ from: "2027-01-19", zone: "Europe/Oslo", city: "Oslo" });
    fireEvent.click(within(box).getByRole("button", { name: "Remove move 1" }));
    expect(got).toEqual({ zone: "Asia/Bangkok", city: "Bangkok", moves: [] });
    expect(document.activeElement).toBe(within(box).getByRole("button", { name: "Add move" }));
    fireEvent.click(within(box).getByRole("button", { name: "Add move" }));
    expect(got.moves.at(-1)).toEqual({ from: "", zone: "", city: "" });
    cleanup();
    expect(basedErrors({ zone: "Mars/Olympus", city: "a|b", moves: [{ from: "2027-1-1", zone: "Europe/Oslo" }, { from: "2027-01-19", zone: "nope" }] }))
      .toEqual({ "based_in.zone": expect.stringMatching(/not a time zone/), "based_in.city": expect.stringMatching(/\| or ~/),
        "based_in.moves.0": expect.stringMatching(/YYYY-MM-DD/), "based_in.moves.1": expect.stringMatching(/not a time zone/) });
    const r2 = render(<BasedFields based={{ zone: "x" }} errors={{ "based_in.zone": "Bad zone." }} now={new Date()} onChange={() => {}} onPick={() => {}} />);
    expect(within(r2.container as HTMLElement).getByLabelText("Time zone").getAttribute("aria-invalid")).toBe("true");
    expect(r2.container.textContent).toContain("Bad zone.");
    // the form value: the stored value, or the starting value; moves that happened fold in
    expect(basedForm(null, new Date("2026-12-05T12:00:00Z")).based).toEqual(BASED_SEED);
    expect(basedForm({ data: { based_in: BASED_SEED } } as any, new Date("2027-02-01T12:00:00Z")).based).toEqual({ zone: "Europe/Oslo", city: "Trondheim", lat: 63.421, lon: 10.391, moves: [] });
  });

  test("Based in coordinates (weather ducks): latitude and longitude per place, filled for known cities", () => {
    let got: any = null;
    const b = { zone: "Asia/Bangkok", city: "Bangkok", lat: 13.775, lon: 100.524, moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "" }] };
    const { container } = render(<BasedFields based={b} errors={{ "based_in.moves.0.coords": "Write both." }} now={new Date("2026-12-05T12:00:00Z")}
      onChange={(x) => { got = x; }} onPick={(x) => { got = x; }} />);
    const box = container.querySelector("[data-base]") as HTMLElement;
    expect(within(box).getAllByLabelText("Latitude").map((e) => (e as HTMLInputElement).value)).toEqual(["13.775", ""]);
    expect(within(box).getAllByLabelText("Longitude").map((e) => (e as HTMLInputElement).value)).toEqual(["100.524", ""]);
    expect(box.querySelector("#bi-move-0-lat")!.getAttribute("aria-invalid")).toBe("true");
    expect(box.textContent).toContain("Write both.");
    // typing a known city fills the empty boxes of that move
    fireEvent.input(container.querySelector("#bi-move-0-city")!, { target: { value: "Trondheim" } });
    expect(got.moves[0]).toEqual({ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim", lat: 63.421, lon: 10.391 });
    // a typed latitude is a number; an empty box is no value
    fireEvent.input(container.querySelector("#bi-lat")!, { target: { value: "13.8" } });
    expect([got.lat, got.lon]).toEqual([13.8, 100.524]);
    fireEvent.input(container.querySelector("#bi-lon")!, { target: { value: "" } });
    expect(got.lon).toBeUndefined();
    cleanup();
    // known values of the old city follow the city; own values stay; an unknown city drops known values
    const bkk = { zone: "Asia/Bangkok", city: "Bangkok", lat: 13.775, lon: 100.524 };
    expect(withCoords(bkk, { ...bkk, city: "Trondheim" })).toEqual({ zone: "Asia/Bangkok", city: "Trondheim", lat: 63.421, lon: 10.391 });
    expect(withCoords(bkk, { ...bkk, city: "Tokyo" })).toEqual({ zone: "Asia/Bangkok", city: "Tokyo" });
    const own = { ...bkk, lat: 13.7 };
    expect(withCoords(own, { ...own, city: "Trondheim" })).toEqual({ ...own, city: "Trondheim" });
    // an empty city: the zone's last part counts
    expect(withCoords({ zone: "" }, { zone: "Asia/Bangkok" })).toEqual({ zone: "Asia/Bangkok", lat: 13.775, lon: 100.524 });
    expect(basedErrors({ zone: "Asia/Bangkok", lat: 95, lon: 1 })).toEqual({ "based_in.coords": expect.stringMatching(/latitude/) });
  });

  test("the Ducks form: one heading per group in priority order, fixed rows on top that switch off but do not move", () => {
    let saved: any = null;
    const { container } = render(<DuckRulesSection data={{}} errors={{}} now={new Date(2026, 11, 5)} onChange={(r) => { saved = r; }} />);
    // owner 2026-12-05 ("Why multiple groups"): songkran and santa stay in their own groups
    expect([...container.querySelectorAll(".dr-group .dr-name")].map((h) => h.textContent))
      .toEqual(["Birthday", "Northern lights", "Myanmar", "Norway", "Thailand", "Global"]);
    // the groups fold their rules, every rule folds to one line; Edit opens it
    expect(container.querySelectorAll(".dr-row").length).toBe(0);
    for (const g of ["Birthday", "Northern lights", "Myanmar", "Norway"]) fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${g} `) }));
    expect(container.querySelectorAll(".dr-set").length).toBe(0);
    for (const n of [1, 2, 5, 6]) fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Edit rule ${n}\\b`) }));
    const rows = container.querySelectorAll(".dr-row");
    expect(within(rows[0] as HTMLElement).queryByRole("button", { name: /Move|Remove/ })).toBeNull();
    expect(within(rows[1] as HTMLElement).queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(within(rows[1] as HTMLElement).queryByRole("checkbox", { name: /Wins over/ })).toBeNull();
    // the first rule of a group cannot move earlier
    expect(within(rows[2] as HTMLElement).getByRole("button", { name: "Move rule 5 earlier" })).toHaveProperty("disabled", true);
    expect(container.querySelector('[data-group="no"] [data-next]')!.textContent).toBe("next: 2027-03-21 – 03-29");
    fireEvent.click(within(rows[1] as HTMLElement).getByRole("checkbox", { name: "Show" }));
    expect(saved.rules[1]).toMatchObject({ kind: "aurora", off: true });
    fireEvent.click(within(rows[3] as HTMLElement).getByRole("button", { name: "Move rule 6 earlier" }));
    expect(saved.rules.slice(0, 6).map((r: any) => r.duck)).toEqual(["birthday", "aurora", "songkran", "santa", "mont-lone-yay-baw", "thingyan"]);
    // the last rule of Myanmar cannot move later into Norway
    fireEvent.click(screen.getByRole("button", { name: /^Edit rule 9\b/ }));
    expect(screen.getByRole("button", { name: "Move rule 9 later" })).toHaveProperty("disabled", true);
  });

  test("the Ducks form: a rule that wins over its country order shows in its own group, with a note and a box", () => {
    let saved: any = null;
    // the live data before `first` (2026-12-05): songkran before thingyan, santa before nisse, no flags
    const old = SEED.rules.map(({ first: _f, ...r }) => r);
    const list = [...old.slice(0, 3), ...old.slice(4, 13), old[3], ...old.slice(13)];
    expect(list.findIndex((r) => r.duck === "santa")).toBeLessThan(list.findIndex((r) => r.duck === "nisse"));
    function Live() {
      const [d, setD] = useState<Record<string, any>>({ duck_rules: { rules: list } });
      return <DuckRulesSection data={d} errors={{}} now={new Date(2026, 11, 5)} onChange={(r) => { saved = r; setD({ duck_rules: r }); }} />;
    }
    const { container } = render(<Live />);
    expect([...container.querySelectorAll(".dr-group .dr-name")].map((h) => h.textContent))
      .toEqual(["Birthday", "Northern lights", "Myanmar", "Norway", "Thailand", "Global"]);
    expect([...container.querySelectorAll(".dr-group")].map((h) => h.textContent)).toContain("Thailand 1 rule");
    fireEvent.click(screen.getByRole("button", { name: /^Thailand / }));
    const th = () => container.querySelector('[data-group="th"]') as HTMLElement;
    expect(th().querySelector(".dr-line-first")!.textContent).toBe("Top priority");
    expect(th().textContent).toContain("Songkran");
    fireEvent.click(within(th()).getByRole("button", { name: /^Edit rule 3\b/ }));
    const box = within(th()).getByRole("checkbox", { name: "Top priority" }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    // the only rule of its group: it does not move
    expect(within(th()).getByRole("button", { name: "Move rule 3 earlier" })).toHaveProperty("disabled", true);
    expect(within(th()).getByRole("button", { name: "Move rule 3 later" })).toHaveProperty("disabled", true);
    fireEvent.click(box);
    // unticked: it goes after Myanmar and Norway (Thailand's place); thingyan now wins on 04-13
    const ducks = saved.rules.map((r: any) => r.duck);
    expect(saved.rules.find((r: any) => r.duck === "songkran").first).toBeUndefined();
    expect(ducks.indexOf("songkran")).toBeGreaterThan(ducks.indexOf("fathers-day")); // after Norway's farsdag
    expect(ducks.slice(0, 4)).toEqual(["birthday", "aurora", "santa", "thingyan"]);
    // the open form follows the rule to its new place, and keeps the focus on the box
    const n = ducks.indexOf("songkran") + 1;
    expect(screen.getByRole("group", { name: `Rule ${n} · Songkran, the Thai new year` })).toBeTruthy();
    expect((document.activeElement as HTMLInputElement).checked).toBe(false);
    expect(document.activeElement?.closest("[data-group]")!.getAttribute("data-group")).toBe("th");
    expect(th().querySelector(".dr-line-first")).toBeNull();
    // a Norway rule ticked goes up with the other rules that win over their country
    fireEvent.click(screen.getByRole("button", { name: /^Norway / }));
    fireEvent.click(screen.getByRole("button", { name: /^Edit rule \d+ · Russ season in Norway$/ }));
    fireEvent.click(within(container.querySelector('[data-group="no"] .dr-set') as HTMLElement).getByRole("checkbox", { name: "Top priority" }));
    expect(saved.rules.slice(2, 5).map((r: any) => [r.duck, !!r.first])).toEqual([["santa", true], ["russ", true], ["thingyan", false]]);
    // still under Norway, first in it
    expect(container.querySelector('[data-group="no"] .dr-set legend')!.textContent).toBe("Rule 4 · Russ season in Norway");
    expect([...container.querySelectorAll(".dr-group .dr-name")].map((h) => h.textContent))
      .toEqual(["Birthday", "Northern lights", "Myanmar", "Norway", "Thailand", "Global"]);
    // switched to Once (review): it goes to Your dates and drops the box
    fireEvent.change(within(container.querySelector('[data-group="no"] .dr-set') as HTMLElement).getByLabelText("When"), { target: { value: "once" } });
    expect(saved.rules[0]).toMatchObject({ duck: "russ", group: "dates" });
    expect(saved.rules[0].first).toBeUndefined();
  });
});
