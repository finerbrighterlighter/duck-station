/**
 * Name tile duck rules (more ducks pass, owner 2026-12-04; holidays and aurora, 2026-12-05:
 * docs/plans/done/2026-12-05-name-duck-holidays.md). Pure: the build (Name.astro), the admin
 * (Settings, Ducks; the board look-alike) and the tests read these rules.
 *
 *   settings.data.duck_rules = { rules: Rule[], rare?: { duck, one_in } }
 *   Base (the zones of settings.data.based_in, lib/based-in.ts) { zone: IANA, moves?: [{ from: "YYYY-MM-DD", zone: IANA }] }
 *   Rule (every year)  { from: "MM-DD", until: "MM-DD", duck, label?, group?, note? }   until < from wraps the year end
 *   Rule (once)        { date_from: "YYYY-MM-DD", date_until: "YYYY-MM-DD", duck, label?, group?, note? }
 *   Rule (computed)    { kind: "holiday", id, duck, label?, group? }   id: lib/holidays.ts HOLIDAYS
 *   Fixed rows         { kind: "birthday", duck, label?, off? }   5 October
 *                      { kind: "aurora", duck, label?, off? }     now.json aurora.data.likely
 *
 * The rule order is the priority (the first match wins), in tiers: the owner's once rules (dated
 * events, owner 2026-12-05: they win over all), the birthday, the aurora, the rules with
 * `first: true` (they win over their country order: songkran over thingyan, santa over nisse),
 * then the groups in GROUPS order: Myanmar, Norway, Thailand, global, the owner's every-year
 * events (no group: events). Within a tier the list order counts. withFixed sorts any list to
 * this order (stable), so the admin shows one heading per group (owner 2026-12-05: "Why multiple
 * groups"). storedRules also marks `first` on a stored rule that sat before a rule of an earlier
 * group with a shared day (lists stored before `first`; markFirst), so they pick the same ducks
 * with no migration.
 * `label` is the hover text and the extra accessible text.
 * `off: true` keeps a rule but skips it.
 * `link` (owner 2026-12-05, docs/plans/done/2026-12-05-name-duck-holidays.md "Links"): an optional
 * https:// address (the Text tile's allow list, textHref, narrowed to https). When its rule duck
 * shows, the duck is a link to it (new tab); a rule without a link and the usual blueprint duck
 * are not links. The seed links go to English Wikipedia; they are defaults the owner can edit.
 *
 * Based in (owner 2026-12-05: "My date then (where I am based at), so while I am in Bangkok, the
 * aurora duck does not come."): every date rule matches the date in the owner's base zone at
 * visit time, not the visitor's local date. `base.zone` is the zone now; a move switches to its
 * zone from its date on (the date in the zone before it, so at that zone's midnight). No `base`:
 * Asia/Bangkok (DEFAULT_ZONE), no moves. The aurora rule matches only while the base zone is a
 * Norwegian zone (NORWAY_ZONES). Since 2026-12-05 (one site-wide setting) the base is the zones of
 * `settings.data.based_in` (lib/based-in.ts), edited in
 * Settings, Profile; storedRules puts it in `base`.
 *
 * The build packs the rules (packRules): a computed rule becomes concrete date ranges for the
 * build year and the next year. On each visit public/js/tiles-runtime.js (nameRuleDuck) takes
 * the date in the base zone and the now.json aurora flag: the first rule that matches wins; else
 * the rare duck, 1 visit in N; else the tile keeps its static blueprint duck (also with no JS).
 * A rule duck shows as the filled kit duck (`/ducks/<v>.svg`), tinted until hover or found.
 * No `duck_rules` key in the settings: the seed rules (SEED). A rule with a bad date or a duck
 * the kit does not have is dropped at build, with a warning.
 *
 * Weather ducks (2026-12-06, docs/plans/done/2026-12-06-weather-ducks.md): `duck_rules.weather` =
 * { off?, rules: WeatherRule[] }, a tier after the rare duck and before the blueprint duck. No
 * `weather` key: WEATHER_SEED (code defaults, no migration; storedRules fills it in). The build packs
 * each rule as "w~~duck~label~tests" after the rare duck (packText); the runtime matches them against
 * now.json `weather` (ok, under 2 hours old, its city the current base city) and `air` (AQI of the
 * base zone). With weather rules, the zone entries carry the city ("z~~zone~from~city").
 *
 * Settings stored before 2026-12-05 (no rule has `kind` or `group`) migrate in code
 * (storedRules): the old seed list becomes the new seed; an edited list keeps its rules and
 * order (once rules on top, the rest after the fixed rows), then the new seed holidays whose duck
 * it does not use.
 */
import { KIT_DUCKS, validZone } from "./tile-options";
import { BASED_SEED, coordsOf, dayIn, storedBasedIn, zonesOf } from "./based-in";
import ZONES from "./zones.json";

export { dayIn };
import { HOLIDAYS, holidayRanges } from "./holidays";
import { textHref, textHrefError } from "./text-tile";
import EN from "../i18n/en.json";

export type Group = "dates" | "birthday" | "aurora" | "mm" | "no" | "th" | "global" | "event";
export type NameRule = {
  from?: string; until?: string; date_from?: string; date_until?: string; duck: string; note?: string;
  kind?: "birthday" | "aurora" | "holiday"; id?: string; label?: string; group?: Group; off?: boolean; link?: string;
  /** Wins over its country order: above every group rule, below the aurora (owner 2026-12-05). */
  first?: boolean;
};
export type Rare = { duck: string; one_in: number };
/** lat / lon: the place's coordinates (weather duck links fill {lat} and {lon} from them). */
export type Move = { from: string; zone: string; city?: string; lat?: number | null; lon?: number | null };
export type Base = { zone: string; city?: string; lat?: number | null; lon?: number | null; moves?: Move[] };
/** now.json weather words (py/htb/now.py wmo_word, met_word). */
export const CONDS = ["clear", "partly", "cloudy", "fog", "rain", "sleet", "snow", "storm"] as const;
export type Cond = (typeof CONDS)[number];
/** A weather rule: every condition that is set must hold (none set: always). */
export type WeatherRule = {
  cond?: Cond[]; t_min?: number; t_max?: number; day?: boolean; wind_min?: number; aqi_min?: number;
  /** true: only while now.json says the northern lights are likely (and the base is in Norway) */
  aurora?: boolean;
  duck: string; label?: string; off?: boolean;
  /** An https:// address (duckHref) that may hold {lat}, {lon} and {city} (weather duck links, owner 2026-12-06). */
  link?: string;
};
export type Weather = { off?: boolean; rules: WeatherRule[] };
export type DuckRules = { rules: NameRule[]; rare?: Rare | null; base?: Base | null; weather?: Weather | null };

