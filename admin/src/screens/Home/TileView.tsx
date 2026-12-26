/**
 * Tile lookalikes for the Home board stage: each tile type drawn with the same markup
 * and class names as its site component (web/src/components/tiles/*.astro), so the
 * site's own CSS (virtual:site-tile-css) gives it the site's look. The board draws them
 * in an iframe at the reference width (Stage.tsx), so what the owner arranges is what
 * the site renders.
 *
 * Data: the admin's working copies (the board shows the site after the next publish).
 * Works and posts lists, Featured paper, Text feeds, Photo images (PocketBase files) and
 * random Unsplash photos and the live tiles (Listening, Watching, Reading: now.json through
 * GET /api/now, the file the site reads) are real. Without live data a tile shows what the
 * site shows then (the quiet line, the profile link). OpenAlex citation counts are left out.
 *
 * Tile templates step 3 (2026-12-04): every view and option draws as on the site, through the
 * shared functions of lib/tile-options.ts (clockModel with data.now, coverView,
 * paperParts, labelOf, liveDotOf, optionOf). Known gaps, by design:
 *   - Works sort "cited": the admin has no citation counts, so the list keeps the newest-first
 *     order (the site sorts by the OpenAlex counts at each publish).
 *   - Featured paper "Cited-by line": no counts here either, so the line does not show.
 *   - Posts language "my": the board lists the Burmese posts (lang "mm") whatever the Burmese
 *     site switch says; the site lists them only while the Burmese site is on.
 * Step 5 (2026-12-04): Three cities, Countdown and Daylight use the same models (citiesModel,
 * countdownModel, daylightModel) at data.now; Cited by sums the counts of the last site build
 * (data.citations, GET /api/citations), so the board shows the number the site showed then.
 * Working hours (2026-12-04): workModel at data.now with the live now.json day plan (2026-12-07), the same state, texts and bar as the site.
 * Based in (2026-12-05): Working hours and an Automatic Clock take the place of data.settings
 * (based_in) at data.now (lib/based-in.ts basedIn), so the board shows the move on its date.
 * Oslo feeds (2026-12-04): Top artist uses the site's model (lib/live-tiles.ts topArtistModel) on
 * now.json; Reading takes its `sources` (manga, books, audiobooks), the kind mark before each
 * title (a corner badge in the Strip view), the kind label with one item shown
 * (readingLabel) and the cover rule (an item without a cover is a text row; a cover view with one
 * draws as a List).
 * Red dot (2026-12-04, decisions "Red dot"): LiveDot draws the site's LiveDot.astro markup; the
 * dot shows by lib/live-dot.ts liveNow at data.now (a song playing, at work, activity in the last
 * 24 hours, a song played today, the Countdown day). Listening says "Playing" as the site does.
 *
 * Keep in step with the .astro components: a markup change there needs the same change here.
 */
import type { JSX } from "preact";
import { memo } from "preact/compat";
import {
  FLAP_NUMBER_MAX, FLAP_TEXT_MAX, META_BUDGET, bigCoverCounts, cutWords, featuredWork,
  listPlan, paperHeadline, photoShape, slotOf, spanOf, tileColour, boardColour, venueLine, type LayoutName, type Place,
} from "@site/lib/tiles";
import { escHtml, hintHtml, plainMd, textBodyHtml, textParts, withCount } from "@site/lib/text-tile";
import { tileText } from "@site/lib/tile-i18n";
import { SYLLABLE_BOUNDARY } from "@site/lib/reading";
import { fmtDate, listed } from "@site/lib/posts";
import { UNSPLASH_USER, monthOf, pickUrl, printOf, unsplashPhotoId, unsplashUser } from "@site/lib/unsplash-pick";
import { isPhotoType } from "@site/lib/photo-type";
import type { TileType } from "@site/lib/tile-types";
import type { Site, TileSize } from "@site/lib/pb";
import { TYPE_LABEL as SITE_TYPE_LABEL, isPaper as sitePaper } from "@site/lib/work-types";
import { PORTRAITS, portraitInk, portraitPool, portraitStyle, portraitUrl } from "@site/lib/portraits";
import {
  OWNER_OPENALEX, citedLink, citiesModel, clockModel, countdownModel, coverView, daylightModel, labelOf, liveDotOf, optionOf, paperParts, viewOf,
  flapEm, workModel, pageLabel } from "@site/lib/tile-options";
import { KIND_MARK, KIND_NAME, coverViewFor, hasCover, kindOf, readingItems, readingLabel, readingSources, topArtistModel } from "@site/lib/live-tiles";
import { DOT_RULE, LIVE_TEXT, liveNow, playingNow } from "@site/lib/live-dot";
import { duckSrc, nameDuck } from "@site/lib/ducks";
import { CORNER_HIDE, cornerDuck, cornerStyle } from "@site/lib/tile-duck";
import { ROLE_STYLE, lineOf, roleOf } from "@site/lib/name-role";
import { auroraLikely, duckLinkName, packRules, rulePick, storedRules, swapDuck } from "@site/lib/name-rules";
import { basedIn } from "@site/lib/based-in";
import { pb } from "../../pb";
import type { FileRec, PostRec, TileRec, WorkRec } from "../../records";
import type { Feeds, NowData } from "./now";
import { authorshipHtml, authorshipModel, citeYearsHtml, citeYearsModel, collabHtml, collabModel, githubHtml, githubModel, ieltsHtml, ieltsModel } from "@site/lib/hugo-tiles";
import { MLB_TEAMS, airHtml, botsHtml, climatesHtml, kronerHtml, lightsOutHtml, mlbHtml, newPaperHtml, photoReachHtml } from "@site/lib/feed-tiles";
import { packMoves } from "@site/lib/based-in";
import { contactHtml, contactModel, pickOf } from "@site/lib/contact-tile";
import { identityOf } from "@site/lib/contacts";
import { profileAt } from "@site/lib/dated-profile";
import { UNSPLASH_CAPTION, photoMode, photoUrl, randomPick, type UnsplashPhoto } from "./photo";
import {
  auroraHtml, auroraModel, bloodHtml, donationsOf, nextHHtml, nextHModel, ordHtml, placesHtml, placesModel, quackHtml, quackSymbol, quackVariant,
  watchesOf, watchHtml, wordsOf,
} from "@site/lib/tiles-a";
import { renderWithToc } from "@site/lib/markdown-core";
import { citedByHtml, citedByModel, commas, duckHtml, duckModel, nextStopHtml, nextStopModel } from "@site/lib/core-tiles";
import { t as siteT } from "@site/i18n/catalog";
import OWNER from "@site/lib/owner.json";

