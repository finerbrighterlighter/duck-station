/**
 * Based in (owner 2026-12-05: "One setting is better. I cannot think of a situation where my
 * location and my working hours clock would be different. Except the multiclock tile, which needs
 * manual setting for each."). One site-wide setting: where the owner is based, now and after
 * each planned move. Pure: the build, the admin, the tests read it.
 *
 *   settings.data.based_in = { zone: IANA, city?: text, lat?, lon?, moves?: [{ from: "YYYY-MM-DD", zone, city?, lat?, lon? }] }
 *
 * lat / lon (weather ducks, 2026-12-06, docs/plans/done/2026-12-06-weather-ducks.md): the city's
 * coordinates in degrees (north and east positive). Each publish writes them to /data/place.json
 * (placeFile); now.py on oslo reads that file for the weather and the aurora of the current city.
 * Missing coordinates of a city in KNOWN_COORDS come from that table.
 *
 * Who reads it (basedIn at an instant):
 *   - the Name tile duck rules (lib/name-rules.ts: the date in that zone; the aurora only in Norway)
 *   - the Working hours tile (always; a tile with its own stored zone, from before 2026-12-05,
 *     stays pinned to it)
 *   - the Clock tile while its zone is Automatic (empty); a stored zone pins it
 * The Cities tile keeps its own zones (manual, one per row).
 *
 * A move takes effect at midnight in the zone before it (the date there reaches `from`). An empty
 * city is the zone's last part (Europe/Oslo: "Oslo"). An invalid zone reads as DEFAULT_BASED; an
 * invalid move is left out (the build warns).
 *
 * No stored value: DEFAULT_BASED (Bangkok, no moves); the admin's starting value is BASED_SEED (the
 * owner's arrival in Trondheim). (The older `duck_rules.base` of 2026-12-05 has no reader since
 * 2026-12-08: no record or version has it.)
 *
 * The browser keeps automatic tiles right across a move without a rebuild: the build writes the
 * moves still to come as `data-moves="from~zone~city|..."` (packMoves) on each automatic tile, and
 * only when there is one (no moves: the HTML is byte for byte as before). tiles-runtime.js placeOf
 * does what placeAt does here.
 */
import { DEFAULT_PLACE, cityOfZone, validZone, type Place } from "./tile-options";
import ZONES from "./zones.json";

export type { Place };
type Coords = { lat?: number | null; lon?: number | null };
export type PlaceMove = { from: string; zone: string; city?: string } & Coords;
export type BasedIn = { zone: string; city?: string; moves?: PlaceMove[] } & Coords;

/** The coordinates the admin fills in for a known city, [lat, lon] (owner 2026-12-06: the workplaces, Ramathibodi and NTNU). */
export const KNOWN_COORDS: Record<string, [number, number]> = ZONES.known_coords as unknown as Record<string, [number, number]>;
/** The coordinates of a known city, or null. */
export const coordsOf = (city: unknown): [number, number] | null => KNOWN_COORDS[String(city ?? "").trim()] ?? null;

/** No stored value: Bangkok, no moves (what the site did before Based in). */
export const DEFAULT_BASED: BasedIn = { zone: DEFAULT_PLACE.zone, city: DEFAULT_PLACE.city };
/** The admin's starting value: Bangkok, then Trondheim from the owner's arrival (19 January 2027), with coordinates. */
export const BASED_SEED: BasedIn = {
  ...DEFAULT_BASED, lat: ZONES.default_place.lat, lon: ZONES.default_place.lon, moves: [{ ...ZONES.seed_move }],
};

const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const obj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** The stored Based in: `based_in`, else null (nothing stored). */
export function storedBasedIn(data: Record<string, any> | null | undefined): BasedIn | null {
  return obj(data?.based_in) ? (data!.based_in as BasedIn) : null;
}

/** The city of a place: the stored name, else the zone's last part. */
export const cityName = (zone: string, city?: unknown) => String(city ?? "").trim() || cityOfZone(zone);

