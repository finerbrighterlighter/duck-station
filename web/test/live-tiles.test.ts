// @vitest-environment jsdom
/**
 * Live tiles from the oslo feeds (2026-12-04): Top artist, and Reading with manga, books and
 * audiobooks in one list (kind marks, kind label with one item, sources checkboxes). The models of src/lib/live-tiles.ts (site and admin) against the browser runtime
 * (tiles-runtime.js, tiles-covers.js): same rows, same texts. The cover rule: an item without a
 * cover has no <img>, and a Grid, Single big or Strip tile that would show one is drawn as a List.
 * The built tiles, their overflow check and their colours are on the boards of tile-views.test.ts
 * and a11y-colours.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import registry from "../src/components/tiles/registry.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore no types (fontkitten: the font reader Astro uses; reads woff2)
import { create } from "fontkitten";
import {
  KIND_LABEL, KIND_MARK, KIND_NAME, coverViewFor, hasCover, kindOf, playsText, readingItems, readingLabel, readingSources,
  sourcesName, topArtistModel, topArtistRows,
} from "../src/lib/live-tiles";
import { optionErrors, optionOf, schemaOf } from "../src/lib/tile-options";
import OWNER from "../src/lib/owner.json";
// @ts-ignore plain JS modules served from /js/
import * as rt from "../public/js/tiles-runtime.js";
// @ts-ignore
import * as cov from "../public/js/tiles-covers.js";

const AT = new Date("2026-12-04T05:00:00Z");
const NOW = {
  top_artists: { ok: true, fetched_at: "2026-12-04T05:00:00Z", data: {
    source: "koito", href: "https://music.htunteza.com",
    week: [
      { name: "QWER", count: 40, href: "https://music.htunteza.com/artist/16", image: "https://music.htunteza.com/image/a/300x300.webp" },
      { name: "HANRORO", count: 1, href: "https://music.htunteza.com/artist/17" },
      { name: "Creepy Nuts", count: 1204, href: "javascript:alert(1)", image: "http://insecure.example/x.jpg" },
      { name: " ", count: 3 },
    ],
    month: [{ name: "Ado", count: 45, href: "https://music.htunteza.com/artist/21" }],
    year: [],
  } },
  reading: { ok: true, fetched_at: "2026-12-04T05:00:00Z", data: { items: [
    { source: "book", href: "", image: "", alt: "Cover: Tokyo Dreaming", title: "Tokyo Dreaming", meta: "35 % · Emiko Jean", at: "2026-12-04T04:00:00Z" },
    { source: "audiobook", href: "", image: "https://covers.openlibrary.org/b/id/3-M.jpg?default=false", alt: "Cover: Joe Country", title: "Joe Country", meta: "45 % listened · Mick Herron", at: "2026-12-04T03:00:00Z" },
    { source: "audiobook", href: "", image: "", alt: "Cover: Dead Lions", title: "Dead Lions", meta: "3 % listened · Mick Herron", at: "2026-12-03T20:00:00Z" },
    { source: "anilist", href: "https://anilist.co/manga/1", image: "https://s4.anilist.co/1.jpg", alt: "Cover: One Piece", title: "One Piece", meta: "Chapter 1201", at: "2026-12-03T14:20:18Z" },
    { source: "book", href: "https://hardcover.app/books/mickey7", image: "https://covers.openlibrary.org/b/id/2-M.jpg?default=false", alt: "Cover: Mickey7", title: "Mickey7", meta: "1 % · Edward Ashton", at: "2026-11-27T11:35:01Z" },
    { href: "https://anilist.co/manga/2", image: "https://s4.anilist.co/2.jpg", alt: "Cover: Old", title: "Old", meta: "Chapter 3" },
  ] } },
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  rt.stop();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("registry and options", () => {
  it("Top artist: sizes, views, defaults; Reading has the sources checkboxes; no Audiobook template", () => {
    const reg = registry as Record<string, any>;
    expect(reg.TopArtist.sizes).toEqual(["small", "wide", "tall", "large"]);
    expect(reg.Audiobook).toBeUndefined();
    expect(schemaOf("TopArtist").map((o) => o.key)).toEqual(["view", "period", "length", "count", "flap", "image", "label", "live_dot", "duck", "duck_variant"]);
    const src = schemaOf("Reading").find((o) => o.key === "sources")!;
    expect([src.kind, src.default, src.options!.map((c) => c.value)]).toEqual(["checks", ["manga", "books", "audiobooks"], ["manga", "books", "audiobooks"]]);
    expect(reg.Reading.defaultLabel).toBe("Reading");
    expect(optionErrors("TopArtist", { length: 6 })[0]).toMatch(/Artists in the list: “6” is not a number from 1 to 5/);
    expect(optionErrors("TopArtist", { period: "day" })[0]).toMatch(/Period/);
    // older text values are read as lists, so they are valid
    for (const v of ["both", "manga", "books"]) expect(optionErrors("Reading", { sources: v })).toEqual([]);
    expect(readingSources({ sources: "both" })).toEqual(["manga", "books", "audiobooks"]);
    expect(readingSources({ sources: "books" })).toEqual(["books"]);
    expect(readingSources({})).toEqual(["manga", "books", "audiobooks"]);
    expect(readingSources({ sources: ["audiobooks"] })).toEqual(["audiobooks"]);
    expect(optionErrors("Reading", { sources: [] })[0]).toMatch(/Sources: pick at least one/);
    expect(optionErrors("Reading", { sources: ["films"] })[0]).toMatch(/Sources: “films” is not one of manga, books, audiobooks/);
    expect(readingSources({ sources: [] })).toEqual(["manga", "books", "audiobooks"]); // invalid: the default
    // the default list is a copy: a caller cannot change the schema
    (optionOf("Reading", {}, "sources") as string[]).pop();
    expect(readingSources({})).toHaveLength(3);
  });
});

describe("Top artist model", () => {
  it("default: single, this week, the label names the period, count on", () => {
    const m = topArtistModel({}, NOW);
    expect([m.view, m.period, m.length, m.count, m.flap, m.image]).toEqual(["single", "week", 1, true, false, true]);
    expect(m.label).toBe("Most played this week");
    expect(m.rows).toEqual([{ name: "QWER", count: 40, plays: "40 plays", href: "https://music.htunteza.com/artist/16", image: "https://music.htunteza.com/image/a/300x300.webp" }]);
  });

  it("list of 3: names in order, only https links and images, blank names dropped; a list of 1 is the single view", () => {
    const m = topArtistModel({ view: "list", length: 3, period: "week", count: false }, NOW);
    expect(m.view).toBe("list");
    expect(m.rows.map((r) => [r.name, r.plays, r.href, r.image])).toEqual([
      ["QWER", "40 plays", "https://music.htunteza.com/artist/16", "https://music.htunteza.com/image/a/300x300.webp"],
      ["HANRORO", "1 play", "https://music.htunteza.com/artist/17", ""],
      ["Creepy Nuts", "1,204 plays", "https://music.htunteza.com", ""],
    ]);
    expect(m.count).toBe(false);
    expect(topArtistModel({ view: "list", length: 1 }, NOW).view).toBe("single");
    expect(topArtistModel({ period: "month", label: "Top of the {period}" }, NOW).label).toBe("Top of the month");
    expect(topArtistModel({ period: "year" }, NOW).rows).toEqual([]);
    expect(topArtistModel({}, {}).rows).toEqual([]);
  });

  // playsText and topArtistRows are one implementation (tiles-runtime.js; live-tiles.ts re-exports them)
  it("play counts; a row without a link takes the section's link, else the Koito page (owner.json)", () => {
    expect([0, 1, 2, 1204, 1000000].map(playsText)).toEqual(["0 plays", "1 play", "2 plays", "1,204 plays", "1,000,000 plays"]);
    expect(topArtistRows(NOW, "week", 5).length).toBeGreaterThan(0);
    const doc = (href?: string) => ({ top_artists: { data: { href, week: [{ name: " A ", count: 3, href: "http://x" }] } } });
    expect(topArtistRows(doc("https://music.example/"), "week")[0]).toEqual({ name: "A", count: 3, plays: "3 plays", href: "https://music.example/", image: "" });
    expect(topArtistRows(doc(), "week")[0].href).toBe(OWNER.koito);
  });
});

describe("Reading: sources and the merged list", () => {
  it("all three keep the merged order (newest first); each checkbox keeps its kind; older values map", () => {
    const items = NOW.reading.data.items;
    const titles = (l: any[]) => l.map((i) => i.title);
    expect(titles(readingItems(items))).toEqual(["Tokyo Dreaming", "Joe Country", "Dead Lions", "One Piece", "Mickey7", "Old"]);
    expect(titles(readingItems(items, ["manga"]))).toEqual(["One Piece", "Old"]);
    expect(titles(readingItems(items, ["books"]))).toEqual(["Tokyo Dreaming", "Mickey7"]);
    expect(titles(readingItems(items, ["audiobooks"]))).toEqual(["Joe Country", "Dead Lions"]);
    expect(titles(readingItems(items, ["books", "audiobooks"]))).toEqual(["Tokyo Dreaming", "Joe Country", "Dead Lions", "Mickey7"]);
    expect(titles(readingItems(items, "both"))).toEqual(titles(readingItems(items)));
    expect(titles(readingItems(items, "books"))).toEqual(["Tokyo Dreaming", "Mickey7"]);
    // readingItems is one implementation (tiles-covers.js; live-tiles.ts re-exports it): a text value is a comma list
    expect(titles(readingItems(items, "books,audiobooks"))).toEqual(titles(readingItems(items, ["books", "audiobooks"])));
    expect(cov.sourcesOf("")).toEqual(["manga", "books", "audiobooks"]);
    expect(cov.sourcesOf("books,audiobooks")).toEqual(["books", "audiobooks"]);
    expect(cov.coverItems(NOW, "anilist", ["audiobooks"]).map((i: any) => i.title)).toEqual(["Joe Country", "Dead Lions"]);
    expect(sourcesName(["manga", "books", "audiobooks"])).toBe("Manga, books and audiobooks");
    expect(sourcesName(["audiobooks", "books"])).toBe("Books and audiobooks");
  });

  it("kinds: one text symbol each (not emoji), a name, a label; the runtime's English texts are the catalog's", async () => {
    expect([kindOf({ source: "anilist" }), kindOf({}), kindOf({ source: "book" }), kindOf({ source: "audiobook" })]).toEqual(["manga", "manga", "book", "audiobook"]);
    expect(KIND_MARK).toEqual({ manga: "\u25A4", book: "\u00B6", audiobook: "\u266A" });
    expect(KIND_NAME).toEqual({ manga: "Manga", book: "Book", audiobook: "Audiobook" });
    expect(KIND_LABEL).toEqual({ manga: "Reading manga", book: "Reading", audiobook: "Listening to" });
    expect([cov.KIND_NAME, cov.KIND_LABEL]).toEqual([KIND_NAME, KIND_LABEL]); // KIND_MARK is one constant (tiles-covers.js)
    for (const m of Object.values(KIND_MARK)) {
      expect([...m]).toHaveLength(1); // one code point: none of the three has an emoji form, so no U+FE0E
      expect(/\p{Emoji_Presentation}|\p{Extended_Pictographic}/u.test(m), m).toBe(false);
    }
    // ♪ and ¶ are in the site's own fonts (checked in the woff2 files); ▤ is not, so it comes from the
    // system symbol font (the .cov-kind stack: Apple Symbols, Segoe UI Symbol, Noto Sans Symbols 2)
    for (const file of ["AtkinsonHyperlegibleNext.woff2", "AtkinsonHyperlegibleMono.woff2"]) {
      const f = create(readFileSync(join(__dirname, "..", "public", "fonts", file))) as any;
      expect([KIND_MARK.audiobook, KIND_MARK.book, KIND_MARK.manga].map((m) => f.hasGlyphForCodePoint(m.codePointAt(0)!)), file).toEqual([true, true, false]);
    }
    const font = readFileSync(join(__dirname, "..", "src", "components", "tiles", "Covers.astro"), "utf-8");
    expect(font).toMatch(/\.cov \.cover-title\[data-mark\]::before \{[^}]*content: attr\(data-mark\) \/ "";[^}]*"Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2"/);
    expect(font).toMatch(/\.cov \.cov-kind \{[^}]*"Apple Symbols", "Segoe UI Symbol", "Noto Sans Symbols 2"/);
  });

  it("label with one item: the kind's verb; an owner label wins; more items: the plain label", () => {
    const [book, audio, , manga] = NOW.reading.data.items;
    expect(readingLabel({ settings: {} }, [audio])).toBe("Listening to");
    expect(readingLabel({ settings: {} }, [book])).toBe("Reading");
    expect(readingLabel({ settings: {} }, [manga])).toBe("Reading manga");
    expect(readingLabel({ settings: {} }, [book, audio])).toBe("Reading");
    expect(readingLabel({ settings: { label: "Books" } }, [audio])).toBe("Books");
    expect(readingLabel({ settings: {}, i18n: { mm: { label: "ဖတ်" } } }, [audio], "my")).toBe("ဖတ်");
    expect(readingLabel({ settings: {}, i18n: { mm: { label: "ဖတ်" } } }, [audio], "en")).toBe("Listening to");
  });

  it("cover rule: a cover view with a coverless item becomes a list; covers only keep their view", () => {
    const items = NOW.reading.data.items;
    expect(hasCover(items[0])).toBe(false);
    for (const v of ["grid", "single", "strip"] as const) {
      expect(coverViewFor(v, items)).toBe("list");
      expect(coverViewFor(v, items.filter(hasCover))).toBe(v);
    }
    expect(coverViewFor("list", items)).toBe("list");
  });
});

// ------------------------------------------------------------------ browser rendering

function coverTile(view: string, limit: number, sources = "", kindLabel = true, dn = "", pn = "") {
  const cls = view === "list" ? "cov-posters" : view === "strip" ? "cov-strip" : "cov-big";
  document.body.innerHTML = `<div class="cov ${cls} cov-${view}" data-covers="anilist" data-limit="${limit}"${sources ? ` data-sources="${sources}"` : ""}${kindLabel ? ` data-kind-label="1"` : ""}>
    <span class="k"><span class="live" aria-hidden="true"></span><span data-k-text>Reading</span></span><ul class="covers" data-covers-list${dn ? ` data-dn="${dn}"` : ""}${pn ? ` data-pn="${pn}"` : ""} hidden></ul><a class="cov-src" data-covers-fallback href="#">Fallback</a></div>`;
  return document.querySelector("[data-covers]") as HTMLElement;
}

describe("cover tiles with mixed items", () => {
  it("list: newest first; a coverless book is a text row with no <img>, its title readable; no link without a page", () => {
    const root = coverTile("list", 4);
    expect(cov.loadCover(root, NOW)).toBe(true);
    const lis = [...root.querySelectorAll("li.cover")];
    expect(lis.map((li) => li.querySelector(".cover-title")!.textContent)).toEqual(["Tokyo Dreaming", "Joe Country", "Dead Lions", "One Piece"]);
    expect(lis[0].classList.contains("no-img")).toBe(true);
    expect(lis[0].querySelector("img")).toBeNull();
    expect(lis[0].querySelector("a")).toBeNull();
    expect(lis[0].querySelector(".cover-box")).toBeTruthy();
    expect(lis[0].querySelector(".cover-title")!.getAttribute("aria-hidden")).toBeNull(); // no alt text carries it
    expect(lis[1].querySelector(".cover-title")!.getAttribute("aria-hidden")).toBe("true");
    expect(lis[2].querySelector("img")).toBeNull(); // Dead Lions: an audiobook without a public cover
    expect(lis[3].querySelector("a")!.getAttribute("href")).toBe("https://anilist.co/manga/1");
    expect(root.querySelectorAll("img").length).toBe(2);
    expect(root.classList.contains("cov-posters")).toBe(true);
  });

  for (const view of ["grid", "single", "strip"]) {
    it(`${view}: a coverless item in view turns the whole tile into the list; no empty image box`, () => {
      const root = coverTile(view, view === "single" ? 1 : 3);
      expect(cov.loadCover(root, NOW)).toBe(true);
      expect(root.classList.contains("cov-posters")).toBe(true);
      expect(root.classList.contains(`cov-${view}`)).toBe(false);
      expect(root.classList.contains("cov-big") || root.classList.contains("cov-strip")).toBe(false);
      expect([...root.querySelectorAll("img")].every((i) => i.getAttribute("src"))).toBe(true);
      expect(root.querySelector("li.no-img img")).toBeNull();
    });
    it(`${view}: items that all have covers keep the view`, () => {
      const root = coverTile(view, view === "single" ? 1 : 2, "manga");
      expect(cov.loadCover(root, NOW)).toBe(true);
      expect(root.classList.contains(`cov-${view}`)).toBe(true);
      expect(root.querySelectorAll("li.no-img").length).toBe(0);
    });
  }

  it("the list fallback takes the tile's List plan (rows, columns) from the build", () => {
    const root = coverTile("grid", 2);
    Object.assign(root.dataset, { listN: "4", listDn: "4", listPn: "", listCls: "sc-d", listStyle: "--nd:2" });
    root.querySelector("ul")!.setAttribute("style", "--nd:3;--np:1");
    root.querySelector("ul")!.dataset.pn = "1";
    expect(cov.loadCover(root, NOW)).toBe(true);
    const ul = root.querySelector("ul")!;
    expect(ul.querySelectorAll("li").length).toBe(4);
    expect(ul.className).toBe("covers sc-d");
    expect(ul.getAttribute("style")).toBe("--nd:2");
    expect([ul.dataset.dn, ul.dataset.pn]).toEqual(["4", undefined]);
  });

  it("books only: books, newest first", () => {
    const root = coverTile("list", 4, "books");
    cov.loadCover(root, NOW);
    expect([...root.querySelectorAll(".cover-title")].map((t) => t.textContent)).toEqual(["Tokyo Dreaming", "Mickey7"]);
  });

  it("each item: a screen-reader kind name first, a symbol (CSS content) before the title", () => {
    const root = coverTile("list", 6);
    cov.loadCover(root, NOW);
    const lis = [...root.querySelectorAll("li.cover")];
    expect(lis.map((li) => li.querySelector(".sr-only")!.textContent)).toEqual(["Book: ", "Audiobook: ", "Audiobook: ", "Manga: ", "Book: ", "Manga: "]);
    expect(lis.map((li) => [...li.classList].find((c) => c.startsWith("k-")))).toEqual(["k-book", "k-audiobook", "k-audiobook", "k-manga", "k-book", "k-manga"]);
    for (const li of lis) {
      const box = li.querySelector("a, .cover-box")!;
      expect(box.firstElementChild!.classList.contains("sr-only")).toBe(true); // the name starts with the kind
      const title = li.querySelector(".cover-title")!;
      // the symbol is CSS content of the title (::before, alt ""), never a text node (axe nonBmp)
      expect(title.textContent).not.toMatch(/[\u25A4\u00B6\u266A]/);
      expect(title.getAttribute("data-mark")).toBeTruthy();
    }
    expect(lis[1].querySelector(".cover-title")!.getAttribute("data-mark")).toBe("\u266A");
    expect(lis[0].querySelector(".cover-title")!.getAttribute("data-mark")).toBe("\u00B6");
    expect(lis[3].querySelector(".cover-title")!.getAttribute("data-mark")).toBe("\u25A4");
    expect(lis[1].querySelector(".cover-meta")!.textContent).toBe("45 % listened · Mick Herron");
    // the accessible text of an audiobook with a cover: kind, image alt, progress
    const joe = lis[1];
    const name = [joe.querySelector(".sr-only")!.textContent, joe.querySelector("img")!.getAttribute("alt"), joe.querySelector(".cover-meta")!.textContent].join("");
    expect(name).toBe("Audiobook: Cover: Joe Country45 % listened · Mick Herron");
    // badge (Strip view) only on covers
    expect(lis[1].querySelector(".cov-badge")!.getAttribute("data-mark")).toBe("\u266A");
    expect(lis[0].querySelector(".cov-badge")).toBeNull();
    // more than one item: the plain label
    expect(root.querySelector("[data-k-text]")!.textContent).toBe("Reading");
  });

  it("the mark shows in every view: list, grid, single, strip (strip as the corner badge)", () => {
    for (const view of ["list", "grid", "single", "strip"]) {
      const root = coverTile(view, view === "single" ? 1 : 2, "audiobooks");
      const covered = { reading: { data: { items: [NOW.reading.data.items[1], { ...NOW.reading.data.items[1], title: "Second" }] } } };
      expect(cov.loadCover(root, covered)).toBe(true);
      expect(root.classList.contains(`cov-${view}`), view).toBe(true);
      for (const li of root.querySelectorAll("li")) {
        expect(li.querySelector(".cover-title")!.getAttribute("data-mark"), view).toBe("\u266A");
        expect(li.querySelector(".cov-badge")!.getAttribute("data-mark"), view).toBe("\u266A");
        expect(li.querySelector(".sr-only")!.textContent, view).toBe("Audiobook: ");
      }
    }
  });

  it("a coverless audiobook in Single big: a text row in the List, the label says Listening to", () => {
    const root = coverTile("single", 1, "audiobooks");
    const items = { reading: { data: { items: [NOW.reading.data.items[2]] } } }; // Dead Lions, no cover
    expect(cov.loadCover(root, items)).toBe(true);
    expect(root.classList.contains("cov-posters")).toBe(true);
    expect(root.querySelector("img")).toBeNull();
    expect(root.querySelector("li")!.classList.contains("no-img")).toBe(true);
    expect(root.querySelector(".cover-title")!.getAttribute("data-mark")).toBe("\u266A");
    expect(root.querySelector("[data-k-text]")!.textContent).toBe("Listening to");
    expect(root.querySelector(".k .live")).toBeTruthy(); // the dot stays
  });

  it("one item: the label per kind; an owner label (no data-kind-label) stays; per-layout counts get two texts", () => {
    for (const [i, want] of [[0, "Reading"], [1, "Listening to"], [3, "Reading manga"]] as const) {
      const root = coverTile("list", 1);
      cov.loadCover(root, { reading: { data: { items: [NOW.reading.data.items[i]] } } });
      expect(root.querySelector("[data-k-text]")!.textContent).toBe(want);
    }
    let root = coverTile("single", 1, "", false);
    root.querySelector("[data-k-text]")!.textContent = "My shelf";
    cov.loadCover(root, NOW);
    expect(root.querySelector("[data-k-text]")!.textContent).toBe("My shelf");
    // desktop shows 2, the phone 1: "Reading" on the desktop, the first item's kind on the phone
    root = coverTile("list", 2, "", true, "2", "1");
    cov.loadCover(root, { reading: { data: { items: NOW.reading.data.items.slice(1, 3) } } });
    expect(root.querySelector(".k .k-d")!.textContent).toBe("Reading");
    expect(root.querySelector(".k .k-p")!.textContent).toBe("Listening to");
  });

  it("an old file (AniList items only, no source) draws as before", () => {
    const root = coverTile("list", 2);
    const old = { reading: { ok: true, data: { items: NOW.reading.data.items.slice(3, 4).map(({ source, at, ...it }) => it) } } };
    cov.loadCover(root, old);
    const li = root.querySelector("li.cover")!;
    expect(li.className).toBe("cover k-manga"); // no source: AniList manga
    expect(li.querySelector(".sr-only")!.textContent).toBe("Manga: ");
    expect(li.querySelector("a img")!.getAttribute("alt")).toBe("Cover: One Piece");
  });
});

describe("Top artist in the browser", () => {
  it("single: the name, the plays, the photo; no photo: no image element; no data: the quiet line", () => {
    document.body.innerHTML = `<div class="ta v-single" data-top-artists data-period="week" data-len="1" data-count="1" data-photo="1">
      <span class="k">Most played this week</span><div class="ta-one"><span class="ta-who"><a class="stretch ta-name" data-ta-link href="#">
      <span class="ta-big" data-ta-name data-fit="2"></span></a><span class="status ta-plays" data-ta-plays></span></span></div>
      <span class="ta-quiet" data-ta-quiet>Quiet for now.</span></div>`;
    rt.updateTopArtists(document, NOW);
    expect(document.querySelector("[data-ta-name]")!.textContent).toBe("QWER");
    expect(document.querySelector("[data-ta-plays]")!.textContent).toBe("40 plays");
    expect(document.querySelector("[data-ta-link]")!.getAttribute("href")).toBe("https://music.htunteza.com/artist/16");
    expect(document.querySelector("img.ta-img")!.getAttribute("src")).toBe("https://music.htunteza.com/image/a/300x300.webp");
    expect((document.querySelector("[data-ta-quiet]") as HTMLElement).hidden).toBe(true);
    const noPhoto = structuredClone(NOW);
    delete (noPhoto.top_artists.data.week[0] as any).image;
    rt.updateTopArtists(document, noPhoto);
    expect(document.querySelector("img")).toBeNull();
    rt.updateTopArtists(document, { top_artists: { ok: false, data: null } });
    expect((document.querySelector("[data-ta-quiet]") as HTMLElement).hidden).toBe(false);
    expect(document.querySelector("[data-top-artists]")!.classList.contains("is-empty")).toBe(true);
    rt.updateTopArtists(document, null); // no file: nothing changes
    expect(document.querySelector("[data-ta-name]")!.textContent).toBe("QWER");
  });

  it("single built without data: the span becomes the link", () => {
    document.body.innerHTML = `<div class="ta v-single is-empty" data-top-artists data-period="week" data-len="1" data-count="0" data-photo="0">
      <div class="ta-one" hidden><span class="ta-who"><span class="stretch ta-name" data-ta-link><span class="ta-big" data-ta-name data-fit="2"></span></span></span></div>
      <span data-ta-quiet>Quiet for now.</span></div>`;
    rt.updateTopArtists(document, NOW);
    const a = document.querySelector("a[data-ta-link]")!;
    expect(a.getAttribute("href")).toBe("https://music.htunteza.com/artist/16");
    expect(a.className).toBe("stretch ta-name");
    expect(a.querySelector("[data-ta-name]")!.textContent).toBe("QWER");
    expect((document.querySelector(".ta-one") as HTMLElement).hidden).toBe(false);
  });

  it("single with split-flap: the flap shows the name", () => {
    document.body.innerHTML = `<div class="ta v-single" data-top-artists data-period="month" data-len="1" data-count="0" data-photo="0">
      <div class="ta-one"><a data-ta-link href="#"><span class="flap" role="img" aria-label="" data-flap data-flap-max="12" data-ta-flap></span></a></div>
      <span data-ta-quiet hidden>Quiet for now.</span></div>`;
    rt.updateTopArtists(document, NOW);
    expect(document.querySelector("[data-ta-flap]")!.getAttribute("aria-label")).toBe("Ado");
    expect(document.querySelectorAll("[data-ta-flap] .c").length).toBe(3);
  });

  it("list: the rows in order with links and plays", () => {
    document.body.innerHTML = `<div class="ta v-list" data-top-artists data-period="week" data-len="5" data-count="1" data-photo="0">
      <ol data-ta-list></ol><span data-ta-quiet>Quiet for now.</span></div>`;
    rt.updateTopArtists(document, NOW);
    const as = [...document.querySelectorAll("[data-ta-list] a")];
    expect(as.map((a) => a.textContent)).toEqual(["QWER40 plays (opens in a new tab)", "HANRORO1 play (opens in a new tab)", "Creepy Nuts1,204 plays (opens in a new tab)"]);
    expect(document.querySelector("img")).toBeNull();
  });

});
