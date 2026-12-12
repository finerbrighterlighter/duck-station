/**
 * Settings, Ducks, Weather (weather ducks Part C, owner-approved 2026-12-06): the weather rule editor
 * (WeatherRules.tsx) on duck_rules.weather, its live line, "Try a condition" and its checks.
 */
import { cleanup, fireEvent, render, within } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { afterEach, describe, expect, test } from "vitest";
import { WeatherSection, nowLine, ruleLink, weatherRuleProblems } from "../src/screens/Settings/WeatherRules";
import { DuckRulesSection, duckRuleProblems } from "../src/screens/Settings/DuckRules";
import { SEED, WEATHER_SEED, storedRules, type Weather } from "@site/lib/name-rules";

afterEach(cleanup);
const YR = "https://www.yr.no/en/forecast/daily-table/{lat},{lon}";
const YR_BKK = "https://www.yr.no/en/forecast/daily-table/13.775,100.524";
const NOW = new Date("2026-12-10T05:00:00Z"); // based in Bangkok (nothing stored)
const live = (data: Record<string, any>, extra: Record<string, any> = {}) => ({
  weather: { ok: true, fetched_at: new Date(NOW.getTime() - 6e5).toISOString(), data: { city: "Bangkok", t: 31, cond: "clear", day: true, wind: 2.1, ...data } },
  ...extra,
});

/** The section with its own state, as SettingsForm keeps duck_rules. */
function Harness(p: { data?: Record<string, any>; live?: any; out?: (w: Weather | undefined) => void }) {
  const [data, setData] = useState<Record<string, any>>(p.data ?? {});
  return <WeatherSection data={data} errors={weatherRuleProblems(data)} now={NOW} live={p.live ?? {}}
    onChange={(w) => { p.out?.(w); setData((d) => { const { weather: _w, ...dr } = d.duck_rules ?? {}; return { ...d, duck_rules: w ? { ...dr, weather: w } : dr }; }); }} />;
}

