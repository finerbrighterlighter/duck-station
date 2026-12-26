/**
 * Task 7: posts list and post page.
 *
 * Unit tests call markdown.render directly. Page tests build the site from
 * fixtures once into a temp dir and parse the HTML with node-html-parser.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { parse } from "node-html-parser";
import { render, renderWithToc } from "../src/lib/markdown";
import { loadAll } from "../src/lib/pb";
import { listed as listedPosts, yearLabel } from "../src/lib/posts";
import { plainDist } from "./kit";

const WEB = resolve(__dirname, "..");
let dist = "";

const page = (url: string) => {
  const f = join(dist, url, "index.html");
  expect(existsSync(f), `${url} built`).toBe(true);
  return parse(readFileSync(f, "utf-8"));
};

describe("markdown.render", () => {
  const images = {
    "a (1).jpg": "/posts/x/a_1_x.jpg",
    "a (2).jpg": "/posts/x/a_2_y.jpg",
    "b.jpg": "/posts/x/b_z.jpg",
    "matthew.png": "/posts/x/matthew_q.png",
  };

  it("directives render", () => {
    const html = parse(render(':::gallery{match="a*"}\n:::\n', { math: false, images }));
    const fig = html.querySelector("figure.gallery");
    expect(fig).toBeTruthy();
    expect(fig!.querySelectorAll("img")).toHaveLength(2);
    expect(fig!.querySelectorAll("img").map((i) => i.getAttribute("src"))).toEqual([
      "/posts/x/a_1_x.jpg", "/posts/x/a_2_y.jpg",
    ]);
    // brace lists, as the importer writes them
    const two = parse(render(':::gallery{match="{a (2).jpg,b.jpg}"}\n:::', { math: false, images }));
    expect(two.querySelectorAll("figure.gallery img")).toHaveLength(2);
  });

  it("figure, youtube, opening, pull and section break", () => {
    const md = [
      ':::figure{num="1" src="matthew.png"}', "Matthew's *analysis*.", ":::", "",
      '::youtube{id="wCVkSGJEu30"}', "",
      ":::opening", "First words.", ":::", "",
      "---", "",
      ":::pull", "A pull line.", ":::", "",
      "Time is 10:30 and ratio 1:2, Note:this stays text.",
    ].join("\n");
    const h = parse(render(md, { math: false, images }));
    const fig = h.querySelector("figure#figure-1")!;
    expect(fig.querySelector("img")!.getAttribute("src")).toBe("/posts/x/matthew_q.png");
    expect(fig.querySelector("figcaption")!.text).toContain("Figure 1.");
    expect(fig.querySelector("figcaption em")!.text).toBe("analysis");
    const yt = h.querySelector("figure.youtube a")!;
    expect(yt.getAttribute("href")).toBe("https://www.youtube.com/watch?v=wCVkSGJEu30");
    expect(h.querySelector("iframe")).toBeNull(); // CSP: no third-party frames
    expect(h.querySelector(".opening")!.text).toContain("First words.");
    expect(h.querySelector(".break")!.text.trim()).toBe("~");
    expect(h.querySelector(".pull")!.text).toContain("A pull line.");
    expect(h.text).toContain("Note:this stays text.");
  });

  it("an image alone in its paragraph with a title is a captioned figure that keeps its alt", () => {
    const md = [
      'Text before.', "",
      '![Nine people on a lawn](b.jpg "York, on the ISCB trip, 2022")', "",
      "Inline ![icon](b.jpg \"tip\") stays an image.", "",
      "![No title](b.jpg)",
    ].join("\n");
    const h = parse(render(md, { math: false, images }));
    const figs = h.querySelectorAll("figure.post-figure");
    expect(figs).toHaveLength(1);
    const img = figs[0].querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/posts/x/b_z.jpg");
    expect(img.getAttribute("alt")).toBe("Nine people on a lawn");
    expect(img.getAttribute("title")).toBeUndefined();
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(figs[0].querySelector("figcaption")!.text).toBe("York, on the ISCB trip, 2022");
    expect(figs[0].parentNode!.tagName).not.toBe("P");
    // an image inside prose, or one without a title, renders as before
    expect(h.querySelectorAll("p img")).toHaveLength(2);
    expect(h.querySelector('p img[alt="icon"]')!.getAttribute("title")).toBe("tip");
  });

  it("tables (GFM) and heading ids for the TOC", () => {
    const { html, headings } = renderWithToc("# Top\n\n## One\n\ntext\n\n## Two words\n\n| a | b |\n|---|---|\n| 1 | 2 |\n", { math: false, images: {} });
    const h = parse(html);
    expect(h.querySelector("h1")).toBeNull(); // the page owns the only h1
    expect(h.querySelector("table td")!.text).toBe("1");
    expect(headings.map((x) => x.id)).toEqual(["top", "one", "two-words"]);
    expect(h.querySelector("h2#two-words")).toBeTruthy();
  });

  it("math only when math=true", () => {
    expect(render("Cost is $5 and $6.", { math: true, images: {} })).toContain("katex");
    expect(render("Cost is $5 and $6.", { math: false, images: {} })).not.toContain("katex");
  });
});

describe("posts pages (fixtures build)", () => {
  beforeAll(() => {
    dist = plainDist(); // the shared plain fixtures build (test/kit.ts), read only
  }, 300_000);

  it("post url exact incl. case", async () => {
    const site = await loadAll({ source: "fixtures" });
    const en = site.posts.filter((p) => p.url.startsWith("/posts/"));
    expect(en.length).toBeGreaterThan(30);
    for (const p of en) expect(existsSync(join(dist, p.url, "index.html")), p.url).toBe(true);
    expect(readdirSync(join(dist, "posts"))).toContain("DScHc");
    expect(readdirSync(join(dist, "posts"))).not.toContain("dschc");
    expect(page("/posts/DScHc/").querySelector("h1")!.text).toBeTruthy();
  });

  it("private post not listed but reachable", () => {
    const priv = page("/posts/example_slug/");
    expect(priv.querySelector('meta[name="robots"]')!.getAttribute("content")).toContain("noindex");
    const list = page("/posts/");
    const hrefs = list.querySelectorAll("a").map((a) => a.getAttribute("href"));
    expect(hrefs).not.toContain("/posts/example_slug/");
    expect(hrefs).toContain("/posts/DScHc/");
    // older/newer tiles never point to a private post
    for (const u of ["/posts/DScHc/", "/posts/phd_journal_club/"]) {
      expect(page(u).querySelectorAll(".end a").map((a) => a.getAttribute("href"))).not.toContain("/posts/example_slug/");
    }
  });

  it("math loads KaTeX only when math=true", () => {
    const m = page("/posts/phd_journal_club/");
    expect(m.querySelector('link[href*="katex"]')).toBeTruthy();
    expect(m.querySelector(".katex")).toBeTruthy();
    const n = page("/posts/DScHc/");
    expect(n.querySelector('link[href*="katex"]')).toBeNull();
    expect(n.querySelector(".katex")).toBeNull();
  });

  it("end card present", () => {
    const p = page("/posts/third_publication/");
    const end = p.querySelector(".end")!;
    expect(end.text).toContain("You read all of it.");
    expect(end.text).not.toContain("disappointed"); // the mood is transient (end-mood.js), never in the HTML
    expect(end.querySelector(".mood")!.getAttribute("data-mood")).toBe("I am disappointed.");
    expect(end.querySelector("button")).toBeNull();
    const html = p.toString();
    expect(html).not.toContain("Thank the duck");
    expect(html).not.toContain("data-thanks");
    expect(html).not.toContain("/js/thanks.js");
    expect(p.querySelector('script[src="/js/end-mood.js"]')).toBeTruthy();
    expect(end.querySelectorAll("a.t").length).toBeGreaterThanOrEqual(1);
  });

  it("post page parts: progress, title block, gallery images built, toc, no inline scripts", () => {
    const p = page("/posts/I_was_a_dentist/");
    expect(p.querySelector(".progress")).toBeTruthy();
    expect(p.querySelector(".top h1")!.text).toBe("I was a dentist");
    const imgs = p.querySelectorAll("figure.gallery img");
    expect(imgs.length).toBeGreaterThan(10);
    for (const img of imgs.slice(0, 3)) {
      const src = img.getAttribute("src")!;
      expect(src.startsWith("/posts/I_was_a_dentist/")).toBe(true);
      expect(existsSync(join(dist, decodeURIComponent(src))), src).toBe(true);
      // the served size (lib/served-images.ts; the fixture files are 1x1 PNGs)
      expect([img.getAttribute("width"), img.getAttribute("height")]).toEqual(["1", "1"]);
    }
    expect(p.querySelectorAll("nav.toc a").length).toBeGreaterThanOrEqual(2);
    // JSON-LD is a data block, not a script (CSP script-src does not apply to it)
    for (const s of p.querySelectorAll("script:not([type='application/ld+json'])")) expect(s.getAttribute("src"), "no inline script").toBeTruthy();
  });

  it("posts list: big yellow newest post, filters, no lonely year rows", async () => {
    const list = page("/posts/");
    const site = await loadAll({ source: "fixtures" });
    const listed = listedPosts(site, "en");
    const feat = list.querySelector(".wall .feat")!;
    expect(feat.querySelector(".new")).toBeTruthy();
    expect(feat.getAttribute("href")).toBe(listed[0].url); // newest post by real date, any kind
    expect(list.querySelectorAll(".filters button").map((b) => b.text.replace(/\u200b/g, "").trim())).toEqual([
      "All", "Essays", "Conferences", "Journal clubs", "Tools", "မြန်မာ",
    ]);
    // Chronological: tiles follow real dates (archive posts sit at 2018), newest first.
    const hrefs = list.querySelectorAll(".wall a.t").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(listed.map((p) => p.url));
    const counts = new Map<string, number>();
    for (const p of listed) counts.set(yearLabel(p), (counts.get(yearLabel(p)) ?? 0) + 1);
    const headers = list.querySelectorAll(".wall .year").map((y) => y.text.trim());
    for (const y of headers) expect(counts.get(y), `year ${y} has more than one post`).toBeGreaterThan(1);
    expect(list.querySelectorAll(".wall a.t")).toHaveLength(listed.length);
  });
});

describe("katex assets", () => {
  it("vendored KaTeX CSS matches the katex that rehype-katex renders with (markup and CSS must share a version)", () => {
    const vendored = readFileSync(resolve(__dirname, "../public/vendor/katex/katex.min.css"), "utf8");
    const katexDir = dirname(createRequire(resolve(__dirname, "../node_modules/rehype-katex/index.js")).resolve("katex/package.json"));
    const pkg = readFileSync(join(katexDir, "dist/katex.min.css"), "utf8");
    expect(vendored).toBe(pkg);
  });
});
