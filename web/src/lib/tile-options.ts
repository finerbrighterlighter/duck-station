/**
 * Tile templates step 3 (2026-12-04; decisions R1-Q4 / R2-Q5 / R2-Q8): named views and content
 * options per template. Pure functions: the site (Astro components), the admin (board look-alike
 * and the generated form) and the tests use them. No file system, no Node API.
 *
 * The schema of each template is in registry.json (`schema`): one entry per option with
 *   key      the settings key
 *   kind     "view" | "select" | "bool" | "text" | "date" | "timezone" | "number" (step 5: with min, max)
 *            | "schedule" (a week: one row per weekday; scheduleError; Settings → Working hours)
 *            | "url" (Cited by `href`, 2026-12-04: an https:// link or a site path; linkOf)
 *            | "checks" (Reading `sources`, 2026-12-04: a list of option values, at least one; a
 *              checkbox per option in the admin; legacyValue maps an older single value)
 *            | "contacts" (Contact `entries`, 2026-12-14: a list of contact ids, at least one; the admin
 *              lists the entries the profile offers the tile, lib/contact-tile.ts contactChoices)
 *   label    the form label; help: a hint under it
 *   default  the value when the key is missing (or invalid)
 *   options  for "view" and "select": [{value, label, help?, lang?, tz?}]; lang: only while that
 *            language is on (registry id; an older `mm: true` means lang "mm")
 *   when     {key: value}: the option applies only when that key has that value ("*": any value)
 *   city     ("timezone") the city name while the zone is the default; none: "none" is allowed;
 *            auto: empty is Automatic (Clock zone: where the owner is based, lib/based-in.ts)
 * Time zones (2026-12-04, owner request "an IANA time zone name and a city name, instead of
 * presets"): every zone option is kind "timezone" (an IANA name), with a free-text city beside it.
 * migrateZones reads the older preset values (bangkok, ..., "other" + timezone) the same way.
 * schemaOf(type) adds the options every template with a label has: `label` (an English label
 * override; the Burmese label is the record's i18n label), and `live_dot` where the template
 * draws a live dot (registry `liveDot`).
 * Tile duck option (2026-12-04, docs/plans/done/2026-12-04-duck-pass.md): every template but Name
 * also gets `duck` (bool, off) and `duck_variant` (kind "duck": "auto" or a kit duck name from
 * kit-ducks.json, shown while `duck` is on); the Duck tile gets only `duck_variant` (always on).
 * Where the duck goes and which one "auto" is: lib/tile-duck.ts.
 *
 * Every default reproduces the look from before step 3, so a record without the new keys looks
 * as it did. Invalid stored values fall back to the default (optionOf); optionErrors names them
 * for the admin and the CLI (py/htb/cli/tiles.py check_options mirrors it).
 */
import registry from "../components/tiles/registry.json";
import { langIdOf, langOf, language, prefixPath, type LangArg } from "../i18n/languages";
import { tileText, type TileI18n } from "./tile-i18n";
import { has, t, type Key } from "../i18n/catalog";
import { DOI_RE, normaliseDoi } from "./identifiers";
import kitDucks from "./kit-ducks.json";
import { clockText, planOf, workState, zoneOffset, type WorkPlan, type WorkStateName, type WorkView } from "./work-plan";
// @ts-ignore -- a plain browser module without its own types; the declarations below describe it
import * as rt from "../../public/js/tiles-runtime.js";
import OWNER from "./owner.json";
import ZONES from "./zones.json";

export type OptionKind = "view" | "select" | "bool" | "text" | "date" | "timezone" | "number" | "schedule" | "checks" | "contacts" | "url" | "duck";
/** `lang`: the choice needs that language on (registry id); `mm: true` is the older spelling of lang "mm". */
export interface OptionChoice { value: string; label: string; help?: string; lang?: string; mm?: boolean; tz?: string }

/** The language a choice needs (localisation R11), or undefined. */
export function choiceLang(c: OptionChoice | undefined): string | undefined {
  return c?.lang ?? (c?.mm ? "mm" : undefined);
}
export interface OptionSpec {
  key: string;
  kind: OptionKind;
  label: string;
  help?: string;
  /** "text": the hint in an empty field (Working hours text overrides: the default text; the admin shows the global one) */
  placeholder?: string;
  default?: string | boolean | number | string[] | Record<string, unknown>;
  options?: OptionChoice[];
  /** "number": the smallest and the largest value */
  min?: number;
  max?: number;
  when?: Record<string, string>;
  /** "timezone": the city name while the zone is the default and the city is empty (Three cities: Trondheim) */
  city?: string;
  /** "timezone": the value "none" is allowed (Three cities city 3: no third row) */
  none?: boolean;
  /** "timezone": empty is Automatic, where the owner is based (Clock zone, 2026-12-05; lib/based-in.ts) */
  auto?: boolean;
  /** "look": the admin shows it in the Look group with the colour (2026-12-06), not with the options */
  group?: "look";
}
type Spec = { schema?: OptionSpec[]; defaultLabel?: string; liveDot?: boolean };
const REG = registry as unknown as Record<string, Spec>;
type Settings = Record<string, any> | null | undefined;

/** When the red dot shows, per type with a dot (lib/live-dot.ts DOT_RULE; decisions "Red dot"). */
export const DOT_WHEN: Readonly<Record<string, string>> = {
  Listening: "while a song plays", WorkHours: "while you are at work",
  Watching: "when something was watched in the last 24 hours", Reading: "when an item had activity in the last 24 hours",
  TopArtist: "on a day a song was played (UTC date)", Countdown: "on the day itself",
};

/**
 * Photo tile Source (Photo.astro, the admin PhotoForm; docs/plans/done/2026-12-05-portrait-tile.md P3,
 * P8). The two Photo types (lib/photo-type.ts) have no registry schema (their form is PhotoForm),
 * so their choices live here: My photo takes an image or a random portrait, Unsplash one chosen
 * photo or a random one. The old "Photo" type took all three.
 */