/** The base zone when the settings have no `base` (the rules stored before 2026-12-05). */
export const DEFAULT_ZONE = ZONES.default_place.zone;
/** The zones in which the aurora rule can match (based in Norway). */
export const NORWAY_ZONES = ZONES.norway_zones;
/** The zones of the admin's starting "Based in" value (lib/based-in.ts BASED_SEED): Bangkok, then Europe/Oslo from 19 January 2027. */
export const BASE_SEED: Base = zonesOf(BASED_SEED) as Base;

/** The birthday (every year, before every other rule). */
export const BIRTHDAY = "10-05";
/** The admin's group headings, in priority order (a `first` rule shows in its own group). */
export const GROUPS: Record<Group, string> = {
  dates: "Your dates (win over all)", birthday: "Birthday", aurora: "Northern lights", mm: "Myanmar", no: "Norway", th: "Thailand", global: "Global", event: "Your events",
};

/** The seed links: English Wikipedia pages (`w` + the page title). */
const WIKI = "https://en.wikipedia.org/wiki/";
const w = (page: string) => (page ? { link: WIKI + page } : {});
const y = (from: string, until: string, duck: string, label: string, group: Group, page = ""): NameRule => ({ from, until, duck, label, group, ...w(page) });
const h = (id: string, duck: string, label: string, group: Group, page = ""): NameRule => ({ kind: "holiday", id, duck, label, group, ...w(page) });

/**
 * The default weather links (owner, 2026-12-06: the data stays Open-Meteo; the duck links to Yr,
 * MET Norway's public forecast site). The haze duck links to the WAQI page of the city: WAQI has no
 * address form by coordinates that opens a city page (checked 2026-12-06), and /city/<name>/ opens
 * Bangkok and Trondheim (some cities, such as Tromsø, have no such page).
 */
export const YR_COORDS = "https://www.yr.no/en/forecast/daily-table/{lat},{lon}";
export const WAQI_CITY = "https://aqicn.org/city/{city}/";

/**
 * The weather rules while `duck_rules.weather` is absent (owner, 2026-12-06, with the kit's weather
 * ducks). First match wins. No city in the labels (owner: the Working hours tile names it);
 * {city} still works in the owner's own labels. A rule whose duck the kit does not have yet is left out at build
 * (no warning: the admin names it) until ops/sync_ducks.py brings the duck.
 */
// owner 2026-12-06 (option B): the 4 everyday rules ship off, so a mild day keeps the blueprint duck;
// they stay in the editor and can be switched on
export const WEATHER_SEED: Weather = {
  rules: ([
    { cond: ["storm"], duck: "storm", label: "Thunderstorm." },
    { aqi_min: 151, duck: "haze", label: "Hazy air. AQI {aqi}." },
    { t_min: 35, duck: "heat", label: "{t}°. Too hot." },
    { cond: ["rain", "sleet"], t_max: 0, duck: "icy", label: "Freezing rain." },
    { cond: ["sleet"], duck: "sleet", label: "Sleet." },
    { cond: ["snow"], duck: "snow", label: "Snowing." },
    { cond: ["rain"], duck: "rain", label: "Raining." },
    { cond: ["fog"], duck: "fog", label: "Foggy. Nothing to see." },
    { wind_min: 10.8, duck: "windy", label: "Windy." },
    { aurora: true, duck: "aurora", label: "Maybe northern lights." },
    { t_max: -5, duck: "cold", label: "{t}°. Cold." },
    { t_min: 32, duck: "hot", label: "{t}°. Hot." },
    { cond: ["cloudy"], duck: "cloudy", label: "Cloudy.", off: true },
    { cond: ["partly"], duck: "partly-cloudy", label: "Partly cloudy.", off: true },
    { cond: ["clear"], day: true, duck: "sunny", label: "Sunny.", off: true },
    { cond: ["clear"], day: false, duck: "clear-night", label: "Clear night.", off: true },
  ] as WeatherRule[]).map((r) => ({ ...r, link: r.duck === "haze" ? WAQI_CITY : YR_COORDS })),
};

