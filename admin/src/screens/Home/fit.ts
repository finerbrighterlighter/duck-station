/**
 * Tile templates step 4 (2026-12-04, decisions R1-Q5 / R2-Q6): the picker's rules. Pure
 * functions; Picker.tsx, Library.tsx (the gallery), Board.tsx and Home.tsx use them.
 *
 *   CATEGORIES, categoryOf(type)      the picker's groups: Work, Live, Personal, Fun, Filler
 *   sizeFor(shape, which)             the named size a free span stands for
 *   fits(type, shape, which)          true when a template may fill a hole of that exact shape
 *   holeShape(rect)                   a hole rectangle (grid cells) as a span (columns × board rows)
 *   templateTile(type, which, shape)  a stand-in record for a preview card and for a new tile's fields
 *   starterSettings(type, data)       the settings a new tile starts with, and its preview shows (step 5)
 *   positionAt(order, i, which)       a position between two tiles of the order (one write, no renumbering)
 *   holePlacement(…)                  the position that puts a new tile of the hole's shape into that hole
 *
 * Fit rule (one table, no per-template code):
 *   1. The shape is a valid span on the layout (lib/tiles.ts validSpan).
 *   2. The template has the named size the shape stands for (registry `sizes`): a shape is "wide"
 *      from 1.5 board columns (desktop 5 grid columns, phone 2), "tall" from 2 board rows.
 *   3. Split-flap, cover and headline templates need a whole board row (MIN_ROWS).
 *   4. On desktop a template needs 2 grid columns, except Photo, Text and Duck (any span).
 *   5. A list template needs room for at least one entry at that span (spancaps.json).
 * Every tile on the owner's board on 2026-12-04 fits its own shape by this rule.
 */
import { GRID_COLS, REGISTRY, ROW_UNITS, slotOf, spanCap, validSpan, type LayoutName, type Place, type TileSpan } from "@site/lib/tiles";
import type { TileSize } from "@site/lib/pb";
import { layout, layoutFields, lastPosition, type Rect } from "./layout";
import { newSettings } from "./fields";
import { settingsOf, type TileRec, type WorkRec } from "../../records";

/** One line per template: what the tile shows on the site (the picker cards). */
export const WHAT: Record<string, string> = {
  Name: "Your name, a short line and the hidden duck.",
  Works: "A list of your newest papers.",
  FeaturedPaper: "One paper you pick, with a headline.",
  Posts: "A list of your newest posts.",
  NextStop: "Where you go next, on split-flap letters.",
  Clock: "The time in a city you pick.",
  Listening: "The song you played last.",
  WorkingOn: "What you work on now, on split-flap letters.",
  Watching: "Covers of what you watched (Simkl).",
  Reading: "What you read and hear, newest first: manga, books and audiobooks.",
  Photos: "Your newest Unsplash photos.",
  Duck: "The duck mascot, with an optional line.",
  MyPhoto: "An image of you, or a random engraved portrait. It links to About.",
  Unsplash: "One Unsplash photo from a link, or a random one from a profile.",
  Text: "A title, a short text and a link.",
  Cities: "The time in two or three cities, one row each.",
  Countdown: "Whole days to a date you pick, on split-flap numbers.",
  Daylight: "Sunrise, sunset and day length at a place.",
  CitedBy: "How many times your works are cited (OpenAlex), with a link to Works.",
  WorkHours: "The time in your place, large, and whether you are at work now.",
  TopArtist: "Your most played artist of the week, month or year, or the top 5.",
  Authorship: "How often you are first, middle or last author (and corresponding), as bars.",
  CiteYears: "Citations per year (OpenAlex, by the citing year), as lollipops.",
  Ielts: "Your IELTS bands per skill as a box plot (Settings › IELTS).",
  GitHub: "A featured repo, your repo list, your newest repo or your weekly pushes (GitHub).",
  Collab: "How many co-authors, institutions and countries your works have.",
  // tiles A (2026-12-05)
  Aurora: "Whether the northern lights are likely tonight (yes only while you are based in Norway).",
  Blood: "Your blood donation count and the days until you can donate again (Pages › Blood).",
  NextH: "Your h-index and how many citations the next one needs.",
  Watch: "One of your watches each day (Settings › Watches). Hidden while the list is empty.",
  Ord: "A Norwegian word of the day with its sound (Settings › Words). Hidden while the list is empty.",
  Places: "One bar of the years in each place of your About page.",
  Quack: "A duck and a Quack button. The site counts the quacks.",
  // tiles B (2026-12-05, plan docs/plans/done/2026-12-05-tiles-b.md)
  Climates: "Bangkok and Trondheim side by side: temperature, weather and the gap.",
  LightsOut: "The next Formula 1 session and the time to it. In winter: days without racing.",
  MlbTeam: "An MLB team's wins and losses, division place and last result.",
  Kroner: "The krone in baht and its change this week. The rate only.",
  AirToday: "The air quality index where you are based (Settings › Profile).",
  PhotoReach: "How often your Unsplash photos were viewed and downloaded.",
  NewPaper: "The newest unread paper in your research feeds.",
  Bots: "How many requests Cloudflare turned away this week. The total only.",
  // Contact tile (2026-12-07)
  Contact: "Your email, phone, address and links from Settings › Contacts.",
};