describe("the Weather group", () => {
  test("the defaults show unsaved; a change saves the whole list; Reset to defaults removes the key", () => {
    let got: any = "none";
    const { container } = render(<Harness out={(w) => { got = w; }} live={live({})} />);
    const box = container.querySelector("[data-weather]") as HTMLElement;
    expect(box.textContent).toContain("Default weather rules, not saved yet.");
    expect(box.querySelector("[data-weather-now]")!.textContent).toBe("Now: Bangkok 31° clear (day), wind 2.1 m/s → no weather duck."); // option B: sunny ships off
    fireEvent.click(within(box).getByRole("button", { name: /Weather/ }));
    expect(box.querySelectorAll("[data-wrule]").length).toBe(16);
    expect(box.querySelector('[data-wrule="3"] .dr-line-when')!.textContent).toBe("Rain or sleet, 0° or colder");
    // the kit has every default duck: no row warns
    expect(box.querySelectorAll("[data-warn]").length).toBe(0);
    // switch off: the whole list saves with off
    fireEvent.click(within(box).getByLabelText("Show weather ducks"));
    expect(got).toEqual({ off: true, rules: WEATHER_SEED.rules });
    expect(box.querySelector("[data-weather-now]")!.textContent).toMatch(/Weather ducks are off\.$/);
    fireEvent.click(within(box).getByRole("button", { name: "Reset to defaults" }));
    expect(got).toBeUndefined();
    expect(box.textContent).toContain("Default weather rules, not saved yet.");
  });

  test("edit a rule: conditions, label hint and length warning, move, remove, add", () => {
    let got: any = null;
    const { container } = render(<Harness out={(w) => { got = w; }} />);
    const box = container.querySelector("[data-weather]") as HTMLElement;
    fireEvent.click(within(box).getByRole("button", { name: /Weather/ }));
    fireEvent.click(within(box).getByRole("button", { name: /Edit weather rule 7 · Rain$/ }));
    const row = box.querySelector('[data-wrule="6"]') as HTMLElement;
    fireEvent.input(within(row).getByLabelText("To °C"), { target: { value: "3" } });
    expect(got.rules[6]).toEqual({ cond: ["rain"], t_max: 3, duck: "rain", label: "Raining.", link: YR });
    fireEvent.click(within(row).getByLabelText("snow"));
    expect(got.rules[6].cond).toEqual(["rain", "snow"]);
    fireEvent.change(within(row).getByLabelText("Time of day"), { target: { value: "night" } });
    expect(got.rules[6].day).toBe(false);
    fireEvent.input(within(row).getByLabelText("Wind at least (m/s)"), { target: { value: "12.5" } });
    fireEvent.input(within(row).getByLabelText("Air quality at least (AQI)"), { target: { value: "100" } });
    fireEvent.click(within(row).getByLabelText("Northern lights likely"));
    expect(got.rules[6]).toMatchObject({ wind_min: 12.5, aqi_min: 100, aurora: true });
    fireEvent.input(within(row).getByLabelText("To °C"), { target: { value: "" } });
    expect("t_max" in got.rules[6]).toBe(false);
    expect(row.querySelector("[data-label-n]")!.textContent).toMatch(/Up to 60 characters fit\./);
    expect(row.textContent).toContain("A sentence with a missing value is left out.");
    fireEvent.input(within(row).getByLabelText("Label"), { target: { value: "x".repeat(61) } });
    expect(box.querySelector('[data-wrule="6"] [data-label-n]')!.textContent).toMatch(/61 of 60/);
    fireEvent.click(within(row).getByRole("button", { name: "Move weather rule 7 earlier" }));
    expect(got.rules[5].duck).toBe("rain");
    expect(box.querySelector('[data-wrule="5"] fieldset')).not.toBeNull(); // the open row follows its rule
    fireEvent.click(within(box).getByRole("button", { name: "Remove weather rule 6" }));
    expect(got.rules.length).toBe(15);
    fireEvent.click(within(box).getByRole("button", { name: "Add weather rule" }));
    expect(got.rules.at(-1)).toEqual({ cond: ["clear"], duck: "", label: "" });
  });

  test("a duck the kit does not have: a warning on its row, not an error", () => {
    const data = { duck_rules: { rules: [], weather: { rules: [{ duck: "not-drawn", cond: ["fog"] }] } } };
    const { container } = render(<Harness data={data} />);
    fireEvent.click(within(container.querySelector("[data-weather]") as HTMLElement).getByRole("button", { name: /Weather/ }));
    expect(container.querySelector('[data-wrule="0"] [data-warn]')!.getAttribute("title")).toMatch(/no “not-drawn” duck yet/);
  });

  test("an error opens its row; the form's validate names it", () => {
    const data = { duck_rules: { rules: [], weather: { rules: [{ duck: "rain", t_min: 9, t_max: 1 }] } } };
    expect(weatherRuleProblems(data)).toEqual({ "duck_rules.weather.0": expect.stringMatching(/above the highest/) });
    expect(duckRuleProblems(data)["duck_rules.weather.0"]).toMatch(/above the highest/);
    expect(weatherRuleProblems({ duck_rules: { rules: [], weather: { rules: [{ duck: "not-drawn" }] } } })).toEqual({}); // a warning only
    const { container } = render(<Harness data={data} />);
    expect(container.querySelector('[data-wrule="0"] .error')!.textContent).toMatch(/above the highest/);
    expect(container.textContent).not.toContain("Default weather rules, not saved yet.");
  });

  test("try a condition: the winner and its filled label, without a save", () => {
    let saves = 0;
    const { container } = render(<Harness out={() => { saves++; }} />);
    const t = container.querySelector("[data-weather-try]") as HTMLElement;
    const out = () => t.querySelector("[data-weather-try-out]")!.textContent;
    expect(out()).toBe("No rule matches: the usual duck."); // option B: clear day has no default duck
    fireEvent.change(within(t).getByLabelText("Weather"), { target: { value: "rain" } });
    expect(out()).toBe(`Rule 7 wins: rain (Raining.). Link: ${YR_BKK}`);
    fireEvent.input(within(t).getByLabelText("°C"), { target: { value: "-1" } });
    expect(out()).toBe(`Rule 4 wins: icy (Freezing rain.). Link: ${YR_BKK}`);
    fireEvent.change(within(t).getByLabelText("Weather"), { target: { value: "cloudy" } });
    fireEvent.input(within(t).getByLabelText("°C"), { target: { value: "-8" } });
    expect(out()).toBe(`Rule 11 wins: cold (−8°. Cold.). Link: ${YR_BKK}`);
    fireEvent.input(within(t).getByLabelText("°C"), { target: { value: "" } });
    expect(out()).toBe("No rule matches: the usual duck."); // no temperature: the cold rule does not match (cloudy ships off, option B)
    expect(saves).toBe(0);
  });
});

