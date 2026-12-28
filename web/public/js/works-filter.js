/**
 * works-filter.js: search and tag filter on /works/ (port of hugo_between works_filter.js).
 *
 * Root: form#works-filter. Text search runs over each .bib-entry's data-search
 * (case-insensitive, every word must match). Tag buttons (.filter-tag[data-tag],
 * lower case) are AND-combined and expose state through aria-pressed. Type
 * buttons (.filter-type[data-type]) match each entry's data-type and are
 * OR-combined (a work has one type); the groups combine with AND, and with the
 * search. The query is mirrored into the URL (?search=...&types=a,b&tags=a,b)
 * with replaceState; the hash (e.g. #cited-by links) is kept.
 *
 * Topics: the tag groups (#works-topics) sit behind the "Topics" toggle
 * (#works-topics-toggle). The markup ships them open with the toggle hidden,
 * so they still show without JS; this script shows the toggle and collapses
 * the groups unless a tag is selected (from ?tags= or a click). The Type row
 * sits outside the toggle and always shows.
 */

// display texts of a page in another language (<html data-i18n>; src/i18n/catalog.ts js.*)
const I = JSON.parse(globalThis.document?.documentElement.dataset.i18n || "{}");
const tr = (k, s, ...v) => (I[k] ?? s).replace(/\{(\d)\}/g, (_, i) => v[i]);

