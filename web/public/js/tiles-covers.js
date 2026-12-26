/**
 * tiles-covers.js: live cover tiles on the home board (Covers.astro).
 * Port of hugo_between simkl.js, anilist.js, unsplash.js, covers.js and cache.js.
 *
 * Root: [data-covers="simkl" | "anilist" | "unsplash"] with data-limit. The tile
 * keeps its build-time fallback link; tiles-runtime.js fetches now.json once
 * (fetchNow; the URL is data-now on [data-tiles]) and this script fills
 * [data-covers-list] from its section (watching, reading, photos) and adds
 * .is-filled. A missing file or section leaves the fallback alone.
 *
 * The browser calls no outside API: a server job (py/htb/now.py, on oslo) asks Simkl,
 * AniList and Unsplash hourly and writes now.json, served public at
 * now.htunteza.com/now.json with a short Cache-Control (60 s) and CORS for the site origins.
 *
 * Word cuts (polish 2026-12-03): live text that does not fit its box ([data-fit],
 * the number of lines it may use) is cut at the last space that fits, with "…"
 * (fitWords), never inside a word ("Season 5, e…"). The full text stays in the
 * accessible name: the link's aria-label, or a screen-reader-only copy.
 *
 * Reading kinds (2026-12-04): each Reading item starts with a screen-reader-only "Audiobook: ",
 * "Book: " or "Manga: " and shows a text symbol (KIND_MARK) before its title (CSS content, no text);
 * the Strip view (no text) shows it as a corner badge on the cover. One item shown: the label
 * names the kind (kindLabel).
 */

import { linkTab } from "./link-target.js";

const NOW_DEFAULT = "/now.json";

// A page in another language carries its display texts and date locale on <html> (data-i18n,
// data-locale; src/i18n/catalog.ts js.* keys). English pages carry neither: the texts below stay.
const H = globalThis.document?.documentElement.dataset ?? {};
const I = JSON.parse(H.i18n || "{}");
export const LOC = H.locale;
/** The page's text for `k`, else the English `s`; {0}, {1} take `v`. */
export const tr = (k, s, ...v) => (I[k] ?? s).replace(/\{(\d)\}/g, (_, i) => v[i]);

/**
 * now.json (py/htb/now.py writes it on the server; no API key is in the page). The URL is
 * the board root's data-now (build setting HTB_NOW_URL). Resolves to the parsed file, or
 * null when it does not load (every tile then keeps what it shows).
 */
export async function fetchNow(url = NOW_DEFAULT) {
  try {
    // same-origin: the beta's own /now.json gets the Access cookie; now.htunteza.com (public, on oslo,
    // the HTB_NOW_URL default since 2026-12-03) is cross-origin, so no cookie is sent (same as "omit")
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res || !res.ok) throw new Error(`${url} ${res?.status}`);
    const d = await res.json();
    return d && typeof d === "object" ? d : null;
  } catch (err) {
    console.debug("tiles-covers: now.json did not load", err);
    return null;
  }
}

/** The now.json URL for the board that holds `el` (data-now on [data-tiles]). */
export function nowUrlOf(el = document) {
  const board = el.closest?.("[data-tiles]") || el.querySelector?.("[data-tiles]") || document.querySelector("[data-tiles]");
  return board?.dataset?.now || NOW_DEFAULT;
}

const SECTION = { simkl: "watching", anilist: "reading", unsplash: "photos" };
const PHOTO_WIDTH = 400; // the size the Photos tile asks images.unsplash.com for

