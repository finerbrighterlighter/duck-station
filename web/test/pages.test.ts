/**
 * Task 8: CV, pages, protected documents, generated files, headers and redirects.
 * Reads the shared plain fixtures build (test/kit.ts plainDist).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR } from "../src/lib/pb";
import { plainDist } from "./kit";
import { SEED, duckLinkName, packRules, rulePick } from "../src/lib/name-rules";
import { t } from "../src/i18n/catalog";

const WEB = resolve(__dirname, "..");
// a copy in the repo (the old site's file outside the repo made the test depend on that checkout)
const HUGO_REDIRECTS = join(__dirname, "fixtures", "hugo-between-redirects.txt");
const TAILNET = ".ts.net:8443"; // no tailnet host in the CSP

const fixture = (name: string): any[] => JSON.parse(readFileSync(join(FIXTURES_DIR, `${name}.json`), "utf-8"));
const snap = (name: string) => fixture(name).map((r) => r.published).filter(Boolean);

let dist = "";
const read = (p: string) => readFileSync(join(dist, p), "utf-8");
const html = (p: string) => parse(read(join(p, "index.html")));

beforeAll(() => {
  dist = plainDist(); // the shared plain fixtures build (test/kit.ts), read only
}, 300_000);

describe("generated files", () => {
  it("every files record lands at its exact path", () => {
    const paths = snap("files").map((f) => f.path as string);
    expect(paths.length).toBeGreaterThan(50);
    const missing = paths.filter((p) => !existsSync(join(dist, p)));
    expect(missing).toEqual([]);
    expect(existsSync(join(dist, "/docs/2021_Clinical Prediction of Chronic Periodontitis.pdf"))).toBe(true);
  });

  it("_redirects contains every line of the hugo_between _redirects copy (test/fixtures)", () => {
    const ours = read("_redirects").split("\n").map((l) => l.trim());
    const theirs = readFileSync(HUGO_REDIRECTS, "utf-8").split("\n").map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    expect(theirs.length).toBeGreaterThan(5);
    for (const line of theirs) expect(ours).toContain(line);
    // and the redirects collection
    expect(ours).toContain("/posts/thaihai_datathon/ /posts/thahai_datathon/ 301");
    // the Cited by tile's link to all citing works (openalex.json citing_url, 2026-12-18)
    expect(ours).toContain("/cited-by https://openalex.org/works?filter=cites:W1|W2 302");
  });

  it("_headers keeps the CSP and no longer allows the PocketBase tailnet origin", () => {
    const h = read("_headers");
    const csp = h.split("\n").find((l) => l.includes("Content-Security-Policy:"))!;
    expect(csp).toBeTruthy();
    expect(csp).toMatch(/connect-src [^;]*'self'/);
    expect(csp).not.toContain(TAILNET); // only the removed thanks counter fetched it
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it("homes have no thanks tile; the Burmese home has no link row", () => {
    for (const p of ["/", "/mm/"]) {
      const doc = html(p);
      expect(doc.querySelector(".t-Thanks")).toBeNull();
      expect(doc.querySelector("[data-api]")).toBeNull();
      expect(doc.toString()).not.toMatch(/thank/i);
    }
    expect(html("/mm/").querySelector(".mm-links")).toBeNull();
  });

  it("llms.txt excludes private posts", () => {
    const priv = snap("posts").filter((p) => p.private);
    expect(priv.length).toBeGreaterThan(0);
    for (const file of ["llms.txt", "llms-full.txt"]) {
      const txt = read(file);
      expect(txt).toContain("/posts/261029-uncertainty-imputation-package/"); // newest post
      if (file === "llms-full.txt") expect(txt).toContain("/posts/DScHc/"); // full lists every public post
      for (const p of priv) expect(txt).not.toContain(p.url);
    }
  });

  it("feed.xml lists posts newest first", () => {
    const xml = parse(read("feed.xml"), { parseNoneClosedTags: true });
    const links = xml.querySelectorAll("item").map((i) => i.querySelector("guid")!.text.trim());
    const posts = snap("posts").filter((p) => !p.private && p.lang === "en");
    const want = [...posts].sort((a, b) => b.date.localeCompare(a.date)).map((p) => `https://htunteza.com${p.url}`);
    const got = links.filter((l) => want.includes(l));
    expect(got).toEqual(want);
    for (const p of snap("posts").filter((p) => p.private)) expect(read("feed.xml")).not.toContain(p.url);
  });

  it("sitemaps: index points at en and mm; private pages left out", () => {
    expect(read("sitemap.xml")).toContain("https://htunteza.com/en/sitemap.xml");
    expect(read("sitemap.xml")).toContain("https://htunteza.com/mm/sitemap.xml");
    const en = read("en/sitemap.xml");
    expect(en).toContain("<loc>https://htunteza.com/cv/</loc>");
    expect(en).toContain("<loc>https://htunteza.com/posts/DScHc/</loc>");
    expect(en).not.toContain("/general/msc-transcript/");
    expect(en).not.toContain("/posts/example_slug/");
    expect(read("mm/sitemap.xml")).toContain("<loc>https://htunteza.com/mm/posts/a-phe-ein/</loc>");
  });
});

describe("pages", () => {
  it("general pages are noindex", () => {
    const docs = snap("pages").filter((p) => p.lang === "en" && p.data?.layout === "protected-document");
    expect(docs.length).toBe(4);
    for (const url of ["/general/", ...docs.map((d) => d.url)]) {
      const robots = html(url).querySelector('meta[name="robots"]');
      expect(robots?.getAttribute("content"), url).toContain("noindex");
    }
  });

  it("protected document page carries the gate data and its script", () => {
    const doc = html("/general/msc-transcript/");
    const gate = doc.querySelector("section.gate")!;
    expect(gate.getAttribute("data-src")).toBe("/general/documents/d6e5609a2d5acdbcd5627a56cdb2ea50.pdf");
    expect(gate.getAttribute("data-verifier")).toMatch(/^[0-9a-f]{64}$/);
    expect(doc.querySelector('script[src="/js/protected-document-v2.js"]')).toBeTruthy();
    expect(doc.querySelectorAll("script:not([src]):not([type='application/ld+json'])").length).toBe(0); // CSP: no inline scripts (JSON-LD is data)
  });

  it("cv page: NTNU entry has the live dot before its until date; downloads present", () => {
    const cv = html("/cv/");
    const next = cv.querySelector(".row.next")!;
    expect(next.text).toContain("NTNU");
    expect(next.querySelector(".live")).toBeTruthy(); // until 2027-01-15, build runs before it
    const hrefs = cv.querySelectorAll(".dl a").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining([
      "/general/cv/cv_htunteza.pdf", "/general/cv_short/cv_short_htunteza.pdf", "/general/cv/cv_htunteza.md",
    ]));
  });

  it("cv page prints as the CV: no nav, mascot, buttons or live dot; the bar prints the navy lockup", () => {
    const page = html("/cv/");
    // the lockup bar (brand-site, 2026-12-07): the navy lockup is the <img> fallback, so paper gets it
    expect(page.querySelector("header.bar .home.lockup img")?.getAttribute("src")).toBe("/house-style/lockup/lockup-single-navy.svg");
    const css = page.querySelectorAll('link[rel="stylesheet"]').map((l) => read(l.getAttribute("href")!)).join("\n")
      + page.querySelectorAll("style").map((s) => s.text).join("\n");
    // the cv page's own print block only: from "@media print{header.bar" to its closing brace
    const start = css.indexOf("@media print{header.bar");
    expect(start).toBeGreaterThan(-1);
    let depth = 0, end = start;
    for (let i = css.indexOf("{", start); i < css.length; i++) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}" && --depth === 0) { end = i; break; }
    }
    const print = css.slice(start, end + 1);
    const rule = (sel: RegExp) => print.match(new RegExp(`(?:^|[{}])([^{}]*${sel.source}[^{}]*)\\{([^}]*)\\}`))?.[2] ?? "";
    expect(rule(/header\.bar nav/)).toContain("display:none");
    expect(rule(/header\.bar \.lockup img/)).toContain("width:50mm");
    expect(rule(/\.dl\[/)).toContain("display:none");
    expect(rule(/\.live\[/)).toContain("display:none");
    expect(css).toMatch(/@page\{margin:15mm 16mm\}/);
  });

  it("about, blood, credits and 404 exist", () => {
    expect(html("/about/").querySelector("h1")!.text).toContain("About");
    expect(html("/about/").querySelector("main h2")).toBeTruthy(); // body Markdown rendered
    expect(html("/blood/").text).toContain("National Blood Center");
    expect(html("/general/credits/").querySelector("h1")!.text).toContain("Credits");
    expect(existsSync(join(dist, "404.html"))).toBe(true);
  });

  it("more ducks pass: Name tile rules, work head duck, Credits Software duck", () => {
    // fixtures have no duck_rules: the Name tile carries the seed rules (labels, no notes or groups)
    const rules = html("/").querySelectorAll("[data-name-tile]").map((t) => t.getAttribute("data-duck-rules")!.split("|"));
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      expect(r[0]).toBe("10-05~10-05~birthday~Birthday duck. Another lap around the sun.");
      expect(r[1]).toMatch(/^a~a~aurora~/);
      expect(r.join("|")).not.toMatch(/group|Tabodwe \(Htamane\)/);
    }
    // every page (owner, 2026-12-07): the lockup, no mascot duck, no name text
    const lockupOf = (p: string) => {
      const a = html(p).querySelector("header.bar a.home.lockup");
      expect(a, p).toBeTruthy();
      expect(a!.querySelectorAll("img").map((i) => i.getAttribute("alt")), p).toEqual(["Htun Teza"]);
      expect(a!.querySelector("span"), p).toBeNull();
      return [...a!.querySelectorAll("source").map((x) => `${x.getAttribute("media")} ${x.getAttribute("srcset")}`), a!.querySelector("img")!.getAttribute("src")];
    };
    const W = "/house-style/lockup/lockup-single-white.svg";
    const N = "/house-style/lockup/lockup-single-navy.svg";
    const DW = "screen and (max-width: 760px) /house-style/logo/duck-white.svg";
    const DM = "screen and (max-width: 760px) /house-style/logo/duck-mono-navy.svg";
    const LM = "screen and (min-width: 761px) /house-style/lockup/lockup-single-mono-navy.svg";
    const LIGHT = ["screen and (prefers-color-scheme: dark) and (max-width: 760px) /house-style/logo/duck-white.svg",
      "screen and (max-width: 760px) /house-style/logo/duck-navy.svg", `screen and (prefers-color-scheme: dark) and (min-width: 761px) ${W}`, N];
    // the mark follows its ground (the first block, set after the build by integrations/head-tone.ts):
    // white on navy, one-colour navy on yellow, colour navy on white; paper gets the colour navy lockup
    expect(lockupOf("/works/")).toEqual([DW, `screen and (min-width: 761px) ${W}`, N]);
    expect(lockupOf("/cv/")).toEqual([DW, `screen and (min-width: 761px) ${W}`, N]);
    expect(lockupOf("/posts/")).toEqual([DW, `screen and (min-width: 761px) ${W}`, N]);
    expect(lockupOf("/works/journal/2023_development_of_risk_prediction_models_for_severe_periodontitis/")).toEqual([DM, LM, N]);
    // no facts block: the desktop bar is white, so dark mode takes the white mark there
    expect(lockupOf("/works/conference/2022_big_cohort_data_for_ncds/")).toEqual([DM, `screen and (prefers-color-scheme: dark) and (min-width: 761px) ${W}`, N]);
    for (const p of ["/about/", "/blood/", "/general/credits/", "/posts/blood_2022/"]) expect(lockupOf(p), p).toEqual([DM, LM, N]);
    expect(lockupOf("/house-style/")).toEqual(LIGHT);
    expect(html("/").querySelector("header.bar a.home.lockup")).toBeTruthy();
    // no page keeps a mascot duck in the bar
    for (const p of ["/", "/posts/", "/about/", "/blood/", "/general/credits/", "/house-style/", "/posts/blood_2022/"]) {
      expect(html(p).querySelectorAll('header.bar img[src*="duck_mascot"], header.bar img[src^="/ducks/"]').length, p).toBe(0);
    }
    expect(html("/general/credits/").querySelectorAll(".h-duck").length).toBe(0);
  });
});

describe("discovery paths (2026-12-03)", () => {
  const footLinks = (p: string) => {
    const foot = html(p).querySelector("footer.site-foot");
    expect(foot, p).toBeTruthy();
    expect(foot!.closest("main"), p).toBeNull(); // after the content, outside main
    expect(foot!.closest(".tiles"), p).toBeNull(); // outside the tile grid and its checks
    return foot!.querySelectorAll("a").map((a) => [a.getAttribute("href"), a.text.replace(/\u200b/g, "").trim()]);
  };

  it("footer has About, Credits, House style and the data railway line on the home page and a post (Blood donation hidden, 2026-12-08)", () => {
    for (const p of ["/", "/posts/blood_2022/", "/works/", "/about/"]) {
      expect(footLinks(p), p).toEqual([
        ["/about/", "About"], ["/general/credits/", "Credits"], ["/house-style/", "House style"],
        ["/exhibition/", "Between Observations →"], // internal: same tab, → (2026-12-09)
        ["https://now.htunteza.com/", "data railway ↗ (opens in a new tab)"], // link-targets adds the hidden words
      ]);
      expect(html(p).querySelector("footer .foot-also")!.text.replace(/\u200b/g, ""), p)
        .toBe("Exhibition: Between Observations → · Live data: data railway ↗ (opens in a new tab)");
      expect(html(p).querySelector('footer a[href="/exhibition/"]')!.hasAttribute("target"), p).toBe(false);
    }
    expect(html("/about/").querySelector('footer a[href="/about/"]')!.getAttribute("aria-current")).toBe("page");
  });

  it("Burmese footer uses the Burmese pages and labels", () => {
    const links = footLinks("/mm/");
    expect(links.map((l) => l[0])).toEqual(["/mm/about/", "/general/credits/", "/house-style/", "/exhibition/", "https://now.htunteza.com/"]);
    expect(html("/mm/").querySelector('footer a[href="/exhibition/"]')!.getAttribute("hreflang")).toBe("en");
    expect(links[2][1]).toBe("House style (English)");
    expect(links[0][1]).toBe("အကြောင်း");
    expect(links[1][1]).toContain("(English)");
    expect(html("/mm/").querySelector('footer a[href="/general/credits/"]')!.getAttribute("hreflang")).toBe("en");
  });

  it("the Name duck links only to its rule's link: the build's own day (fixtures: the seed rules)", () => {
    const [v, l, h] = rulePick(packRules(SEED).packed, new Date(), 1);
    for (const p of ["/", "/mm/"]) {
      const tile = html(p).querySelector("[data-name-tile]")!;
      const duck = tile.querySelector(".hide-duck")!;
      expect(duck, p).toBeTruthy();
      expect(duck.hasAttribute("data-href"), p).toBe(false); // the old About target is gone
      expect(tile.classList.contains("duck-rule"), p).toBe(!!v);
      if (h) {
        expect(duck.tagName, p).toBe("A");
        expect([duck.getAttribute("href"), duck.getAttribute("target"), duck.getAttribute("rel"), duck.getAttribute("aria-label")])
          .toEqual([h, "_blank", "noopener", `${duckLinkName(l, v)}${t(p === "/mm/" ? "mm" : "en", "js.new_tab")}`]);
      } else {
        expect(tile.querySelector("a"), p).toBeNull();
        expect(duck.tagName, p).toBe("SPAN");
        expect(duck.hasAttribute("tabindex"), p).toBe(false);
      }
    }
  });

  it("the Duck tile links to About; fillers do not", () => {
    const doc = html("/");
    const a = doc.querySelector(".t-Duck:not(.filler) a.stretch")!;
    expect(a.getAttribute("href")).toBe("/about/");
    expect(a.text).toContain("The duck runs this station.");
    expect(a.text).toContain("About Htun Teza");
    expect(doc.querySelectorAll(".t-Duck.filler a").length).toBe(0);
    expect(html("/mm/").querySelector(".t-Duck:not(.filler) a.stretch")!.getAttribute("href")).toBe("/mm/about/");
  });

  it("About has the off-duty paragraph with the hugo_between links", () => {
    const hrefs = (p: string) => html(p).querySelectorAll("main a").map((a) => a.getAttribute("href"));
    const ext = ["https://unsplash.com/@finerbrighterlighter", "https://anilist.co/user/finer", "https://simkl.com/"];
    expect(html("/about/").querySelector("h2#off-duty")!.text).toBe("Off duty");
    expect(hrefs("/about/")).toEqual(expect.arrayContaining(["/blood/", ...ext]));
    expect(hrefs("/mm/about/")).toEqual(expect.arrayContaining(["/mm/blood/", ...ext]));
  });

  it("llms.txt and llms-full.txt list /blood/ with a description", () => {
    for (const f of ["llms.txt", "llms-full.txt"]) {
      expect(read(f)).toMatch(/^- \[Blood donation\]\(https:\/\/htunteza\.com\/blood\/\): \S.+$/m);
    }
  });
});

describe("house style page (2026-12-07)", () => {
  it("builds with the lockup, a white header, alt text on every image and lazy images below the header (not the mark cards)", () => {
    const page = html("/house-style/");
    expect(page.querySelector("h1")!.text).toBe("House style");
    expect(page.querySelector("header.bar .home img")!.getAttribute("src")).toBe("/house-style/lockup/lockup-single-navy.svg");
    const head = page.querySelector(".hs-head")!;
    expect(head.getAttribute("data-head")).toBe("white");
    // first match wins: phone dark, phone, dark, then the img (light, wide)
    expect(head.querySelectorAll("source").map((s) => [s.getAttribute("media"), s.getAttribute("srcset")])).toEqual([
      ["screen and (max-width: 760px) and (prefers-color-scheme: dark)", "/house-style/lockup/lockup-stacked-white.svg"],
      ["(max-width: 760px)", "/house-style/lockup/lockup-stacked-navy.svg"],
      ["screen and (prefers-color-scheme: dark)", "/house-style/lockup/lockup-single-white.svg"],
    ]);
    expect(head.querySelector("img")!.getAttribute("src")).toBe("/house-style/lockup/lockup-single-navy.svg");
    const imgs = page.querySelectorAll("main img");
    expect(imgs.length).toBeGreaterThan(20);
    for (const img of imgs) expect(img.getAttribute("alt")?.trim(), img.getAttribute("src")!).toBeTruthy();
    // lazy below the header, except the mark cards: eager, and a print-only navy copy (.prt), so paper shows the navy files (brand-site 2026-12-07)
    for (const img of page.querySelectorAll(".hs img")) {
      expect(img.getAttribute("loading"), img.getAttribute("src")!).toBe(img.closest(".marks") ? undefined : "lazy");
    }
    for (const img of page.querySelectorAll("main img")) expect(existsSync(join(dist, img.getAttribute("src")!)), img.getAttribute("src")!).toBe(true);
  });

  it("downloads exist, each row names a licence; own files open in the same tab, other sites in a new tab", () => {
    const page = html("/house-style/");
    const rows = page.querySelectorAll(".dl tbody tr");
    expect(rows.length).toBe(6);
    for (const r of rows) {
      expect(r.querySelectorAll("td")[1].text).toMatch(/^(All rights reserved|CC BY 4\.0)/);
      for (const a of r.querySelectorAll("td ul a")) {
        expect(existsSync(join(dist, a.getAttribute("href")!)), a.getAttribute("href")!).toBe(true);
        expect(a.getAttribute("target")).toBeUndefined();
      }
    }
    const link = (h: string) => page.querySelector(`a[href="${h}"]`)!;
    expect(link("https://duck.htunteza.com").getAttribute("target")).toBe("_blank");
    expect(link("/animation").getAttribute("target")).toBe("_blank");
    expect(link("https://github.com/finerbrighterlighter/duck-mascot").getAttribute("target")).toBe("_blank");
    expect(page.text).toContain("Duck mascot by Htun Teza, CC BY 4.0");
  });

  it("counts the kit ducks from kit-ducks.json and links the public guide repo", () => {
    const page = html("/house-style/");
    const kit = JSON.parse(readFileSync(join(WEB, "src", "lib", "kit-ducks.json"), "utf-8"));
    expect(page.querySelector("#hs-ducks")!.parentNode!.text).toContain(`The kit has ${kit.length} ducks.`);
    expect(page.querySelectorAll(".ducks li").length).toBe(12);
    const guide = page.querySelector('.close a[href="https://github.com/finerbrighterlighter/house-style"]');
    expect(guide).not.toBeNull();
    expect(guide!.getAttribute("target")).toBe("_blank");
    expect(page.querySelector(".close")!.text).not.toContain("not public yet");
    const walls = page.querySelector('section[aria-labelledby="hs-use"] a[href="https://github.com/finerbrighterlighter/house-wallpapers"]');
    expect(walls).not.toBeNull();
    expect(walls!.getAttribute("target")).toBe("_blank");
  });

  it("is in the English sitemap", () => {
    expect(read("en/sitemap.xml")).toContain("<loc>https://htunteza.com/house-style/</loc>");
  });
});
