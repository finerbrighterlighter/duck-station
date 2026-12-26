/**
 * Tile duck option (owner, 2026-12-04; docs/plans/done/2026-12-04-duck-pass.md "Tile duck option").
 * Pure: the site (components/tiles/TileDuck.astro, Duck.astro), the admin board look-alike and
 * picker, and the tests read these rules.
 *
 * Options (lib/tile-options.ts schemaOf): `duck` (bool, off) and `duck_variant` ("auto" or a kit
 * duck name, kit-ducks.json). Name: no option. Duck tile: always on; the choice picks its duck.
 *
 * Automatic duck per type (AUTO):
 *   Clock, Cities                the country duck of the (first) IANA zone (lib/duck-map.ts zoneDuck), else `duck`
 *   Next stop                    the country duck of the place (duck-map placeDuck), else `suitcase`
 *   Listening, Top artist        `headphones`
 *   Watching                     `popcorn` (more ducks pass, 2026-12-04)
 *   Reading                      `book`
 *   Photos, Photo                `photographer`
 *   Works, Featured paper, Cited by  `grad-cap`
 *   Posts                        `writer`
 *   Working on, Working hours    `laptop`
 *   Countdown                    `party-hat`
 *   Daylight                     `sunglasses`
 *   Text, others                 `duck` (the master)
 * Contrast (owner review, 2026-12-04): the corner duck is always the filled `<v>`; on a yellow tile it
 * sits on a small white round chip (the blueprint lines are unreadable at corner size). The Duck
 * tile's own art (large) uses `blueprint/<v>` on yellow (contrastDuck); the Name tile keeps its rule.
 * One duck per tile: no corner duck where the tile shows its own duck (the `sleep` duck of a quiet
 * Listening or Top artist tile; CORNER_HIDE, and TileDuck.astro skips a quiet Top artist at build).
 * An unknown stored name falls back to Automatic; the build prints a warning (duckWarning).
 */
import { DEFAULT_PLACE, KIT_DUCKS, followsBase, optionOf, zoneOf, type Place } from "./tile-options";
import { placeDuck, zoneDuck } from "./duck-map";

type Settings = Record<string, any> | null | undefined;
type TileLike = { id?: string; type: string; settings?: Settings };

const AUTO: Record<string, string> = {
  Listening: "headphones", TopArtist: "headphones",
  Watching: "popcorn", Reading: "book",
  Photos: "photographer", Photo: "photographer",
  Works: "grad-cap", FeaturedPaper: "grad-cap", CitedBy: "grad-cap",
  Posts: "writer",
  WorkingOn: "laptop", WorkHours: "laptop",
  Countdown: "party-hat",
  Daylight: "sunglasses",
  Authorship: "published", CiteYears: "grad-cap", Ielts: "speaker", GitHub: "web-builder", Collab: "conference",
  // Tiles A (2026-12-05); the Quack tile has no tile duck (its duck is the content)
  Aurora: "aurora", Blood: "blood-donor", NextH: "grad-cap", Ord: "norway", Places: "suitcase",
  // tiles B (2026-12-05)
  Climates: "scarf", LightsOut: "flying", MlbTeam: "happy", Kroner: "norway", AirToday: "sunglasses",
  PhotoReach: "photographer", NewPaper: "researcher", Bots: "sceptic",
};

/** A kit duck the site carries (`duck` is always there). */
const known = (v: string) => v === "duck" || KIT_DUCKS.has(v);

/** The automatic duck of a tile (filled variant name); `place`: where the owner is based (an Automatic Clock, lib/based-in.ts). */
export function autoDuck(type: string, settings: Settings, place: Place = DEFAULT_PLACE): string {
  const s = settings ?? {};
  let v = "";
  if (type === "Clock") v = zoneDuck(followsBase(type, s) ? place.zone : zoneOf("Clock", s, "zone").tz);
  else if (type === "Cities") v = zoneDuck(zoneOf("Cities", s, "zone1").tz);
  else if (type === "NextStop") v = placeDuck(s.place) || "suitcase";
  else v = AUTO[type] ?? "";
  return v && known(v) ? v : "duck";
}

/** The chosen variant: the stored kit name, else the automatic duck ("auto" or an unknown name). */
export function chosenDuck(type: string, settings: Settings, place?: Place): string {
  const v = String(optionOf(type, settings, "duck_variant") ?? "auto");
  return v !== "auto" && known(v) ? v : autoDuck(type, settings, place);
}

/** The build warning for a stored name that is not a kit duck, else "". */
export function duckWarning(tile: TileLike): string {
  const raw = tile.settings?.duck_variant;
  if (raw === undefined || raw === null || raw === "" || raw === "auto" || known(String(raw))) return "";
  return `tile ${tile.id ?? "?"} (${tile.type}): duck_variant “${raw}” is not a kit duck; using Automatic`;
}

