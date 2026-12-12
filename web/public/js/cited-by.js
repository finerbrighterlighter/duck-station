/**
 * cited-by.js: the "Cited by" list on a work page.
 *
 * section#cited-by[data-doi] lists the newest citing works from OpenAlex
 * (max 5; port of hugo_between work-citation.js) and unhides when the count is
 * at least one. Arriving at #cited-by scrolls to it once it is visible.
 * Responses are cached in localStorage for 24 h.
 */

import { linkTab } from "./link-target.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX = 5;
const MAX_AUTHORS = 6;
const OPENALEX = "https://api.openalex.org";

function cacheGet(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v && Date.now() - v.t < DAY_MS ? v.v : null;
  } catch {
    return null;
  }
}

function cacheSet(key, v) {
  try {
    localStorage.setItem(key, JSON.stringify({ t: Date.now(), v }));
  } catch {
    /* private mode */
  }
}

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
}

const fmt = (n) => Number(n).toLocaleString("en-US");

/* "Htun Teza" -> "Teza H" */
export function vancouver(name) {
  const parts = (name || "").trim().split(/\s+/).filter((p) => !/^(dr|prof)\.?$/i.test(p));
  if (parts.length < 2) return parts[0] || "";
  const family = parts.pop();
  return `${family} ${parts.map((p) => p.replace(/[^\p{L}]/gu, "").charAt(0).toUpperCase()).join("")}`;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

export function render(root, { count, workId, works }) {
  if (!(count >= 1)) return;
  root.querySelector("h2").textContent = count === 1 ? "Cited once" : `Cited ${fmt(count)} times`;
  root.querySelector("ol").replaceChildren(...works.map((w) => {
    const li = el("li");
    const t = el("time", "when");
    if (w.date) {
      t.dateTime = w.date;
      t.textContent = new Date(`${w.date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
    }
    const body = el("span");
    const a = el("a", "title", w.title);
    a.href = w.url;
    a.rel = "noreferrer noopener";
    body.append(linkTab(a));
    if (w.venue) body.append(el("span", "venue", w.venue));
    if (w.authors) body.append(el("span", "who", w.authors));
    li.append(t, body);
    return li;
  }));
  const more = root.querySelector(".cited-more");
  if (more && workId && count > works.length) {
    more.querySelector("a").href = `https://openalex.org/works?page=1&filter=cites:${workId.toLowerCase()}&sort=publication_date:desc`;
    more.hidden = false;
  }
  root.hidden = false;
  if (location.hash === `#${root.id}`) root.scrollIntoView();
}

async function citedBy(root) {
  const doi = root.dataset.doi.trim();
  const key = `htb-citedby-${doi}`;
  const cached = cacheGet(key);
  if (cached) return render(root, cached);
  try {
    const work = await getJSON(`${OPENALEX}/works/doi:${encodeURIComponent(doi)}?select=id,cited_by_count`);
    const workId = (work.id || "").replace("https://openalex.org/", "");
    let count = work.cited_by_count || 0;
    let works = [];
    if (count >= 1 && workId) {
      const q = new URLSearchParams({
        filter: `cites:${workId}`,
        sort: "publication_date:desc",
        "per-page": String(MAX),
        select: "id,doi,title,publication_date,primary_location,authorships",
      });
      const citing = await getJSON(`${OPENALEX}/works?${q}`);
      works = (citing.results || []).map((w) => {
        const names = (w.authorships || []).map((a) => vancouver(a.author?.display_name));
        return {
          date: w.publication_date || "",
          title: (w.title || "(untitled)").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
          url: w.doi || w.id,
          venue: w.primary_location?.source?.display_name || w.primary_location?.raw_source_name || "",
          authors: names.length > MAX_AUTHORS ? `${names.slice(0, MAX_AUTHORS).join(", ")}, et al.` : names.join(", "),
        };
      });
      count = Math.max(count, citing.meta?.count || 0);
    }
    const data = { count, workId, works };
    cacheSet(key, data);
    render(root, data);
  } catch (err) {
    console.debug("cited-by: openalex", err);
  }
}

if (typeof document !== "undefined") {
  const root = document.querySelector("section#cited-by[data-doi]");
  if (root && root.dataset.doi) citedBy(root);
}