/** The seed rules (owner can edit them in Settings, Ducks). The links are defaults too (birthday: none). */
export const SEED: DuckRules = {
  rules: [
    { kind: "birthday", duck: "birthday", label: "Birthday duck. Another lap around the sun.", group: "birthday" },
    { kind: "aurora", duck: "aurora", label: "Maybe we see the northern lights now.", group: "aurora", ...w("Aurora") },
    // the two exceptions to the country order (owner, 2026-12-05): Maha Songkran day wins over
    // Thingyan, and Christmas Eve is Santa's (over the Norwegian nisse)
    { ...y("04-13", "04-13", "songkran", "Songkran, the Thai new year", "th", "Songkran_(Thailand)"), first: true },
    { ...y("12-24", "12-24", "santa", "Christmas Eve", "global", "Christmas_Eve"), first: true },
    y("04-13", "04-16", "thingyan", "Thingyan, the Myanmar water festival", "mm", "Thingyan"),
    y("04-17", "04-17", "mont-lone-yay-baw", "Myanmar New Year: mont lone yay baw", "mm", "Thingyan"),
    // full-moon festivals: fixed at the 2027 dates every year (owner, 2026-12-05; no lunar computation)
    y("10-14", "10-16", "thadingyut", "Thadingyut, the festival of lights", "mm", "Thadingyut_Festival"),
    y("11-12", "11-14", "tazaungdaing", "Tazaungdaing, the fire balloon festival", "mm", "Tazaungdaing_Festival"),
    { ...y("02-19", "02-20", "htamane", "Tabodwe full moon: Htamane, the sticky rice festival", "mm", "Htamane"), note: "Tabodwe (Htamane)" },
    y("05-17", "05-17", "syttende-mai", "17 May, Norway's Constitution Day", "no", "Constitution_Day_(Norway)"),
    y("05-01", "05-16", "russ", "Russ season in Norway", "no", "Russefeiring"),
    h("paaske", "paaske", "Påske: Easter at the cabin", "no", "Easter"),
    y("06-23", "06-23", "sankthans", "Sankthans, Norwegian midsummer", "no", "Midsummer#Norway"),
    y("12-20", "12-26", "nisse", "God jul", "no", "Christmas_in_Norway"),
    h("morsdag", "mothers-day", "Morsdag", "no", "Mother's_Day"),
    h("farsdag", "fathers-day", "Farsdag", "no", "Father's_Day"),
    y("12-31", "12-31", "new-year", "Happy new year", "global", "New_Year's_Eve"),
    y("01-01", "01-01", "sleep", "Sleeping off the new year", "global", "New_Year's_Day"),
    h("lunar-new-year", "lunar-new-year", "Lunar New Year", "global", "Lunar_New_Year"),
    y("02-14", "02-14", "valentine", "Valentine's Day", "global", "Valentine's_Day"),
    y("03-08", "03-08", "womens-day", "International Women's Day", "global", "International_Women's_Day"),
    // owner, 2026-12-05: April Fools' Day, and yes, the link is a rickroll (the owner asked for it)
    { ...y("04-01", "04-01", "wink", "April Fools' Day", "global"), link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    h("easter", "easter", "Easter", "global", "Easter"),
    y("04-22", "04-22", "earth-day", "Earth Day", "global", "Earth_Day"),
    h("mothers-day", "mothers-day", "Mother's Day", "global", "Mother's_Day"),
    h("fathers-day", "fathers-day", "Father's Day", "global", "Father's_Day"),
    y("10-31", "10-31", "halloween", "Halloween", "global", "Halloween"),
  ],
  rare: null,
  weather: WEATHER_SEED,
};

/** The seed of the first rules version (2026-12-04): stored unchanged, it becomes the new seed. */
const OLD_SEED = ["12-20 12-31 santa", "10-31 10-31 halloween", "05-17 05-17 syttende-mai", "04-13 04-16 thingyan"];

const MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** A day the month can have ("02-29" counts: it matches in leap years only). */
const realDay = (md: string) => Number(md.slice(-2)) <= DAYS[Number(md.slice(-5, -3)) - 1];
const isFixed = (r: NameRule) => r.kind === "birthday" || r.kind === "aurora";
/** A dated one-off rule (the owner's event): it goes above every other rule. */
export const isOnce = (r: NameRule) => !r.kind && (r.date_from !== undefined || r.date_until !== undefined);

/** The groups a rule can sort into after the fixed tiers, in priority order (GROUPS order). */
const RANKED: Group[] = ["mm", "no", "th", "global", "event"];
/** The admin group of a rule: dates for once rules, the fixed kinds, else its group (none or unknown: event). */
export const groupOf = (r: NameRule): Group =>
  isOnce(r) ? "dates" : r.kind === "birthday" || r.kind === "aurora" ? r.kind : RANKED.includes(r.group as Group) ? r.group! : "event";
/** The tier of a rule that is not once or fixed: 0 for `first`, else 1 + its group's place. */
const rank = (r: NameRule) => (r.first ? 0 : 1 + RANKED.indexOf(groupOf(r)));

const holidayDays = new Map<string, Set<string>>();
/** The month-days (MM-DD) a rule can match: every-year days, or a computed holiday's days in 2020-2079 (more is safe). */
function daysOf(r: NameRule): Set<string> {
  if (r.kind === "holiday" && holidayDays.has(String(r.id))) return holidayDays.get(String(r.id))!;
  const out = new Set<string>();
  const add = (a: string, b: string) => {
    if (!MD.test(a) || !MD.test(b)) return;
    // walk a leap year from a to b (wrapping the year end)
    for (let t = Date.UTC(2028, Number(a.slice(0, 2)) - 1, Number(a.slice(3))), k = 0; k < 366; k++, t += 864e5) {
      const md = new Date(t).toISOString().slice(5, 10);
      out.add(md);
      if (md === b) break;
    }
  };
  if (r.kind === "holiday") {
    for (const [a, b] of holidayRanges(String(r.id), 2020, 60)) add(a.slice(5), b.slice(5));
    holidayDays.set(String(r.id), out);
  } else add(String(r.from ?? ""), String(r.until ?? ""));
  return out;
}

/**
 * `first: true` on the rules that need it to keep the picks of the list order (the order was the
 * priority before `first`): a rule that sits before a rule of an earlier tier (or a `first`
 * rule) that can match one of its days. Repeated until nothing changes. Then every two rules that
 * share a day keep their order in the tier sort, so every day picks the same rule.
 */
function markFirst(rules: NameRule[]): NameRule[] {
  const days = rules.map(daysOf);
  const clash = (i: number, j: number) => [...days[i]].some((d) => days[j].has(d));
  const first = rules.map((r) => !!r.first);
  const tier = (i: number) => (first[i] ? 0 : rank(rules[i]));
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < rules.length; i++) {
      if (first[i]) continue;
      for (let j = i + 1; j < rules.length; j++) {
        if (tier(j) < tier(i) && clash(i, j)) { first[i] = changed = true; break; }
      }
    }
  }
  return rules.map((r, i) => (first[i] && !r.first ? { ...r, first: true } : r));
}

/**
 * The rules in their order: the once rules (in their order), the birthday, the aurora (the seed's
 * when missing), the `first` rules, then the groups (each tier in list order). A list from before
 * 2026-12-05 (no rule has `kind` or `group`) migrates (see the file comment). `infer`: mark
 * `first` from the list order (markFirst; storedRules, and always for a migrated list).
 */
