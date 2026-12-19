/**
 * Settings, Ducks: **Weather** (weather ducks, owner-approved plan 2026-12-06,
 * docs/plans/done/2026-12-06-weather-ducks.md Part C). The weather rules of the Name tile,
 * settings.data.duck_rules.weather = { off?, rules: WeatherRule[] } (web/src/lib/name-rules.ts).
 * After the rare duck; the first rule that matches the weather now in the base city wins.
 *
 * No `weather` key: the code defaults (WEATHER_SEED), "Default rules, not saved yet"; a change saves
 * the whole list; Reset to defaults removes the key again (so later default changes reach the site).
 * Each rule folds to one line (its conditions as words, its duck, its label) with Edit; a rule with
 * an error opens. Conditions (all that are set must hold): weather words, temperature min and max,
 * day or night, wind at least (m/s), air quality at least (US AQI), northern lights likely.
 * A duck the kit does not have yet, a rule with no condition before others, and a rule that an
 * earlier rule always wins over get a warning (weatherWarnings), not an error.
 * The "Now" line reads the live now.json (GET /api/now) and shows which rule wins now; "Try a
 * condition" shows the winner for a weather you type, without a save.
 * Links (owner, 2026-12-06): each rule has an optional Link ({lat}, {lon} and {city} fill in; defaults:
 * Yr, the haze duck WAQI); the Now and Try lines show the winner's filled link.
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { moveItem } from "../../forms/json";
import { MoveButtons } from "../../forms/Reorder";
import { DuckPicker } from "../Home/DuckPicker";
import { loadNow } from "../Home/now";
import {
  CONDS, COND_WORDS, DUCK_LABEL_MAX, NORWAY_ZONES, YR_COORDS, auroraLikely, duckHref, fillLink, labelTooLong, linkPlace, packRules, storedRules, storedWeather, weatherError, weatherLabel, weatherLinkError,
  weatherMalformed, weatherMatch, weatherNow, weatherTests, weatherWarnings, weatherWhen, type Cond, type Weather, type WeatherNow, type WeatherRule,
} from "@site/lib/name-rules";
import { basedIn } from "@site/lib/based-in";
import { KIT_DUCKS } from "@site/lib/tile-options";
import { kitDuckSrc } from "@site/lib/tile-duck";

/** The weather rule errors of the settings data, by "duck_rules.weather.<i>" (the form's validate). */
export function weatherRuleProblems(data: Record<string, any>): Record<string, string> {
  if (data?.duck_rules?.weather === undefined) return {};
  const e: Record<string, string> = {};
  storedWeather(data.duck_rules).rules.forEach((r, i) => { const m = weatherError(r); if (m) e[`duck_rules.weather.${i}`] = m; });
  return e;
}

/** The first rule that can show (on, kit duck, no error) and matches `w`: [index, rule], or null. */
export function weatherWinner(w: Weather, now: WeatherNow, known: ReadonlySet<string> = KIT_DUCKS): [number, WeatherRule] | null {
  if (w.off) return null;
  const i = w.rules.findIndex((r) => !r.off && known.has(r.duck) && !weatherError(r) && weatherMatch(weatherTests(r), now));
  return i < 0 ? null : [i, w.rules[i]];
}

const nameOf = (v: string) => v.replace(/-/g, " ");
const num = (v: unknown) => (typeof v === "number" ? String(v).replace("-", "−") : "");

/** "Bangkok 31° clear (day), wind 2.1 m/s, AQI 88" for the live line. */
function weatherText(w: WeatherNow): string {
  const t = typeof w.t === "number" ? ` ${num(w.t)}°` : "";
  const day = typeof w.day === "boolean" ? ` (${w.day ? "day" : "night"})` : "";
  return `${w.city}${t} ${COND_WORDS[w.cond as Cond] ?? w.cond}${day}${typeof w.wind === "number" ? `, wind ${w.wind} m/s` : ""}${typeof w.q === "number" ? `, AQI ${w.q}` : ""}`;
}

/**
 * The live line: "Now: Bangkok 31° clear (day), wind 2.1 m/s → sunny (Sunny.)", "… → no weather duck",
 * "Now: no fresh weather for Bangkok (last 3 h ago).", or "Now: no weather data yet.".
 */