/** What is wrong with a Based in value, by part ("zone", "city", "coords", "moves.<i>", "moves.<i>.coords"); {} when fine. A coordinates problem never drops a move. */
export function basedProblems(b: Partial<BasedIn> | null | undefined): Record<string, string> {
  const e: Record<string, string> = {};
  if (!b) return e;
  const bad = (z: unknown) => `“${z ?? ""}” is not a time zone the browser knows (an IANA name, for example Asia/Bangkok).`;
  const sign = (c: unknown) => /[|~]/.test(String(c ?? ""));
  if (!validZone(b.zone)) e.zone = bad(b.zone);
  if (sign(b.city)) e.city = "A city name cannot hold | or ~.";
  const c = coordsProblem(b);
  if (c) e.coords = c;
  (Array.isArray(b.moves) ? b.moves : []).forEach((m, i) => {
    if (!m || !YMD.test(String(m.from ?? ""))) e[`moves.${i}`] = "Write the date as YYYY-MM-DD.";
    else if (!validZone(m.zone)) e[`moves.${i}`] = bad(m.zone);
    else if (sign(m.city)) e[`moves.${i}`] = "A city name cannot hold | or ~.";
    // bad coordinates do not drop the move (placesOf): the place file uses the known ones or none
    const mc = m ? coordsProblem(m) : "";
    if (mc) e[`moves.${i}.coords`] = mc;
  });
  return e;
}

const unset = (v: unknown) => v === undefined || v === null || v === "";
/** What is wrong with a place's latitude and longitude, or "" (both empty is fine). */
export function coordsProblem(p: Coords | null | undefined): string {
  const lat = p?.lat, lon = p?.lon;
  if (unset(lat) && unset(lon)) return "";
  if (unset(lat) || unset(lon)) return "Write both the latitude and the longitude, or neither.";
  if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90) return "The latitude is a number from -90 to 90 (north is positive).";
  if (typeof lon !== "number" || !Number.isFinite(lon) || Math.abs(lon) > 180) return "The longitude is a number from -180 to 180 (east is positive).";
  return "";
}

/** The date "YYYY-MM-DD" in zone `zone` at instant `d` (the local date when the zone is not valid). */
export function dayIn(d: Date, zone: string): string {
  try {
    const p: Record<string, string> = {};
    for (const x of new Intl.DateTimeFormat("en", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d)) p[x.type] = x.value;
    return `${p.year}-${p.month}-${p.day}`;
  } catch {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
}

/**
 * The places of a Based in, in order: the base first (from ""), then the valid moves by date.
 * An invalid base zone is DEFAULT_BASED; invalid moves are left out (each named in `warnings`).
 */
export function placesOf(b: BasedIn | null | undefined, warnings: string[] = []): (Place & { from: string })[] {
  const src = b ?? DEFAULT_BASED;
  const e = basedProblems(src);
  if (e.zone) warnings.push(`based_in: ${e.zone} Using ${DEFAULT_BASED.zone}.`);
  if (e.city) warnings.push(`based_in city: ${e.city} Using the zone's name.`);
  const base = e.zone ? { from: "", ...DEFAULT_PLACE } : { from: "", zone: src.zone.trim(), city: e.city ? cityOfZone(src.zone.trim()) : cityName(src.zone.trim(), src.city) };
  const moves = (Array.isArray(src.moves) ? src.moves : []).filter((m, i) => {
    if (e[`moves.${i}`]) warnings.push(`based_in move ${i + 1}: ${e[`moves.${i}`]} Dropped.`);
    return !e[`moves.${i}`];
  }).map((m) => ({ from: m.from, zone: m.zone.trim(), city: cityName(m.zone.trim(), m.city) }));
  moves.sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0));
  return [base, ...moves];
}

/** The index in `places` of the place at instant `d` (each move counts once the date in the zone before it reaches it). */
function indexAt(places: { from: string; zone: string }[], d: Date): number {
  let i = 0;
  for (let j = 1; j < places.length; j++) if (dayIn(d, places[i].zone) >= places[j].from) i = j;
  return i;
}

/** The place of a Based in value at instant `d`: {zone, city}. */
export function placeAt(b: BasedIn | null | undefined, d: Date): Place {
  const p = placesOf(b);
  const { zone, city } = p[indexAt(p, d)];
  return { zone, city };
}

/** Where the owner is based at instant `d`, from the settings data (based_in, or Bangkok). */
export const basedIn = (data: Record<string, any> | null | undefined, d: Date): Place => placeAt(storedBasedIn(data), d);

/**
 * The value with the moves that already happened at `d` folded in: the place now and the moves
 * still to come (the admin shows and saves this, so an edit of the place now takes effect).
 * A value with errors comes back as it is.
 */