export type PhotoSource = "" | "unsplash" | "portrait";
export const PHOTO_SOURCES: Record<"MyPhoto" | "Unsplash", (OptionChoice & { value: PhotoSource })[]> = {
  MyPhoto: [
    { value: "", label: "This image", help: "One image from Media. The tile links to About." },
    { value: "portrait", label: "Random portrait",
      help: "A random engraved portrait on each page load. The tile links to About." },
  ],
  Unsplash: [
    { value: "", label: "One photo", help: "One photo from your Unsplash. The caption links to its page on Unsplash." },
    { value: "unsplash", label: "Random from my Unsplash",
      help: "A random recent Unsplash photo on each page load, with its credit." },
  ],
};
/** The tile's source for its type; a value the type does not take is "" (its first choice). */
export function photoSource(settings: Settings, type?: string): PhotoSource {
  const v = settings?.source;
  if (type === "MyPhoto") return v === "portrait" ? v : "";
  if (type === "Unsplash") return v === "unsplash" ? v : "";
  return v === "unsplash" || v === "portrait" ? v : "";
}

/** The options of `type`, in form order: the view first, then the template's own options, then label and live dot. */
export function schemaOf(type: string): OptionSpec[] {
  const spec = REG[type];
  if (!spec) return [];
  const own = spec.schema ?? [];
  const out = [...own.filter((o) => o.kind === "view"), ...own.filter((o) => o.kind !== "view")];
  if (spec.defaultLabel) {
    out.push({ key: "label", kind: "text", label: "Label", help: `Empty: “${spec.defaultLabel.replace(/\{(\w+)\}/g, "<$1>")}”.` });
  }
  if (spec.liveDot) {
    const when = DOT_WHEN[type];
    out.push({ key: "live_dot", kind: "bool", label: "Red dot", default: true,
      help: `Means “happening now”. It shows only ${when ?? "while this happens"}.` });
  }
  out.push(...duckOptions(type));
  return out;
}

/** The names of the kit ducks a tile may show (kit-ducks.json, written by ops/sync_ducks.py). */
export const KIT_DUCKS: ReadonlySet<string> = new Set((kitDucks as { name: string }[]).map((d) => d.name));

/** The tile duck options of `type` (none for Name and Quack, whose duck is the content; the Duck tile has only the choice). */
function duckOptions(type: string): OptionSpec[] {
  if (type === "Name" || type === "Quack") return [];
  const pick: OptionSpec = { key: "duck_variant", kind: "duck", label: "Which duck", default: "auto",
    help: type === "Duck" ? "Automatic: the station master (navy on a yellow tile)." : "Automatic: the duck that fits this tile." };
  if (type === "Duck") return [pick];
  return [
    { key: "duck", kind: "bool", label: "Duck", default: false,
      help: "A small duck in the bottom-right corner. It hides when the tile is too small." },
    { ...pick, when: { duck: "true" } },
  ];
}

/** The view entry of `type`'s schema, if it has views. */
export function viewSpec(type: string): OptionSpec | undefined {
  return schemaOf(type).find((o) => o.kind === "view");
}

const specOf = (type: string, key: string) => schemaOf(type).find((o) => o.key === key);

/** True when an option applies with these settings (its `when` holds). */
export function optionApplies(o: OptionSpec, settings: Settings): boolean {
  if (!o.when) return true;
  return Object.entries(o.when).every(([k, v]) => {
    const have = settings?.[k];
    return v === "*" ? have !== undefined && have !== null && have !== "" : String(have ?? "") === v;
  });
}

/** A valid IANA time zone for Intl (the build's Node and the browser share the list). */
export function validZone(tz: unknown): boolean {
  if (typeof tz !== "string" || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** "2027-01-18" (or a PocketBase date "2027-01-18 00:00:00.000Z") → "2027-01-18", else "". */
export function dateOnly(v: unknown): string {
  const s = String(v ?? "").trim().slice(0, 10);
  return DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) ? s : "";
}

/** Why a stored value is not valid for its option, or "" when it is (or is empty). */
function valueError(o: OptionSpec, v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  if (o.kind === "bool") return typeof v === "boolean" ? "" : `${o.label}: ${JSON.stringify(v)} is not on or off`;
  if (o.kind === "view" || o.kind === "select") {
    return o.options?.some((c) => c.value === String(v)) ? "" : `${o.label}: “${v}” is not one of ${o.options?.map((c) => c.value || "(none)").join(", ")}`;
  }
  if (o.kind === "date") return dateOnly(v) ? "" : `${o.label}: “${v}” is not a date (YYYY-MM-DD)`;
  if (o.kind === "timezone") {
    if (o.none && String(v).trim() === "none") return "";
    return validZone(v) ? "" : `${o.label}: “${v}” is not a time zone, so the site shows UTC`;
  }
  if (o.kind === "number") {
    const ok = typeof v === "number" && Number.isFinite(v) && (o.min === undefined || v >= o.min) && (o.max === undefined || v <= o.max);
    return ok ? "" : `${o.label}: “${v}” is not a number from ${o.min ?? "−∞"} to ${o.max ?? "∞"}`;
  }
  if (o.kind === "duck") {
    return v === "auto" || KIT_DUCKS.has(String(v)) ? "" : `${o.label}: “${v}” is not a kit duck; the site uses Automatic`;
  }
  if (o.kind === "url") return linkOf(v) ? "" : `${o.label}: “${v}” is not an https:// link or an address (/works/)`;
  if (o.kind === "checks") {
    const known = o.options?.map((c) => c.value) ?? [];
    if (!Array.isArray(v)) return `${o.label}: ${JSON.stringify(v)} is not a list of ${known.join(", ")}`;
    if (!v.length) return `${o.label}: pick at least one`;
    const bad = v.filter((x) => !known.includes(String(x)));
    return bad.length ? `${o.label}: “${bad.join(", ")}” is not one of ${known.join(", ")}` : "";
  }
  if (o.kind === "contacts") {
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || !x)) return `${o.label}: ${JSON.stringify(v)} is not a list of contact entries`;
    return v.length ? "" : `${o.label}: pick at least one`;
  }
  if (o.kind === "schedule") {
    const e = scheduleError(v);
    return e ? `${o.label}: ${e}` : "";
  }
  return typeof v === "string" ? "" : `${o.label}: ${JSON.stringify(v)} is not text`;
}

