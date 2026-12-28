/**
 * Crossover prerequisites in the built site (docs/plans/done/2026-12-05-crossover.md): the
 * GoatCounter loader on every page and no direct tag (R1), the 404 canonical and the two
 * redirects (C4), the works-only /index.xml with Hugo's GUIDs and the full /feed.xml (R3).
 * Reads the shared plain fixtures build (test/kit.ts plainDist).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "node-html-parser";
import { plainDist } from "./kit";

// the items of https://htunteza.com/index.xml (Hugo) on 2026-12-05, in its order
const HUGO_GUIDS = [
  "https://htunteza.com/works/journal/2026_incidence-and-prognosis-of-apparent-treatment-resistant-hypertension-a-multi-state-analysis-using-real-world-evidence/",
  "https://htunteza.com/works/journal/2025_factors_associated_with_new_onset_atrial_fibrillation/",
  "https://htunteza.com/works/journal/2025_uncertainty_aware_approach_for_multiple_imputation/",
  "https://htunteza.com/works/journal/2024_effects_of_sglt2_inhibitors_on_ckd_progression/",
  "https://htunteza.com/works/journal/2023_external_validation_penn_hernia_model/",
  "https://htunteza.com/works/journal/2023_development_of_risk_prediction_models_for_severe_periodontitis/",
  "https://htunteza.com/works/journal/2023_transitions_from_hypertension_to_cvd_outcomes/",
  "https://htunteza.com/works/dissertation/2021_periodontitis_ml_dissertation/",
  "https://htunteza.com/works/conference/2021_clincal_prediction_of_chronic_periodontitis/",
  "https://htunteza.com/works/preprint/2020_sars_cov2_epidemiology_myanmar/",
];

let dist = "";
const read = (p: string) => readFileSync(join(dist, p), "utf-8");
const guids = (xml: string) => parse(xml, { parseNoneClosedTags: true }).querySelectorAll("item guid").map((g) => g.text.trim());

function htmlFiles(dir: string, out: string[] = []): string[] {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) htmlFiles(p, out);
    else if (d.name.endsWith(".html")) out.push(p);
  }
  return out;
}

beforeAll(() => {
  dist = plainDist();
}, 300_000);

describe("GoatCounter loader (R1)", () => {
  it("every page loads /js/count-main-v2.js and none carries the GoatCounter tag itself", () => {
    // pages made with Base.astro (alias pages such as /en/ are bare meta refreshes)
    const pages = htmlFiles(dist).filter((f) => readFileSync(f, "utf-8").includes('<main id="main"'));
    expect(pages.length).toBeGreaterThan(50);
    for (const f of pages) {
      const html = readFileSync(f, "utf-8");
      expect(html, f).toContain('<script type="module" src="/js/count-main-v2.js"></script>');
      expect(html, f).not.toContain("data-goatcounter");
      expect(html, f).not.toContain("gc.zgo.at");
    }
    // dist/js is minified after the build (integrations/minify-js.ts): match the check, not its spaces
    expect(read("js/count-main-v2.js")).toMatch(/location\.hostname\s*===\s*"htunteza\.com"/);
  });
});

describe("404 and redirects (C4)", () => {
  it("each 404 page names its own file as canonical and og:url", () => {
    for (const [file, url] of [["404.html", "https://htunteza.com/404.html"], ["mm/404.html", "https://htunteza.com/mm/404.html"]]) {
      const doc = parse(read(file));
      expect(doc.querySelector('link[rel="canonical"]')!.getAttribute("href"), file).toBe(url);
      expect(doc.querySelector('meta[property="og:url"]')!.getAttribute("content"), file).toBe(url);
      expect(read(file)).not.toMatch(/\/404\/"/);
    }
  });

  it("_redirects sends /blood-records/ and /assets/general/* on with 301", () => {
    const lines = read("_redirects").split("\n").map((l) => l.trim());
    expect(lines).toContain("/blood-records/ /blood/ 301");
    expect(lines).toContain("/blood-records /blood/ 301");
    expect(lines).toContain("/assets/general/* /general/:splat 301");
  });

  it("_redirects sends the old /general/ files to the current ones; each target is in the build (audit B-T8)", () => {
    const lines = read("_redirects").split("\n").map((l) => l.trim());
    const rules: [string, string][] = [
      ["/general/duck_mascot.png", "/duck_mascot.svg"], ["/general/duck_mascot.webp", "/duck_mascot.svg"],
      ["/general/duck_mascot.svg", "/duck_mascot.svg"], ["/general/duck_quack.mp3", "/sounds/duck_quack.mp3"],
      ["/general/scrobbling.gif", "/about/"],
    ];
    for (const [from, to] of rules) expect(lines).toContain(`${from} ${to} 301`);
    expect(read("duck_mascot.svg")).toContain("<svg");
    expect(read("about/index.html")).toContain("<main");
    // /sounds/duck_quack.mp3 is a private asset (ops/sync_private_assets.py; a public clone has none):
    // the publish build has it, checked in the end-state build of the legacy drop (decisions.md 2026-12-08)
  });
});

describe("/cv/ PIN document links (owner, 2026-12-08)", () => {
  it("a row with a proof link shows it after the row as a small text link", () => {
    const html = read("cv/index.html");
    expect(html).toMatch(/<p class="proof"[^>]*><a href="\/general\/msc-transcript\/"[^>]*>Transcript<\/a><\/p>/);
    expect(html.match(/class="proof"/g)).toHaveLength(1);
  });
});

describe("feeds (R3)", () => {
  it("/index.xml is Hugo's works feed: same title, same items in the same order", () => {
    const xml = read("index.xml");
    const channel = parse(xml, { parseNoneClosedTags: true }).querySelector("channel")!;
    expect(channel.querySelector("title")!.text).toBe("Htun Teza: works");
    expect(xml).toContain("<link>https://htunteza.com/works/</link>");
    expect(xml).toContain('<atom:link href="https://htunteza.com/index.xml" rel="self"');
    expect(guids(xml)).toEqual(HUGO_GUIDS);
    expect(xml).toContain("<category>Conference proceedings</category>");
    expect(xml).not.toContain("/posts/");
  });

  it("/feed.xml has the posts and every work, newest first, and the head links both feeds", () => {
    const xml = read("feed.xml");
    const all = guids(xml);
    for (const g of HUGO_GUIDS) expect(all).toContain(g);
    expect(all.some((g) => g.includes("/posts/"))).toBe(true);
    expect(all.some((g) => g.includes("/works/conference/2022_screening_models_for_periodontitis/"))).toBe(true);
    const dates = parse(xml, { parseNoneClosedTags: true }).querySelectorAll("item pubDate").map((d) => Date.parse(d.text));
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
    expect(xml).toContain('<atom:link href="https://htunteza.com/feed.xml" rel="self"');
    const head = parse(read("index.html")).querySelectorAll('link[rel="alternate"][type="application/rss+xml"]');
    expect(head.map((l) => l.getAttribute("href"))).toEqual(["/feed.xml", "/index.xml"]);
  });
});

describe("versioned script names (R6)", () => {
  it("no page loads Hugo's script names; the -v2 files exist", () => {
    for (const name of ["protected-document", "work-cite", "mermaid-init", "count-main"]) {
      expect(read(`js/${name}-v2.js`).length).toBeGreaterThan(100);
      expect(() => read(`js/${name}.js`)).toThrow();
    }
    const html = htmlFiles(dist).map((f) => readFileSync(f, "utf-8")).join("\n");
    expect(html).not.toMatch(/\/js\/(protected-document|work-cite|mermaid-init|count-main)\.js/);
    expect(html).toContain("/js/work-cite-v2.js");
    expect(html).toContain("/js/protected-document-v2.js");
  });
});
