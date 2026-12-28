// @vitest-environment jsdom
/**
 * The red dot rule (decisions "Red dot", owner decision "B", 2026-12-04): the dot means
 * "happening right now". src/lib/live-dot.ts (the build and the admin board) against the browser
 * runtime (tiles-runtime.js liveOn, updateLiveDots, updateWork): the same answer at the same time
 * with the same now.json. The built markup is checked on the board of tile-views.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import registry from "../src/components/tiles/registry.json";
import scenes from "./fixtures/work-plans.json";
import { DOT_RULE, LIVE_TEXT, PLAYING_FRESH_MS, RECENT_MS, liveNow, playedToday, recentActivity } from "../src/lib/live-dot";
import { liveDotOf, schemaOf } from "../src/lib/tile-options";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";

const AT = Date.parse("2026-12-04T05:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const MIN = 60_000;
const H = 3_600_000;

/** A now.json document: a song (playing or not, fetched `fetchedAgo` before AT, last played at `playedAt`),
 *  watching and reading items with their `at`. */
function doc(o: { playing?: boolean; fetchedAgo?: number; playedAt?: number | null; watched?: number[]; read?: [string, number][]; week?: boolean } = {}) {
  return {
    listening: { ok: true, fetched_at: iso(AT - (o.fetchedAgo ?? MIN)), data: {
      track: "Song", artist: "A", now_playing: !!o.playing, ...(o.playedAt != null ? { at: iso(o.playedAt) } : {}) } },
    watching: { ok: true, fetched_at: iso(AT), data: { items: (o.watched ?? []).map((t, i) => ({ title: `Show ${i}`, image: "x", at: iso(t) })) } },
    reading: { ok: true, fetched_at: iso(AT), data: { items: (o.read ?? []).map(([source, t], i) => ({ source, title: `Item ${i}`, at: iso(t) })) } },
    top_artists: { ok: true, fetched_at: iso(AT), data: { href: "https://music.htunteza.com",
      week: o.week === false ? [] : [{ name: "QWER", count: 5, href: "https://music.htunteza.com/artist/16" }], month: [], year: [] } },
  };
}
const tile = (type: string, settings: Record<string, any> = {}) => ({ type, settings });