export function withFixed(list: NameRule[], infer = false): NameRule[] {
  let rules = list;
  if (rules.length && !rules.some((r) => r.kind || r.group)) {
    infer = true;
    if (rules.map((r) => `${r.from} ${r.until} ${r.duck}`).join("|") === OLD_SEED.join("|")) rules = SEED.rules;
    else {
      const used = new Set(rules.map((r) => r.duck));
      rules = [...rules.map((r) => ({ ...r, group: (isOnce(r) ? "dates" : "event") as Group, label: r.label ?? r.note })),
        ...SEED.rules.filter((r) => !isFixed(r) && !used.has(r.duck))];
    }
  }
  const fixed = (k: string) => rules.find((r) => r.kind === k) ?? SEED.rules.find((r) => r.kind === k)!;
  let rest = rules.filter((r) => !isFixed(r) && !isOnce(r));
  if (infer) rest = markFirst(rest);
  // a stable sort: within a tier the list order stays
  rest = rest.map((r, i) => [rank(r), i, r] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  return [...rules.filter(isOnce), fixed("birthday"), fixed("aurora"), ...rest];
}

/**
 * The stored rules, or the seed rules when the settings have no `duck_rules` key; `base`: the zones
 * of Based in (lib/based-in.ts storedBasedIn: `based_in`; none stored: no `base`).
 */
export function storedRules(data: Record<string, any> | null | undefined): DuckRules {
  const raw = data?.duck_rules;
  const b = storedBasedIn(data);
  const base = b ? { base: baseOf(b) } : {};
  if (raw === undefined || raw === null) return b ? { ...SEED, ...base } : SEED;
  const rare = raw.rare && typeof raw.rare === "object" ? raw.rare : null;
  const weather = storedWeather(raw);
  // no `rules` key (a save of the weather rules only, 2026-12-06): the date rules are the code defaults
  if (!Array.isArray(raw.rules)) return { ...SEED, rare, ...base, weather };
  // a hand-edited list may hold a non-object: leave it out (the admin form reads each rule's keys)
  const rules = raw.rules.filter((r: unknown) => r && typeof r === "object");
  // an empty list stored before 2026-12-05 meant "no rules": the fixed rows come, switched off
  if (!rules.length) return { rules: SEED.rules.filter(isFixed).map((r) => ({ ...r, off: true })), rare, ...base, weather };
  return { rules: withFixed(rules, true), rare, ...base, weather };
}

/** Whether `duck_rules.weather` is stored but cannot be read (the site then uses WEATHER_SEED; the admin warns and keeps it until a change). */
export const weatherMalformed = (raw: Record<string, any> | null | undefined) =>
  raw?.weather !== undefined && !(raw.weather && typeof raw.weather === "object" && Array.isArray(raw.weather.rules));

/** The stored weather rules (`duck_rules.weather`), or WEATHER_SEED when the key is absent or not a rule list. */
export function storedWeather(raw: Record<string, any> | null | undefined): Weather {
  const w = raw?.weather;
  if (!w || typeof w !== "object" || !Array.isArray(w.rules)) return WEATHER_SEED;
  return { ...(w.off ? { off: true } : {}), rules: w.rules.filter((r: unknown) => r && typeof r === "object") };
}

/** The zones and the stored cities of Based in (a city only where one is stored). */
function baseOf(b: { zone: string; city?: string; lat?: unknown; lon?: unknown; moves?: { from: string; zone: string; city?: string; lat?: unknown; lon?: unknown }[] }): Base {
  const z = zonesOf(b as any) as Base;
  const c = (x: { city?: string; lat?: unknown; lon?: unknown }) => ({
    ...(String(x?.city ?? "").trim() ? { city: String(x.city).trim() } : {}),
    ...(typeof x?.lat === "number" && typeof x?.lon === "number" ? { lat: x.lat, lon: x.lon } : {}),
  });
  return { ...z, ...c(b), ...(z.moves ? { moves: z.moves.map((m, i) => ({ ...m, ...c(b.moves![i]) })) } : {}) };
}

/** What is wrong with the "Based in" value, by part ("zone", "moves.<i>"); {} when fine or not set. */
export function baseProblems(base: Partial<Base> | null | undefined): Record<string, string> {
  const e: Record<string, string> = {};
  if (!base) return e;
  const bad = (z: unknown) => `“${z ?? ""}” is not a time zone the browser knows (an IANA name, for example Asia/Bangkok).`;
  if (!validZone(base.zone)) e.zone = bad(base.zone);
  (Array.isArray(base.moves) ? base.moves : []).forEach((m, i) => {
    if (!m || !YMD.test(String(m.from ?? ""))) e[`moves.${i}`] = "Write the date as YYYY-MM-DD.";
    else if (!validZone(m.zone)) e[`moves.${i}`] = bad(m.zone);
  });
  return e;
}

/** The base zone at instant `d` from packed zones ([from, zone], the base first with from ""); tiles-runtime.js does the same. */
export function zoneAt(z: Packed["z"], d: Date): string {
  let zone = DEFAULT_ZONE;
  for (const [f, v] of z ?? []) if (!f || dayIn(d, zone) >= f) zone = v;
  return zone;
}

/**
 * The base with the moves that already happened at instant `d` folded in: the zone now and the
 * moves still to come. The admin shows and saves this, so the Time zone box is the zone now and
 * an edit of it takes effect (a past move kept in the list would win over it).
 */
export function settleBase(base: Base, d: Date): Base {
  const e = baseProblems(base);
  if (e.zone) return base;
  let zone = base.zone;
  const moves = base.moves ?? [];
  const ok = moves.map((m, i) => !e[`moves.${i}`]);
  const order = moves.map((_, i) => i).filter((i) => ok[i]).sort((a, b) => (moves[a].from < moves[b].from ? -1 : moves[a].from > moves[b].from ? 1 : 0));
  const done = new Set<number>();
  for (const i of order) {
    if (dayIn(d, zone.trim()) < moves[i].from) break;
    zone = moves[i].zone;
    done.add(i);
  }
  return done.size ? { zone, moves: moves.filter((_, i) => !done.has(i)) } : base;
}

/** The base zone of stored rules at instant `d` (the admin's "Today" line). */
export const baseZone = (r: DuckRules, d: Date): string => zoneAt(packBase(r.base, []), d);

/** The city of the base at instant `d` from packed zones with cities (tiles-runtime.js does the same); none: Bangkok. */
export function cityAt(z: Packed["z"], d: Date): string {
  let zone = DEFAULT_ZONE, city: string | undefined = DEFAULT_CITY;
  for (const [f, v, c] of z ?? []) if (!f || dayIn(d, zone) >= f) { zone = v; city = c; }
  return city ?? "";
}
/** The city that goes with DEFAULT_ZONE when nothing is packed. */
export const DEFAULT_CITY = "Bangkok";
/** The coordinates that go with DEFAULT_CITY when nothing is packed ("lat,lon"; tiles-runtime.js has the same). */
export const DEFAULT_COORDS = "13.775,100.524";
const cityOf = (zone: string, city?: string) => String(city ?? "").trim() || zone.split("/").pop()!.replace(/_/g, " ");

/**
 * The packed zones of a base: undefined for the default (Bangkok, no moves, and with `cities` the
 * city Bangkok); bad parts dropped with a warning. `cities`: each entry carries its city (weather rules).
 */
function packBase(base: Base | null | undefined, warnings: string[], cities = false, coords = false): Packed["z"] {
  if (!base) return undefined;
  const e = baseProblems(base);
  if (e.zone) warnings.push(`based_in: ${e.zone} Using ${DEFAULT_ZONE}.`);
  const zone0 = e.zone ? DEFAULT_ZONE : base.zone.trim();
  // the coordinates (weather links): the stored ones, else the known ones of the city (based-in.ts KNOWN_COORDS)
  const ll = (city: string, p: { lat?: unknown; lon?: unknown } | undefined): [] | [string] => {
    const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
    const k = p && ok(p.lat) && ok(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 ? [p.lat, p.lon] : coordsOf(city);
    return coords && k ? [`${k[0]},${k[1]}`] : [];
  };
  const at = (zone: string, city?: string, p?: { lat?: unknown; lon?: unknown }): [] | [string] | [string, string] => {
    if (!cities) return [];
    const c = cityOf(zone, /[|~]/.test(String(city ?? "")) ? "" : city);
    return [c, ...ll(c, p)];
  };
  const z: [string, string, ...([] | [string] | [string, string])][] = [["", zone0, ...at(zone0, e.zone ? "" : base.city, e.zone ? undefined : base)]];
  const moves = (Array.isArray(base.moves) ? base.moves : []).filter((m, i) => {
    if (e[`moves.${i}`]) warnings.push(`based_in move ${i + 1}: ${e[`moves.${i}`]} Dropped.`);
    return !e[`moves.${i}`];
  });
  for (const m of [...moves].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) z.push([m.from, m.zone.trim(), ...at(m.zone.trim(), m.city, m)]);
  return z.length === 1 && z[0][1] === DEFAULT_ZONE && (!cities || z[0][2] === DEFAULT_CITY) && (!z[0][3] || z[0][3] === DEFAULT_COORDS) ? undefined : z;
}

/** What is wrong with one rule, or "" (`known`: the kit duck names). */
export function ruleProblem(r: Partial<NameRule>, known: ReadonlySet<string> = KIT_DUCKS): string {
  if (!r || typeof r !== "object") return "Not a rule.";
  const once = r.date_from !== undefined || r.date_until !== undefined;
  if (r.kind === "holiday") {
    if (!(HOLIDAYS as readonly string[]).includes(String(r.id))) return `“${r.id ?? ""}” is not a holiday this site can compute.`;
  } else if (isFixed(r as NameRule)) {
    // no dates: the birthday is BIRTHDAY, the aurora comes from now.json
  } else if (once) {
    if (!YMD.test(String(r.date_from ?? "")) || !YMD.test(String(r.date_until ?? ""))) return "Write both dates as YYYY-MM-DD.";
    if (String(r.date_until) < String(r.date_from)) return "The end date is before the start date.";
  } else {
    if (!MD.test(String(r.from ?? "")) || !MD.test(String(r.until ?? ""))) return "Write both days as MM-DD (for example 12-20).";
    if (!realDay(String(r.from)) || !realDay(String(r.until))) return "That month does not have that day.";
  }
  if (!known.has(String(r.duck ?? ""))) return `“${r.duck ?? ""}” is not a kit duck.`;
  if (/[|~]/.test(String(r.label ?? ""))) return "A label cannot hold | or ~.";
  return duckLinkError(r.link);
}

/**
 * A rule link as the site writes it, or "" when it is not allowed: an https:// address the Text
 * tile allows (textHref; no http, mailto, tel or site path), the scheme in lower case. `|` and `~` become %7C and %7E
 * (the same address; packText uses those two characters).
 */
export function duckHref(link: unknown): string {
  const h = textHref(link);
  // the scheme in lower case: the runtime checks "https://" as written
  return /^https:\/\//i.test(h) ? `https://${h.slice(8)}`.replace(/\|/g, "%7C").replace(/~/g, "%7E") : "";
}

/** Why a rule link is not allowed, or "" (empty or fine). */
export function duckLinkError(link: unknown): string {
  const s = String(link ?? "").trim();
  if (!s || duckHref(s)) return "";
  return /^http:\/\//i.test(s) ? textHrefError(s) : "Write a full https:// address, for example https://en.wikipedia.org/wiki/Thingyan.";
}

/** The placeholders a weather link may hold. */
export const LINK_KEYS = ["lat", "lon", "city"] as const;

/** Why a weather rule link is not allowed, or "" (empty or fine): a rule link (duckLinkError) with {lat}, {lon} and {city} only. */
export function weatherLinkError(link: unknown): string {
  const s = String(link ?? "").trim();
  // an unknown placeholder, or a brace left over ("{ lat }", "{lat"): it would stay in the address
  if ((s.match(/\{(\w*)\}/g) ?? []).some((k) => !(LINK_KEYS as readonly string[]).includes(k.slice(1, -1)))
    || /[{}]/.test(s.replace(/\{(lat|lon|city)\}/g, ""))) return "Only {lat}, {lon} and {city} fill in.";
  return duckLinkError(s);
}

/** What fills a weather link: the base place now. */
export type LinkPlace = { lat?: number | null; lon?: number | null; city?: string };

/**
 * A weather link with {lat}, {lon} and {city} filled in (city: lower case, spaces as "-", URL-encoded),
 * or "" when a value is missing or the result is not https:// (never a broken address).
 * tiles-runtime.js nameRuleDuck does the same.
 */
export function fillLink(link: string, p: LinkPlace): string {
  const fin = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? String(n) : undefined);
  const c = String(p.city ?? "").trim();
  const v: Record<string, string | undefined> = { lat: fin(p.lat), lon: fin(p.lon), city: c ? encodeURIComponent(c.toLowerCase().replace(/\s+/g, "-")) : undefined };
  let miss = false;
  const out = link.replace(/\{(\w*)\}/g, (_, k) => (Object.hasOwn(v, k) ? v[k] : undefined) ?? ((miss = true), ""));
  return !miss && /^https:\/\//.test(out) ? out : "";
}

/** The packed form of a link: an English Wikipedia page as "w:<page>" (most seed links), else the address. */
export const packLink = (h: string) => (h.startsWith(WIKI) ? `w:${h.slice(WIKI.length)}` : h);
/** The address of a packed link (tiles-runtime.js nameRuleDuck does the same). */
export const unpackLink = (k: string) => (k.startsWith("w:") ? WIKI + k.slice(2) : k);

/** The accessible name of a rule duck link: "<label> — about this day" (no label: the duck's name). */
export const duckLinkName = (label: string, duck: string, about = "about this day") => `${label || duck.replace(/-/g, " ")} — ${about}`;

/** What is wrong with the rare duck, or "" (none set is fine). */
export function rareProblem(rare: Partial<Rare> | null | undefined, known: ReadonlySet<string> = KIT_DUCKS): string {
  if (!rare) return "";
  if (!known.has(String(rare.duck ?? ""))) return `“${rare.duck ?? ""}” is not a kit duck.`;
  const n = Number(rare.one_in);
  if (!(Number.isInteger(n) && n >= 2)) return "Write a whole number of 2 or more.";
  return "";
}

/**
 * The packed rules: {r: [[from, until, duck, label?, link?], ...], x: [duck, n]}.
 * from/until: MM-DD (every year) or YYYY-MM-DD (once; computed holidays come as once ranges);
 * ["a", "a", duck, label]: the aurora rule (matches when now.json says aurora.data.likely).
 * link: packLink (a rule with a link and no label has "" for the label).
 * The Name tile carries them as text (packText, data-duck-rules), not JSON: an attribute turns
 * each `"` into `&quot;`, and the labels already cost bytes on every visit.
 */
export type Entry = [string, string, string] | [string, string, string, string] | [string, string, string, string, string];
/** A packed weather rule: [duck, label, tests, link?] (tests: weatherTests; link: packLink, may hold {lat}, {lon}, {city}). */
export type WEntry = [string, string, string] | [string, string, string, string];
/**
 * z: the base zones, [from, zone] (the base first, from ""), with weather rules [from, zone, city],
 * and with a weather link that holds {lat} or {lon} [from, zone, city, "lat,lon"] where the
 * coordinates are known; none: DEFAULT_ZONE (and DEFAULT_CITY). w: the weather rules, after the rare duck.
 */
export type Packed = { r: Entry[]; x?: [string, number]; z?: ([string, string] | [string, string, string] | [string, string, string, string])[]; w?: WEntry[] };

/**
 * The text form of the packed rules: "from~until~duck~label~link|...", the rare duck last as
 * "x~n~duck", the base zones first as "z~~zone~from" (the base: "z~~Asia/Bangkok"; with weather
 * rules "z~~zone~from~city", with linked coordinates "z~~zone~from~city~lat,lon"), the weather rules
 * last as "w~~duck~label~tests" ("w~~duck~label~tests~link" with a link). The empty second
 * field keeps an older runtime from matching a zone or weather entry as a rule.
 */
export const packText = (p: Packed): string =>
  [...(p.z ?? []).map(([f, v, c, g]) => (c !== undefined ? ["z", "", v, f, c, ...(g ? [g] : [])] : f ? ["z", "", v, f] : ["z", "", v])), ...p.r,
    ...(p.x ? [["x", String(p.x[1]), p.x[0]]] : []), ...(p.w ?? []).map(([v, l, t, k]) => ["w", "", v, l, t, ...(k ? [k] : [])])].map((e) => e.join("~")).join("|");

const pad = (n: number) => String(n).padStart(2, "0");
const today = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * The rules the build sends: bad rules and unknown ducks dropped (each with a warning), rules
 * that are off left out, notes and groups left out, computed holidays expanded for the year of
 * `now` and the next one (ranges that ended over 2 days before `now` left out, as are once rules
 * that ended then). null when nothing is left (the tile carries no attribute).
 */
export function packRules(rules: DuckRules, known: ReadonlySet<string> = KIT_DUCKS, now: Date = new Date()): { packed: Packed | null; warnings: string[] } {
  const warnings: string[] = [];
  const r: Entry[] = [];
  const past = today(new Date(now.getTime() - 2 * 864e5));
  const put = (a: string, b: string, v: string, l?: string, k = "") => {
    const h = duckHref(k);
    r.push(h ? [a, b, v, l ?? "", packLink(h)] : l ? [a, b, v, l] : [a, b, v]);
  };
  rules.rules.forEach((x, i) => {
    const bad = ruleProblem(x, known);
    if (bad) { warnings.push(`duck_rules rule ${i + 1}: ${bad} Dropped.`); return; }
    if (x.off) return;
    if (x.kind === "birthday") put(BIRTHDAY, BIRTHDAY, x.duck, x.label, x.link);
    else if (x.kind === "aurora") put("a", "a", x.duck, x.label, x.link);
    else if (x.kind === "holiday") for (const [a, b] of holidayRanges(x.id!, now.getFullYear(), 2, past)) put(a, b, x.duck, x.label, x.link);
    else if (x.date_from !== undefined) { if (x.date_until! >= past) put(x.date_from!, x.date_until!, x.duck, x.label, x.link); }
    else put(x.from!, x.until!, x.duck, x.label, x.link);
  });
  let rare: [string, number] | undefined;
  if (rules.rare) {
    const bad = rareProblem(rules.rare, known);
    if (bad) warnings.push(`duck_rules rare duck: ${bad} Dropped.`);
    else rare = [rules.rare.duck, Number(rules.rare.one_in)];
  }
  const w: WEntry[] = [];
  if (rules.weather && !rules.weather.off) rules.weather.rules.forEach((x, i) => {
    const bad = weatherProblem(x, known);
    // a duck the kit does not have yet: left out quietly (the admin names it; the next duck sync brings it)
    if (bad) { if (known.has(String(x?.duck ?? "")) || !x || typeof x !== "object") warnings.push(`duck_rules weather rule ${i + 1}: ${bad} Dropped.`); }
    else if (!x.off) { const h = duckHref(x.link); w.push(h ? [x.duck, x.label ?? "", weatherTests(x), packLink(h)] : [x.duck, x.label ?? "", weatherTests(x)]); }
  });
  if (!r.length && !rare && !w.length) return { packed: null, warnings };
  const z = packBase(rules.base, warnings, w.length > 0, w.some((e) => /\{(lat|lon)\}/.test(e[3] ?? "")));
  return { packed: { r, ...(rare ? { x: rare } : {}), ...(z ? { z } : {}), ...(w.length ? { w } : {}) }, warnings };
}

const num = (v: unknown) => v !== undefined && v !== null && (v as unknown) !== "";
/** The limits the admin and the build check: [min, max] of each number. */
export const WEATHER_LIMITS = { t: [-60, 60], wind: [0, 100], aqi: [0, 500] } as const;

/** What is wrong with one weather rule, or "" (`known`: the kit duck names). */
export function weatherProblem(r: Partial<WeatherRule>, known: ReadonlySet<string> = KIT_DUCKS): string {
  if (!r || typeof r !== "object") return "Not a rule.";
  if (!known.has(String(r.duck ?? ""))) return `“${r.duck ?? ""}” is not a kit duck.`;
  if (r.cond !== undefined && (!Array.isArray(r.cond) || r.cond.some((c) => !(CONDS as readonly string[]).includes(c)))) return `The weather words are ${CONDS.join(", ")}.`;
  const bad = (v: unknown, [lo, hi]: readonly [number, number]) => num(v) && !(typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi);
  if (bad(r.t_min, WEATHER_LIMITS.t) || bad(r.t_max, WEATHER_LIMITS.t)) return `A temperature is a number from ${WEATHER_LIMITS.t[0]} to ${WEATHER_LIMITS.t[1]} °C.`;
  if (num(r.t_min) && num(r.t_max) && (r.t_min as number) > (r.t_max as number)) return "The lowest temperature is above the highest.";
  if (bad(r.wind_min, WEATHER_LIMITS.wind)) return `The wind is a number from 0 to ${WEATHER_LIMITS.wind[1]} m/s.`;
  if (bad(r.aqi_min, WEATHER_LIMITS.aqi)) return `The air quality index is a number from 0 to ${WEATHER_LIMITS.aqi[1]}.`;
  if (r.day !== undefined && typeof r.day !== "boolean") return "Day or night is true, false or not set.";
  if (r.aurora !== undefined && typeof r.aurora !== "boolean") return "Northern lights is true or not set.";
  if (/[|~]/.test(String(r.label ?? ""))) return "A label cannot hold | or ~.";
  return weatherLinkError(r.link);
}

/**
 * The packed tests of a weather rule, by place: "cond/cond:t_min:t_max:day:wind_min:aqi_min:aurora"
 * (day "1" or "0", aurora "1"; an unset place "_", the weather words ""; unset places at the end left
 * out). Example: "clear:_:_:1". "_" is not a number, so the runtime's comparisons with it are false.
 */
export function weatherTests(r: WeatherRule): string {
  const n = (v: unknown) => (num(v) ? String(v) : "_");
  return [r.cond?.join("/") ?? "", n(r.t_min), n(r.t_max), typeof r.day === "boolean" ? (r.day ? "1" : "0") : "_", n(r.wind_min), n(r.aqi_min),
    r.aurora ? "1" : "_"].join(":").replace(/(:_)+$/, "");
}

/** The weather words as the admin shows them: the site's English words (`wx.*` in i18n/en.json). */
export const COND_WORDS = Object.fromEntries(
  CONDS.map((c) => [c, (EN as Record<string, string>)[`wx.${c}`] ?? c]),
) as Record<Cond, string>;
const deg = (n: number) => `${String(n).replace("-", "\u2212")}°`;
const orList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

/** A weather rule's conditions as words, for the admin's folded row: "Rain or sleet, 0° or colder"; none: "Any weather". */
export function weatherWhen(r: Partial<WeatherRule>): string {
  const parts: string[] = [];
  if (r.cond?.length) parts.push(orList(r.cond.map((c) => COND_WORDS[c] ?? c)));
  const lo = num(r.t_min), hi = num(r.t_max);
  if (lo && hi) parts.push(`${deg(r.t_min!)} to ${deg(r.t_max!)}`);
  else if (lo) parts.push(`${deg(r.t_min!)} or warmer`);
  else if (hi) parts.push(`${deg(r.t_max!)} or colder`);
  if (typeof r.day === "boolean") parts.push(r.day ? "day" : "night");
  if (num(r.wind_min)) parts.push(`wind ${r.wind_min} m/s or more`);
  if (num(r.aqi_min)) parts.push(`AQI ${r.aqi_min} or more`);
  if (r.aurora) parts.push("northern lights likely");
  const t = parts.join(", ");
  return t ? t[0].toUpperCase() + t.slice(1) : "Any weather";
}

/** Whether a weather rule sets no condition at all (it matches every weather). */
export const weatherAny = (r: Partial<WeatherRule>) => weatherWhen(r) === "Any weather";

/**
 * Whether rule `a` matches every weather that rule `b` matches (so `b` after `a` never shows):
 * each condition of `a` is set in `b` and at least as narrow there.
 */
export function weatherCovers(a: Partial<WeatherRule>, b: Partial<WeatherRule>): boolean {
  const n = (v: unknown): v is number => num(v) && typeof v === "number";
  if (a.cond?.length && !(b.cond?.length && b.cond.every((c) => a.cond!.includes(c)))) return false;
  if (n(a.t_min) && !(n(b.t_min) && b.t_min >= a.t_min)) return false;
  if (n(a.t_max) && !(n(b.t_max) && b.t_max <= a.t_max)) return false;
  if (typeof a.day === "boolean" && b.day !== a.day) return false;
  if (n(a.wind_min) && !(n(b.wind_min) && b.wind_min >= a.wind_min)) return false;
  if (n(a.aqi_min) && !(n(b.aqi_min) && b.aqi_min >= a.aqi_min)) return false;
  if (a.aurora && !b.aurora) return false;
  return true;
}

/**
 * The admin's warnings for a weather rule list, by index: a duck the kit does not have yet (the rule
 * is skipped), a rule with no condition before other rules, a rule that an earlier rule always wins
 * over. Rules that are off, or skipped, win over nothing.
 */
export function weatherWarnings(rules: Partial<WeatherRule>[], known: ReadonlySet<string> = KIT_DUCKS): Record<number, string> {
  const out: Record<number, string> = {};
  const live = (r: Partial<WeatherRule>) => !r.off && known.has(String(r.duck ?? "")) && !weatherError(r);
  rules.forEach((r, j) => {
    if (r.duck && !known.has(String(r.duck))) { out[j] = `The kit has no “${r.duck}” duck yet: this rule is skipped.`; return; }
    if (r.off) return;
    const i = rules.findIndex((a, k) => k < j && live(a) && weatherCovers(a, r));
    if (i >= 0) out[j] = `Rule ${i + 1} always wins over this rule: it never shows.`;
    else if (weatherAny(r) && j < rules.length - 1) out[j] = "Matches every weather: the rules below it never show.";
  });
  return out;
}

/** The weather rule errors (not the duck: a duck the kit lacks is a warning), or "". */
export const weatherError = (r: Partial<WeatherRule>) => (r && typeof r === "object" && !r.duck ? "Pick a duck." : weatherProblem(r, new Set([String(r?.duck ?? "")])));

/**
 * The longest duck label that fits the bubble in 2 lines (Name.astro: at most 28ch wide). Measured
 * 2026-12-06 with ops/check_layout.js at 390 to 1920 px: 70 characters fit, 74 are cut; 60 leaves
 * room for word wrap. The admin warns above it.
 */
export const DUCK_LABEL_MAX = 60;
/** A warning for a label longer than DUCK_LABEL_MAX (after {city} and the like are filled), or "". */
export const labelTooLong = (label: string) =>
  label.length > DUCK_LABEL_MAX ? `Too long for the bubble: ${label.length} of ${DUCK_LABEL_MAX} characters. The end is cut.` : "";

/** What the weather tier reads: now.json weather data plus the AQI of the base zone (q). */
export type WeatherNow = { city: string; t: number; cond: string; day: boolean; wind?: number; q?: number; au?: boolean };

/** Weather fresher than this counts (now.json weather fetched_at). */
export const WEATHER_FRESH_MS = 2 * 36e5;

/**
 * The weather the tier reads at instant `at`: now.json `weather` (ok, fetched within 2 hours, its
 * city `city`) with the AQI of zone `zone` from `air` (ok); else null. tiles-runtime.js nameRuleDuck.
 */
export function weatherNow(now: any, at: Date, city: string, zone: string): WeatherNow | null {
  const w = now?.weather, d = w?.data;
  if (!w?.ok || !d || d.city !== city || !(Math.abs(at.getTime() - Date.parse(w.fetched_at)) < WEATHER_FRESH_MS)) return null;
  const q = now?.air?.ok ? now.air.data?.[zone]?.aqi : undefined;
  return { ...d, ...(typeof q === "number" ? { q } : {}) };
}

/**
 * Whether packed tests (weatherTests) hold for the weather `w` (each place that is set must hold;
 * none set: always). No wind or AQI in the feed: a wind or AQI test does not hold.
 */
export function weatherMatch(tests: string, w: WeatherNow): boolean {
  const [c, lo, hi, day, wind, aqi, au] = tests.split(":");
  const set = (x?: string) => x !== undefined && x !== "_" && x !== "";
  const t = typeof w.t === "number" ? w.t : null;
  return (!c || c.split("/").includes(w.cond)) && !((set(lo) || set(hi)) && t === null) && !(set(lo) && t! < Number(lo)) && !(set(hi) && t! > Number(hi))
    && !(set(day) && (typeof w.day !== "boolean" || w.day !== (day === "1"))) && !(set(wind) && !(typeof w.wind === "number" && w.wind >= Number(wind)))
    && !(set(aqi) && !(typeof w.q === "number" && w.q >= Number(aqi))) && !(set(au) && !w.au);
}

/**
 * A weather label with {city}, {t} and {aqi} filled in (a minus sign, U+2212, before a negative
 * temperature). Owner rule (2026-12-06): a sentence with a missing value (or an unknown
 * placeholder) is left out; all sentences left out: "" (the duck shows with no label).
 */
export function weatherLabel(l: string, w: WeatherNow): string {
  const v: Record<string, string | undefined> = {
    city: w.city, t: typeof w.t === "number" ? String(w.t).replace("-", "\u2212") : undefined, aqi: typeof w.q === "number" && w.q ? String(w.q) : undefined,
  };
  return (l.match(/[^.]+\.?/g) ?? []).map((x) => x.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "\0")).filter((x) => !x.includes("\0")).join("").trim();
}