/** The file name (no .svg) of variant `v` on a tile of `colour`: `blueprint/<v>` on yellow. */
export function contrastDuck(v: string, colour: string): string {
  return colour === "yellow" ? `blueprint/${v}` : v;
}

/** The file of a kit duck below `base` ("/" on the site, BASE_URL in the admin). The filled master is /duck_mascot.svg. */
export function kitDuckSrc(name: string, base = "/"): string {
  return name === "duck" ? `${base}duck_mascot.svg` : `${base}ducks/${name}.svg`;
}

/**
 * The corner duck of a tile: its file (always the filled duck) and whether it sits on a white chip
 * (a yellow tile); null when the tile shows none (switch off, Name, Duck tile).
 */
export type DuckTint = "yellow" | "navy" | "light";

export function cornerDuck(tile: TileLike, colour: string, base = "/", place?: Place): { src: string; tint: DuckTint } | null {
  if (tile.type === "Name" || tile.type === "Duck") return null;
  if (optionOf(tile.type, tile.settings, "duck") !== true) return null;
  const tint: DuckTint = colour === "yellow" ? "yellow" : colour === "navy" || colour === "photo" ? "navy" : "light";
  return { src: kitDuckSrc(chosenDuck(tile.type, tile.settings, place), base), tint };
}

/**
 * Duck tile: the owner's choice in the tile's colour, or null for Automatic (lib/ducks.ts
 * tileDuck keeps its rules: navy on yellow, chonk when large). Fillers never have a choice.
 */
export function duckTileChoice(tile: TileLike, colour: string, base = "/"): string | null {
  if (tile.settings?.filler !== undefined) return null;
  const v = String(optionOf("Duck", tile.settings, "duck_variant") ?? "auto");
  return v !== "auto" && known(v) ? kitDuckSrc(contrastDuck(v, colour), base) : null;
}

/**
 * The tile duck's inline style (owner, 2026-12-05: "in the background, like the Name tile, not a
 * corner circle"): a large duck behind the content at the top right, in the
 * original hidden-duck tint of the tile colour (no stylesheet bytes when no tile has a duck).
 * z-index -1 inside the isolated tile (CORNER_HIDE) puts it above the tile colour and under the text.
 */
export const CORNER_STYLE =
  "position:absolute;z-index:-1;right:4%;top:6%;width:min(58cqmin,240px);height:auto;pointer-events:none";

/** The tint per tile colour: yellow shades on yellow (the original hidden duck), light grey on navy and photos, grey on light tiles. */
export const TINT: Record<DuckTint, string> = {
  yellow: ";filter:saturate(0) sepia(1) hue-rotate(5deg) saturate(9);opacity:.4",
  navy: ";filter:grayscale(1) brightness(1.5);opacity:.16",
  light: ";filter:grayscale(1) brightness(var(--tduck-b,1));opacity:var(--tduck-o,.12)", // dark mode: styles/dark.css sets both
};

/** The inline style of a tile duck. */
export const cornerStyle = (tint: DuckTint) => CORNER_STYLE + TINT[tint];

/**
 * The container query that hides the corner duck when the tile's content box is under 120 px (each tile is a size
 * container). Sent with each corner duck (an inline <style>), so a board without ducks carries
 * no bytes; display: none also keeps the lazy image from loading.
 */
export const CORNER_HIDE = ".tile:has(.tduck){isolation:isolate}@container (max-width:119px) or (max-height:119px){.tduck{display:none}}" +
  // one duck per tile: the quiet state shows the sleep duck (tiles.css .zz); tiles-runtime.js toggles
  // these classes, so the corner duck follows without script of its own
  ".t-Listening:has(.song-t.quiet) .tduck,.t-TopArtist:has(.ta-quiet:not([hidden])) .tduck{display:none}";

/**
 * More ducks pass (owner, 2026-12-04): a post's duck choice (posts.duck, migration 28; admin post
 * editor "Duck" picker). "" or "auto" is Automatic: the master scroll duck that builds as the reader
 * scrolls. A kit duck shows instead as a plain image in the same place (margin and post end).
 * Returns the kit name, or null for Automatic (also the master "duck" and an unknown name).
 */
export function postDuck(raw: unknown): string | null {
  const v = String(raw ?? "").trim();
  return v && v !== "auto" && v !== "duck" && KIT_DUCKS.has(v) ? v : null;
}

/** The build warning for a post's stored duck that is not a kit duck, else "". */
export function postDuckWarning(post: { url?: string; duck?: unknown }): string {
  const v = String(post.duck ?? "").trim();
  if (!v || v === "auto" || v === "duck" || KIT_DUCKS.has(v)) return "";
  return `post ${post.url ?? "?"}: duck “${v}” is not a kit duck; using Automatic`;
}