describe("the red dot rule", () => {
  it("the types that can show a dot are exactly the registry's liveDot types, each with a rule", () => {
    const withDot = Object.entries(registry as Record<string, any>).filter(([, v]) => v.liveDot).map(([k]) => k).sort();
    expect(withDot).toEqual(Object.keys(DOT_RULE).sort());
    expect(withDot).toEqual(["Countdown", "Listening", "Reading", "TopArtist", "Watching", "WorkHours"]);
    // the "Live dot" option (an off switch, default on) only where a dot can show
    for (const type of Object.keys(registry)) {
      const o = schemaOf(type).find((x) => x.key === "live_dot");
      expect(!!o, type).toBe(type in DOT_RULE);
      if (o) expect([o.default, o.help!.includes("happening now")], type).toEqual([true, true]);
    }
    for (const type of ["NextStop", "FeaturedPaper", "Photos", "Clock", "Text"]) {
      expect(liveNow(tile(type), doc({ playing: true }), new Date(AT)), type).toBe(false);
      expect(liveDotOf(tile(type, { live_dot: true })), type).toBe(false); // an older key does nothing
    }
    expect(LIVE_TEXT).toBe("Live now: ");
  });

  it("Listening: only while a song plays (now_playing and a section fetched in the last 10 minutes)", () => {
    expect(liveNow(tile("Listening"), doc({ playing: true }), new Date(AT))).toBe(true);
    expect(liveNow(tile("Listening"), doc({ playing: true, fetchedAgo: PLAYING_FRESH_MS - 1000 }), new Date(AT))).toBe(true);
    expect(liveNow(tile("Listening"), doc({ playing: true, fetchedAgo: PLAYING_FRESH_MS }), new Date(AT))).toBe(false);
    expect(liveNow(tile("Listening"), doc({ playing: false, playedAt: AT - MIN }), new Date(AT))).toBe(false); // "Last played"
    expect(liveNow(tile("Listening", { live_dot: false }), doc({ playing: true }), new Date(AT))).toBe(false);
    expect(liveNow(tile("Listening"), {}, new Date(AT))).toBe(false);
  });

  it("Watching and Reading: only with activity in the last 24 hours; Reading counts its own sources", () => {
    expect(liveNow(tile("Watching"), doc({ watched: [AT - RECENT_MS + MIN] }), new Date(AT))).toBe(true);
    expect(liveNow(tile("Watching"), doc({ watched: [AT - RECENT_MS] }), new Date(AT))).toBe(false);
    expect(liveNow(tile("Watching"), doc({ watched: [] }), new Date(AT))).toBe(false);
    // an item without `at` (an older now.json) never counts
    expect(recentActivity([{ title: "x" }, { at: "not a date" }], AT)).toBe(false);
    const read = doc({ read: [["audiobook", AT - 2 * H], ["anilist", AT - 3 * RECENT_MS]] });
    expect(liveNow(tile("Reading"), read, new Date(AT))).toBe(true);
    expect(liveNow(tile("Reading", { sources: ["audiobooks"] }), read, new Date(AT))).toBe(true);
    expect(liveNow(tile("Reading", { sources: ["manga"] }), read, new Date(AT))).toBe(false);
    expect(liveNow(tile("Reading", { sources: "manga" }), read, new Date(AT))).toBe(false); // an older text value
    expect(liveNow(tile("Reading", { live_dot: false }), read, new Date(AT))).toBe(false);
  });

  it("Top artist: on a day a song was played (UTC date), and only with an artist for the period", () => {
    const midnight = Date.parse("2026-12-04T00:00:00Z");
    expect(liveNow(tile("TopArtist"), doc({ playedAt: midnight }), new Date(AT))).toBe(true);
    expect(liveNow(tile("TopArtist"), doc({ playedAt: midnight - 1000 }), new Date(AT))).toBe(false); // yesterday (UTC)
    expect(liveNow(tile("TopArtist"), doc({ playing: true }), new Date(AT))).toBe(true); // plays now
    expect(liveNow(tile("TopArtist"), doc({ playedAt: AT + H }), new Date(AT))).toBe(false); // not yet
    expect(liveNow(tile("TopArtist"), doc({ playedAt: midnight, week: false }), new Date(AT))).toBe(false); // "Quiet for now."
    expect(liveNow(tile("TopArtist", { period: "month" }), doc({ playedAt: midnight }), new Date(AT))).toBe(false); // no month list
    expect(playedToday(doc({}), AT)).toBe(false); // no `at`, not playing
  });

  it("Countdown: on the day itself (the UTC date); Working hours: at work only", () => {
    expect(liveNow(tile("Countdown", { date: "2026-12-04" }), {}, new Date(AT))).toBe(true);
    expect(liveNow(tile("Countdown", { date: "2026-12-05" }), {}, new Date(AT))).toBe(false);
    expect(liveNow(tile("Countdown", { date: "2026-12-03" }), {}, new Date(AT))).toBe(false);
    expect(liveNow(tile("Countdown", {}), {}, new Date(AT))).toBe(false);
    expect(liveNow(tile("Countdown", { date: "2026-12-04", live_dot: false }), {}, new Date(AT))).toBe(false);
    // Working hours: the day plan of now.json `work` (2026-12-07); Tue 8 Dec, 08:30 to 17:30, break 12:00 to 13:00 in Bangkok
    const plan = (s: keyof typeof scenes) => ({ work: { ok: true, data: (scenes as any)[s].plan } });
    const bkk = (d: string, hm: string) => new Date(`${d}T${hm}:00+07:00`);
    expect(liveNow(tile("WorkHours", {}), plan("workday"), bkk("2026-12-08", "10:00"))).toBe(true);
    expect(liveNow(tile("WorkHours", {}), plan("workday"), bkk("2026-12-08", "12:30"))).toBe(false); // the break
    expect(liveNow(tile("WorkHours", {}), plan("holiday"), bkk("2026-12-07", "10:00"))).toBe(false); // a public holiday
    expect(liveNow(tile("WorkHours", {}), plan("away"), bkk("2026-12-08", "11:00"))).toBe(false); // away
    expect(liveNow(tile("WorkHours", {}), {}, bkk("2026-12-08", "10:00"))).toBe(false); // no plan
  });
});