function list(value) {
  return (value || "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
}

/** "?search=x&types=journal&tags=a,b" -> { search: "x", tags: ["a", "b"], types: ["journal"] }
 *  (lists lower case, trimmed). */
export function parseQuery(search) {
  const params = new URLSearchParams(search || "");
  return { search: params.get("search") || "", tags: list(params.get("tags")), types: list(params.get("types")) };
}

/** The query string for a state (no "?"); empty parts are left out. */
export function buildQuery(state) {
  const params = new URLSearchParams();
  const s = (state.search || "").trim();
  if (s) params.set("search", s);
  if (state.types?.size) params.set("types", Array.from(state.types).join(","));
  if (state.tags?.size) params.set("tags", Array.from(state.tags).join(","));
  return params.toString();
}

/** Topics open at load only when a known tag is selected. */
export function topicsOpenAtLoad(selected) {
  return (selected?.size ?? selected?.length ?? 0) > 0;
}

/** Lower case without Latin accents: "zurich" finds "Zürich". */
export const fold = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function words(query) {
  return fold(query).trim().split(/\s+/).filter(Boolean);
}

/** entry: { search: haystack, tags: "a|b", type }; terms: words; tags, types: Sets (lower case).
 *  Every word and every tag must match; with types selected, the entry's type must be one of them. */
export function matches(entry, terms, tags, types) {
  const haystack = fold(entry.search);
  if (!terms.every((t) => haystack.includes(t))) return false;
  if (types?.size && !types.has((entry.type || "").toLowerCase())) return false;
  if (!tags.size) return true;
  const own = new Set((entry.tags || "").split("|").map((t) => t.trim()).filter(Boolean));
  for (const t of tags) if (!own.has(t)) return false;
  return true;
}

export function init(form) {
  const input = document.getElementById("works-search");
  const clear = document.getElementById("works-clear");
  const count = document.getElementById("works-count");
  const none = document.getElementById("works-none");
  const buttons = Array.from(form.querySelectorAll(".filter-tag[data-tag]"));
  const typeButtons = Array.from(form.querySelectorAll(".filter-type[data-type]"));
  const entries = Array.from(document.querySelectorAll(".bib-entry"));
  const groups = Array.from(document.querySelectorAll(".works-group"));
  const known = new Set(buttons.map((b) => b.dataset.tag));
  const knownTypes = new Set(typeButtons.map((b) => b.dataset.type));
  const state = { search: "", tags: new Set(), types: new Set() };

  const q = parseQuery(window.location.search);
  state.search = q.search;
  if (input) input.value = q.search;
  for (const t of q.tags) if (known.has(t)) state.tags.add(t);
  for (const t of q.types) if (knownTypes.has(t)) state.types.add(t);
  // A tag from the URL that sits behind "more" must be visible.
  for (const b of buttons) if (state.tags.has(b.dataset.tag)) b.hidden = false;

  const toggle = document.getElementById("works-topics-toggle");
  const topics = document.getElementById("works-topics");
  const topicsN = toggle?.querySelector(".topics-n");
  function setTopics(open) {
    if (!toggle || !topics) return;
    toggle.setAttribute("aria-expanded", String(open));
    topics.hidden = !open;
  }
  if (toggle && topics) {
    toggle.hidden = false;
    setTopics(topicsOpenAtLoad(state.tags));
    toggle.addEventListener("click", () => setTopics(toggle.getAttribute("aria-expanded") !== "true"));
  }

  function writeURL() {
    const qs = buildQuery(state);
    try {
      history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`);
    } catch (err) {
      console.debug("works-filter: replaceState failed", err);
    }
  }

  function apply() {
    const terms = words(state.search);
    let visible = 0;
    for (const e of entries) {
      const show = matches({ search: e.dataset.search, tags: e.dataset.tags, type: e.dataset.type }, terms, state.tags, state.types);
      e.hidden = !show;
      if (show) visible += 1;
    }
    for (const g of groups) g.hidden = !g.querySelector(".bib-entry:not([hidden])");
    if (count) count.textContent = tr(entries.length === 1 ? "works_count_one" : "works_count", "{0} of {1} " + (entries.length === 1 ? "work" : "works"), visible, entries.length);
    if (none) {
      const s = state.search.trim();
      none.hidden = visible > 0;
      none.textContent = visible ? "" : s ? tr("works_none", "No works match “{0}”.", s) : tr("works_none_filters", "No works match these filters.");
    }
    for (const b of buttons) b.setAttribute("aria-pressed", String(state.tags.has(b.dataset.tag)));
    for (const b of typeButtons) b.setAttribute("aria-pressed", String(state.types.has(b.dataset.type)));
    if (clear) clear.hidden = !(state.tags.size || state.types.size || state.search.trim());
    if (topicsN) {
      topicsN.hidden = !state.tags.size;
      topicsN.textContent = state.tags.size ? tr("selected", " ({0} selected)", state.tags.size) : "";
    }
  }

  function update() {
    writeURL();
    apply();
  }

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    update();
  });
  input?.addEventListener("input", () => {
    state.search = input.value;
    update();
  });
  for (const b of buttons) {
    b.addEventListener("click", () => {
      const t = b.dataset.tag;
      if (state.tags.has(t)) state.tags.delete(t);
      else state.tags.add(t);
      update();
    });
  }
  for (const b of typeButtons) {
    b.addEventListener("click", () => {
      const t = b.dataset.type;
      if (state.types.has(t)) state.types.delete(t);
      else state.types.add(t);
      update();
    });
  }
  clear?.addEventListener("click", () => {
    state.search = "";
    state.tags.clear();
    state.types.clear();
    if (input) input.value = "";
    update();
    input?.focus();
  });

  for (const more of form.querySelectorAll("[data-more]")) {
    const label = more.textContent;
    more.addEventListener("click", () => {
      const open = more.getAttribute("aria-expanded") === "true";
      const scope = more.closest("[data-group]") || form; // each group opens on its own
      for (const x of scope.querySelectorAll(".filter-tag.is-extra")) {
        if (!state.tags.has(x.dataset.tag)) x.hidden = open;
      }
      more.setAttribute("aria-expanded", String(!open));
      more.textContent = open ? label : tr("fewer", "Fewer");
    });
  }

  apply();
}

if (typeof document !== "undefined") {
  const form = document.getElementById("works-filter");
  if (form) init(form);
}