/**
 * The rule duck, its label and its link at instant `d`, on the date in the base zone (p.z):
 * [duck, label, href] ("" for none); then the rare duck; then the weather rules (p.w) against
 * `now` (now.json; weatherNow: fresh, the current base city),
 * ["", "", ""] to keep the static duck (the rare duck has no label and no link). `roll` is a number in [0, 1) for the rare duck (Math.random() on the site; the admin
 * passes 1: never rare). `aurora`: now.json says the northern lights are likely (it counts only
 * while the base zone is in NORWAY_ZONES).
 * The same steps as tiles-runtime.js nameRuleDuck, which reads packText (a test holds them together).
 */
export function rulePick(p: Packed | null, d: Date, roll: number, aurora = false, now: any = null): [string, string, string] {
  if (!p) return ["", "", ""];
  const zone = zoneAt(p.z, d), ymd = dayIn(d, zone), md = ymd.slice(5);
  const au = aurora && NORWAY_ZONES.includes(zone);
  for (const [a, b, v, l = "", h = ""] of p.r) {
    const k = a.length > 5 ? ymd : md;
    if (a === "a" ? au : a <= b ? k >= a && k <= b : k >= a || k <= b) return [v, l, unpackLink(h)];
  }
  if (p.x && roll * p.x[1] < 1) return [p.x[0], "", ""];
  // weather ducks (2026-12-06): after the rare duck, before the blueprint duck
  const w = p.w?.length ? weatherNow(now, d, cityAt(p.z, d), zone) : null;
  if (w) for (const [v, l, t, k = ""] of p.w!) if (weatherMatch(t, { ...w, au })) return [v, weatherLabel(l, w), k && fillLink(unpackLink(k), linkPlace(p.z, d, w.city, now))];
  return ["", "", ""];
}