export type SiteData = {
  works: WorkRec[];
  posts: PostRec[];
  files: FileRec[];
  unsplash: UnsplashPhoto[];
  /** now.json: the live tiles' data */
  live: NowData;
  now: Date;
  /** random picks stay put while the board re-renders */
  seed: number;
  /** step 5: the OpenAlex counts of the last build (GET /api/citations), by DOI, for Cited by */
  citations?: Record<string, number>;
  /** Hugo tiles (2026-12-05): openalex.json years, github.json and the researchers (now.ts loadFeeds) */
  feeds?: Feeds;
  /** step 5: the owner's tiles, for the picker previews (fit.ts starterSettings) */
  tiles?: TileRec[];
  /** more ducks pass: settings.data (duck_rules; based_in for Working hours and an Automatic Clock), for the board's date */
  settings?: Site["settings"];
  /** the board's Burmese preview (2026-12-06): Text tiles draw their Burmese title and text */
  lang?: "en" | "my";
};

/** Duck pass: the same kit variants as the site (lib/ducks.ts), from admin/public/ducks */
const duckUrl = (v: Parameters<typeof duckSrc>[0]) => duckSrc(v, import.meta.env.BASE_URL);

/** The work type labels and the paper rule of the site (lib/work-types.ts). */
const TYPE_LABEL: Readonly<Record<string, string>> = SITE_TYPE_LABEL;
const isPaper = (w: WorkRec) => sitePaper(w);
const hash = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

/** Works as the site lists them after the next publish: not marked for removal, newest first. */
export function siteWorksOf(works: WorkRec[]): WorkRec[] {
  return works.filter((w) => !w.unpublish).sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
}

/** The post cover as a PocketBase file URL (lib/posts coverHref, with the admin's file address). */
function coverUrl(p: PostRec): string {
  const c = String(p.cover ?? "").trim();
  if (!c) return "";
  const images: string[] = p.images ?? [];
  const stored = images.includes(c) ? c : (p.image_names ?? {})[c];
  return stored && images.includes(stored) ? pb.files.getURL(p, stored) : "";
}

function SplitFlap({ value, size = "m", max, attrs }: { value: string | number; size?: "s" | "m" | "l" | "xl"; max?: number; attrs?: Record<string, string> }) {
  const isNum = typeof value === "number";
  const text = isNum ? commas(value) : String(value);
  const limit = max ?? (isNum ? FLAP_NUMBER_MAX : FLAP_TEXT_MAX);
  const plain = text.length > limit;
  const sep = (ch: string) => ch === " " || ch === "," || ch === ":" || ch === ".";
  return (
    <span class={`flap flap--${size}${plain ? " flap--plain" : ""}`} role="img" aria-label={text} style={`--n:${plain ? 1 : text.length}`} {...(attrs ?? {})}>
      {plain ? <span class="c plain" aria-hidden="true">{text}</span>
        : [...text].map((ch) => <span class={`c${sep(ch) ? " sp" : ""}`} aria-hidden="true">{ch}</span>)}
    </span>
  );
}

/** A tile record of type `K` (the board draws the stored tiles and the fillers). */
type TileRecOf<K extends TileType> = TileRec & { type: K };
/** What a body draws: the tile, its size in this layout, the layout, the site data. */
type Body<K extends TileType = TileType> = { t: TileRecOf<K>; size: TileSize; which: LayoutName; data: SiteData };

/** The Name tile rule duck, label and link on the board's date, as a date in the owner's base zone
 *  (web/src/lib/name-rules.ts, duck_rules.base; never the rare duck; the aurora only when the live
 *  now.json says likely and the base zone is Norwegian; the weather duck when the live now.json has fresh
 *  weather of the current base city, 2026-12-06). Settings not loaded (yet): none,
 *  not the seed rules the owner may have emptied. */
export function boardNameRule(data: Pick<SiteData, "settings" | "now"> & { live?: SiteData["live"] }): [string, string, string] {
  const now = data.now ?? new Date();
  return data.settings ? rulePick(packRules(storedRules(data.settings), undefined, now).packed, now, 1, auroraLikely(data.live), data.live) : ["", "", ""];
}

/** The Name tile duck file on the board's date: the filled rule duck, else the line duck in the tile's colour. */
export function boardNameDuck(colour: string, data: Pick<SiteData, "settings" | "now"> & { live?: SiteData["live"] }): string {
  return swapDuck(duckUrl(nameDuck(colour)), boardNameRule(data)[0]);
}

function Name({ t, data }: Body<"Name">) {
  const s = t.settings ?? {};
  const words = String(s.name ?? OWNER.name).split(/\s+/);
  const [rule, label, link] = boardNameRule(data);
  const role = roleOf(s, identityOf(boardProfile(data)));
  return (
    <div class={`name-in${s.show_hint === false ? " no-hint" : ""}${rule ? " duck-rule" : ""}`}>
      {/* a rule link shows as on the site (the duck names it), but the board tile is one button:
          no navigation inside it, so the link is data-duck-link and the title, not an href */}
      <span class={`hide-duck${link ? " has-link" : ""}`} data-duck-label={label || undefined} data-duck-link={link || undefined}
        title={link ? `${duckLinkName(label, rule)}: ${link}` : undefined}><img src={boardNameDuck(tileColour(t), data)} alt="" width={400} height={400} /></span>
      <h1 lang="en">{words.map((w, i) => <>{w}{i < words.length - 1 && <br />}</>)}</h1>
      {lineOf(s) && <p class="line" lang="en">{lineOf(s)}</p>}
      {/* the role line (2026-12-12, lib/name-role.ts): as Name.astro */}
      {role && <p class="line role" lang="en" style={ROLE_STYLE}>{role}</p>}
      {s.show_hint !== false && <p class="hint" lang="en">{label || (s.hint ?? "Something on this page is looking at you.")}</p>}
    </div>
  );
}

