/**
 * The tile types and the settings of each type. The registry (components/tiles/registry.json) is
 * the one list of types: `TileType` is its keys, so a new registry entry is a new type here, and
 * every per-type map below (and the two renderer maps, Tile.astro and the admin TileView) must
 * name it, or the type check fails. No imports but the registry: the site, the admin and the
 * tests share it.
 *
 * The settings types describe the stored JSON (all keys optional: a record without a key uses
 * the default, tile-options.ts optionOf). Option values a form does not check (an old record)
 * still go through optionOf, which falls back to the default.
 */
import registry from "../components/tiles/registry.json" with { type: "json" };
import type { Tile } from "./pb.ts";

export type TileType = keyof typeof registry;

/** Every tile type, in registry order. */
export const TILE_TYPES = Object.keys(registry) as TileType[];

const TYPE_SET: ReadonlySet<string> = new Set(TILE_TYPES);
/** True for a type the registry has. */
export const isTileType = (x: unknown): x is TileType => typeof x === "string" && TYPE_SET.has(x);

/** Settings every tile may carry (tiles.ts colours, fillers and "When it ends"; tile-options.ts schemaOf). */
export type CommonSettings = {
  /** colour override (tiles.TILE_COLOURS); else the category colour */
  colour?: string;
  /** the owner picked the colour (auto colour leaves it) */
  colour_pin?: boolean;
  /** the label override, for types with a default label */
  label?: string;
  /** the red "now" dot, for types with a live dot */
  live_dot?: boolean;
  /** the corner duck (tile-duck.ts) and its kit duck name, or "auto" */
  duck?: boolean;
  duck_variant?: string;
  /** "When it ends" (tiles.onEndOf) */
  on_end?: string;
  /** a gap filler or "When it ends" block (tiles.fillGaps, endHolder): its column count or "end" */
  filler?: number | string;
  /** a filler with no duck */
  blank?: boolean;
};

type ViewSettings = { view?: string; meta?: boolean };
type ListSettings = ViewSettings & { count?: number };
type PhotoSettings = {
  /** "" (one image), "portrait" (My photo) or "unsplash" (Unsplash) */
  source?: string;
  src?: string; alt?: string; caption?: string; caption_href?: string; focus?: string;
  style?: string; tint?: string; tint_strength?: string; ink?: string;
  photo_url?: string; user_url?: string;
  /** before the Photo split, a random tile could name an Unsplash user name (Photo.astro reads it as user_url) */
  user?: string;
};
type CoverSettings = ListSettings & {
  /** the "on <site>" link of an empty list; else the source's profile */
  profile?: string;
};
type Empty = Record<never, never>;

/** The own settings of each type (the registry schema keys and the keys the renderers read). */
export interface SettingsByType {
  Name: { name?: string; line?: string; hint?: string; show_hint?: boolean | "false"; role?: string; show_line?: boolean; show_role?: boolean };
  Works: ListSettings & { sort?: string };
  FeaturedPaper: { work?: string; headline?: string; facts?: boolean; cited?: string };
  Posts: ListSettings & { lang?: string };
  NextStop: { place?: string; status?: string; when?: string; date?: string; format?: string };
  Clock: { view?: string; zone?: string; city?: string; show_label?: boolean; hours?: string; date?: boolean; offset_from?: string; offset_city?: string };
  Listening: { artist?: boolean; status_line?: boolean; source?: string; user?: string; fallback?: string };
  WorkingOn: { view?: string; status?: string; text?: string; detail?: string; href?: string };
  Watching: CoverSettings;
  Reading: CoverSettings & { sources?: string[] | string };
  Photos: CoverSettings;
  Duck: { line?: string };
  MyPhoto: PhotoSettings;
  Unsplash: PhotoSettings;
  Text: {
    title?: string; text?: string; href?: string; title_href?: string; text_href?: string; link_on?: string;
    heading?: string; align?: string; valign?: string; style?: string;
    feed?: string; work?: string; headline?: string; more?: string;
  };
  Cities: { view?: string; zone1?: string; city1?: string; zone2?: string; city2?: string; zone3?: string; city3?: string; hours?: string; offsets?: boolean };
  Countdown: { date?: string; today?: string; after?: string; after_text?: string; count_text?: string; count_sub?: string; count_label?: string };
  Daylight: { view?: string; place?: string; lat?: number; lon?: number; zone?: string };
  CitedBy: { scope?: string; href?: string };
  WorkHours: {
    view?: string; day_bar?: boolean; ticks?: boolean; next?: boolean;
    text_work?: string; text_break?: string; text_before?: string; text_after?: string; text_off?: string; text_holiday?: string; text_away?: string;
  };
  TopArtist: { view?: string; period?: string; length?: number; count?: boolean; flap?: boolean; image?: boolean };
  Authorship: { scope?: string };
  CiteYears: { span?: string; href?: string };
  Ielts: Empty;
  GitHub: { show?: string; repo?: string; latest_by?: string };
  Collab: Empty;
  Aurora: Empty;
  Blood: Empty;
  NextH: Empty;
  Watch: Empty;
  Ord: Empty;
  Places: Empty;
  Quack: { valign?: string };
  Climates: Empty;
  LightsOut: { time?: string };
  MlbTeam: { team?: string };
  Kroner: Empty;
  AirToday: Empty;
  PhotoReach: Empty;
  NewPaper: Empty;
  Bots: Empty;
  Contact: { show?: string[] };
}

/** A compile error names a registry type with no settings entry, or an entry with no type. */
type Exactly<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Holds<T extends true> = T;
export type SettingsCoverRegistry = Holds<Exactly<keyof SettingsByType, TileType>>;

/** The settings of a tile of type `K`. */
export type SettingsFor<K extends TileType> = CommonSettings & SettingsByType[K];

/**
 * A stored tile record (the fetch edge: lib/pb.ts loadAll, the admin's tile list) as a `Tile`.
 * Its type must be a registry type: a record of another type stops the build here, by its id.
 */
export function asTile(rec: { id: string; [key: string]: unknown }): Tile {
  if (!isTileType(rec.type)) throw new Error(`tiles record ${rec.id}: unknown tile type ${JSON.stringify(rec.type)}`);
  // the type is checked; the other fields are the stored record's (pb.ts shape, the admin's fetch)
  const tile: unknown = rec;
  return tile as Tile;
}
