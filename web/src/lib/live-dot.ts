/**
 * The red dot rule (decisions "Red dot", owner decision "B", 2026-12-04): the red dot before a
 * tile's label means "happening right now", on every tile type.
 *
 *   Tile type      the dot shows when                                     rule
 *   Listening      a song plays: now_playing, and the listening section   "listening"
 *                  was fetched in the last 10 minutes (the status line
 *                  then says "Playing")
 *   Working hours  the tile's state is "at work" (not a break)            "work"
 *   Watching       an item was watched in the last 24 hours (item `at`)   "watching"
 *   Reading        an item of the tile's sources has activity in the      "reading"
 *                  last 24 hours (item `at`)
 *   Top artist     a song was played today (UTC date, as the Countdown    "played-today"
 *                  and Next stop days): a song plays now, or the last
 *                  song's `at` is today; and the period has an artist
 *   Countdown      the day itself (daysUntil = 0, the UTC date)           "day"
 *   every other    never (Next stop, Featured paper, Photos included)     -
 *
 * Top artist's "today": the period's list changes only when a song is played, so "a play today"
 * is "the list changed today". The UTC date keeps one day boundary for every dated tile.
 * An item or song without a valid `at` never counts as recent (an older now.json: no dot).
 *
 * The per-tile "Live dot" option (`live_dot`, registry `liveDot`, default on) stays as an off
 * switch on the six types above; the other types have no option. Markup (LiveDot.astro, the
 * admin TileView): a wrapper [data-live-dot=<rule>] with the dot (aria-hidden) and the
 * screen-reader text LIVE_TEXT; `hidden` while the rule says no. The build writes the value at
 * its clock (HTB_NOW) from the now.json it reads; tiles-runtime.js (updateLiveDots, updateWork)
 * evaluates the same rules again each minute and on each now.json read.
 */
import { dateOnly, daysUntil, liveDotOf, optionOf } from "./tile-options";
import { planOf, workState } from "./work-plan";
import { readingItems, readingSources, topArtistRows } from "./live-tiles";
import { t } from "../i18n/catalog";
// @ts-ignore -- a plain browser module without its own types; the declarations below describe it
import * as rt from "../../public/js/tiles-runtime.js";

export type DotRule = "listening" | "work" | "watching" | "reading" | "played-today" | "day";

/** The rule of each tile type that can show the dot (registry liveDot: exactly these types). */
export const DOT_RULE: Readonly<Record<string, DotRule>> = {
  Listening: "listening", WorkHours: "work", Watching: "watching", Reading: "reading", TopArtist: "played-today", Countdown: "day",
};
/** "Playing" only while the listening section is this fresh (a copy of tiles-runtime.js PLAYING_FRESH_MS, for the tests). */
export const PLAYING_FRESH_MS = 10 * 60_000;
/** Watching and Reading: activity this recent (a copy of tiles-runtime.js RECENT_MS, for the tests). */
export const RECENT_MS = 24 * 3_600_000;
/** What a screen reader hears before the label while the dot shows. */
export const LIVE_TEXT = t("en", "live.now");

type Doc = any;
type TileLike = { type: string; settings?: Record<string, any> | null };

// The three now.json rules (A-F2, streamline 2026-12-08) live once, in public/js/tiles-runtime.js;
// this file adds their types only.

/** A song plays now: now_playing, and the section was fetched in the last 10 minutes. */
export const playingNow: (doc: Doc, at: number) => boolean = rt.playingNow;

/** True when one of `items` has a valid `at` in the last 24 hours (or later than `at`). */
export const recentActivity: (items: unknown, at: number) => boolean = rt.recentActivity;

/** A song was played on the UTC date of `at`: one plays now, or the last song's `at` is that day. */
export const playedToday: (doc: Doc, at: number) => boolean = rt.playedToday;

/** True when the tile's red dot shows at `now`, with the now.json document `doc`. */
export function liveNow(tile: TileLike, doc: Doc, now: Date): boolean {
  if (!liveDotOf(tile)) return false;
  const at = now.getTime();
  const s = tile.settings ?? {};
  switch (DOT_RULE[tile.type]) {
    case "listening": return playingNow(doc, at);
    case "work": return workState(planOf(doc), now)?.state === "work"; // the day plan (now.json work); a holiday or Away is not work
    case "watching": return recentActivity(doc?.watching?.data?.items, at);
    case "reading": return recentActivity(readingItems(doc?.reading?.data?.items, readingSources(s)), at);
    case "played-today":
      return playedToday(doc, at) && topArtistRows(doc, String(optionOf("TopArtist", s, "period")), 1).length > 0;
    case "day": {
      const d = dateOnly(s.date); // as countdownModel reads it
      return !!d && daysUntil(d, now) === 0;
    }
    default: return false;
  }
}