function Works({ t, size, which, data }: Body<"Works">) {
  const c = listPlan({ ...t, size }, which);
  // sort "cited": no citation counts in the admin, so newest first (see the file comment)
  const list = siteWorksOf(data.works).filter(isPaper).slice(0, c.n);
  const budget = c.title!;
  const mb = c.meta!;
  const showMeta = optionOf("Works", t.settings, "meta") !== false;
  const venue = (w: WorkRec) => w.venue || TYPE_LABEL[w.type] || "Work";
  const year = (w: WorkRec) => (w.date ? String(w.date).slice(0, 4) : "");
  return (
    <>
      <a class="stretch" href="#"><h2 class="u">{labelOf(t)}</h2></a>
      <ul class={["entries", ...c.cls].join(" ")} style={c.style} data-dn={c.d || undefined} data-pn={c.p || undefined}>
        {list.map((w) => (
          <li>
            <a href="#"><span class="e-title"><span class="cut-d">{cutWords(String(w.title ?? ""), budget.desktop)}</span><span class="cut-p">{cutWords(String(w.title ?? ""), budget.phone)}</span></span></a>
            {showMeta && <span class="e-meta"><span class="cut-d">{venueLine(venue(w), year(w), mb.desktop)}</span><span class="cut-p">{venueLine(venue(w), year(w), mb.phone)}</span></span>}
          </li>
        ))}
      </ul>
    </>
  );
}

