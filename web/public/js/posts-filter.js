/**
 * posts-filter.js: filters on the posts wall (All, Essays, Conferences,
 * Journal clubs, Tools, Burmese). ?kind=<key> selects a filter on load and the
 * choice is written back to the URL. A year heading hides when its year has no
 * visible tile. The tiles that stay get new colours (posts-wall.js), so neighbours still differ.
 * Without JS the filter bar stays hidden and every post shows.
 */
import { wallShades } from "./posts-wall.js";

export function matches(key, tile) {
  if (key === "all") return true;
  if (key === "mm") return tile.mm === "1";
  return tile.kind === key;
}

const bar = document.querySelector(".filters");
const wall = document.getElementById("wall");
if (bar && wall) {
  const buttons = [...bar.querySelectorAll("button[data-filter]")];
  const tiles = [...wall.querySelectorAll("a.t")];
  const years = [...wall.querySelectorAll(".year")];
  const none = wall.querySelector(".none");
  const count = document.getElementById("posts-count");
  const text = JSON.parse(document.documentElement.dataset.i18n || "{}").posts_count ?? "{0} of {1} posts";

  const apply = (key, push) => {
    if (!buttons.some((b) => b.dataset.filter === key)) key = "all";
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.filter === key));
    let shown = 0;
    for (const t of tiles) {
      const on = matches(key, t.dataset);
      t.hidden = !on;
      if (on) shown++;
    }
    for (const y of years) {
      y.hidden = !tiles.some((t) => !t.hidden && t.dataset.year === y.dataset.year);
    }
    if (none) none.hidden = shown > 0;
    if (count) count.textContent = text.replace("{0}", shown).replace("{1}", tiles.length);
    const seen = [...wall.querySelectorAll("a.t, .year")].filter((el) => !el.hidden);
    const kinds = seen.map((el) => (el.matches(".feat") ? "feat" : el.matches(".year") ? "year" : "tile"));
    for (const [cols, key] of [[4, "d"], [2, "p"]]) {
      wallShades(kinds, cols).forEach((shade, i) => { if (shade) seen[i].dataset[key] = shade; });
    }
    if (push) {
      const u = new URL(location.href);
      if (key === "all") u.searchParams.delete("kind");
      else u.searchParams.set("kind", key);
      history.replaceState(null, "", u);
    }
  };

  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-filter]");
    if (b) apply(b.dataset.filter, true);
  });
  bar.hidden = false;
  apply(new URLSearchParams(location.search).get("kind") || "all", false);
}
