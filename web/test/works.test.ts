/**
 * Task 6: works list, work page, cite panel.
 *
 * Builds the site once from a copy of the fixtures (one rendered work edited to
 * have no steps and no shown facts), then parses the built HTML.
 * OpenAlex is never called: the build reads a fresh cache file written here.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse, type HTMLElement as HtmlNode } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { JSDOM } from "jsdom";
import { parseQuery, buildQuery, matches, words, topicsOpenAtLoad, init as initFilter } from "../public/js/works-filter.js";
import { parseBibTeX as parseBibTeXJs, bibtexToRIS, formatCitation } from "../public/js/work-cite-v2.js";

/** work-cite-v2.js fills `fields` key by key; TS infers `{}` from its first line. */
const parseBibTeX = parseBibTeXJs as (src: string) => { type: string; key: string; fields: Record<string, string> } | null;

const WEB = resolve(__dirname, "..");
const SIXTEEN = "2026_incidence-and-prognosis-of-apparent-treatment-resistant-hypertension-a-multi-state-analysis-using-real-world-evidence";
const EMPTY_URL = "/works/preprint/2020_sars_cov2_epidemiology_myanmar/";
const SIXTEEN_DOI = "10.5646/ch.2026.32.e5";
/** A rendered work whose DOI the test removes (a paper added before its DOI is live); it keeps its PubMed ID. */
const NO_DOI_URL = "/works/journal/2025_factors_associated_with_new_onset_atrial_fibrillation/";
const NO_DOI_PMID = "40796195";

let tmp = "";
let out = "";
let works: any[] = [];

function page(url: string): HtmlNode {
  return parse(readFileSync(join(out, url, "index.html"), "utf-8"));
}

beforeAll(() => {
  // Astro moves assets with rename(): the output must be on the same disk as web/ (not tmpfs /tmp).
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "works-"));
  const fx = join(tmp, "fixtures");
  // the stored files are linked, not copied; files.json (the records) is copied like the rest
  const stored = join(FIXTURES_DIR, "files");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => src !== stored && !src.startsWith(stored + "/") });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const raw = JSON.parse(readFileSync(join(fx, "works.json"), "utf-8"));
  for (const r of raw) {
    if (r.published?.url === EMPTY_URL) {
      r.published.steps = [];
      r.published.facts = { ...r.published.facts, show: [] };
    }
    if (r.published?.url === NO_DOI_URL) r.published.doi = "";
  }
  writeFileSync(join(fx, "works.json"), JSON.stringify(raw));
  works = raw.filter((r: any) => r.published).map((r: any) => r.published);

  const cache = join(tmp, "openalex.json");
  writeFileSync(cache, JSON.stringify({ version: 1, updated_at: new Date().toISOString(), per_work: { [SIXTEEN_DOI]: { id: "W1", doi: SIXTEEN_DOI, cited_by_count: 9, by_year: {}, citing_count: 1234, citing: [
    { date: "2026-10-17", title: "A newer citing paper", url: "https://doi.org/10.9/new", venue: "Some Journal", authors: "Kanoksin S, Muangnoijaroen K" },
    { date: "", title: "Undated", url: "https://openalex.org/W99", venue: "", authors: "" },
  ] } } }));

  out = join(tmp, "dist");
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], {
    cwd: WEB,
    env: { ...process.env, HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, HTB_OPENALEX_FILE: cache },
    stdio: "pipe",
    timeout: 240_000,
  });
}, 300_000);

afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});