describe("the browser runtime decides as the build does", () => {
  afterEach(() => { rt.stop(); document.body.innerHTML = ""; });

  const docs = [
    doc({ playing: true }), doc({ playing: true, fetchedAgo: 11 * MIN }), doc({ playedAt: AT - 6 * H }),
    doc({ playedAt: Date.parse("2026-12-03T23:00:00Z"), watched: [AT - 23 * H], read: [["book", AT - 25 * H], ["anilist", AT - H]] }),
    doc({ watched: [AT - 25 * H], read: [["audiobook", AT - 30 * MIN]], week: false }), {},
  ];
  const cases: [string, Record<string, any>, string][] = [
    ["Listening", {}, ""], ["Watching", {}, ""], ["Reading", {}, ""], ["Reading", { sources: ["books"] }, "books"],
    ["Reading", { sources: ["manga", "audiobooks"] }, "manga,audiobooks"], ["TopArtist", {}, "week"], ["TopArtist", { period: "month" }, "month"],
  ];

  it("liveOn equals liveNow for every rule that reads now.json", () => {
    for (const [i, d] of docs.entries()) {
      for (const [type, settings, extra] of cases) {
        document.body.innerHTML = type === "Reading"
          ? `<div data-covers="anilist"${extra ? ` data-sources="${extra}"` : ""}><span class="k"><span data-live-dot="reading" hidden></span></span></div>`
          : type === "TopArtist"
            ? `<div data-top-artists data-period="${extra}"><span class="k"><span data-live-dot="played-today" hidden></span></span></div>`
            : `<div><span data-live-dot="${DOT_RULE[type]}" hidden></span></div>`;
        const el = document.querySelector("[data-live-dot]") as HTMLElement;
        const want = liveNow(tile(type, settings), d, new Date(AT));
        const got = rt.liveOn(el, Object.keys(d).length ? d : null, AT);
        // no now.json: the runtime keeps the built value (null); the build said no
        expect(got ?? false, `${type} ${JSON.stringify(settings)} doc ${i}`).toBe(want);
      }
    }
  });

  it("updateLiveDots shows and hides; the Countdown dot follows the clock; no now.json keeps the built value", () => {
    document.body.innerHTML = `
      <div data-listening><span class="k"><span class="live-now" data-live-dot="listening" hidden><span class="live"></span><span class="sr-only">Live now: </span></span>Listening</span></div>
      <div><span class="k"><span class="live-now" data-live-dot="day" data-live-date="2026-12-05"><span class="live"></span></span>Days to go</span></div>`;
    const [song, day] = [...document.querySelectorAll("[data-live-dot]")] as HTMLElement[];
    rt.updateLiveDots(document, doc({ playing: true }), AT);
    expect([song.hidden, day.hidden]).toEqual([false, true]);
    rt.updateLiveDots(document, null, AT + 20 * H); // the next UTC day: the Countdown day; no now.json: the song dot stays
    expect([song.hidden, day.hidden]).toEqual([false, false]);
    rt.updateLiveDots(document, doc({ playing: false }), AT);
    expect([song.hidden, day.hidden]).toEqual([true, true]);
  });

  it("updateWork shows the Working hours dot at work only", () => {
    const at = (hm: string) => new Date(`2026-12-08T${hm}:00+07:00`);
    const p = JSON.stringify((scenes as any).workday.plan).replace(/'/g, "&#39;");
    document.body.innerHTML = `<div data-work data-tz="Asia/Bangkok" data-work-plan='${p}'>
      <span class="k"><span class="live-now" data-live-dot="work" hidden><span class="live"></span><span class="sr-only">Live now: </span></span>Working hours</span>
      <span data-work-status></span></div>`;
    const el = document.querySelector("[data-work]") as HTMLElement;
    const dot = el.querySelector("[data-live-dot]") as HTMLElement;
    rt.updateWork(el, at("10:00"));
    expect(dot.hidden).toBe(false);
    rt.updateWork(el, at("18:00"));
    expect(dot.hidden).toBe(true);
    expect(rt.liveOn(dot, doc({ playing: true }), AT)).toBeNull(); // updateLiveDots leaves it to updateWork
  });
});