export function nowLine(data: Record<string, any>, w: Weather, live: any, at: Date): string {
  const { city, zone } = basedIn(data, at);
  const got = weatherNow(live, at, city, zone);
  if (!got) {
    const sec = live?.weather;
    if (!sec?.fetched_at) return "Now: no weather data yet.";
    const h = Math.round(Math.abs(at.getTime() - Date.parse(sec.fetched_at)) / 36e5);
    return sec.data?.city && sec.data.city !== city
      ? `Now: the weather is for ${sec.data.city}, not ${city}: no weather duck.`
      : `Now: no fresh weather for ${city} (last ${h} h ago).`;
  }
  const au = auroraLikely(live, at.getTime()) && NORWAY_ZONES.includes(zone);
  const win = w.off ? null : weatherWinner(w, { ...got, au });
  if (w.off) return `Now: ${weatherText(got)}. Weather ducks are off.`;
  if (!win) return `Now: ${weatherText(got)} → no weather duck.`;
  const l = weatherLabel(win[1].label ?? "", got);
  return `Now: ${weatherText(got)} → ${nameOf(win[1].duck)}${l ? ` (${l})` : ""}.`;
}

/** The rule that wins now (the live line), or null. */
function nowRule(data: Record<string, any>, w: Weather, live: any, at: Date): WeatherRule | null {
  const { city, zone } = basedIn(data, at);
  const got = weatherNow(live, at, city, zone);
  return got && !w.off ? weatherWinner(w, { ...got, au: auroraLikely(live, at.getTime()) && NORWAY_ZONES.includes(zone) })?.[1] ?? null : null;
}

/**
 * The link of rule `r` at `at`, as the site fills it (lib/name-rules.ts linkPlace, fillLink: now.json
 * place, else the coordinates of Based in): the address, "" when the rule has no link, null when a value is missing.
 */
export function ruleLink(data: Record<string, any>, r: WeatherRule, live: any, at: Date): string | null {
  if (!String(r.link ?? "").trim() || weatherLinkError(r.link)) return "";
  // the packed zones with their coordinates, as the build makes them for a link with {lat}
  const z = packRules({ rules: [], base: storedRules(data).base, weather: { rules: [{ duck: "duck", link: YR_COORDS }] } }, undefined, at).packed?.z;
  return fillLink(duckHref(r.link), linkPlace(z, at, basedIn(data, at).city, live)) || null;
}

/** The link part of the Now and Try lines. */
function LinkPart(p: { href: string | null }) {
  if (p.href === null) return <> No link: a value is missing.</>;
  return p.href ? <> Link: <a href={p.href} target="_blank" rel="noopener">{p.href}</a></> : null;
}

type Try = { cond: Cond; t: string; day: "day" | "night"; wind: string; aqi: string; aurora: boolean };
// the northern lights count only while based in Norway (as the live line and the site)
const tryWeather = (x: Try, city: string, zone: string): WeatherNow => ({
  city, cond: x.cond, day: x.day === "day", ...(x.t.trim() !== "" ? { t: Number(x.t) } : {}),
  ...(x.wind.trim() !== "" ? { wind: Number(x.wind) } : {}), ...(x.aqi.trim() !== "" ? { q: Number(x.aqi) } : {}), au: x.aurora && NORWAY_ZONES.includes(zone),
}) as WeatherNow;