describe("the live line", () => {
  test("winner, stale, another city, no data", () => {
    const w = WEATHER_SEED;
    expect(nowLine({}, w, live({ cond: "rain", t: 27 }), NOW)).toBe("Now: Bangkok 27° rain (day), wind 2.1 m/s → rain (Raining.).");
    expect(nowLine({}, w, live({ cond: "cloudy", t: -6 }, { air: { ok: true, data: { "Asia/Bangkok": { aqi: 40 } } } }), NOW))
      .toBe("Now: Bangkok −6° cloudy (day), wind 2.1 m/s, AQI 40 → cold (−6°. Cold.).");
    const old = { weather: { ok: true, fetched_at: new Date(NOW.getTime() - 3 * 36e5).toISOString(), data: { city: "Bangkok", t: 1, cond: "rain", day: true } } };
    expect(nowLine({}, w, old, NOW)).toBe("Now: no fresh weather for Bangkok (last 3 h ago).");
    expect(nowLine({}, w, live({ city: "Trondheim" }), NOW)).toBe("Now: the weather is for Trondheim, not Bangkok: no weather duck.");
    expect(nowLine({}, w, {}, NOW)).toBe("Now: no weather data yet.");
  });

  test("inside Settings, Ducks: Reset to defaults saves duck_rules without the weather key", () => {
    let saved: any = null;
    const data = { duck_rules: { rules: [], weather: { rules: [{ duck: "rain", cond: ["rain"] }] } } };
    const { container } = render(<DuckRulesSection data={data} errors={{}} now={NOW} live={{}} onChange={(r) => { saved = r; }} />);
    fireEvent.click(within(container.querySelector("[data-weather]") as HTMLElement).getByRole("button", { name: "Reset to defaults" }));
    expect("weather" in saved).toBe(false);
  });
});