/** Reading `sources` before audiobooks joined (one select): "both" now means all three, as the
 *  owner wants every reading and listening in one tile (pb migration 1700000019 does the same). */
const LEGACY_SOURCES: Record<string, string[]> = { both: ["manga", "books", "audiobooks"], manga: ["manga"], books: ["books"] };

/** An older stored value in today's form: a Watching / Reading `view: "big"` is the Grid view; a
 *  Reading `sources` text ("both", "manga", "books") is the list LEGACY_SOURCES gives. */
export function legacyValue(type: string, key: string, v: unknown): unknown {
  if (key === "view" && v === "big" && (type === "Watching" || type === "Reading")) return "grid";
  if (type === "Reading" && key === "sources" && typeof v === "string" && LEGACY_SOURCES[v]) return [...LEGACY_SOURCES[v]];
  return v;
}

/**
 * The value of option `key` for a tile: the stored value when valid, else the default.
 * Legacy values (legacyValue): a Watching / Reading `view: "big"` is the Grid view; a Reading
 * `sources` text is a list.
 */
export function optionOf(type: string, settings: Settings, key: string): any {
  const o = specOf(type, key);
  const v = legacyValue(type, key, settings?.[key]);
  if (!o) return v;
  if (v === undefined || v === null || v === "" || valueError(o, v)) {
    const d = o.default ?? (o.kind === "bool" ? false : "");
    return Array.isArray(d) ? [...d] : d;
  }
  return o.kind === "date" ? dateOnly(v) : v;
}

/** The view of a tile (its stored view when valid, else the template's default), or "" without views.
 *  The view option's key is usually "view"; the GitHub tile names it "show" (2026-12-05). */
export function viewOf(type: string, settings: Settings): string {
  const v = viewSpec(type);
  return v ? String(optionOf(type, settings, v.key)) : "";
}

/**
 * Invalid option values of a tile, one message each (the admin shows them, the CLI refuses
 * them). `langOn`: whether a language is on (a choice with `lang` needs it); a boolean answers
 * for Burmese (true: every language counts as on).
 */