function monthLong(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(LOC || "en", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** An imgix-sized URL for an Unsplash `raw` base URL (lib/unsplash-pick.ts pickUrl). */
export function pickUrl(raw, w, h) {
  const u = new URL(raw);
  u.searchParams.set("w", String(Math.max(1, Math.round(w))));
  u.searchParams.set("h", String(Math.max(1, Math.round(h))));
  u.searchParams.set("fit", "crop");
  u.searchParams.set("crop", "entropy");
  u.searchParams.set("auto", "format");
  u.searchParams.set("q", "75");
  return u.toString();
}

/** now.json photos -> Photos tile entries: caption is the location, else the month. */
export function photoItems(photos) {
  return (Array.isArray(photos) ? photos : []).filter((p) => p && p.raw).map((p) => {
    const ratio = p.width && p.height ? p.height / p.width : 2 / 3;
    const h = Math.round(PHOTO_WIDTH * ratio);
    return {
      href: p.href, image: pickUrl(p.raw, PHOTO_WIDTH, h), alt: p.alt ? `${tr("photo", "Photo")}: ${p.alt}` : tr("photo", "Photo"),
      title: "", meta: p.loc || monthLong(p.date), width: PHOTO_WIDTH, height: h,
    };
  });
}

// ---- Reading kinds (lib/live-tiles.ts: the same constants and rules at build time)
export const ALL_SOURCES = ["manga", "books", "audiobooks"];
const LEGACY_SOURCES = { both: ALL_SOURCES, manga: ["manga"], books: ["books"] };
const SOURCE_OF_KIND = { manga: "manga", book: "books", audiobook: "audiobooks" };
/** One text symbol per kind, monochrome, no emoji form (no U+FE0E needed). */
export const KIND_MARK = { manga: "\u25A4", book: "\u00B6", audiobook: "\u266A" };
export const KIND_NAME = { manga: tr("kind_manga", "Manga"), book: tr("kind_book", "Book"), audiobook: tr("kind_audiobook", "Audiobook") };
export const KIND_LABEL = { manga: tr("label_manga", "Reading manga"), book: tr("label_book", "Reading"), audiobook: tr("label_audiobook", "Listening to") };

/** The kind of a Reading item: its `source`; an item without one is AniList manga. */
export const kindOf = (it) => (it?.source === "book" ? "book" : it?.source === "audiobook" ? "audiobook" : "manga");

/** A data-sources value ("manga,books", or an older "both" / "manga" / "books") as a list; none: all. */
export function sourcesOf(v) {
  if (Array.isArray(v)) return v.map(String);
  const t = String(v ?? "").trim();
  if (!t) return [...ALL_SOURCES];
  return LEGACY_SOURCES[t] ? [...LEGACY_SOURCES[t]] : t.split(",").map((x) => x.trim()).filter(Boolean);
}

/** Reading items of `sources` (lib/live-tiles.ts readingItems), in their order. */
export function readingItems(items, sources = ALL_SOURCES) {
  const list = Array.isArray(items) ? items.filter((it) => it && typeof it === "object") : [];
  const want = new Set(sourcesOf(sources));
  return list.filter((it) => want.has(SOURCE_OF_KIND[kindOf(it)]));
}

/** The entries for one cover tile (data-covers source) from a now.json document. */
export function coverItems(now, source, sources = ALL_SOURCES) {
  const items = now?.[SECTION[source]]?.data?.items;
  if (!Array.isArray(items)) return [];
  if (source === "unsplash") return photoItems(items);
  return source === "anilist" ? readingItems(items, sources) : items;
}

/** True when the item has a cover URL to show (lib/live-tiles.ts hasCover). */
export const hasCover = (it) => !!it && typeof it.image === "string" && it.image.trim() !== "";

/** The view a cover tile draws (lib/live-tiles.ts coverViewFor): its own, or "list" when a cover
 *  view would show an item without a cover. Never a placeholder image, never an empty box. */
export function coverViewFor(view, items) {
  return view !== "list" && items.some((it) => !hasCover(it)) ? "list" : view;
}

const VIEW_CLASSES = ["cov-posters", "cov-big", "cov-strip", "cov-photos", "cov-list", "cov-grid", "cov-single"];

/**
 * Draw the tile as a List (cov-posters): its items include one without a cover. The build wrote
 * the List plan of this tile on the root (data-list-n, -dn, -pn, -cls, -style: lib/tiles.ts
 * listPlan), so the list holds as many rows as a List tile of this shape. Returns that count.
 */
function asList(root, list) {
  root.classList.remove(...VIEW_CLASSES);
  root.classList.add("cov-posters", "cov-list", "cov-as-list");
  const d = root.dataset;
  if (!d.listN) return 0;
  list.className = ["covers", ...(d.listCls || "").split(" ").filter(Boolean)].join(" ");
  list.setAttribute("style", d.listStyle || "");
  for (const [k, v] of [["dn", d.listDn], ["pn", d.listPn]]) {
    if (v) list.dataset[k] = v;
    else delete list.dataset[k];
  }
  return Number(d.listN) || 0;
}

// ---------------------------------------------------------------- word cuts

/**
 * `text` cut to at most `max` characters at the last space, with "…" added
 * (same rule as cutWords in src/lib/tiles.ts). Text that fits comes back unchanged.
 */
export function cutAtWord(text, max) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const room = t.slice(0, Math.max(1, max - 1));
  const sp = room.lastIndexOf(" ");
  const cut = sp > 0 ? room.slice(0, sp) : room;
  return cut.replace(/[\s,.:;\-–—(]+$/, "") + "…";
}

/** Text wider than its box, or a line more than its box holds. Glyphs may reach a few
 *  pixels past a tight line height, so height counts only past half a line (an extra
 *  line of text is always more than that). */
const overflows = (el) => {
  const fs = parseFloat(getComputedStyle(el).fontSize) || 16;
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + fs / 2;
};

/**
 * Cut the text of `el` at a word boundary until it fits its box (measured; the CSS
 * sets the box: one line with nowrap, or a max-height of N lines). Re-runs start
 * from the full text (data-full), so a wider window gets more words back.
 * Returns true when the text was cut. Hidden elements (no layout) are left alone.
 */
export function fitWords(el) {
  return el ? fitEach([el])[0] : false;
}

// Binary search over the word count, all elements in step: each step writes every text, then
// reads every box (about 10 layouts per board, not one per element and word: 7 s on 90 tiles)
function fitEach(els) {
  const jobs = els.map((el) => {
    const full = el.dataset.full ?? el.textContent ?? "";
    el.dataset.full = el.textContent = full;
    return { el, full };
  });
  const shown = jobs.filter((j) => j.el.getClientRects?.().length);
  let open = shown.filter((j) => (j.cut = overflows(j.el)));
  const cutAt = (j, k) => cutAtWord(j.full, j.w.slice(0, k).join(" ").length + 2); // k words + "…"
  for (const j of open) { j.w = j.full.replace(/\s+/g, " ").trim().split(" "); j.lo = j.best = 1; j.hi = j.w.length - 1; }
  while ((open = open.filter((j) => j.lo <= j.hi)).length) {
    for (const j of open) j.el.textContent = cutAt(j, (j.k = (j.lo + j.hi) >> 1));
    for (const j of open) if (overflows(j.el)) j.hi = j.k - 1; else { j.best = j.k; j.lo = j.k + 1; }
  }
  for (const j of shown) {
    if (j.cut && j.w.length > 1) j.el.textContent = cutAt(j, j.best);
    markCut(j.el, j.full, j.cut);
  }
  return jobs.map((j) => !!j.cut);
}

function markCut(el, full, cut) {
  if (el.tagName === "A") {
    if (cut) el.setAttribute("aria-label", full);
    else el.removeAttribute("aria-label");
    if (cut) el.title = full; else el.removeAttribute("title");
    return;
  }
  if (el.getAttribute("aria-hidden") === "true" && !el.dataset.fitHidden) return; // already hidden (cover titles)
  let sr = el.nextElementSibling?.classList?.contains("fit-full") ? el.nextElementSibling : null;
  if (cut) {
    el.setAttribute("aria-hidden", "true");
    el.dataset.fitHidden = "1";
    if (!sr) {
      sr = document.createElement("span");
      sr.className = "fit-full sr-only";
      el.after(sr);
    }
    sr.textContent = full;
  } else if (el.dataset.fitHidden) {
    el.removeAttribute("aria-hidden");
    delete el.dataset.fitHidden;
    sr?.remove();
  }
}

/** fitWords on every [data-fit] inside `root`, in one pass. */
export function fitAll(root = document) {
  fitEach([...root.querySelectorAll("[data-fit]")]);
}

// ---------------------------------------------------------------- render

/**
 * Fill the tile's list. An item needs a cover or a title; a link is optional (a book without a
 * public page is a plain box). An item without a cover has no image element (a text row), and a
 * Grid, Single big or Strip tile that would show one is drawn as a List (coverViewFor).
 * Returns false (fallback stays) when no item is usable.
 */
export function renderCovers(root, items, limit = Infinity) {
  const list = root.querySelector("[data-covers-list]");
  const marks = root.dataset.covers === "anilist"; // Reading: a kind mark and a kind name per item
  let usable = (items || []).filter((it) => it && (hasCover(it) || (it.title && String(it.title).trim())));
  if (!list || !usable.length) return false;
  const view = [...root.classList].find((c) => /^cov-(list|grid|single|strip)$/.test(c))?.slice(4) || "list";
  if (coverViewFor(view, usable.slice(0, limit)) !== view) usable = usable.slice(0, asList(root, list) || limit);
  else usable = usable.slice(0, limit);
  const lis = usable.map((it) => {
    const li = document.createElement("li");
    li.className = hasCover(it) ? "cover" : "cover no-img";
    const a = document.createElement(it.href ? "a" : "span");
    if (it.href) {
      a.href = it.href;
      a.rel = "noreferrer noopener";
    } else a.className = "cover-box";
    const kind = marks ? kindOf(it) : "";
    if (kind) {
      li.classList.add(`k-${kind}`);
      const sr = document.createElement("span");
      sr.className = "sr-only";
      sr.textContent = `${KIND_NAME[kind]}: `;
      a.append(sr);
    }
    if (hasCover(it)) {
      const img = document.createElement("img");
      img.src = it.image;
      img.alt = it.alt || "";
      if (it.width) img.width = it.width;
      if (it.height) img.height = it.height;
      img.loading = "lazy";
      img.decoding = "async";
      a.append(img);
      if (kind) a.append(markEl(kind, "cov-badge")); // the Strip view (no text): a corner badge
    }
    const text = document.createElement("span");
    text.className = "cover-text";
    if (it.title) {
      const t = document.createElement("span");
      t.className = "cover-title";
      if (hasCover(it)) t.setAttribute("aria-hidden", "true"); // already in the image alt
      t.dataset.fit = "2";
      t.textContent = it.title;
      // the kind mark: CSS content before the title (Covers.astro .cover-title[data-mark]::before), so
      // fitWords, which rewrites the title text, keeps it, and it costs the one-line meta no width
      if (kind) t.dataset.mark = KIND_MARK[kind];
      text.append(t);
    }
    if (it.meta) {
      const m = document.createElement("span");
      m.className = "cover-meta";
      m.dataset.fit = "1";
      m.textContent = it.meta;
      text.append(m);
    }
    if (text.childNodes.length) a.append(text);
    if (it.href) linkTab(a); // decisions.md "Link targets": new tab, hidden words
    li.append(a);
    return li;
  });
  list.replaceChildren(...lis);
  list.hidden = false;
  if (marks) kindLabel(root, list, usable);
  root.classList.add("is-filled");
  fitAll(list);
  return true;
}

/** The Strip view's corner badge: an aria-hidden box whose symbol is CSS generated content from
 *  data-mark (Covers.astro .cov-kind::before). Never a text node: axe reads a text node of symbols
 *  only as "cannot check the contrast" (nonBmp), which the publish a11y check counts as an error. */
function markEl(kind, cls) {
  const s = document.createElement("span");
  s.className = `cov-kind ${cls}`;
  s.setAttribute("aria-hidden", "true");
  s.dataset.mark = KIND_MARK[kind];
  return s;
}

/**
 * The Reading label with one item shown (lib/live-tiles.ts readingLabel): KIND_LABEL of that item
 * ("Listening to"), when the build marked the label as following the kind (data-kind-label: no
 * owner label). The desktop and the phone may show different counts (data-dn, data-pn on the
 * list): then the label has one text per layout (k-d, k-p; CSS shows the one of the layout).
 */
export function kindLabel(root, list, shown) {
  const el = root.querySelector("[data-k-text]");
  if (!el || !root.dataset.kindLabel) return;
  const base = el.dataset.base ?? el.textContent ?? "";
  el.dataset.base = base;
  const n = shown.length;
  const at = (v) => Math.min(n, Number(v) || n);
  const text = (count) => (count === 1 && n ? KIND_LABEL[kindOf(shown[0])] : base);
  const d = text(at(list.dataset.dn)), p = text(at(list.dataset.pn));
  if (d === p) { el.textContent = d; return; }
  const span = (cls, t) => { const s = document.createElement("span"); s.className = cls; s.textContent = t; return s; };
  el.replaceChildren(span("k-d", d), span("k-p", p));
}

/** Fill one cover tile from a now.json document. Resolves true when filled; else the fallback stays. */
export function loadCover(root, now) {
  const limit = Math.max(1, Number.parseInt(root.dataset.limit || "", 10) || 1);
  const items = coverItems(now, root.dataset.covers, sourcesOf(root.dataset.sources));
  if (!items.length) {
    console.debug(`tiles-covers: ${root.dataset.covers}: no data in now.json, fallback stays`);
    return false;
  }
  return renderCovers(root, items, limit);
}

export function loadCovers(root = document, now = null) {
  return [...root.querySelectorAll("[data-covers]")].map((el) => loadCover(el, now));
}