export type Category = { id: string; label: string; types: string[] };

/** The picker's groups, in this order. A template not named here goes by its registry category. */
export const CATEGORIES: Category[] = [
  { id: "work", label: "Work", types: ["Works", "FeaturedPaper", "CitedBy", "CiteYears", "Authorship", "Collab", "Ielts", "GitHub", "WorkingOn", "Posts"] },
  { id: "live", label: "Real time", types: ["Clock", "Cities", "Countdown", "Daylight", "WorkHours", "NextStop", "Listening"] },
  { id: "personal", label: "Personal", types: ["Name", "Text", "MyPhoto"] },
  { id: "fun", label: "Fun", types: ["Watching", "Reading", "TopArtist", "Photos", "Unsplash"] },
  { id: "filler", label: "Filler", types: ["Duck"] },
];
// tiles B (2026-12-05): their picker groups, added here so that other batches' list edits merge cleanly
for (const [id, types] of [["work", ["NewPaper"]], ["live", ["Climates", "AirToday", "Kroner"]], ["fun", ["LightsOut", "MlbTeam", "PhotoReach", "Bots"]]] as const) {
  CATEGORIES.find((c) => c.id === id)!.types.push(...types);
}
// Contact tile (2026-12-07): with the name and the text tiles
CATEGORIES.find((c) => c.id === "personal")!.types.push("Contact");
const BY_REGISTRY: Record<string, string> = { professional: "work", personal: "personal", fun: "fun" };

/** The picker group of a template. */
export function categoryOf(type: string): string {
  const named = CATEGORIES.find((c) => c.types.includes(type));
  if (named) return named.id;
  const spec = REGISTRY[type];
  if (spec?.live) return "live";
  return BY_REGISTRY[spec?.category ?? ""] ?? "fun";
}

/** Templates per group, in the group's order, then any other registry type of that group. */
export function grouped(types: string[]): { cat: Category; types: string[] }[] {
  return CATEGORIES.map((cat) => ({
    cat,
    types: [...cat.types.filter((t) => types.includes(t)), ...types.filter((t) => !cat.types.includes(t) && categoryOf(t) === cat.id)],
  })).filter((g) => g.types.length > 0);
}