export function optionErrors(type: string, settings: Settings, langOn: boolean | ((id: string) => boolean) = true): string[] {
  const isOn = typeof langOn === "function" ? langOn : (id: string) => langOn || id !== "mm";
  const out: string[] = [];
  settings = migrateZones(type, settings ?? {}); // older zone values read as the site reads them
  for (const o of schemaOf(type)) {
    const v = legacyValue(type, o.key, settings?.[o.key]);
    const e = valueError(o, v);
    if (e) out.push(e);
    else if (o.kind === "select" || o.kind === "view") {
      const need = choiceLang(o.options?.find((c) => c.value === String(v ?? "")));
      if (need && !isOn(need)) {
        out.push(`${o.label}: “${v}” needs the ${language(null, need)?.name ?? need} site; the site uses “${o.default}” while it is off`);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ labels

/**
 * The tile's label text. English: settings.label, else the template's default label.
 * Another language (lang "my"): the tile's i18n label for it (lib/tile-i18n.ts), else the English label. `{city}` becomes the
 * city (Clock). A Burmese Clock label without {city} is followed by the city, as before step 3
 * ("အချိန် BANGKOK").
 */
export function labelOf(tile: { type: string; settings?: Settings; i18n?: unknown }, lang: LangArg = "en", vars: Record<string, string> = {}): string {
  const spec = REG[tile.type];
  const fill = (t: string) => t.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const id = langIdOf(lang);
  const mm = id ? String(tileText(tile, id).label ?? "").trim() : "";
  if (mm) return fill(/\{city\}/.test(mm) || !("city" in vars) ? mm : `${mm} {city}`);
  const own = String(tile.settings?.label ?? "").trim();
  return fill(own || defaultLabel(tile.type, lang));
}

/** A tile of `type` whose own label on the page in `lang` is `label` (the models get it from pageLabel). */
export function ownLabel(type: string, settings: Settings, lang: LangArg, label: string): { type: string; settings: Settings; i18n?: TileI18n } {
  const id = langIdOf(lang);
  return id && label ? { type, settings, i18n: { [id]: { label } } } : { type, settings };
}

/** A template's default label in a language (catalog `tile.<type>.label`; else the registry's English). */
export function defaultLabel(type: string, lang: LangArg = "en"): string {
  const key = `tile.${type}.label` as Key;
  return has("en", key) ? t(lang, key) : REG[type]?.defaultLabel ?? "";
}

/** The tile's own label for a page in `lang` (its i18n entry; "" for English or none). */
export function pageLabel(tile: { i18n?: unknown; settings?: Settings }, lang: LangArg): string {
  const id = langIdOf(lang);
  return id ? tileText(tile, id).label ?? "" : "";
}

/** Whether the tile may draw its live dot (registry liveDot; settings.live_dot false hides it). Whether
 *  the dot shows now: lib/live-dot.ts liveNow (the red dot rule). */
export function liveDotOf(tile: { type: string; settings?: Settings }): boolean {
  return !!REG[tile.type]?.liveDot && optionOf(tile.type, tile.settings, "live_dot") !== false;
}

// ------------------------------------------------------------------ Clock

/**
 * The zone presets before 2026-12-04 (the step 3 list). The PocketBase migration
 * 1700000021_iana_zones rewrote them as IANA names; migrateZones reads a record that still has
 * them (an older backup, a fixture) the same way, so the site never changes.
 */
export const LEGACY_ZONES: Record<string, { tz: string; city: string }> = {
  yangon: { tz: "Asia/Yangon", city: "Yangon" }, bangkok: { tz: "Asia/Bangkok", city: "Bangkok" },
  trondheim: { tz: "Europe/Oslo", city: "Trondheim" }, oslo: { tz: "Europe/Oslo", city: "Oslo" }, utc: { tz: "UTC", city: "UTC" },
};
/** [zone key, the older "other" time zone key, city key] per template. */
export const ZONE_KEYS: Record<string, [string, string, string][]> = {
  Clock: [["zone", "timezone", "city"], ["offset_from", "", "offset_city"]],
  Cities: [1, 2, 3].map((n) => [`zone${n}`, `timezone${n}`, `city${n}`] as [string, string, string]),
  Daylight: [["zone", "timezone", ""]],
  WorkHours: [["zone", "timezone", "city"]],
};
/** "Asia/Bangkok" → "Bangkok", "America/New_York" → "New York", "UTC" → "UTC". */
export const cityOfZone = (tz: string) => tz.split("/").pop()!.replace(/_/g, " ");

/** A place: an IANA zone and the city name the tiles show (lib/based-in.ts resolves Based in to one). */
export type Place = { zone: string; city: string };
/** Where the owner is based when nothing is stored (lib/based-in.ts DEFAULT_BASED). */
export const DEFAULT_PLACE: Place = { zone: ZONES.default_place.zone, city: ZONES.default_place.city };

/**
 * Whether a tile follows Based in (lib/based-in.ts): a Working hours tile always, except one with
 * its own stored zone from before 2026-12-05 (pinned); a Clock tile while its zone is empty
 * (Automatic). Other types: never.
 */
export function followsBase(type: string, settings: Settings): boolean {
  if (type !== "WorkHours" && type !== "Clock") return false;
  return !String(migrateZones(type, settings ?? {}).zone ?? "").trim();
}

/**
 * The settings with IANA zones (pb_migrations/1700000021_iana_zones.js does the same):
 *   a preset (bangkok, yangon, trondheim, oslo, utc) → its IANA name; Trondheim also writes
 *   city "Trondheim" when the city is empty (Europe/Oslo alone reads "Oslo");
 *   "other" → the typed `timezone` (empty: UTC, as the site showed); the "other" key goes;
 *   a Clock from before step 3 (`timezone`, no `zone`) → zone = timezone.
 * Settings without older values come back unchanged (the same object).
 */
export function migrateZones(type: string, settings: Record<string, any>): Record<string, any> {
  const keys = ZONE_KEYS[type];
  if (!keys || !settings) return settings;
  let out: Record<string, any> | null = null;
  const w = () => (out ??= { ...settings });
  for (const [zk, tk, ck] of keys) {
    const raw = String(settings[zk] ?? "").trim();
    const other = tk ? String(settings[tk] ?? "").trim() : "";
    const preset = LEGACY_ZONES[raw];
    if (preset) {
      w()[zk] = preset.tz;
      if (ck && !String(settings[ck] ?? "").trim() && cityOfZone(preset.tz) !== preset.city) w()[ck] = preset.city;
    } else if (raw === "other") w()[zk] = other || "UTC";
    else if (raw === "" && type === "Clock" && zk === "zone" && other) w()[zk] = other;
    if (tk && tk in settings) delete w()[tk];
  }
  return out ?? settings;
}

/**
 * The IANA zone of option `key` (the stored name, else the option's default), its city (the
 * city option, else the option's `city` while the zone is the default, else the zone's last
 * part) and whether it fell back to UTC (a name Intl does not know: never a build error).
 */
export function zoneOf(type: string, settings: Settings, key: string, cityKey = ""): { tz: string; name: string; fallback: boolean } {
  const s = migrateZones(type, settings ?? {});
  const o = specOf(type, key);
  const raw = String(s[key] ?? "").trim();
  const want = raw || String(o?.default ?? "");
  const fallback = !validZone(want);
  const tz = fallback ? FALLBACK_TZ : want.trim();
  const own = cityKey ? String(s[cityKey] ?? "").trim() : "";
  return { tz, fallback, name: own || (fallback ? "UTC" : !raw && o?.city ? o.city : cityOfZone(tz)) };
}

const FALLBACK_TZ = "UTC";

/** A label template that names the city ("{city} (usually)"), else "" (a label without the city never changes). */
const cityTemplate = (t: string) => (t.includes("{city}") ? t : "");

export interface ClockModel {
  /** the IANA zone the time is in (UTC when the stored zone is not valid) */
  tz: string;
  city: string;
  /** the zone is Automatic: where the owner is based (`place`), so it follows Based in */
  auto: boolean;
  /** Automatic with a label: the label with "{city}" in place of the city (the browser fills it after a move), else "" */
  labelT: string;
  /** the label line, or "" when the label is off */
  label: string;
  view: "flap" | "plain";
  h12: boolean;
  time: string;
  /** date line ("Fri 4 Dec"), or "" when off */
  date: string;
  /** the time difference line, or undefined when off */
  offset?: { tz: string; name: string; text: string };
  /** the stored zone was not valid: the tile shows UTC */
  fallback: boolean;
}

// Clock and sun (A-F2, streamline 2026-12-08): the rules live once, in the browser files
// public/js/work-plan.js (clockText, zoneOffset; types in lib/work-plan.ts) and
// public/js/tiles-runtime.js (the rest). This file adds their types only.

/** "14:05" or "02:05 PM" in `tz` (public/js/work-plan.js). */
export { clockText, zoneOffset };
/** "Fri 4 Dec" in `tz`. */
export const clockDate: (tz: string, date: Date) => string = rt.clockDate;

/** "+6 h from Trondheim", "−30 min from Bangkok", "+5 h 30 min from UTC", "Same time as Oslo" (tiles-runtime.js offsetText). */
export function offsetText(tz: string, fromTz: string, fromName: string, date: Date, lang: LangArg = "en"): string {
  const d = zoneOffset(tz, date) - zoneOffset(fromTz, date);
  if (d === 0) return t(lang, "js.same_time", { 0: fromName });
  const a = Math.abs(d);
  const h = Math.floor(a / 60);
  const m = a % 60;
  const amount = [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
  return t(lang, "js.from", { 0: `${d > 0 ? "+" : "−"}${amount}`, 1: fromName });
}

/**
 * Everything a Clock tile shows. Records with the older zone values read through migrateZones.
 * A zone Intl does not know shows UTC (fallback), named UTC, never a build error.
 * No stored zone (Automatic, 2026-12-05): the zone and city of `place`, where the owner is based
 * at `now` (lib/based-in.ts basedIn; the city option is not read). A stored zone pins the tile.
 */
export function clockModel(settings: Settings, now: Date, lang: LangArg = "en", labelMm = "", place: Place = DEFAULT_PLACE): ClockModel {
  const s = migrateZones("Clock", settings ?? {});
  const auto = followsBase("Clock", s);
  const z = auto ? { tz: place.zone, name: place.city, fallback: false } : zoneOf("Clock", s, "zone", "city");
  const city = z.fallback ? "UTC" : z.name; // an unknown zone: "Time in UTC", whatever the city says
  const h12 = optionOf("Clock", s, "hours") === "12";
  const showLabel = optionOf("Clock", s, "show_label") !== false;
  const from = String(s.offset_from ?? "").trim() && validZone(s.offset_from) ? zoneOf("Clock", s, "offset_from", "offset_city") : null;
  return {
    tz: z.tz, city, fallback: z.fallback, h12, auto,
    label: showLabel ? labelOf(ownLabel("Clock", s, lang, labelMm), lang, { city }) : "",
    labelT: auto && showLabel ? cityTemplate(labelOf(ownLabel("Clock", s, lang, labelMm), lang, { city: "{city}" })) : "",
    view: optionOf("Clock", s, "view") === "plain" ? "plain" : "flap",
    time: clockText(z.tz, now, h12),
    date: optionOf("Clock", s, "date") === true ? clockDate(z.tz, now) : "",
    offset: from ? { tz: from.tz, name: from.name, text: offsetText(z.tz, from.tz, from.name, now, lang) } : undefined,
  };
}

// ------------------------------------------------------------------ Next stop

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Whole days from the UTC date of `now` to `date` (YYYY-MM-DD; tiles-runtime.js daysTo). */
export const daysUntil: (date: string, now: Date) => number = rt.daysTo;

/** The countdown text: "IN 45 DAYS", "IN 1 DAY", "TODAY" (tiles-runtime.js countdownText). */
export function countdownText(days: number): string {
  return days <= 0 ? "TODAY" : days === 1 ? "IN 1 DAY" : `IN ${days} DAYS`;
}

/**
 * The Next stop "when" line: settings.date in its format, else the free `when` text (records
 * from before step 3). A countdown to a past date shows the month and year.
 * `countdown` is the date when the browser should keep the countdown current.
 */
export function nextStopWhen(settings: Settings, now: Date): { text: string; countdown?: string } {
  const date = dateOnly(settings?.date);
  if (!date) return { text: String(settings?.when ?? "") };
  const [y, m, d] = date.split("-").map(Number);
  const fmt = optionOf("NextStop", settings, "format");
  if (fmt === "countdown") {
    const n = daysUntil(date, now);
    if (n >= 0) return { text: countdownText(n), countdown: date };
  }
  if (fmt === "dd_mon_yyyy") return { text: `${d} ${MONTHS[m - 1]} ${y}` };
  return { text: `${MONTHS[m - 1]} ${y}` };
}

// ------------------------------------------------------------------ Covers

export type CoverView = "list" | "grid" | "single" | "strip";
/** The cover tile's view: Watching and Reading default to List, Photos to Grid; "big" (older records) is Grid. */
export function coverView(tile: { type: string; settings?: Settings }): CoverView {
  return optionOf(tile.type, tile.settings, "view") as CoverView;
}

// ------------------------------------------------------------------ Featured paper

/** Whether the Featured paper tile shows its facts and its cited-by line at `size`. */
export function paperParts(settings: Settings, size: string): { facts: boolean; cited: boolean } {
  const cited = optionOf("FeaturedPaper", settings, "cited");
  return {
    facts: size !== "small" && optionOf("FeaturedPaper", settings, "facts") !== false,
    cited: cited === "hide" ? false : cited === "show" ? size === "tall" || size === "large" : size === "large",
  };
}

// ------------------------------------------------------------------ step 5: shared zone pick

/** "UTC+7", "UTC+6:30", "UTC−3", "UTC" (tiles-runtime.js). */
export const utcText: (tz: string, date: Date) => string = rt.utcText;

// ------------------------------------------------------------------ Three cities (step 5)

export interface CityRow { tz: string; name: string; time: string; utc: string; fallback: boolean }
export interface CitiesModel { label: string; view: "flap" | "plain"; h12: boolean; offsets: boolean; rows: CityRow[] }

/** The rows of a Three cities tile: city 1 to 3 (city 3 may be "none"), each with its time. */
export function citiesModel(settings: Settings, now: Date, lang: LangArg = "en", labelMm = ""): CitiesModel {
  const s = settings ?? {};
  const h12 = optionOf("Cities", s, "hours") === "12";
  const rows: CityRow[] = [];
  for (const n of [1, 2, 3]) {
    if (String(migrateZones("Cities", s)[`zone${n}`] ?? "").trim() === "none") continue;
    const z = zoneOf("Cities", s, `zone${n}`, `city${n}`);
    rows.push({ ...z, time: clockText(z.tz, now, h12), utc: utcText(z.tz, now) });
  }
  return {
    label: labelOf(ownLabel("Cities", s, lang, labelMm), lang),
    view: optionOf("Cities", s, "view") === "plain" ? "plain" : "flap",
    h12, offsets: optionOf("Cities", s, "offsets") === true, rows,
  };
}

// ------------------------------------------------------------------ Countdown (step 5)

/** "18 JAN 2027" */
export function flapDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export interface CountdownModel {
  label: string;
  /** the date (YYYY-MM-DD), or "" when none is set */
  date: string;
  state: "none" | "before" | "today" | "after";
  /** the split-flap value: the day count (a number: commas), the text on the day, or the text after */
  value: number | string;
  /** the line under the value: "days to 18 JAN 2027" before the day, else "" */
  sub: string;
  today: string;
  /** the text after the day ("" when the tile hides) */
  after: string;
  hide: boolean;
  /** Day N (2026-12-05, after "count"): the line under the count and the label after the day ("" = none / keep) */
  countSub: string;
  countLabel: string;
  /** the label before the day (Day N: the browser swaps to countLabel after the day) */
  label0: string;
}

/** "DAY 43" from "DAY {n}" and the days to the date (n < 0): the day itself is day 1. */
export const countText = (tpl: string, n: number) => tpl.replace("{n}", String(1 - n));

/** "days to 18 JAN 2027", "day to 18 JAN 2027" (tiles-runtime.js; it also keeps the line current). */
export const countdownSub: (n: number, date: string) => string = rt.countdownSub;

/** Everything a Countdown tile shows at `now` (whole days from the UTC date, as Next stop). */
export function countdownModel(settings: Settings, now: Date, lang: LangArg = "en", labelMm = ""): CountdownModel {
  const s = settings ?? {};
  const date = dateOnly(s.date);
  const today = String(optionOf("Countdown", s, "today"));
  const mode = optionOf("Countdown", s, "after");
  const count = mode === "count";
  const after = !date ? "" : mode === "date" ? flapDate(date) : mode === "text" ? String(optionOf("Countdown", s, "after_text"))
    : count ? String(optionOf("Countdown", s, "count_text")) : "";
  const label0 = labelOf(ownLabel("Countdown", s, lang, labelMm), lang);
  const countSub = count ? String(s.count_sub ?? "").trim() : "";
  const countLabel = count ? String(s.count_label ?? "").trim() : "";
  if (!date) return { label: label0, label0, date, state: "none", value: "", sub: "", today, after, hide: false, countSub, countLabel };
  const n = daysUntil(date, now);
  const state = n > 0 ? "before" : n === 0 ? "today" : "after";
  return {
    label: state === "after" && countLabel ? countLabel : label0, label0, date, state, today, after, hide: mode === "hide", countSub, countLabel,
    value: n > 0 ? n : n === 0 ? today : count ? countText(after, n) : after,
    sub: n > 0 ? countdownSub(n, date) : state === "after" ? countSub : "",
  };
}

/**
 * The end of a Countdown that hides after its day: the next midnight UTC after the date, as an
 * ISO time; else "". lib/tiles.ts withAutoEnd makes it the tile's show_until (the earlier one
 * wins), so the tile hands its place to its successor (else its "When it ends" choice, tiles.endHolder) at the build and in the browser.
 */
export function countdownEnd(settings: Settings): string {
  const date = dateOnly(settings?.date);
  if (!date || optionOf("Countdown", settings, "after") !== "hide") return "";
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString();
}

// ------------------------------------------------------------------ Daylight (step 5)

export interface SunDay {
  /** "normal"; "night": the sun does not rise (polar night); "day": the sun does not set (midnight sun) */
  kind: "normal" | "night" | "day";
  rise?: Date;
  set?: Date;
  /** minutes of daylight (0 in polar night, 1440 in midnight sun) */
  minutes: number;
}

/**
 * Sunrise and sunset on the date y-m-d at latitude `lat` and longitude `lon` (east positive), by
 * the NOAA general solar position formulas (fractional year γ, equation of time, declination) with
 * the zenith of 90.833° (refraction and the sun's radius). Within about a minute at mid latitudes.
 * The code: tiles-runtime.js sunDay.
 */
export const sunDay = rt.sunDay as (lat: number, lon: number, y: number, m: number, d: number) => SunDay;

/** The date in `tz` at `now`: [year, month, day]. */
export const localDate = rt.localDate as (tz: string, now: Date) => [number, number, number];

/** "4H 55M". */
export const dayLength: (minutes: number) => string = rt.dayLength;

export const SUN_NOT_UP = t("en", "js.sun_night");
export const SUN_NOT_DOWN = t("en", "js.sun_day");

export interface DaylightModel {
  label: string;
  view: "compact" | "bar";
  tz: string;
  lat: number;
  lon: number;
  kind: SunDay["kind"];
  /** "4H 55M" (normal days), else "" */
  length: string;
  /** "Sun: not today." / "Sun: not setting." on polar days, else "" */
  polar: string;
  rise: string;
  set: string;
  /** the daylight part of the 24 h bar, in % of the day from local midnight */
  bar: { from: number; to: number }[];
}

/** The daylight part of a 24 h bar, in % of the day from local midnight in `tz`. */
export const sunBar: (day: SunDay, tz: string) => { from: number; to: number }[] = rt.sunBar;

/** Everything a Daylight tile shows at `now`: the place's date in its zone, then sunDay. */
export function daylightModel(settings: Settings, now: Date, lang: LangArg = "en", labelMm = ""): DaylightModel {
  const s = settings ?? {};
  const z = zoneOf("Daylight", s, "zone");
  const lat = Number(optionOf("Daylight", s, "lat"));
  const lon = Number(optionOf("Daylight", s, "lon"));
  const place = String(optionOf("Daylight", s, "place")).trim() || z.name;
  const [y, m, d] = localDate(z.tz, now);
  const day = sunDay(lat, lon, y, m, d);
  return {
    label: labelOf(ownLabel("Daylight", s, lang, labelMm), lang, { place }),
    view: optionOf("Daylight", s, "view") === "bar" ? "bar" : "compact",
    tz: z.tz, lat, lon, kind: day.kind,
    length: day.kind === "normal" ? dayLength(day.minutes) : "",
    polar: day.kind === "night" ? t(lang, "js.sun_night") : day.kind === "day" ? t(lang, "js.sun_day") : "",
    rise: day.rise ? clockText(z.tz, day.rise) : "",
    set: day.set ? clockText(z.tz, day.set) : "",
    bar: sunBar(day, z.tz),
  };
}

// ------------------------------------------------------------------ Cited by (step 5)

type CitedWork = { doi?: string | null; authors?: { highlight?: boolean }[] | null };

/** A link option's value when it is an https:// URL or a site path ("/works/"), trimmed; else "". */
export function linkOf(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (/^\/(?!\/)\S*$/.test(s)) return s;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname && !/\s/.test(s) ? s : "";
  } catch {
    return "";
  }
}

/** The owner's OpenAlex author page (from the ORCID 0000-0002-1076-9513, 2026-12-04): the Cited by
 *  link when openalex.json has neither citing_url nor author_id (lib/works.ts openalexLink). */
export const OWNER_ORCID = OWNER.orcid;
/** Site path that redirects (302, dist/_redirects, integrations/redirects.ts) to openalex.json
 *  citing_url, the OpenAlex list of the works that cite the owner's works (2026-12-18). The Cited by
 *  tile links here, so the home page stays the same size as works are added. */
export const CITED_BY_PATH = "/cited-by";
export const OWNER_OPENALEX = OWNER.openalex;

export interface CitedLink { href: string; external: boolean; dest: string }
/**
 * Where the Cited by tile links (owner request 2026-12-04: "open my OpenAlex link by default, and
 * give me an option to enter a link"): settings.href when valid (an https link names its host, a
 * site path "All works" or the path); else the OpenAlex author page `openalex`; else /works/.
 */
export function citedLink(settings: Settings, openalex: string, lang: LangArg = "en", exists?: (url: string) => boolean): CitedLink {
  const own = linkOf(settings?.href);
  const works = (u: string) => /^\/([a-z][a-z0-9-]*\/)?works\/?$/.test(u);
  if (own.startsWith("/")) return { href: own, external: false, dest: works(own) ? t(lang, "cited.all_works") : own };
  if (own) return { href: own, external: true, dest: new URL(own).hostname.replace(/^www\./, "") };
  // the citing-works list (CITED_BY_PATH, a redirect to OpenAlex: a new tab, 2026-12-18) or the author page
  if (openalex === CITED_BY_PATH) return { href: openalex, external: true, dest: t(lang, "cited.openalex_citing") };
  if (linkOf(openalex) && !openalex.startsWith("/")) return { href: openalex, external: true, dest: t(lang, "cited.openalex") };
  // the page language's own works list when it has one (exists: i18n/versions.ts existsIn), else /works/
  const l = langOf(lang);
  const local = `${l ? prefixPath(l) : "/"}works/`;
  return { href: !exists || exists(local) ? local : "/works/", external: false, dest: t(lang, "cited.all_works") };
}

/**
 * The total citations of the works on the site (OpenAlex counts by DOI, fetched at each build),
 * each DOI once. `scope` "first": only works whose first author is the owner (highlight).
 * `known` is false when there are no counts at all (OpenAlex off, no cache).
 */
export function citedTotal(works: CitedWork[], counts: Record<string, number>, scope = "all"): { total: number; works: number; known: boolean } {
  const seen = new Set<string>();
  let total = 0;
  for (const w of works) {
    if (scope === "first" && !w.authors?.[0]?.highlight) continue;
    const doi = normaliseDoi(w.doi);
    if (!DOI_RE.test(doi) || seen.has(doi) || counts[doi] === undefined) continue;
    seen.add(doi);
    total += Number(counts[doi]) || 0;
  }
  return { total, works: seen.size, known: Object.keys(counts).length > 0 };
}

// ------------------------------------------------------------------ Working hours (2026-12-04)

/**
 * Working hours tile (`WorkHours`). Since 2026-12-07 (docs/plans/done/2026-12-07-work-dayplan.md) the rules live
 * only in py/htb/now.py on oslo, which writes now.json `work` (a plan of yesterday, today and tomorrow) from
 * the global Settings (settings.data.work, published to oslo as the private work.json). The site only draws
 * the plan: public/js/work-plan.js (types: lib/work-plan.ts). This part keeps what the admin's schedule
 * field checks: one row per weekday,
 *   {mon: {start: "09:00", end: "17:00", break_start?: "12:00", break_end?: "13:00"}, sat: {off: true}, ...}
 * An end at or before the start ends on the next day (an overnight window). An off row may keep its times
 * (the form keeps them for a later "on"). now.py window_of uses the same rules (an invalid row: the default).
 */
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type DayKey = (typeof WEEKDAYS)[number];
export const DAY_NAMES: Record<DayKey, string> = Object.fromEntries(
  WEEKDAYS.map((d) => [d, t("en", `work.day.${d}` as Key)]),
) as Record<DayKey, string>;
export interface DayRow { off?: boolean; start?: string; end?: string; break_start?: string; break_end?: string }
export type Schedule = Record<DayKey, DayRow>;

const HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** "09:30" → 570; anything else → NaN. */
export function hm(v: unknown): number {
  const m = HM_RE.exec(String(v ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

/** The default week (now.py DEFAULT_DAYS): Monday to Friday 09:00 to 17:00, Saturday and Sunday off. */
export const DEFAULT_DAYS: Schedule = {
  mon: { start: "09:00", end: "17:00" }, tue: { start: "09:00", end: "17:00" }, wed: { start: "09:00", end: "17:00" },
  thu: { start: "09:00", end: "17:00" }, fri: { start: "09:00", end: "17:00" }, sat: { off: true }, sun: { off: true },
};

const filled = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";

/** Why one day row is not valid, or "". */
export function dayRowError(row: unknown): string {
  if (!row || typeof row !== "object" || Array.isArray(row)) return "not a day (off, or a start and an end)";
  const r = row as DayRow;
  if (r.off === true) return "";
  if (r.off !== undefined && r.off !== false) return `off ${JSON.stringify(r.off)} is not on or off`;
  const s = hm(r.start);
  const e = hm(r.end);
  if (Number.isNaN(s)) return `start “${r.start ?? ""}” is not a time (HH:MM)`;
  if (Number.isNaN(e)) return `end “${r.end ?? ""}” is not a time (HH:MM)`;
  if (s === e) return "the end is the same as the start";
  if (!filled(r.break_start) && !filled(r.break_end)) return "";
  const bs = hm(r.break_start);
  const be = hm(r.break_end);
  if (Number.isNaN(bs)) return `break start “${r.break_start ?? ""}” is not a time (HH:MM)`;
  if (Number.isNaN(be)) return `break end “${r.break_end ?? ""}” is not a time (HH:MM)`;
  const rel = (x: number) => (x - s + 1440) % 1440;
  return rel(bs) > 0 && rel(bs) < rel(be) && rel(be) < rel(e) ? "" : "the break is not inside the working hours";
}

/** Why a stored schedule is not valid ("Monday: end “25:00” is not a time (HH:MM)"), or "". */
export function scheduleError(v: unknown): string {
  if (!v || typeof v !== "object" || Array.isArray(v)) return `${JSON.stringify(v)} is not a list of days`;
  const out: string[] = [];
  for (const [k, row] of Object.entries(v as Record<string, unknown>)) {
    if (!(WEEKDAYS as readonly string[]).includes(k)) { out.push(`“${k}” is not a day (mon to sun)`); continue; }
    const e = dayRowError(row);
    if (e) out.push(`${DAY_NAMES[k as DayKey]}: ${e}`);
  }
  return out.join("; ");
}

/** A schedule in a fixed key order, without empty keys (to compare with the default, and to store). */
export function normSchedule(days: Partial<Record<DayKey, DayRow>>): Schedule {
  return Object.fromEntries(WEEKDAYS.map((d) => {
    const r = days[d] ?? {};
    const out: DayRow = {};
    if (r.off === true) out.off = true;
    for (const k of ["start", "end", "break_start", "break_end"] as const) if (filled(r[k])) out[k] = String(r[k]).trim();
    return [d, out];
  })) as Schedule;
}

/** The status texts a tile may override (empty: the global text in Settings, else the default). */
export const WORK_STATES: WorkStateName[] = ["work", "break", "before", "after", "off", "holiday", "away"];
/** The default status texts in a language (catalog `work.text.<state>`). */
export function workTexts(lang: LangArg = "en"): Record<WorkStateName, string> {
  return Object.fromEntries(WORK_STATES.map((k) => [k, t(lang, `work.text.${k}` as Key)])) as Record<WorkStateName, string>;
}

export interface WorkModel {
  label: string;
  view: "clock" | "bar" | "compact";
  /** the clock view's day drum is on (settings.day_bar; the other views always draw their bar) */
  dayBar: boolean;
  tz: string;
  city: string;
  /** follows Based in (every tile but one with its own stored zone from before 2026-12-05) */
  auto: boolean;
  /** auto: the label with "{city}" in place of the city (the browser fills it after a move), else "" */
  labelT: string;
  /** the live dot is on in the options (it shows only while the state is "work") */
  dot: boolean;
  /** the tile's own status texts (only the filled ones) and the page language's defaults */
  own: Partial<Record<WorkStateName, string>>;
  def: Record<WorkStateName, string>;
  showNext: boolean;
  showTicks: boolean;
  /** the drum's short words in the page language */
  words: { holiday: string; away: string };
  /** now.json work.data (the plan), or null */
  plan: WorkPlan | null;
  /** what the plan says now; null without a plan for today (the tile shows the clock, city and offset only) */
  w: WorkView | null;
  /** the clock text and its hours (12 h from the plan) */
  time: string;
  h12: boolean;
}

/**
 * The width of a split-flap value in em, for a height-and-width fit (Working hours clock view):
 * a cell is 1.05em + .08em padding; a separator (":", " ") is its glyph (.6em in the mono font)
 * + .08em; 4 % spare. The 3 px gaps between cells are counted apart.
 */
export function flapEm(text: string): number {
  const em = [...text].reduce((a, ch) => a + (ch === " " || ch === "," || ch === ":" || ch === "." ? 0.7 : 1.13), 0);
  return Math.round(em * 1.04 * 100) / 100;
}

/**
 * Everything a Working hours tile shows at `now`. The zone and city are `place`, where the owner is based
 * at `now` (lib/based-in.ts basedIn); a tile with its own stored zone (from before Based in) keeps it for
 * the clock. `doc` is now.json (lib/now.ts readNow): its `work` plan says the state (lib/work-plan.ts).
 */
export function workModel(settings: Settings, now: Date, lang: LangArg = "en", labelMm = "", place: Place = DEFAULT_PLACE, doc: any = null): WorkModel {
  const s = settings ?? {};
  const auto = followsBase("WorkHours", s);
  const z = auto ? { tz: place.zone, name: place.city } : zoneOf("WorkHours", s, "zone", "city");
  const own = Object.fromEntries(WORK_STATES.map((k) => [k, String(s[`text_${k}`] ?? "").trim()]).filter(([, v]) => v)) as Partial<Record<WorkStateName, string>>;
  const def = workTexts(lang);
  const showNext = optionOf("WorkHours", s, "next") !== false;
  const showTicks = optionOf("WorkHours", s, "ticks") === true;
  const words = { holiday: t(lang, "js.holiday"), away: t(lang, "js.away") };
  const plan = planOf(doc);
  const w = workState(plan, now, { own, def, next: showNext, ticks: showTicks, city: z.name, words });
  const h12 = plan?.hours === "12";
  return {
    label: labelOf(ownLabel("WorkHours", s, lang, labelMm), lang, { city: z.name }),
    labelT: auto ? cityTemplate(labelOf(ownLabel("WorkHours", s, lang, labelMm), lang, { city: "{city}" })) : "",
    view: optionOf("WorkHours", s, "view") as WorkModel["view"],
    dayBar: optionOf("WorkHours", s, "day_bar") !== false,
    tz: z.tz, city: z.name, auto, own, def, showNext, showTicks, words, plan, w, h12,
    time: clockText(z.tz, now, h12),
    dot: liveDotOf({ type: "WorkHours", settings: s }),
  };
}