/** the hidden words of a new-tab link (decisions.md "Link targets") */
const NEW_TAB = " (opens in a new tab)";
describe("works pages (built from fixtures)", () => {
  it("every work has its own page, and every list title links to it", () => {
    expect(works.length).toBeGreaterThan(0);
    expect(works.some((w) => w.type === "conference" || w.type === "report")).toBe(true);
    for (const w of works) expect(existsSync(join(out, w.url, "index.html")), w.url).toBe(true);
    const list = page("/works/");
    const entries = list.querySelectorAll(".bib-entry");
    expect(entries.length).toBe(works.length);
    for (const e of entries) {
      const title = e.querySelector("a.title")!;
      const href = title.getAttribute("href")!;
      expect(href).toMatch(/^\/works\/[a-z]+\/[^/]+\/$/);
      // Download PDF stays a separate button: no title points at the PDF
      for (const a of e.querySelectorAll("a")) {
        if (a !== title && /\.pdf$/i.test(decodeURI(a.getAttribute("href") ?? ""))) expect(a.getAttribute("href")).not.toBe(href);
      }
      expect(decodeURI(href)).not.toMatch(/\.pdf$/i);
    }
    expect(entries.map((e) => e.querySelector("a.title")!.getAttribute("href")).sort()).toEqual(works.map((w) => w.url).sort());
  });

  it("work url matches record url exactly", () => {
    for (const w of works) {
      const doc = page(w.url);
      const canonical = doc.querySelector('link[rel="canonical"]')!.getAttribute("href")!;
      expect(new URL(canonical).pathname).toBe(w.url);
      expect(doc.querySelector("h1")!.text.trim()).toBe(w.title);
    }
    const links = page("/works/").querySelectorAll(".bib-entry a.title").map((a) => a.getAttribute("href"));
    for (const w of works) expect(links).toContain(w.url);
  });

  it("facts shows the two chosen slots with thousands commas", () => {
    const doc = page(`/works/journal/${SIXTEEN}/`);
    const facts = doc.querySelectorAll(".facts .fact");
    expect(facts.length).toBe(2);
    expect(facts[0].querySelector(".big")!.text.trim()).toBe("114,364");
    expect(facts[0].text).toContain("patients with hypertension");
    expect(facts[1].text).toContain("incidence of resistant hypertension");
  });

  it("hides the facts block when no slot is shown", () => {
    const doc = page(EMPTY_URL);
    expect(doc.querySelector(".facts")).toBeNull();
  });

  it("shows the institution mark beside the kind and venue, only where the work names an institution", () => {
    const doc = page(`/works/journal/${SIXTEEN}/`);
    const marks = doc.querySelectorAll(".inst-mark");
    expect(marks.length).toBe(1);
    expect(marks[0].parentNode!.classList.contains("kind-box")).toBe(true);
    const img = marks[0].querySelector("img")!;
    expect(img.getAttribute("alt")).toBe("Mahidol University");
    expect(img.getAttribute("width")).toBe(img.getAttribute("height"));
    expect(marks[0].querySelector(".sr-only")!.text).toBe("Done at ");
    expect(existsSync(join(out, decodeURI(img.getAttribute("src")!)))).toBe(true);
    // no institution on the record: no mark
    expect(page(EMPTY_URL).querySelector(".inst-mark")).toBeNull();
  });

  it("never shows a data-steps block, even when the work has steps", () => {
    expect(page(EMPTY_URL).querySelector(".steps")).toBeNull();
    expect(page(`/works/journal/${SIXTEEN}/`).querySelector(".steps")).toBeNull();
  });

  it("main action is the yellow Download PDF with the exact file path", () => {
    const doc = page(`/works/journal/${SIXTEEN}/`);
    const pdf = doc.querySelector("a.btn.y.main")!;
    expect(pdf.text.trim()).toBe("Download PDF");
    const w = works.find((x) => x.url.includes(SIXTEEN));
    expect(decodeURI(pdf.getAttribute("href")!)).toBe(w.pdf_path);
  });

  it("shows build-time citations with commas and a cited-by anchor", () => {
    const list = page("/works/");
    const entry = list.querySelectorAll(".bib-entry").find((e) => e.getAttribute("data-doi") === SIXTEEN_DOI)!;
    expect(entry.querySelector(".cites")!.text).toContain("1,234 citations.");
    expect(entry.querySelector(".cites a")!.getAttribute("href")).toBe(`/works/journal/${SIXTEEN}/#cited-by`);
    expect(entry.querySelector(".count")!.text.trim()).toBe("1,234 citations.");
    const doc = page(`/works/journal/${SIXTEEN}/`);
    expect(doc.querySelector("#cited-by")).not.toBeNull();
    expect(doc.querySelector(".board")!.text).toContain("1,234 citations");
  });

  it("lists the citing works at build from openalex.json; no browser call to OpenAlex", () => {
    const doc = page(`/works/journal/${SIXTEEN}/`);
    const sec = doc.querySelector("section#cited-by")!;
    expect(sec.hasAttribute("hidden")).toBe(false);
    expect(sec.querySelector("h2")!.text).toBe("Cited 1,234 times");
    const items = sec.querySelectorAll("ol li");
    expect(items.length).toBe(2);
    expect(items[0].querySelector("time")!.getAttribute("datetime")).toBe("2026-10-17");
    expect(items[0].querySelector("time")!.text).toBe("Oct 2026");
    const a = items[0].querySelector("a.title")!;
    expect(a.getAttribute("href")).toBe("https://doi.org/10.9/new");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.text.replace(NEW_TAB, "")).toBe("A newer citing paper");
    expect(items[0].querySelector(".venue")!.text).toBe("Some Journal");
    expect(items[0].querySelector(".who")!.text).toBe("Kanoksin S, Muangnoijaroen K");
    expect(items[1].querySelector(".venue")).toBeNull();
    expect(sec.querySelector(".cited-more a")!.getAttribute("href")).toBe("https://openalex.org/works?filter=cites:W1&sort=publication_date:desc");
    expect(doc.querySelector(".board a")!.getAttribute("href")).toBe("#cited-by");
    for (const url of [`/works/journal/${SIXTEEN}/`, "/works/"]) expect(page(url).toString()).not.toContain("cited-by.js");
  });

  it("identifier buttons come from the doi and pmid fields", () => {
    const doc = page(`/works/journal/${SIXTEEN}/`);
    const btn = (name: string) => doc.querySelectorAll(".actions a.btn").find((a) => a.text.replace(NEW_TAB, "").trim() === name);
    expect(btn("Read at the publisher")!.getAttribute("href")).toBe(`https://doi.org/${SIXTEEN_DOI}`);
    expect(btn("PubMed")!.getAttribute("href")).toBe("https://pubmed.ncbi.nlm.nih.gov/41660672/");
    expect(doc.querySelector('meta[name="citation_doi"]')!.getAttribute("content")).toBe(SIXTEEN_DOI);
    expect(doc.querySelector('meta[name="citation_pmid"]')!.getAttribute("content")).toBe("41660672");
    // no work page shows a source-made PubMed or publisher button twice
    for (const w of works) {
      const names = page(w.url).querySelectorAll(".actions a.btn").map((a) => a.text.replace(NEW_TAB, "").trim());
      expect(new Set(names).size, w.url).toBe(names.length);
      expect(names, w.url).not.toContain("Pubmed");
      expect(names, w.url).not.toContain("Fulltext");
    }
  });

  it("a work without DOI hides Cite, Cited by, citation counts and doi meta, and keeps PubMed", () => {
    const doc = page(NO_DOI_URL);
    const names = doc.querySelectorAll(".actions a.btn, .actions button").map((a) => a.text.replace(NEW_TAB, "").trim());
    expect(names).toContain("PubMed");
    expect(names).not.toContain("Cite");
    expect(names).not.toContain("Read at the publisher");
    expect(doc.querySelector("[data-cite]")).toBeNull();
    expect(doc.querySelector("#cited-by")).toBeNull();
    expect(doc.querySelector(".board")).toBeNull(); // no empty "Cited by" box
    expect(doc.querySelector('meta[name="citation_doi"]')).toBeNull();
    expect(doc.querySelector('meta[name="citation_pmid"]')!.getAttribute("content")).toBe(NO_DOI_PMID);
    expect(doc.toString()).not.toContain("data-doi");
    const entry = page("/works/").querySelectorAll(".bib-entry").find((e) => e.querySelector(`a[href="${NO_DOI_URL}"]`))!;
    expect(entry.hasAttribute("data-doi")).toBe(false);
    expect(entry.querySelector(".cites")).toBeNull();
  });

  it("has no thanks counter on the list or the work page", () => {
    for (const u of ["/works/", `/works/journal/${SIXTEEN}/`]) {
      const html = page(u).toString();
      expect(html).not.toMatch(/thank/i);
      expect(html).not.toContain("data-thanks");
      expect(html).not.toContain("data-api");
    }
  });

  it("groups the list by year, newest first", () => {
    const years = page("/works/").querySelectorAll(".works-group h2").map((h) => h.text.trim());
    expect(years[0]).toBe("2026");
    expect([...years].sort().reverse()).toEqual(years);
  });

  it("cite panel has four formats, copy, .bib, .ris and a status line", () => {
    const doc = page(`/works/journal/${SIXTEEN}/`);
    const cite = doc.querySelector("[data-cite]")!;
    expect(cite.getAttribute("data-doi")).toBe(SIXTEEN_DOI);
    expect(cite.querySelectorAll("[data-format]").map((b) => b.text.trim())).toEqual(["BibTeX", "APA", "NLM", "AMA"]);
    for (const a of ["copy", "bib", "ris"]) expect(cite.querySelector(`[data-action="${a}"]`), a).not.toBeNull();
    expect(cite.querySelector('[role="status"]')).not.toBeNull();
  });

  it("loads scripts only as external modules (CSP)", () => {
    for (const url of ["/works/", `/works/journal/${SIXTEEN}/`]) {
      for (const s of page(url).querySelectorAll("script")) {
        // JSON-LD is a data block, not a script (CSP script-src does not apply to it)
        if (s.getAttribute("data-goatcounter") || s.getAttribute("type") === "application/ld+json") continue;
        expect(s.getAttribute("src"), url).toBeTruthy();
        expect(s.text.trim()).toBe("");
      }
    }
  });
});