function Posts({ t, size, which, data }: Body<"Posts">) {
  const c = listPlan({ ...t, size }, which);
  const my = optionOf("Posts", t.settings, "lang") === "my";
  const list = listed({ posts: data.posts.filter((p) => !p.unpublish) }, my ? "mm" : "en").slice(0, c.n);
  const budget = c.title!;
  const showMeta = optionOf("Posts", t.settings, "meta") !== false;
  return (
    <>
      <a class="stretch" href="#"><h2 class="u">{labelOf(t)}</h2></a>
      <ul lang={my ? "my" : undefined} class={["entries", ...c.cls].join(" ")} style={c.style} data-dn={c.d || undefined} data-pn={c.p || undefined}>
        {list.map((p) => {
          const cover = coverUrl(p);
          const title = String(p.short_title || p.title || "");
          return (
            <li class={cover ? "has-cover" : undefined}>
              <div class="e-row">
                {cover && <a class="e-thumb" href="#"><img src={cover} alt="" width={52} height={40} /></a>}
                <div class="e-text">
                  <a href="#"><span class="e-title"><span class="cut-d">{cutWords(title, cover ? Math.floor(budget.desktop * 0.78) : budget.desktop)}</span><span class="cut-p">{cutWords(title, budget.phone)}</span></span></a>
                  {showMeta && <span class="e-meta">{fmtDate(p.date ?? null)}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function FeaturedPaper({ t, size, data }: Body<"FeaturedPaper">) {
  const w = featuredWork(t, siteWorksOf(data.works));
  if (!w) return <span class="k">{labelOf(t)}</span>;
  const year = w.date ? String(w.date).slice(0, 4) : "";
  const journal = w.venue || TYPE_LABEL[w.type] || "Work";
  const vb = META_BUDGET.FeaturedPaper[size as "small"]!;
  const f = w.facts;
  // the cited-by line needs OpenAlex counts, which the admin has not: it does not show here
  const parts = paperParts(t.settings, size);
  const facts = !parts.facts || !f || !Array.isArray(f.show) ? []
    : f.show.slice(0, 2).flatMap((k) => (f[k]?.value ? [{ value: commas(f[k].value), label: f[k].label ?? "" }] : []));
  return (
    <>
      <span class="k">{labelOf(t)}</span>
      <a class="stretch" href="#"><h2 class="fp-head">{paperHeadline(t, w)}</h2></a>
      <span class="sub fp-venue">{size === "small" ? year : <><span class="cut-d">{venueLine(journal, year, vb.desktop)}</span><span class="cut-p">{venueLine(journal, year, vb.phone)}</span></>}</span>
      {facts.length > 0 && <dl class="fp-facts">{facts.map((x) => <div><dt>{x.label}</dt><dd>{x.value}</dd></div>)}</dl>}
      {(size === "tall" || size === "large") && <span class="fp-read">Read the paper →</span>}
    </>
  );
}

/** The red dot (decisions "Red dot"; the site's LiveDot.astro): hidden while the rule says no. */
function LiveDot({ t, data }: { t: Body["t"]; data: SiteData }) {
  if (!liveDotOf(t)) return null;
  const on = liveNow(t, data.live, data.now);
  return (
    <span class="live-now" data-live-dot={DOT_RULE[t.type]} hidden={!on}>
      <span class="live" aria-hidden="true" /><span class="sr-only">{LIVE_TEXT}</span>
    </span>
  );
}

// Next stop (streamline Phase 6): the site's markup (lib/core-tiles.ts) at the board's date
const NextStop = ({ t, size, data }: Body<"NextStop">) =>
  <Html html={nextStopHtml(nextStopModel(t.settings, data.now), { label: labelOf(t), size })} />;

function WorkingOn({ t, size }: Body<"WorkingOn">) {
  const s = t.settings ?? {};
  const plain = viewOf(t.type, s) === "plain";
  const text = s.text ? String(s.text) : "";
  return (
    <>
      <span class="k">{labelOf(t)}</span>
      {text && (plain
        ? <span class="wo-plain" style={`--n:${Math.max(4, text.length)}`}>{text}</span>
        : <SplitFlap value={text} size={size === "wide" ? "xl" : "l"} />)}
      {s.detail && (s.href ? <a class="stretch" href="#"><h2 class="detail">{s.detail}</h2></a> : <h2 class="detail">{s.detail}</h2>)}
      {s.status && <span class="status">{s.status}</span>}
    </>
  );
}

function Clock({ t, size, data }: Body<"Clock">) {
  const c = clockModel(t.settings, data.now, "en", pageLabel(t, "en"), basedIn(data.settings, data.now));
  return (
    <div class={`clock v-${c.view}`} data-tz={c.tz}>
      {c.label && <span class="k">{c.label}</span>}
      {c.view === "flap"
        ? <SplitFlap value={c.time} max={8} size={size === "small" ? "l" : "xl"} />
        : <span class="clock-t" style={`--n:${c.time.length}`}>{c.time}</span>}
      {c.date && <span class="status clock-date">{c.date}</span>}
      {c.offset && <span class="status clock-off">{c.offset.text}</span>}
    </div>
  );
}

function Listening({ t, data }: Body<"Listening">) {
  const d = data.live.listening?.data;
  const artist = optionOf("Listening", t.settings, "artist") !== false;
  const statusLine = optionOf("Listening", t.settings, "status_line") !== false;
  const song = d?.track ? (d.artist && artist ? `${d.track}, ${d.artist}` : d.track) : "";
  return (
    <>
    <i class="zz" aria-hidden="true" />
    <div class="listen" data-artist={artist ? undefined : "0"}>
      <span class="k"><LiveDot t={t} data={data} />{labelOf(t)}</span>
      <a class="stretch song" href="#"><span class={`song-t${song ? "" : " quiet"}`}>{song || "Quiet for now."}</span></a>
      {statusLine && <span class="status">{song ? (playingNow(data.live, data.now.getTime()) ? "Playing" : "Last played") : ""}</span>}
    </div>
    </>
  );
}

// Duck (streamline Phase 6): the site's markup (lib/core-tiles.ts); the About link stays on the board ("#")
const Duck = ({ t, size }: Body<"Duck">) =>
  <Html html={duckHtml(duckModel(t, boardColour(t), size, import.meta.env.BASE_URL), { about: { href: "#", label: siteT("en", "name.about") } })} />;

const COVER_KIND: Record<string, { what: string; via: string }> = {
  Watching: { what: "Recently watched", via: "Simkl" },
  Reading: { what: "Manga I read", via: "AniList" },
  Photos: { what: "Latest photos", via: "Unsplash" },
};

function Covers({ t, size, which, data }: Body<"Watching" | "Reading" | "Photos">) {
  const s = t.settings ?? {};
  const k = COVER_KIND[t.type];
  const tt = { ...t, size };
  const photos = t.type === "Photos";
  const view = coverView(t);
  // as Covers.astro: Single one cover; Strip (and Grid on Watching / Reading) by the width; Photos as a List counts as Watching
  const row = (n: { d: number; p: number; n: number }) => ({ ...n, cls: [] as string[], style: `--nd:${n.d || 1};--np:${n.p || 1}` });
  const c = view === "single" ? row({ d: 1, p: 1, n: 1 })
    : view === "strip" || (view === "grid" && !photos) ? row(bigCoverCounts(tt, which))
    : view === "list" && photos ? listPlan({ ...tt, type: "Watching" }, which)
    : listPlan(tt, which);
  const meta = optionOf(t.type, s, "meta") !== false;
  // now.json, as tiles-covers.js fills the list (Photos: the newest Unsplash photos)
  // now.json, as tiles-covers.js fills the list: Reading by its sources; an item without a cover is
  // a text row, and a cover view that would show one is drawn as a List with the List plan
  const raw = photos
    ? data.unsplash.map((ph) => ({ image: pickUrl(ph.raw, 600, 600), title: "", meta: "" }))
    : (t.type === "Watching" ? data.live.watching?.data?.items ?? []
      : readingItems(data.live.reading?.data?.items, readingSources(s)))
      .filter((it) => it && (hasCover(it) || String(it.title ?? "").trim()))
      .map((it) => ({ image: hasCover(it) ? String(it.image) : "", title: it.title ?? "", meta: it.meta ?? "", source: it.source as string | undefined }));
  const reading = t.type === "Reading";
  const shown = coverViewFor(view, raw.slice(0, c.n));
  const plan = shown === view ? c : listPlan(tt, which);
  const items = raw.slice(0, plan.n);
  // the label: with one item shown in this layout, the item's kind (as tiles-covers.js kindLabel)
  const inLayout = Math.min(items.length, Number(which === "phone" ? plan.p : plan.d) || items.length);
  const label = reading ? readingLabel(t, items.slice(0, inLayout)) : labelOf(t);
  const cls = shown === "strip" ? "cov-strip" : shown === "list" ? "cov-posters" : photos ? "cov-photos" : "cov-big";
  return (
    <div class={`cov ${cls} cov-${shown}${meta ? "" : " no-meta"}${items.length ? " is-filled" : ""}`}>
      <span class="k"><LiveDot t={t} data={data} />{label}</span>
      <ul class={["covers", ...plan.cls].join(" ")} hidden={!items.length} data-dn={plan.d || undefined} data-pn={plan.p || undefined} style={plan.style}>
        {items.map((it) => {
          const kind = reading ? kindOf(it) : null;
          return (
            <li class={`${it.image ? "cover" : "cover no-img"}${kind ? ` k-${kind}` : ""}`}>
              <a href="#">
                {kind && <span class="sr-only">{KIND_NAME[kind]}: </span>}
                {it.image && <img src={it.image} alt="" />}
                {kind && it.image && <span class="cov-kind cov-badge" aria-hidden="true" data-mark={KIND_MARK[kind]} />}
                {(it.title || it.meta) && (
                  <span class="cover-text">
                    <span class="cover-title" data-mark={kind ? KIND_MARK[kind] : undefined}>{it.title}</span>
                    <span class="cover-meta">{it.meta}</span>
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ul>
      <a class="cov-src" href="#">{k.what}, on {k.via}</a>
    </div>
  );
}

/** The portrait mask from the admin's copy, and a chosen ink inline (Photo.astro). */
const ptStyle = (name: string, style: Parameters<typeof portraitUrl>[1], ink: ReturnType<typeof portraitInk>) =>
  `--pt:url(${portraitUrl(name, style, ink.dark, import.meta.env.BASE_URL)})${ink.custom ? `;--pt-ink:${ink.ink}` : ""}`;

function Photo({ t, which, data }: Body<"MyPhoto" | "Unsplash">) {
  const s = t.settings ?? {};
  const mode = photoMode(s, t.type);
  const sp = spanOf(t, which);
  const shapeD = photoShape(spanOf(t, "desktop"), "desktop");
  const shapeP = photoShape(spanOf(t, "phone"), "phone");
  // Unsplash (Photo.astro): the owner's photos come from the site build's list; another
  // photographer's profile and a photo that is not among the owner's latest are looked up only
  // at publish, so the board shows the empty frame for them
  const other = mode.random ? unsplashUser(s.user_url) : undefined;
  const otherName = other && other.toLowerCase() !== UNSPLASH_USER ? other : "";
  const oneId = t.type === "Unsplash" && !mode.random ? unsplashPhotoId(s.photo_url) : undefined;
  const pick = mode.random && !otherName ? randomPick(data.unsplash, which === "phone" ? shapeP : shapeD, data.seed + hash(t.id), mode.instant)
    : oneId ? data.unsplash.find((ph) => ph.href.endsWith(`/${oneId}`) || ph.href.endsWith(`-${oneId}`)) : undefined;
  // portrait art (Photo.astro): a portrait of the tile's shape, one per board visit as the site picks one per page load
  const ptPool = mode.portrait ? portraitPool(PORTRAITS, printOf(which === "phone" ? shapeP : shapeD)) : [];
  const ptName = ptPool.length ? ptPool[Math.abs(data.seed + hash(t.id)) % ptPool.length].name : "";
  const pt = ptName ? <div class={`${mode.instant ? "ph-img " : ""}ph-pt${mode.instant ? "" : " ph-pt-bleed"}`} role="img" aria-label={`Engraved portrait of ${OWNER.name}`}
    style={ptStyle(ptName, portraitStyle(slotOf(t, which).size), portraitInk(boardColour(t), s.ink, mode.instant))} /> : null;
  const boxW = which === "phone" ? (sp.w / 2) * 780 : (sp.w / 12) * 1920;
  const boxH = which === "phone" ? (sp.h / 2) * 380 : (sp.h / 2) * 360;
  const src = t.type === "Unsplash" ? (pick ? pickUrl(pick.raw, boxW, boxH) : "") : mode.portrait ? "" : photoUrl(s.src, data.files);
  const caption = otherName ? `Photo by @${otherName} on Unsplash` : String(s.caption ?? "").trim() || (pick ? UNSPLASH_CAPTION : "");
  const focus = /^[0-9.]+% [0-9.]+%$/.test(String(s.focus ?? "").trim()) ? String(s.focus).trim() : "50% 50%";
  const tint = s.tint === "navy";
  const strength = tint && (s.tint_strength === "strong" || s.tint_strength === "texture") ? s.tint_strength : "";
  if (mode.instant) {
    return (
      <figure class={`ph-frame ph-od-${shapeD} ph-op-${shapeP}`}>
        <div class="ph-grid">
          <div class={`ph-window${pt ? " ph-pt-win" : ""}`}>{pt}{src && <img class="ph-img" src={src} alt="" style={`object-position:${focus}`} />}</div>
          {(caption || pick) && (
            <figcaption class="ph-note">
              {caption && <span class={t.type === "Unsplash" && !otherName ? "ph-u" : undefined}>{caption}</span>}
              {pick && mode.random && <span class="ph-date">{monthOf(pick.date)}</span>}
            </figcaption>
          )}
        </div>
      </figure>
    );
  }
  return (
    <>
      {pt}
      {src && <img class={`ph-img ph-bleed${tint ? ` ph-tint${strength ? ` ph-tint-${strength}` : ""}` : ""}`} src={src} alt="" style={`object-position:${focus}`} />}
      {caption && <p class="ph-cap"><span class={t.type === "Unsplash" && !otherName ? "ph-u" : undefined}>{caption}</span></p>}
    </>
  );
}

/** The board's Burmese preview: U+200B at the syllable breaks, as the site build adds them (lib/burmese.ts; no nowrap spans here). */
const mmBreaks = (x: string) => (/[\u1000-\u109F]/.test(x) ? x.replace(SYLLABLE_BOUNDARY, "\u200B") : x);

function Text({ t, data }: Body<"Text">) {
  const s = t.settings ?? {};
  const my = data.lang === "my";
  const parts0 = my ? textParts(s, "my", tileText(t, "mm")) : textParts(s, "en");
  if (parts0.empty) return null;
  const parts = my ? { ...parts0, title: mmBreaks(parts0.title), text: mmBreaks(parts0.text) } : parts0;
  const works = siteWorksOf(data.works);
  let text = parts.text;
  let feedLine = "";
  let more: { text: string; link: boolean } | undefined;
  if (parts.feed === "works") {
    text = withCount(text, works.length);
    const w = s.more === "none" ? undefined : featuredWork(t, works) ?? works.find((x) => x.type === "journal");
    if (w) more = { text: `${String(s.more ?? "").trim() || "Featured"}: ${paperHeadline(t, w)}`, link: true };
  } else if (parts.feed === "posts") {
    const p = listed({ posts: data.posts.filter((x) => !x.unpublish) }, "en")[0];
    if (p) { feedLine = p.title; more = { text: fmtDate(p.date), link: false }; }
  }
  // links as Text.astro draws them (lib/text-tile.ts textParts: no link inside a link)
  const stretchTitle = !!parts.tileLink && !!parts.title;
  const stretchText = !!parts.tileLink && !parts.title;
  const titleA = stretchTitle ? parts.tileLink : parts.titleLink;
  const textA = stretchText ? parts.tileLink : parts.textLink;
  const heading = optionOf("Text", s, "heading");
  const centre = optionOf("Text", s, "align") === "centre";
  const valign = optionOf("Text", s, "valign");
  // Text.astro: "{count}" in the title with the Works line; style "number" draws the title as a figure
  const titleText = parts.feed === "works" ? withCount(parts.title, works.length) : parts.title;
  const number = optionOf("Text", s, "style") === "number" && !!titleText;
  const label = number && stretchTitle && text && !feedLine ? plainMd(text) : "";
  // the body as the site writes it (lib/text-tile.ts textBodyHtml): the text with its ghost copy
  const body = textBodyHtml({
    text, mdLinks: parts.mdLinks, feedLine: feedLine ? { href: "#", text: feedLine } : undefined, hidden: !!label,
    link: textA ? { href: "#", external: false, hint: textA.hint, stretch: stretchText } : undefined,
  });
  const txCls = ["tx", heading === "small" && "tx-h-small", heading === "big" && "tx-h-big", centre && "tx-centre",
    valign === "top" && "tx-v-top", valign === "bottom" && "tx-v-bottom"].filter(Boolean).join(" ");
  // one string, so the body is a real sibling of the title (the site CSS uses .tx-title + .tx-b)
  const e = escHtml;
  const tag = number ? "p" : "h2";
  const title = !titleText ? "" : `<${tag} class="${number ? "tx-fig" : "tx-title"}${parts.titleLink ? " tx-has-link" : ""}"${parts.titleLang ? ` lang="${parts.titleLang}"` : ""}>${titleA
    ? `<a class="${stretchTitle ? "stretch" : "tx-link"}" href="#">${hintHtml(titleA.hint)}<span class="sign">${e(titleText)}</span>${label ? `<span class="sr-only"> ${e(label)}</span>` : ""}</a>`
    : e(titleText)}</${tag}>`;
  const tail = !more ? "" : `<p class="tx-more">${more.link ? `<a class="above" href="#">${e(more.text)}</a>` : e(more.text)}</p>`;
  return <div class={txCls} lang={my ? "my" : undefined} dangerouslySetInnerHTML={{ __html: title + body + tail }} />;
}

function Cities({ t, data }: Body<"Cities">) {
  const c = citiesModel(t.settings, data.now, "en", pageLabel(t, "en"));
  return (
    <div class={`cities v-${c.view}`}>
      <span class="k">{c.label}</span>
      <ul class="ct-rows" style={`--rows:${c.rows.length}`}>
        {c.rows.map((r) => (
          <li class="ct-row" data-tz={r.tz}>
            <span class="ct-city"><span class="ct-name" lang="en">{r.name}</span>{c.offsets && <span class="ct-utc">{r.utc}</span>}</span>
            {c.view === "flap"
              ? <SplitFlap value={r.time} max={8} size="xl" />
              : <span class="ct-t" style={`--n:${r.time.length}`}>{r.time}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Countdown({ t, size, data }: Body<"Countdown">) {
  const c = countdownModel(t.settings, data.now, "en", pageLabel(t, "en"));
  return (
    <>
      <span class="k"><LiveDot t={t} data={data} />{c.label}</span>
      {c.state === "none"
        ? <span class="cd-none">No date yet.</span>
        : <SplitFlap value={c.value} max={12} size={size === "small" ? "l" : "xl"} />}
      {(c.state === "before" || (c.state === "after" && c.countSub)) && <span class="status cd-sub">{c.sub}</span>}
    </>
  );
}

function Daylight({ t, size, data }: Body<"Daylight">) {
  const d = daylightModel(t.settings, data.now, "en", pageLabel(t, "en"));
  const polar = d.kind !== "normal";
  return (
    <div class={`dl v-${d.view}`} data-tz={d.tz}>
      <span class="k">{d.label}</span>
      <span class="dl-len" hidden={polar}><SplitFlap value={d.length || "0H 00M"} max={8} size={size === "small" ? "l" : "xl"} /></span>
      <span class="dl-polar" hidden={!polar} style={`--n:${Math.max(d.polar.length, 15)}`}>{d.polar}</span>
      <span class="status dl-times" hidden={polar}><span class="dl-t">Sunrise <span>{d.rise}</span></span> <span class="dl-t">Sunset <span>{d.set}</span></span></span>
      {d.view === "bar" && (
        <span class="dl-bar" aria-hidden="true">{d.bar.map((b) => <span class="dl-seg" style={`left:${b.from}%;width:${Math.max(0, b.to - b.from)}%`} />)}</span>
      )}
    </div>
  );
}

// Cited by (streamline Phase 6): the site's markup (lib/core-tiles.ts) on the counts of the last site build
// (data.citations) and the known OpenAlex author page; the link stays on the board ("#")
const CitedBy = ({ t, size, data }: Body<"CitedBy">) =>
  <Html html={citedByHtml(citedByModel(siteWorksOf(data.works), data.citations ?? {}, t.settings),
    { label: labelOf(t), link: { ...citedLink(t.settings, OWNER_OPENALEX), href: "#" }, size })} />;

function WorkHours({ t, data }: Body<"WorkHours">) {
  // the site's model: the day plan of the live now.json (`work`, public/js/work-plan.js); none: the clock only
  const m = workModel(t.settings, data.now, "en", pageLabel(t, "en"), basedIn(data.settings, data.now), data.live);
  const w = m.w;
  const span = (s: { from: number; to: number }) => `left:${s.from}%;width:${Math.max(0, s.to - s.from)}%`;
  const clock = m.view === "clock";
  return (
    <div class={`wh v-${m.view} s-${w?.state ?? "none"}${w ? "" : " no-plan"}`} data-tz={m.tz} style={clock ? `--whc-n:${m.time.length};--whc-em:${flapEm(m.time)}` : undefined}>
      <span class="k"><LiveDot t={t} data={data} />{m.label}</span>
      {clock ? (
        <span class="whc-main">
          <SplitFlap value={m.time} max={8} size="xl" attrs={{ "aria-hidden": "true" }} />
          <span class="whc-side" aria-hidden="true">
            <span class="wh-st">{w?.status ?? ""}</span>
            <span class="wh-next" hidden={!w?.next}>{w?.next ?? ""}</span>
          </span>
        </span>
      ) : (
        <>
          <span class="wh-st" style={`--n:${Math.max((w?.status ?? "").length, 9)}`}>{w?.status ?? ""}</span>
          <span class="status wh-meta"><span class="wh-time">{m.time}</span><span class="wh-next" hidden={!w?.next}>{w?.next ?? ""}</span></span>
        </>
      )}
      {w && (!clock || m.dayBar) && (
        <span class="wh-bar" aria-hidden="true">
          <span class="wh-track">
            <span class="wh-pass" style={`width:${w.bar.now}%`} />
            {w.bar.win.map((s) => <span class="wh-win" style={span(s)} />)}
            {w.bar.brk.map((s) => <span class="wh-brk" style={span(s)} />)}
            {w.bar.ticks.map((x) => <span class="wh-tick" style={`left:${x}%`} />)}
            {w.bar.marks.map((x) => <span class="wh-mark" style={`left:${x}%`} />)}
            <span class="wh-now" style={`left:${w.bar.now}%`} />
          </span>
          {!clock && <span class="wh-labels">{w.bar.labels.map((l) => <span class={`wh-l${l.edge ? ` at-${l.edge}` : ""}`} style={`left:${l.at}%`}>{l.text}</span>)}</span>}
        </span>
      )}
    </div>
  );
}

function TopArtist({ t, size, data }: Body<"TopArtist">) {
  const m = topArtistModel(t.settings, data.live, "en", pageLabel(t, "en"));
  const top = m.rows[0];
  const photo = m.image && size !== "small" && size !== "tall" && top?.image;
  return (
    <>
    <i class="zz" aria-hidden="true" />
    <div class={`ta v-${m.view}${top ? "" : " is-empty"}`}>
      <span class="k"><LiveDot t={t} data={data} />{m.label}</span>
      {m.view === "single" ? (
        <div class="ta-one" hidden={!top}>
          {photo && <img class="ta-img" src={top!.image} alt="" width={300} height={300} />}
          <span class="ta-who">
            <a class="stretch ta-name" href="#">
              {m.flap ? <SplitFlap value={top?.name ?? ""} max={12} size={size === "small" ? "m" : "l"} />
                : <span class="ta-big">{top?.name ?? ""}</span>}
            </a>
            {m.count && <span class="status ta-plays">{top?.plays ?? ""}</span>}
          </span>
        </div>
      ) : (
        <ol class="ta-list">
          {m.rows.map((r) => (
            <li><a href="#"><span class="ta-name">{r.name}</span>
              {m.count && <span class="ta-plays">{r.plays.split(" ")[0]}<span class="ta-unit"> {r.plays.split(" ")[1]}</span></span>}</a></li>
          ))}
        </ol>
      )}
      <span class="ta-quiet" hidden={!!top}>Quiet for now.</span>
    </div>
    </>
  );
}

// Hugo tiles (2026-12-05): the site's own markup (lib/hugo-tiles.ts), so the board draws what the build draws
const Html = ({ html }: { html: string }) => <div style="display:contents" dangerouslySetInnerHTML={{ __html: html }} />;
const GH_COUNT: Record<string, Record<string, number>> = { phone: { small: 2, wide: 2, tall: 4, large: 5 }, desktop: { small: 2, wide: 3, tall: 5, large: 7 } }; // GitHub.astro COUNT

function Authorship({ t, size, data }: Body<"Authorship">) {
  const works = siteWorksOf(data.works).filter((w) => optionOf("Authorship", t.settings, "scope") !== "papers" || isPaper(w));
  return <Html html={authorshipHtml(authorshipModel(works), { label: labelOf(t), href: "#", size })} />;
}

function CiteYears({ t, data }: Body<"CiteYears">) {
  const m = citeYearsModel(data.feeds?.openalex ?? null, String(optionOf("CiteYears", t.settings, "span")), data.now.getUTCFullYear());
  const id = data.feeds?.openalex?.author_id ?? "";
  const link = citedLink(t.settings, /^A\d+$/.test(id) ? `https://openalex.org/authors/${id}` : OWNER_OPENALEX);
  return <Html html={citeYearsHtml(m, { label: labelOf(t), href: "#", dest: link.dest })} />;
}

function Ielts({ t, data }: Body<"Ielts">) {
  return <Html html={ieltsHtml(ieltsModel(data.settings?.ielts?.sittings), { label: labelOf(t) })} />;
}

function GitHub({ t, size, which, data }: Body<"GitHub">) {
  const m = githubModel(data.feeds?.github ?? null, data.settings?.github_repository?.groups, {
    show: viewOf("GitHub", t.settings), repo: String(optionOf("GitHub", t.settings, "repo") ?? ""),
    latestBy: String(optionOf("GitHub", t.settings, "latest_by")), count: GH_COUNT[which === "phone" ? "phone" : "desktop"][size] ?? 2,
  });
  return <Html html={githubHtml(m, { label: labelOf(t), size })} />;
}

function Collab({ t, size, data }: Body<"Collab">) {
  return <Html html={collabHtml(collabModel(siteWorksOf(data.works), data.feeds?.researchers ?? []), { label: labelOf(t), href: "#", size })} />;
}

// Tiles A (2026-12-05, plan 2026-12-05-tiles-a): the site's markup (lib/tiles-a.ts). Scripts do not run on the
// board, so it shows the build's pick of the board's date. Pages (Blood, About) come from now.ts loadFeeds.
const quackSvgs = import.meta.glob<string>("@site/assets/quack/*.svg", { query: "?raw", import: "default", eager: true });
const pageOf = (data: SiteData, url: string) => (data.feeds?.pages ?? []).find((p) => p.url === url);

function Aurora({ t, data }: Body<"Aurora">) {
  return <Html html={auroraHtml(auroraModel(data.live.aurora, data.settings, data.now), { label: labelOf(t) })} />;
}

function Blood({ t, data }: Body<"Blood">) {
  return <Html html={bloodHtml(donationsOf(data.feeds?.pages), data.now, { label: labelOf(t), href: "#" })} />;
}

function NextH({ t, size, data }: Body<"NextH">) {
  const counts = data.citations && Object.keys(data.citations).length ? Object.values(data.citations) : null;
  return <Html html={nextHHtml(nextHModel(counts), { label: labelOf(t), size })} />;
}

function Watch({ t, size, data }: Body<"Watch">) {
  return <Html html={watchHtml(watchesOf(data.settings), data.now, { label: labelOf(t), size })} />;
}

function Ord({ t, size, data }: Body<"Ord">) {
  return <Html html={ordHtml(wordsOf(data.settings), data.now, { label: labelOf(t), size })} />;
}

function Places({ t, data }: Body<"Places">) {
  const about = pageOf(data, "/about/");
  const m = placesModel(about ? renderWithToc(String(about.body ?? ""), {}).headings : [], about?.data?.timeline, data.now);
  return <Html html={placesHtml(m, { label: labelOf(t) })} />;
}

function Quack({ t }: Body<"Quack">) {
  const variant = quackVariant(boardColour(t));
  const svg = Object.entries(quackSvgs).find(([k]) => k.endsWith(`/${variant}.svg`))?.[1] ?? "";
  return <Html html={quackHtml({ label: labelOf(t), href: `#qk-${variant}-${t.id}`, symbol: svg ? quackSymbol(svg, `${variant}-${t.id}`) : "", url: "", valign: optionOf("Quack", t.settings, "valign") })} />;
}
// Tiles B (2026-12-05): the site's markup (lib/feed-tiles.ts) on /api/now at the board's date
const baseOf = (data: SiteData) => { const p = basedIn(data.settings, data.now); return { zone: p.zone, city: p.city, moves: packMoves(data.settings, data.now) || undefined }; };
const fo = (t: TileRec, data: SiteData, size: string, vars?: Record<string, string>) => ({ label: labelOf(t, "en", vars), at: data.now, size });
const Climates = ({ t, size, data }: Body<"Climates">) => <Html html={climatesHtml(data.live, fo(t, data, size))} />;
const LightsOut = ({ t, size, data }: Body<"LightsOut">) =>
  <Html html={lightsOutHtml(data.live, { ...fo(t, data, size), base: baseOf(data), local: optionOf("LightsOut", t.settings, "time") !== "base" })} />;
function MlbTeam({ t, size, data }: Body<"MlbTeam">) {
  const team = String(optionOf("MlbTeam", t.settings, "team"));
  return <Html html={mlbHtml(data.live, { ...fo(t, data, size, { team: MLB_TEAMS[team] ?? team }), team })} />;
}
const Kroner = ({ t, size, data }: Body<"Kroner">) => <Html html={kronerHtml(data.live, fo(t, data, size))} />;
const AirToday = ({ t, size, data }: Body<"AirToday">) => <Html html={airHtml(data.live, { ...fo(t, data, size), base: baseOf(data) })} />;
const PhotoReach = ({ t, size, data }: Body<"PhotoReach">) => <Html html={photoReachHtml(data.live, fo(t, data, size))} />;
const NewPaper = ({ t, size, data }: Body<"NewPaper">) => <Html html={newPaperHtml(data.live, fo(t, data, size))} />;
const Bots = ({ t, size, data }: Body<"Bots">) => <Html html={botsHtml(data.live, fo(t, data, size))} />;

/** The profile's working copy (now.ts loadFeeds) as the site shows it on the board's date (dated roles, lib/dated-profile.ts). */
export const boardProfile = (data: Pick<SiteData, "settings" | "now" | "feeds">) => profileAt(data.feeds?.profile, data.settings, data.now ?? new Date());

// Contact tile (2026-12-07): the site's markup (lib/contact-tile.ts) on the profile of the board's date
const Contact = ({ t, size, which, data }: Body<"Contact">) =>
  <Html html={contactHtml(contactModel(boardProfile(data), pickOf(t.settings, size)), { label: labelOf(t), id: `ct${which[0]}${t.id}` })} />;

// one body per registry type, typed by it: a type with no entry here is a type-check error
const BODIES: { [K in TileType]: (b: Body<K>) => JSX.Element | null } = {
  Name, Works, FeaturedPaper, Posts, NextStop, Clock, Listening, WorkingOn, Duck, Watching: Covers, Reading: Covers, Photos: Covers, MyPhoto: Photo, Unsplash: Photo, Text,
  Cities, Countdown, Daylight, CitedBy, WorkHours, TopArtist, Authorship, CiteYears, Ielts, GitHub, Collab,
  Aurora, Blood, NextH, Watch, Ord, Places, Quack,
  Climates, LightsOut, MlbTeam, Kroner, AirToday, PhotoReach, NewPaper, Bots,
  Contact,
};

/** The body of a tile of type `K` (a generic function, so `BODIES[t.type]` keeps the link to `t`). */
const bodyOf = <K extends TileType>(t: TileRecOf<K>): ((b: Body<K>) => JSX.Element | null) => BODIES[t.type];

/**
 * One tile as the site draws it in layout `which`, placed on the grid cells of `pl`
 * (the site's placeTiles). Tile.astro classes: sd-<size> or sp-<size>, t-<type>, c-<colour>,
 * the edge classes, and the span variables (--w, --h). The stage iframe is as wide as the
 * layout, so the site CSS of that width applies.
 */
type ViewProps = { t: TileRec; pl: Place; which: LayoutName; rows: number; cols: number; data: SiteData };

/** Draw again only when this tile, its place, the grid size or the site data changed (UX redesign Q1). */
const sameView = (a: ViewProps, b: ViewProps) =>
  a.t === b.t && a.which === b.which && a.rows === b.rows && a.cols === b.cols && a.data === b.data &&
  a.pl.row === b.pl.row && a.pl.col === b.pl.col && a.pl.w === b.pl.w && a.pl.h === b.pl.h;

export const TileView = memo(TileViewNow, sameView);

function TileViewNow({ t, pl, which, rows, cols, data }: ViewProps) {
  const Body = bodyOf(t);
  const size = slotOf(t, which).size;
  const colour = boardColour(t);
  const n = which === "phone" ? 2 : 4;
  const edges = [pl.col === 0 && `edge-l-${n}`, pl.col + pl.w >= cols && `edge-r-${n}`, pl.row + pl.h >= rows && `edge-b-${n}`];
  const cls = ["tile", `${which === "phone" ? "sp" : "sd"}-${size}`, `t-${t.type}`, isPhotoType(t.type) && "t-Photo", `c-${colour}`, ...edges, t.settings?.filler !== undefined && "filler"];
  const sp = spanOf(t, which);
  return (
    <div
      class={cls.filter(Boolean).join(" ")}
      data-tile-id={t.id}
      style={`--w:${sp.w};--h:${sp.h};grid-row:${pl.row + 1} / span ${pl.h};grid-column:${pl.col + 1} / span ${pl.w}`}
    >
      <div class={`lay s-${size}`}>{Body && <Body t={t} size={size} which={which} data={data} />}<CornerDuck t={t} colour={colour} data={data} /></div>
    </div>
  );
}

/** Tile duck option (2026-12-04): the site's corner duck (components/tiles/TileDuck.astro). */
function CornerDuck({ t, colour, data }: { t: TileRec; colour: string; data: SiteData }) {
  const d = cornerDuck(t, colour, import.meta.env.BASE_URL, basedIn(data.settings, data.now));
  return d ? <><img class="tduck" src={d.src} alt="" width={64} height={64} style={cornerStyle(d.tint)} /><style>{CORNER_HIDE}</style></> : null;
}