describe("review fixes (2026-12-06)", () => {
  const open = (c: Element) => fireEvent.click(within(c.querySelector("[data-weather]") as HTMLElement).getByRole("button", { name: /Weather/ }));

  test("try a condition: the northern lights count only while based in Norway", () => {
    const pick = (data: Record<string, any>) => {
      const { container } = render(<Harness data={data} />);
      const t = container.querySelector("[data-weather-try]") as HTMLElement;
      fireEvent.change(within(t).getByLabelText("Weather"), { target: { value: "partly" } });
      fireEvent.click(within(t).getByLabelText("Northern lights likely"));
      const out = t.querySelector("[data-weather-try-out]")!.textContent;
      cleanup();
      return out;
    };
    expect(pick({})).toBe("No rule matches: the usual duck."); // option B: partly cloudy ships off
    expect(pick({ based_in: { zone: "Europe/Oslo", city: "Trondheim" } })).toBe("Rule 10 wins: aurora (Maybe northern lights.). Link: https://www.yr.no/en/forecast/daily-table/63.421,10.391");
  });

  test("focus follows: the moved row's move button, the next row after a remove, the new row's first field", () => {
    const container = render(<Harness />).container as HTMLElement;
    open(container);
    fireEvent.click(within(container).getByRole("button", { name: /Edit weather rule 3 / }));
    fireEvent.click(within(container).getByRole("button", { name: "Move weather rule 3 earlier" }));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Move weather rule 2 earlier");
    fireEvent.click(within(container).getByRole("button", { name: "Remove weather rule 2" }));
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Edit weather rule 2 /);
    fireEvent.click(within(container as HTMLElement).getByRole("button", { name: "Add weather rule" }));
    const row = container.querySelector('[data-wrule="15"]') as HTMLElement;
    expect(row.contains(document.activeElement)).toBe(true);
  });

  test("a new rule has no duck: Pick a duck. keeps it open and blocks the save", () => {
    let got: any = null;
    const { container } = render(<Harness out={(w) => { got = w; }} />);
    open(container);
    fireEvent.click(within(container as HTMLElement).getByRole("button", { name: "Add weather rule" }));
    expect(got.rules.at(-1)).toEqual({ cond: ["clear"], duck: "", label: "" });
    const row = container.querySelector('[data-wrule="16"]') as HTMLElement;
    expect(row.querySelector(".error")!.textContent).toBe("Pick a duck.");
    expect(within(row).getByRole("button", { name: "Fold weather rule 17" }).hasAttribute("disabled")).toBe(true);
    expect(duckRuleProblems({ duck_rules: { weather: got } })["duck_rules.weather.16"]).toBe("Pick a duck.");
  });

  test("the live line follows p.live; null is no data", () => {
    const r = render(<WeatherSection data={{}} errors={{}} now={NOW} live={null} onChange={() => {}} />);
    const line = () => r.container.querySelector("[data-weather-now]")!.textContent;
    expect(line()).toBe("Now: no weather data yet.");
    r.rerender(<WeatherSection data={{}} errors={{}} now={NOW} live={live({ cond: "rain", t: 27 })} onChange={() => {}} />);
    expect(line()).toMatch(/→ rain \(Raining\.\)\. Link: https:\/\/www\.yr\.no\//);
  });

  test("unreadable saved weather: a warning; a date rule change keeps it; Reset removes it", () => {
    let saved: any = null;
    const data = { duck_rules: { rules: [{ from: "07-01", until: "07-02", duck: "santa", group: "event" }], weather: { rules: "oops" } } };
    const { container } = render(<DuckRulesSection data={data} errors={{}} now={NOW} live={{}} onChange={(r) => { saved = r; }} />);
    expect(container.querySelector("[data-weather-bad]")!.textContent).toMatch(/cannot be read/);
    fireEvent.click(within(container as HTMLElement).getByLabelText("Show rare duck"));
    expect(saved.weather).toEqual({ rules: "oops" });
    fireEvent.click(within(container.querySelector("[data-weather]") as HTMLElement).getByRole("button", { name: "Reset to defaults" }));
    expect("weather" in saved).toBe(false);
  });

  test("a weather-only save with no date rules stored writes only the weather key; the date rules stay the defaults", () => {
    let saved: any = null;
    const { container } = render(<DuckRulesSection data={{}} errors={{}} now={NOW} live={{}} onChange={(r) => { saved = r; }} />);
    fireEvent.click(within(container as HTMLElement).getByLabelText("Show weather ducks"));
    expect(saved).toEqual({ weather: { off: true, rules: WEATHER_SEED.rules } });
    const r = storedRules({ duck_rules: saved });
    expect(r.rules).toBe(SEED.rules);
    expect(r.weather).toEqual({ off: true, rules: WEATHER_SEED.rules });
    expect(storedRules({ duck_rules: { rules: [] } }).rules.every((x) => x.off)).toBe(true); // an empty list still means none
  });
});