/**
 * What fills a weather link at instant `d` in city `city`: now.json `place` (ok, the same city, with
 * coordinates), else the coordinates the build packed for that city (p.z), else none.
 */
export function linkPlace(z: Packed["z"], d: Date, city: string, now: any): LinkPlace {
  const P = now?.place?.ok ? now.place.data : null;
  if (P && P.city === city && typeof P.lat === "number" && typeof P.lon === "number") return { city, lat: P.lat, lon: P.lon };
  let zone = DEFAULT_ZONE, g: string | undefined = DEFAULT_COORDS;
  for (const [f, v, , c] of z ?? []) if (!f || dayIn(d, zone) >= f) { zone = v; g = c; }
  const [lat, lon] = (g ?? "").split(",").map((x) => (x === "" ? NaN : Number(x)));
  return { city, lat, lon };
}

/** now.json says the northern lights are likely (section aurora: ok, likely, fetched within an hour of `at`). tiles-runtime.js auroraOn. */
export function auroraLikely(now: any, at = Date.now()): boolean {
  const a = now?.aurora;
  // abs: a visitor clock that runs slow must not keep an old "likely" alive
  return !!(a?.ok && a.data?.likely && Math.abs(at - Date.parse(a.fetched_at)) < 36e5);
}

/** The rule duck at instant `d`, or "" (rulePick without the label). */
export const ruleDuck = (p: Packed | null, d: Date, roll: number, aurora = false): string => rulePick(p, d, roll, aurora)[0];

/**
 * The Name tile duck file for rule duck `v`: the filled kit duck next to the line renders,
 * `/ducks/blueprint/duck.svg` -> `/ducks/santa.svg` (no rule: `src` as it is).
 */
export const swapDuck = (src: string, v: string) => (v ? src.replace(/(blueprint[^/]*\/)?[^/]+\.svg$/, `${v}.svg`) : src);

const warned = new Set<string>();
/** Print each build warning once (the Name tile renders once per layout and language). */
export function warnOnce(w: string): void {
  if (!warned.has(w)) { warned.add(w); console.warn(w); }
}