export function settleBasedIn(b: BasedIn, d: Date): BasedIn {
  if (Object.keys(basedProblems(b)).length) return b;
  const p = placesOf(b);
  const i = indexAt(p, d);
  if (!i) return b;
  const keep = (m: PlaceMove) => m.from > p[i].from;
  const m = (b.moves ?? []).filter((x) => x.from === p[i].from && x.zone.trim() === p[i].zone).pop();
  const at = m && !unset(m.lat) && !unset(m.lon) ? { lat: m.lat, lon: m.lon } : {};
  return { zone: p[i].zone, ...(m?.city ? { city: m.city } : {}), ...at, moves: (b.moves ?? []).filter(keep) };
}

/** The moves still to come at `d`, packed for the browser ("from~zone~city|..."), or "" for none. */
export function packMoves(data: Record<string, any> | null | undefined, d: Date): string {
  const p = placesOf(storedBasedIn(data));
  return p.slice(indexAt(p, d) + 1).map((m) => `${m.from}~${m.zone}~${m.city}`).join("|");
}

/** The zones of a Based in (no cities), for the Name tile rules (name-rules.ts `base`). */
export const zonesOf = (b: BasedIn): { zone: string; moves?: { from: string; zone: string }[] } =>
  ({ zone: b.zone, ...(Array.isArray(b.moves) ? { moves: b.moves.map((m) => ({ from: m?.from, zone: m?.zone })) } : {}) });

/** "19 Jan 2027" for "2027-01-19". */
export const shortDay = (ymd: string) => {
  const t = Date.parse(`${ymd}T12:00:00Z`);
  return Number.isNaN(t) ? ymd : new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

/**
 * One line for the admin: "Bangkok (Asia/Bangkok), moving to Trondheim on 19 Jan 2027" (the place
 * at `now`, then the moves still to come; `zones: false` leaves the zone names out).
 */
export function basedSummary(b: BasedIn | null | undefined, now: Date, zones = true): string {
  const p = placesOf(b);
  const i = indexAt(p, now);
  const at = (x: Place) => (zones ? `${x.city} (${x.zone})` : x.city);
  const next = p.slice(i + 1).map((m) => `${m.city} on ${shortDay(m.from)}`);
  return `${at(p[i])}${next.length ? `, moving to ${next.join(", then ")}` : ""}`;
}

/** "Bangkok → Trondheim on 19 Jan 2027" (the city at `now`, then each move still to come), for the tile forms. */
export function basedShort(b: BasedIn | null | undefined, now: Date): string {
  const p = placesOf(b);
  const i = indexAt(p, now);
  return [p[i].city, ...p.slice(i + 1).map((m) => `${m.city} on ${shortDay(m.from)}`)].join(" → ");
}

/** One place of /data/place.json: the resolved city and its coordinates (null: unknown). */
export type FilePlace = { zone: string; city: string; lat: number | null; lon: number | null };
export type PlaceFile = FilePlace & { moves: (FilePlace & { from: string })[] };

/**
 * /data/place.json (weather ducks, 2026-12-06): Based in for now.py on oslo. The base and the
 * valid moves (placesOf: a bad base zone is Bangkok, bad moves are left out, by date), each with
 * its resolved city and its coordinates (stored, else KNOWN_COORDS by city, else null). now.py
 * resolves the current place from it with the same rule as placeAt.
 */
export function placeFile(data: Record<string, any> | null | undefined): PlaceFile {
  const b = storedBasedIn(data) ?? DEFAULT_BASED;
  const e = basedProblems(b);
  const [base, ...moves] = placesOf(b);
  const src = Array.isArray(b.moves) ? b.moves : [];
  const coords = (p: { city: string }, own: Coords | undefined, bad: boolean): { lat: number | null; lon: number | null } => {
    if (own && !bad && !unset(own.lat) && !unset(own.lon)) return { lat: own.lat as number, lon: own.lon as number };
    const k = coordsOf(p.city);
    return { lat: k ? k[0] : null, lon: k ? k[1] : null };
  };
  const ownMove = (m: { from: string; zone: string }) => src.findIndex((x) => x && x.from === m.from && String(x.zone ?? "").trim() === m.zone);
  return {
    zone: base.zone, city: base.city, ...coords(base, e.zone ? undefined : b, !!e.coords),
    moves: moves.map((m) => { const i = ownMove(m); return { from: m.from, zone: m.zone, city: m.city, ...coords(m, src[i], !!e[`moves.${i}.coords`]) }; }),
  };
}