/** Runs works-filter.js init() on the built /works/ page in jsdom at the given URL; `act`
 *  (clicks) runs while the jsdom globals are still in place, so the URL updates. */
function worksAfterJs(query: string, act?: (doc: Document) => void): Document {
  const dom = new JSDOM(readFileSync(join(out, "works", "index.html"), "utf-8"), { url: `https://beta.test/works/${query}` });
  const g = globalThis as any;
  const saved = { document: g.document, window: g.window, history: g.history, location: g.location };
  Object.assign(g, { document: dom.window.document, window: dom.window, history: dom.window.history, location: dom.window.location });
  try {
    initFilter(dom.window.document.getElementById("works-filter"));
    act?.(dom.window.document);
  } finally {
    Object.assign(g, saved);
  }
  return dom.window.document;
}

describe("works topics toggle", () => {
  it("markup without JS: groups shown, toggle hidden and wired by aria-controls", () => {
    const doc = page("/works/");
    const toggle = doc.querySelector("#works-topics-toggle")!;
    expect(toggle.tagName).toBe("BUTTON");
    expect(toggle.text).toContain("Topics");
    expect(toggle.getAttribute("aria-controls")).toBe("works-topics");
    expect(toggle.hasAttribute("hidden")).toBe(true);
    const topics = doc.querySelector("#works-topics")!;
    expect(topics.hasAttribute("hidden")).toBe(false);
    expect(topics.querySelectorAll(".filter-group").length).toBeGreaterThan(0);
    // search box and count stay outside the collapsible part
    expect(topics.querySelector("#works-search")).toBeNull();
    expect(topics.querySelector("#works-count")).toBeNull();
  });

  it("after JS: toggle shown, groups collapsed, click expands", () => {
    const doc = worksAfterJs("");
    const toggle = doc.getElementById("works-topics-toggle")!;
    const topics = doc.getElementById("works-topics")!;
    expect(toggle.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(topics.hidden).toBe(true);
    toggle.dispatchEvent(new doc.defaultView!.MouseEvent("click", { bubbles: true }));
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(topics.hidden).toBe(false);
  });

  it("after JS: ?tags= with a known tag opens the topics", () => {
    const tag = page("/works/").querySelector(".filter-tag[data-tag]")!.getAttribute("data-tag")!;
    const doc = worksAfterJs(`?tags=${encodeURIComponent(tag)}`);
    expect(doc.getElementById("works-topics-toggle")!.getAttribute("aria-expanded")).toBe("true");
    expect(doc.getElementById("works-topics")!.hidden).toBe(false);
  });

  it("topicsOpenAtLoad is true only with a selected tag", () => {
    expect(topicsOpenAtLoad(new Set())).toBe(false);
    expect(topicsOpenAtLoad(new Set(["thailand"]))).toBe(true);
    expect(topicsOpenAtLoad([])).toBe(false);
  });
});

describe("works-filter.js", () => {
  it("filter script reads ?tags=", () => {
    expect(parseQuery("?tags=Hypertension,%20machine%20learning")).toEqual({ search: "", tags: ["hypertension", "machine learning"], types: [] });
    expect(parseQuery("?search=sglt2&tags=")).toEqual({ search: "sglt2", tags: [], types: [] });
    expect(parseQuery("")).toEqual({ search: "", tags: [], types: [] });
  });

  it("matches every search word and every tag", () => {
    const e = { search: "effects of sglt2 inhibitors 2024 journal", tags: "chronic kidney disease|thailand" };
    expect(matches(e, ["sglt2", "2024"], new Set())).toBe(true);
    expect(matches(e, ["sglt2", "2025"], new Set())).toBe(false);
    expect(matches(e, [], new Set(["thailand"]))).toBe(true);
    expect(matches(e, [], new Set(["thailand", "myanmar"]))).toBe(false);
  });

  it("finds a word with or without its accents", () => {
    const e = { search: "A cohort in Zürich", tags: "" };
    expect(matches(e, words("zurich"), new Set())).toBe(true);
    expect(matches(e, words("cóhort ZÜRICH"), new Set())).toBe(true);
    expect(matches(e, words("bern"), new Set())).toBe(false);
  });
});

describe("works type filter", () => {
  const visible = (doc: Document) => Array.from(doc.querySelectorAll<HTMLElement>(".bib-entry")).filter((e) => !e.hidden);
  const countText = (doc: Document) => doc.getElementById("works-count")!.textContent;
  const click = (doc: Document, el: Element) => el.dispatchEvent(new doc.defaultView!.MouseEvent("click", { bubbles: true }));
  const byType = (t: string) => works.filter((w) => w.type === t).length;

  it("filterTypes: only types with works, fixed order, short labels and counts", async () => {
    const { filterTypes } = await import("../src/lib/works");
    const ws = [{ type: "report" }, { type: "journal" }, { type: "conference" }, { type: "journal" }, { type: "dissertation" }] as any;
    expect(filterTypes(ws)).toEqual([
      { type: "journal", label: "Journal", n: 2 },
      { type: "conference", label: "Conference", n: 1 },
      { type: "report", label: "Report", n: 1 },
      { type: "dissertation", label: "Dissertation", n: 1 },
    ]);
    expect(filterTypes([])).toEqual([]);
  });

  it("markup: a Type group outside the Topics disclosure, chips with counts, entries carry data-type", () => {
    const doc = page("/works/");
    const group = doc.querySelector('[data-group="type"]')!;
    expect(group.getAttribute("role")).toBe("group");
    expect(doc.querySelector(`#${group.getAttribute("aria-labelledby")}`)!.text).toBe("Type");
    expect(doc.querySelector("#works-topics")!.querySelector('[data-group="type"]')).toBeNull();
    const chips = group.querySelectorAll(".filter-type");
    expect(chips.map((b) => b.getAttribute("data-type"))).toEqual(["journal", "conference", "preprint", "report", "dissertation"]);
    for (const b of chips) {
      expect(b.getAttribute("aria-pressed")).toBe("false");
      expect(b.querySelector(".n")!.text.replace(/\D/g, "")).toBe(String(byType(b.getAttribute("data-type")!)));
    }
    // type chips are not topic chips
    for (const b of chips) expect(b.hasAttribute("data-tag")).toBe(false);
    const entries = doc.querySelectorAll(".bib-entry");
    expect(entries.length).toBe(works.length);
    for (const e of entries) expect(e.getAttribute("data-type")).toMatch(/^(journal|conference|preprint|report|dissertation)$/);
  });

  it("matches: types are OR within the group, AND with tags and search", () => {
    const e = { search: "sglt2 2024", tags: "thailand", type: "journal" };
    expect(matches(e, [], new Set(), new Set(["journal"]))).toBe(true);
    expect(matches(e, [], new Set(), new Set(["conference"]))).toBe(false);
    expect(matches(e, [], new Set(), new Set(["conference", "journal"]))).toBe(true);
    expect(matches(e, ["sglt2"], new Set(["thailand"]), new Set(["journal"]))).toBe(true);
    expect(matches(e, ["sglt2"], new Set(["myanmar"]), new Set(["journal"]))).toBe(false);
    expect(matches(e, ["2025"], new Set(), new Set(["journal"]))).toBe(false);
    expect(matches(e, [], new Set(), new Set())).toBe(true);
  });

  it("parseQuery and buildQuery round-trip ?types=", () => {
    expect(parseQuery("?types=Journal,%20conference")).toEqual({ search: "", tags: [], types: ["journal", "conference"] });
    expect(buildQuery({ search: " x ", tags: new Set(["thailand"]), types: new Set(["journal", "report"]) }))
      .toBe("search=x&types=journal%2Creport&tags=thailand");
    expect(buildQuery({ search: "", tags: new Set(), types: new Set() })).toBe("");
  });

  it("?types= from the URL selects chips, filters, and updates the count; unknown types are ignored", () => {
    const doc = worksAfterJs("?types=journal,nonsense");
    const n = byType("journal");
    expect(visible(doc).length).toBe(n);
    expect(visible(doc).every((e) => e.dataset.type === "journal")).toBe(true);
    expect(countText(doc)).toBe(`${n} of ${works.length} works`);
    expect(doc.querySelector('.filter-type[data-type="journal"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector('.filter-type[data-type="conference"]')!.getAttribute("aria-pressed")).toBe("false");
    // the topics stay closed: a type is not a topic
    expect(doc.getElementById("works-topics")!.hidden).toBe(true);
    expect(doc.getElementById("works-clear")!.hidden).toBe(false);
  });

  it("clicks toggle types (OR), write ?types= to the URL, keep the hash, and Clear resets", () => {
    const seen: Record<string, unknown> = {};
    worksAfterJs("#top", (doc) => {
      const win = doc.defaultView!;
      click(doc, doc.querySelector('.filter-type[data-type="journal"]')!);
      click(doc, doc.querySelector('.filter-type[data-type="conference"]')!);
      const n = byType("journal") + byType("conference");
      expect(visible(doc).length).toBe(n);
      expect(countText(doc)).toBe(`${n} of ${works.length} works`);
      seen.search = win.location.search;
      seen.hash = win.location.hash;
      click(doc, doc.querySelector('.filter-type[data-type="journal"]')!);
      expect(visible(doc).length).toBe(byType("conference"));
      expect(doc.querySelector('.filter-type[data-type="journal"]')!.getAttribute("aria-pressed")).toBe("false");
      click(doc, doc.getElementById("works-clear")!);
      expect(visible(doc).length).toBe(works.length);
      seen.cleared = win.location.search;
      expect(doc.querySelectorAll('.filter-type[aria-pressed="true"]').length).toBe(0);
    });
    expect(seen).toEqual({ search: "?types=journal%2Cconference", hash: "#top", cleared: "" });
  });

  it("types combine with a topic and with the search", () => {
    const tagged = works.filter((w) => w.type === "journal" && [...(w.conditions ?? []), ...(w.datasource ?? []), ...(w.methods ?? [])].length);
    const w0 = tagged[0];
    const tag = String([...(w0.conditions ?? []), ...(w0.datasource ?? []), ...(w0.methods ?? [])][0]).trim().toLowerCase();
    const doc = worksAfterJs(`?types=journal&tags=${encodeURIComponent(tag)}`);
    const expected = works.filter((w) => w.type === "journal" &&
      [...(w.conditions ?? []), ...(w.datasource ?? []), ...(w.methods ?? [])].some((t: string) => String(t).trim().toLowerCase() === tag)).length;
    expect(expected).toBeGreaterThan(0);
    expect(visible(doc).length).toBe(expected);
    expect(countText(doc)).toBe(`${expected} of ${works.length} works`);

    const doc2 = worksAfterJs(`?types=conference&search=${encodeURIComponent(year0(works, "conference"))}`);
    const exp2 = works.filter((w) => w.type === "conference" && String(w.date).startsWith(year0(works, "conference"))).length;
    expect(visible(doc2).length).toBe(exp2);
    // a year with no work of that type hides that year's heading
    for (const g of Array.from(doc2.querySelectorAll<HTMLElement>(".works-group"))) {
      expect(g.hidden).toBe(!g.querySelector(".bib-entry:not([hidden])"));
    }
  });
});

function year0(ws: any[], type: string): string {
  return String(ws.find((w) => w.type === type && w.date)!.date).slice(0, 4);
}

describe("work-cite-v2.js", () => {
  const BIB = `@article{Teza_2026, title={Incidence and prognosis of {COVID-19}}, volume={32}, number={1}, journal={Clinical Hypertension}, author={Teza, Htun and Attia, John}, year={2026}, pages={1--9}, doi={10.5646/ch.2026.32.e5} }`;

  it("parses BibTeX", () => {
    const p = parseBibTeX(BIB)!;
    expect(p.type).toBe("article");
    expect(p.key).toBe("Teza_2026");
    expect(p.fields.journal).toBe("Clinical Hypertension");
    expect(p.fields.title).toBe("Incidence and prognosis of {COVID-19}");
  });

  it("formats APA, NLM and AMA", () => {
    const f = parseBibTeX(BIB)!.fields;
    const text = (html: string) => parse(html).text;
    expect(text(formatCitation("apa", f))).toBe("Teza, H., & Attia, J. (2026). Incidence and prognosis of COVID-19. Clinical Hypertension, 32(1), 1–9. https://doi.org/10.5646/ch.2026.32.e5");
    expect(text(formatCitation("nlm", f))).toBe("Teza H, Attia J. Incidence and prognosis of COVID-19. Clinical Hypertension. 2026;32(1):1-9. doi: 10.5646/ch.2026.32.e5");
    expect(text(formatCitation("ama", f))).toBe("Teza H, Attia J. Incidence and prognosis of COVID-19. Clinical Hypertension. 2026;32(1):1-9. doi:10.5646/ch.2026.32.e5");
    expect(formatCitation("bibtex", f, BIB)).toContain('class="k"');
  });

  it("converts to RIS", () => {
    const r = bibtexToRIS(BIB)!;
    expect(r.key).toBe("Teza_2026");
    expect(r.ris.split("\r\n")).toEqual(expect.arrayContaining(["TY  - JOUR", "AU  - Teza, Htun", "SP  - 1", "EP  - 9", "ER  - "]));
  });
});

describe("hidden attribute", () => {
  it("base.css makes [hidden] win over component display rules (works filter relies on it)", () => {
    const css = readFileSync(resolve(__dirname, "../src/styles/base.css"), "utf8");
    expect(css).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  });
});

describe("publisher button is DOI only", () => {
  it("publisherHref is empty without a DOI; other full-text links get their own label", async () => {
    const { publisherHref, otherLabel } = await import("../src/lib/works");
    expect(publisherHref({ doi: "", sources: [{ text: "fulltext", url: "https://www.researchgate.net/x" }] } as any)).toBe("");
    expect(publisherHref({ doi: "10.5646/ch.2026.32.e5", sources: [] } as any)).toBe("https://doi.org/10.5646/ch.2026.32.e5");
    expect(otherLabel("fulltext", "https://www.researchgate.net/publication/1")).toBe("ResearchGate");
    expect(otherLabel("fulltext", "https://www.rama.mahidol.ac.th/x.pdf")).toBe("Thesis at Mahidol");
    expect(otherLabel("slides", "/docs/a.pdf")).toBe("Slides");
  });
});

describe("institutionMark", () => {
  it("needs the institution, its logo path and a files record at that path", async () => {
    const { institutionMark } = await import("../src/lib/works");
    const inst = { id: "i1", name: "Mahidol University", data: { logo: "images/institutions/mahidol.png" } };
    const file = { path: "/images/institutions/mahidol.png", file: "mahidol_x.png" };
    const site = (i: any[], f: any[]) => ({ institutions: i, files: f }) as any;
    expect(institutionMark({ institution: "i1" } as any, site([inst], [file]))).toEqual({ name: "Mahidol University", src: "/images/institutions/mahidol.png" });
    expect(institutionMark({ institution: "" } as any, site([inst], [file]))).toBeNull();
    expect(institutionMark({ institution: "i1" } as any, site([inst], []))).toBeNull();
    expect(institutionMark({ institution: "i1" } as any, site([{ ...inst, data: {} }], [file]))).toBeNull();
    expect(institutionMark({ institution: "gone" } as any, site([inst], [file]))).toBeNull();
  });
});