/** Templates that need a whole board row (split-flaps, covers, a headline, the name). */
export const MIN_ROWS: Record<string, number> = {
  Name: 1, NextStop: 1, WorkingOn: 1, Clock: 1, FeaturedPaper: 1, Watching: 1, Reading: 1, Photos: 1,
  Cities: 1, Countdown: 1, Daylight: 1, CitedBy: 1, WorkHours: 1, TopArtist: 1,
  Authorship: 1, CiteYears: 1, Ielts: 1, GitHub: 1, Collab: 1,
  Aurora: 1, Blood: 1, NextH: 1, Watch: 1, Ord: 1, Places: 1, Quack: 1,
  // tiles B (2026-12-05)
  Climates: 1, LightsOut: 1, MlbTeam: 1, Kroner: 1, AirToday: 1, PhotoReach: 1, NewPaper: 1, Bots: 1,
  Contact: 1,
};
/** Templates that take any span, also one desktop grid column. */
const ANY_WIDTH = new Set(["MyPhoto", "Unsplash", "Text", "Duck"]);

/** The named size a span stands for: wide from 1.5 board columns, tall from 2 board rows. */
export function sizeFor(shape: TileSpan, which: LayoutName): TileSize {
  const per = GRID_COLS[which] / (which === "desktop" ? 4 : 2);
  const wide = shape.cols >= 1.5 * per;
  const tall = shape.rows >= 2;
  return wide ? (tall ? "large" : "wide") : tall ? "tall" : "small";
}

/** True when template `type` may fill a hole of exactly `shape` on layout `which`. */
export function fits(type: string, shape: TileSpan, which: LayoutName): boolean {
  const spec = REGISTRY[type];
  const s = validSpan(shape, which);
  if (!spec || !s) return false;
  if (!spec.sizes.includes(sizeFor(s, which))) return false;
  if (s.rows < (MIN_ROWS[type] ?? 0.5)) return false;
  if (which === "desktop" && s.cols < 2 && !ANY_WIDTH.has(type)) return false;
  const cap = spec.maxCount ? spanCap(type, which, s) : undefined;
  return !cap || cap.n >= 1;
}

/** A hole rectangle in grid cells as a span: grid columns × board rows. */
export const holeShape = (r: Pick<Rect, "w" | "h">): TileSpan => ({ cols: r.w, rows: r.h / ROW_UNITS });

/** The template's typical shape on a layout: its first registry size (the gallery's "Add" and preview). */
export function defaultSize(type: string): TileSize {
  return (REGISTRY[type]?.sizes[0] ?? "small") as TileSize;
}

/**
 * A stand-in tile record of `type` on layout `which` with `shape` (a free span; none: the size's
 * shape), for a preview card. The same fields (without id) make the new tile.
 */
export function templateTile(
  type: string, which: LayoutName, o: { shape?: TileSpan; size?: TileSize; settings?: Record<string, unknown>; id?: string; position?: number } = {},
): TileRec {
  const size = o.size ?? (o.shape ? sizeFor(o.shape, which) : defaultSize(type));
  const slot = { position: o.position ?? 0, size, ...(o.shape ? { span: o.shape } : {}) };
  return {
    id: o.id ?? `template-${type}`, collectionId: "", collectionName: "tiles", type, settings: o.settings ?? {},
    i18n: {}, show_from: "", show_until: "", successor: "", pair: "", ...layoutFields({ [which]: slot }),
  } as unknown as TileRec;
}

const posOf = (t: TileRec, which: LayoutName) => Number(slotOf(t, which).position) || 0;

/**
 * A position for a new tile at index `i` of the board order (0 = first, order.length = last),
 * between its neighbours, so no other tile needs a new position (one write). Last: lastPosition.
 */
export function positionAt(tiles: TileRec[], order: TileRec[], i: number, which: LayoutName): number {
  if (i >= order.length) return lastPosition(tiles, which);
  const hi = posOf(order[i], which);
  if (i <= 0) return hi - 1;
  const lo = posOf(order[i - 1], which);
  const next = Math.floor(lo) + 1;
  return next < hi ? next : (lo + hi) / 2;
}

const PROBE = "__new_tile__";

/**
 * Where a new tile of `shape` goes so that the site's dense placement puts it at `at` (the hole's
 * first cell): the earliest place in the order where it lands there. A tile that lands in a hole
 * moves no other tile (the hole was free at every step). `exact` false: no place lands there (an
 * earlier hole of the same shape takes it first); the tile then goes last.
 */