export function WeatherSection(p: {
  data: Record<string, any>; errors: Record<string, string>; now: Date; live?: any;
  /** the new list, or undefined to remove the key (the defaults) */
  onChange: (w: Weather | undefined) => void;
}) {
  const raw = p.data?.duck_rules;
  const saved = raw?.weather !== undefined;
  const bad = weatherMalformed(raw);
  const w = storedWeather(raw);
  const rules = w.rules;
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [shown, setShown] = useState(false);
  // p.live: given (null = no data), else loaded once from GET /api/now; undefined = still loading
  const [loaded, setLoaded] = useState<any>(undefined);
  const live = p.live !== undefined ? p.live : loaded;
  const [trial, setTrial] = useState<Try>({ cond: "clear", t: "20", day: "day", wind: "", aqi: "", aurora: false });
  const [focus, setFocus] = useState<{ i: number; to: "form" | "line" | "earlier" | "later" | "next" } | null>(null);
  const box = useRef<HTMLElement>(null);
  const wantLoad = p.live === undefined;
  useEffect(() => { if (wantLoad && loaded === undefined) loadNow().then((x) => setLoaded(x ?? null)); }, [wantLoad]);
  useEffect(() => {
    if (!focus) return;
    const row = box.current?.querySelector(`[data-wrule="${focus.i}"]`);
    const q = (sel: string) => row?.querySelector<HTMLElement>(sel);
    const move = (dir: string) => q(`button[aria-label="Move weather rule ${focus.i + 1} ${dir}"]:not([disabled])`);
    const el = focus.to === "form" ? q("input, select, button")
      : focus.to === "line" ? q(".dr-edit")
      : focus.to === "earlier" ? move("earlier") ?? move("later")
      : focus.to === "later" ? move("later") ?? move("earlier")
      // after a remove: the row now at that place (its Edit, or its first field), else Add weather rule
      : q(".dr-edit") ?? q("input, select, button") ?? box.current?.querySelector<HTMLElement>("[data-weather-add]");
    el?.focus();
    setFocus(null);
  }, [focus]);
  const warn = weatherWarnings(rules);
  const err = (i: number) => p.errors[`duck_rules.weather.${i}`];
  /** Save the list; `perm[j]` is the old index of the row now at j (-1: new), so open rows follow. */
  const save = (next: WeatherRule[], perm?: number[], also?: number) => {
    if (perm) {
      const o = new Set<number>();
      perm.forEach((old, j) => { if (open.has(old)) o.add(j); });
      if (also !== undefined) o.add(also);
      setOpen(o);
    }
    p.onChange({ ...(w.off ? { off: true } : {}), rules: next });
  };
  const set = (i: number, patch: Partial<WeatherRule>) => {
    const r: Record<string, unknown> = { ...rules[i], ...patch };
    for (const k of Object.keys(patch)) if (r[k] === undefined || r[k] === "") delete r[k];
    save(rules.map((x, j) => (j === i ? (r as WeatherRule) : x)));
  };
  const n = (e: Event) => { const v = (e.currentTarget as HTMLInputElement).value.trim(); return v === "" ? undefined : Number(v); };
  const fold = (i: number, on: boolean) => {
    const o = new Set(open);
    if (on) o.add(i); else o.delete(i);
    setOpen(o);
    setFocus({ i, to: on ? "form" : "line" });
  };
  const idx = [...Array(rules.length).keys()];
  const { city, zone } = basedIn(p.data, p.now);
  const tw = weatherWinner(w, tryWeather(trial, city, zone));
  const tl = tw ? weatherLabel(tw[1].label ?? "", tryWeather(trial, city, zone)) : "";
  const exp = shown || rules.some((_, i) => open.has(i) || !!err(i));
  const nowWin = live === undefined ? null : nowRule(p.data, w, live, p.now);
  return (
    <section class="dr-weather" aria-labelledby="set-weather" ref={box} data-weather>
      <h3 class="dr-wgroup" id="set-weather">
        <button type="button" class="dr-fold" aria-expanded={exp ? "true" : "false"} onClick={() => setShown(!exp)}>
          <span class="dr-name">Weather</span> <span class="dr-count">{rules.length} rule{rules.length === 1 ? "" : "s"}</span>
        </button>
      </h3>
      <div class="field">
        <label><input type="checkbox" data-field="weather-on" checked={!w.off}
          onChange={(e) => p.onChange({ ...((e.currentTarget as HTMLInputElement).checked ? {} : { off: true }), rules })} /> Show weather ducks</label>
        <p class="hint">Only when no date rule and no rare duck matches.</p>
      </div>
      <p class="dr-today" data-weather-now aria-live="polite">{live === undefined ? "Now: loading the weather…" : nowLine(p.data, w, live, p.now)}
        {live !== undefined && nowWin && <LinkPart href={ruleLink(p.data, nowWin, live, p.now)} />}</p>
      {bad && <p class="hint" data-warn data-weather-bad>The saved weather rules cannot be read: the site uses the defaults. Reset or edit them.</p>}
      <div class="row">
        {saved
          ? <button type="button" class="btn btn-quiet" data-weather-reset onClick={() => { setOpen(new Set()); p.onChange(undefined); }}>Reset to defaults</button>
          : <p class="muted">Default weather rules, not saved yet.</p>}
      </div>
      {exp && (
        <ol class="dr-list">
          {rules.map((x, i) => {
            const shownWarn = warn[i];
            if (!open.has(i) && !err(i)) {
              return (
                <li class="dr-row" data-wrule={i} key={i}>
                  <div class={`dr-line${x.off ? " dr-off" : ""}`}>
                    <img class="dr-thumb" src={kitDuckSrc(KIT_DUCKS.has(x.duck) ? x.duck : "duck", import.meta.env.BASE_URL)} alt="" width={28} height={28} loading="lazy" />
                    <span class="dr-line-when">{weatherWhen(x)}</span>
                    <span class="dr-line-label">{x.off ? "Off · " : ""}{x.label || nameOf(x.duck)}</span>
                    {shownWarn && <span class="dr-line-first" data-warn title={shownWarn}>Check</span>}
                    <button type="button" class="btn btn-quiet dr-edit" aria-expanded="false" aria-label={`Edit weather rule ${i + 1} · ${weatherWhen(x)}`} onClick={() => fold(i, true)}>Edit</button>
                  </div>
                </li>
              );
            }
            const id = (k: string) => `wr-${i}-${k}`;
            const filled = weatherLabel(x.label ?? "", { city, t: -12, cond: "clear", day: true, q: 162 });
            return (
              <li class="dr-row" data-wrule={i} key={i}>
                <fieldset class="dr-set">
                  <legend>Weather rule {i + 1} · {weatherWhen(x)}</legend>
                  <fieldset class="dr-wide dr-conds">
                    <legend>Weather</legend>
                    {CONDS.map((c) => (
                      <label key={c}><input type="checkbox" checked={!!x.cond?.includes(c)} onChange={(e) => {
                        const on = (e.currentTarget as HTMLInputElement).checked;
                        const next = CONDS.filter((k) => (k === c ? on : !!x.cond?.includes(k)));
                        set(i, { cond: next.length ? next : undefined });
                      }} /> {COND_WORDS[c]}</label>
                    ))}
                  </fieldset>
                  <div class="field">
                    <label class="label" for={id("tmin")}>From °C</label>
                    <input id={id("tmin")} class="input" type="number" step="1" value={x.t_min ?? ""} onInput={(e) => set(i, { t_min: n(e) })} />
                  </div>
                  <div class="field">
                    <label class="label" for={id("tmax")}>To °C</label>
                    <input id={id("tmax")} class="input" type="number" step="1" value={x.t_max ?? ""} onInput={(e) => set(i, { t_max: n(e) })} />
                  </div>
                  <div class="field">
                    <label class="label" for={id("day")}>Time of day</label>
                    <select id={id("day")} class="input" value={x.day === undefined ? "any" : x.day ? "day" : "night"}
                      onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; set(i, { day: v === "any" ? undefined : v === "day" }); }}>
                      <option value="any">Any</option><option value="day">Day</option><option value="night">Night</option>
                    </select>
                  </div>
                  <div class="field">
                    <label class="label" for={id("wind")}>Wind at least (m/s)</label>
                    <input id={id("wind")} class="input" type="number" step="0.1" min="0" value={x.wind_min ?? ""} onInput={(e) => set(i, { wind_min: n(e) })} />
                  </div>
                  <div class="field">
                    <label class="label" for={id("aqi")}>Air quality at least (AQI)</label>
                    <input id={id("aqi")} class="input" type="number" step="1" min="0" value={x.aqi_min ?? ""} onInput={(e) => set(i, { aqi_min: n(e) })} />
                  </div>
                  <div class="field dr-wide">
                    <label><input type="checkbox" checked={!!x.aurora} onChange={(e) => set(i, { aurora: (e.currentTarget as HTMLInputElement).checked || undefined })} /> Northern lights likely</label>
                  </div>
                  <div class="field dr-note">
                    <label class="label" for={id("label")}>Label</label>
                    <input id={id("label")} class="input" value={x.label ?? ""} aria-describedby={`${id("label")}-n`}
                      onInput={(e) => set(i, { label: (e.currentTarget as HTMLInputElement).value })} />
                    <p class="hint" id={`${id("label")}-n`} data-label-n>{labelTooLong(filled) || `{t}, {aqi} and {city} fill in. Up to ${DUCK_LABEL_MAX} characters fit.`}</p>
                    <p class="hint">A sentence with a missing value is left out.</p>
                  </div>
                  <div class="field dr-wide">
                    <label class="label" for={id("link")}>Link</label>
                    <input id={id("link")} class="input" type="text" inputMode="url" autoComplete="off" spellcheck={false} placeholder={YR_COORDS} value={x.link ?? ""}
                      aria-invalid={weatherLinkError(x.link) ? true : undefined} aria-describedby={`${id("link")}-n${err(i) ? ` ${id("err")}` : ""}`}
                      onInput={(e) => { const v = (e.currentTarget as HTMLInputElement).value; set(i, { link: v.trim() ? v : undefined }); }} />
                    <p class="hint" id={`${id("link")}-n`} data-link-hint>{"{lat}, {lon} and {city} fill in. Empty: no link."}</p>
                  </div>
                  <div class="dr-duck">
                    <DuckPicker label="Duck" auto={null} dataKey={`duck_rules.weather.${i}`} value={x.duck} onSet={(v) => set(i, { duck: v })} />
                  </div>
                  <div class="field dr-wide">
                    <label><input type="checkbox" checked={!x.off} onChange={(e) => set(i, { off: (e.currentTarget as HTMLInputElement).checked ? undefined : true })} /> Show</label>
                  </div>
                  <div class="row dr-actions">
                    <MoveButtons i={i} n={rules.length} what={`weather rule ${i + 1}`} onMove={(a, c) => { save(moveItem(rules, a, c), moveItem(idx, a, c)); setFocus({ i: c, to: c < a ? "earlier" : "later" }); }} />
                    <button type="button" class="btn btn-danger" aria-label={`Remove weather rule ${i + 1}`}
                      onClick={() => { save(rules.filter((_, j) => j !== i), idx.filter((j) => j !== i)); setFocus({ i, to: "next" }); }}>Remove</button>
                  </div>
                  {shownWarn && <p class="hint dr-wide" data-warn>{shownWarn}</p>}
                  {err(i) && <p class="error" id={`${id("err")}`}>{err(i)}</p>}
                  <div class="dr-done">
                    <button type="button" class="btn btn-quiet" aria-expanded="true" aria-label={`Fold weather rule ${i + 1}`} disabled={!!err(i)} onClick={() => fold(i, false)}>Done</button>
                  </div>
                </fieldset>
              </li>
            );
          })}
        </ol>
      )}
      {exp && (
        <div class="row">
          <button type="button" class="btn btn-quiet" data-weather-add
            onClick={() => { setShown(true); save([...rules, { cond: ["clear"], duck: "", label: "" }], [...idx], rules.length); setFocus({ i: rules.length, to: "form" }); }}>Add weather rule</button>
        </div>
      )}
      <fieldset class="dr-try" data-weather-try>
        <legend>Try a condition</legend>
        <div class="field">
          <label class="label" for="wt-cond">Weather</label>
          <select id="wt-cond" class="input" value={trial.cond} onChange={(e) => setTrial({ ...trial, cond: (e.currentTarget as HTMLSelectElement).value as Cond })}>
            {CONDS.map((c) => <option value={c} key={c}>{COND_WORDS[c]}</option>)}
          </select>
        </div>
        <div class="field">
          <label class="label" for="wt-t">°C</label>
          <input id="wt-t" class="input" type="number" value={trial.t} onInput={(e) => setTrial({ ...trial, t: (e.currentTarget as HTMLInputElement).value })} />
        </div>
        <div class="field">
          <label class="label" for="wt-day">Time of day</label>
          <select id="wt-day" class="input" value={trial.day} onChange={(e) => setTrial({ ...trial, day: (e.currentTarget as HTMLSelectElement).value as Try["day"] })}>
            <option value="day">Day</option><option value="night">Night</option>
          </select>
        </div>
        <div class="field">
          <label class="label" for="wt-wind">Wind (m/s)</label>
          <input id="wt-wind" class="input" type="number" step="0.1" value={trial.wind} onInput={(e) => setTrial({ ...trial, wind: (e.currentTarget as HTMLInputElement).value })} />
        </div>
        <div class="field">
          <label class="label" for="wt-aqi">AQI</label>
          <input id="wt-aqi" class="input" type="number" value={trial.aqi} onInput={(e) => setTrial({ ...trial, aqi: (e.currentTarget as HTMLInputElement).value })} />
        </div>
        <div class="field">
          <label><input type="checkbox" checked={trial.aurora} onChange={(e) => setTrial({ ...trial, aurora: (e.currentTarget as HTMLInputElement).checked })} /> Northern lights likely</label>
        </div>
        <p class="dr-today dr-wide" data-weather-try-out aria-live="polite">
          {w.off ? "Weather ducks are off." : tw ? `Rule ${tw[0] + 1} wins: ${nameOf(tw[1].duck)}${tl ? ` (${tl})` : ""}.` : "No rule matches: the usual duck."}
          {!w.off && tw && <LinkPart href={ruleLink(p.data, tw[1], live ?? null, p.now)} />}
        </p>
      </fieldset>
    </section>
  );
}