describe("weather duck links (owner, 2026-12-06)", () => {
  test("a Link field per rule: the hint, a bad link is an error, an empty one removes the key", () => {
    let got: any = null;
    const { container } = render(<Harness out={(w) => { got = w; }} />);
    const box = container.querySelector("[data-weather]") as HTMLElement;
    fireEvent.click(within(box).getByRole("button", { name: /Weather/ }));
    fireEvent.click(within(box).getByRole("button", { name: /Edit weather rule 7 · Rain$/ }));
    const row = () => box.querySelector('[data-wrule="6"]') as HTMLElement;
    const link = () => within(row()).getByLabelText("Link") as HTMLInputElement;
    expect(link().value).toBe(YR);
    expect(row().querySelector("[data-link-hint]")!.textContent).toBe("{lat}, {lon} and {city} fill in. Empty: no link.");
    fireEvent.input(link(), { target: { value: "http://x.org/" } });
    expect(got.rules[6].link).toBe("http://x.org/");
    expect(link().getAttribute("aria-invalid")).toBe("true");
    expect(row().querySelector(".error")!.textContent).toMatch(/https/);
    fireEvent.input(link(), { target: { value: "https://x.org/{zone}" } });
    expect(row().querySelector(".error")!.textContent).toBe("Only {lat}, {lon} and {city} fill in.");
    expect(weatherRuleProblems({ duck_rules: { weather: got } })["duck_rules.weather.6"]).toBe("Only {lat}, {lon} and {city} fill in.");
    fireEvent.input(link(), { target: { value: " " } });
    expect("link" in got.rules[6]).toBe(false);
    expect(link().hasAttribute("aria-invalid")).toBe(false);
  });

  test("the Now and Try lines show the filled link; no coordinates: no link", () => {
    const place = { place: { ok: true, data: { city: "Bangkok", lat: 13.75, lon: 100.5 } } };
    const r = render(<Harness live={live({ cond: "rain", t: 27 }, place)} />);
    const now = r.container.querySelector("[data-weather-now]")!;
    expect(now.textContent).toBe("Now: Bangkok 27° rain (day), wind 2.1 m/s → rain (Raining.). Link: https://www.yr.no/en/forecast/daily-table/13.75,100.5");
    const a = now.querySelector("a")!;
    expect([a.getAttribute("href"), a.target, a.rel]).toEqual(["https://www.yr.no/en/forecast/daily-table/13.75,100.5", "_blank", "noopener"]);
    cleanup();
    // a city with no coordinates: the duck shows, with no link
    const far = { based_in: { zone: "Asia/Tokyo", city: "Tokyo" } };
    const box = render(<Harness data={far} live={{}} />).container.querySelector("[data-weather-try]") as HTMLElement;
    fireEvent.change(within(box).getByLabelText("Weather"), { target: { value: "rain" } });
    const t = box.querySelector("[data-weather-try-out]")!;
    expect(t.textContent).toBe("Rule 7 wins: rain (Raining.). No link: a value is missing.");
    expect(nowLine(far, WEATHER_SEED, live({ city: "Tokyo", cond: "rain", t: 20 }), NOW)).toBe("Now: Tokyo 20° rain (day), wind 2.1 m/s → rain (Raining.).");
    expect(ruleLink(far, WEATHER_SEED.rules[6], {}, NOW)).toBeNull();
    expect(ruleLink({}, { duck: "rain" }, {}, NOW)).toBe("");
    expect(ruleLink({}, { duck: "rain", link: "HTTPS://x.org/a|{lat}" }, {}, NOW)).toBe("https://x.org/a%7C13.775"); // as the site packs it
    expect(ruleLink({}, WEATHER_SEED.rules[1], {}, NOW)).toBe("https://aqicn.org/city/bangkok/");
  });
});