export function holePlacement(
  tiles: TileRec[], order: TileRec[], columns: 2 | 4, now: Date, works: WorkRec[] | undefined, which: LayoutName, at: { row: number; col: number }, shape: TileSpan,
): { position: number; exact: boolean; landed?: Place } {
  for (let i = 0; i <= order.length; i++) {
    const position = positionAt(tiles, order, i, which);
    const probe = templateTile("Duck", which, { shape, id: PROBE, position });
    const pl = layout([...tiles, probe], columns, now, works).places.find((p) => p.tile.id === PROBE);
    if (pl && pl.row === at.row && pl.col === at.col) return { position, exact: true, landed: pl };
  }
  return { position: lastPosition(tiles, which), exact: false };
}

/** Search words for a template: its label, type, category and what it shows. */
export function matches(q: string, ...texts: (string | undefined)[]): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = texts.filter(Boolean).join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Content keys a new tile copies from the owner's own tile of that type (starterSettings). */
const OWN_CONTENT: Record<string, string[]> = {
  NextStop: ["place", "when", "date", "format", "status"],
  WorkingOn: ["text", "detail", "status", "href"],
};
const SAMPLE: Record<string, Record<string, unknown>> = {
  NextStop: { place: "TRONDHEIM", when: "SOON", status: "Packing" },
  WorkingOn: { text: "THESIS", detail: "One chapter at a time", status: "Steady" },
};
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());

/**
 * The settings a new tile of `type` starts with; the picker and gallery previews show the same, so
 * the owner sees what the pick gives (step 5; the step-4 previews of Featured paper, Working on and
 * Next stop were empty at small shapes):
 *   Next stop, Working on   the content of the owner's own tile of that type, else sample words
 *   Featured paper          the newest journal paper that no Featured paper tile shows yet
 *   Countdown               the date of the owner's Next stop (label "Days to <place>") while it is
 *                           ahead, else 45 days from now
 * Every other type: fields.ts newSettings (the registry defaults draw the rest).
 */
export function starterSettings(type: string, data?: { tiles?: TileRec[]; works?: WorkRec[]; now?: Date }): Record<string, unknown> {
  const base = newSettings(type);
  const tiles = (data?.tiles ?? []).filter((t) => !t.unpublish && t.settings?.filler === undefined);
  const own = (ty: string) => tiles.find((t) => t.type === ty && OWN_CONTENT[ty].some((k) => settingsOf(t)[k]));
  if (OWN_CONTENT[type]) {
    const t = own(type);
    if (!t) return { ...base, ...SAMPLE[type] };
    const s = settingsOf(t);
    return { ...base, ...Object.fromEntries(OWN_CONTENT[type].filter((k) => s[k] !== undefined && s[k] !== "").map((k) => [k, s[k]])) };
  }
  if (type === "FeaturedPaper") {
    const shown = new Set(tiles.filter((t) => t.type === "FeaturedPaper" || (t.type === "Works" && settingsOf(t).work)).map((t) => settingsOf(t).work));
    const papers = (data?.works ?? []).filter((w) => !w.unpublish && w.type === "journal")
      .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
    const w = papers.find((x) => !shown.has(x.id)) ?? papers[0];
    return w ? { ...base, work: w.id } : base;
  }
  if (type === "Countdown") {
    const now = data?.now ?? new Date();
    const next = own("NextStop");
    const ns = next ? settingsOf(next) : {};
    const date = String(ns.date ?? "").slice(0, 10);
    if (date && date > isoDay(now)) {
      const place = String(ns.place ?? "").trim();
      return { ...base, date, ...(place ? { label: `Days to ${titleCase(place)}` } : {}) };
    }
    return { ...base, date: isoDay(new Date(now.getTime() + 45 * 86_400_000)) };
  }
  return base;
}
