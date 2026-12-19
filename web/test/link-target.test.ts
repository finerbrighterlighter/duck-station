// @vitest-environment jsdom
/** Link targets (decisions.md "Link targets", 2026-12-06): the classifier, the build step and the runtime helper. */
import { afterEach, describe, expect, it } from "vitest";
// @ts-ignore plain JS module served from /js/
import { NEW_TAB_PATHS, linkTab, opensNewTab } from "../public/js/link-target.js";
import { newTabLinks } from "../src/integrations/link-targets";

const NEW_TAB_TEXT = " (opens in a new tab)";

describe("opensNewTab", () => {
  it.each([
    ["relative path", "/posts/x/", false],
    ["relative file", "cv.pdf", false],
    ["own PDF", "/files/cv.pdf", false],
    ["anchor", "#cited-by", false],
    ["apex absolute", "https://htunteza.com/works/", false],
    ["apex http", "http://htunteza.com/", false],
    ["www", "https://www.htunteza.com/about/", false],
    ["beta host", "https://beta.htunteza.com/posts/", false],
    ["apex upper case", "https://HTUNTEZA.com/", false],
    ["mailto", "mailto:a@b.c", false],
    ["tel", "tel:+4712345678", false],
    ["empty", "", false],
    ["missing", null, false],
    ["subdomain now", "https://now.htunteza.com/now.json", true],
    ["subdomain duck", "https://duck.htunteza.com/", true],
    ["subdomain stats", "https://stats.htunteza.com/", true],
    ["subdomain music", "https://music.htunteza.com/", true],
    ["external", "https://doi.org/10.1/x", true],
    ["external http", "http://example.com", true],
    ["protocol-relative external", "//example.com/a", true],
    ["look-alike host", "https://htunteza.com.evil.example/", true],
    ["host suffix", "https://nothtunteza.com/", true],
  ])("%s: %s", (_n, href, want) => {
    expect(opensNewTab(href)).toBe(want);
  });

  it("the screensaver showcase opens in a new tab in every form", () => {
    expect(NEW_TAB_PATHS).toEqual(["/animation", "/animation/", "/animation.html", "/cited-by"]);
    expect(opensNewTab("/cited-by")).toBe(true);
    for (const href of [
      "/animation", "/animation/", "/animation.html", "/animation?duck=wink", "/animation.html#x",
      "https://htunteza.com/animation", "https://htunteza.com/animation.html", "https://htunteza.com/animation?x=1",
      "animation.html",
    ]) expect(opensNewTab(href), href).toBe(true);
    for (const href of ["/animations/", "/animation-old/", "/posts/animation/"]) expect(opensNewTab(href), href).toBe(false);
  });
});

describe("newTabLinks (the build step)", () => {
  const page = (body: string, lang = "en") => `<!DOCTYPE html><html lang="${lang}"><head><link rel="me" href="https://x.example/"><a href="https://h.example/">h</a></head><body>${body}</body></html>`;
  const SR = `<span class="sr-only"> (opens in a new tab)</span>`;

  it("marks an external link: target, rel noopener, the hidden phrase", () => {
    expect(newTabLinks(page(`<a href="https://doi.org/1">DOI</a>`))).toBe(page(`<a href="https://doi.org/1" target="_blank" rel="noopener">DOI${SR}</a>`));
  });

  it("keeps own links, anchors, mailto and tel as they are", () => {
    const b = `<a href="/posts/">P</a><a href="#top">T</a><a href="https://htunteza.com/cv/">CV</a><a href="mailto:a@b.c">M</a><a href="tel:1">T</a><a href="/f/cv.pdf">PDF</a><a>none</a>`;
    expect(newTabLinks(page(b))).toBe(page(b));
  });

  it("marks our subdomains", () => {
    expect(newTabLinks(page(`<a class="stretch" href="https://music.htunteza.com">Song</a>`))).toBe(page(`<a class="stretch" href="https://music.htunteza.com" target="_blank" rel="noopener">Song${SR}</a>`));
  });

  it("keeps existing rel tokens and adds noopener once", () => {
    expect(newTabLinks(page(`<a rel="me" href="https://m.example/@x">M</a>`))).toBe(page(`<a rel="me noopener" href="https://m.example/@x" target="_blank">M${SR}</a>`));
    expect(newTabLinks(page(`<a href="https://a.example/" rel="noreferrer noopener">A</a>`))).toBe(page(`<a href="https://a.example/" rel="noreferrer noopener" target="_blank">A${SR}</a>`));
    expect(newTabLinks(page(`<a href="https://a.example/" rel="nofollow">A</a>`))).toBe(page(`<a href="https://a.example/" rel="nofollow noopener" target="_blank">A${SR}</a>`));
  });

  it("appends the phrase to an aria-label instead of a hidden span", () => {
    expect(newTabLinks(page(`<a href="https://a.example/" aria-label="Wink duck">x</a>`))).toBe(page(`<a href="https://a.example/" aria-label="Wink duck (opens in a new tab)" target="_blank" rel="noopener">x</a>`));
  });

  it("respects an explicit target: a new-tab one gets noopener and the phrase, once", () => {
    const self = `<a href="https://a.example/" target="_self">A</a>`;
    expect(newTabLinks(page(self))).toBe(page(self));
    expect(newTabLinks(page(`<a href="https://a.example/" target="_blank" rel="noopener" aria-label="Duck">x</a>`))).toBe(page(`<a href="https://a.example/" target="_blank" rel="noopener" aria-label="Duck (opens in a new tab)">x</a>`));
    expect(newTabLinks(page(`<a href="/big.webp" target="_blank">A</a>`))).toBe(page(`<a href="/big.webp" target="_blank" rel="noopener">A${SR}</a>`));
    const done = page(`<a href="https://a.example/" target="_blank" rel="noopener">A${SR}</a>`);
    expect(newTabLinks(done)).toBe(done);
  });

  it("marks the screensaver showcase on our own domain", () => {
    expect(newTabLinks(page(`<a href="/animation.html">Ducks</a>`))).toBe(page(`<a href="/animation.html" target="_blank" rel="noopener">Ducks${SR}</a>`));
  });

  it("skips the head, scripts, styles and comments", () => {
    const b = `<script>const s='<a href="https://x.example/">x</a>';</script><style>a[href^="https://"]{}</style><!-- <a href="https://c.example/">c</a> -->`;
    expect(newTabLinks(page(b))).toBe(page(b));
  });

  it("reads the page language: Burmese pages get the Burmese phrase", () => {
    const out = newTabLinks(page(`<a href="https://doi.org/1">DOI</a>`, "my"));
    expect(out).toContain('target="_blank"');
    expect(out).not.toContain("opens in a new tab");
    expect(out).toMatch(/<span class="sr-only"> \(tab .+\)<\/span><\/a>/);
  });

  it("handles single quotes, unquoted values and > inside a value", () => {
    expect(newTabLinks(page(`<a href='https://a.example/' title="a > b">A</a>`))).toBe(page(`<a href='https://a.example/' title="a > b" target="_blank" rel="noopener">A${SR}</a>`));
    expect(newTabLinks(page(`<a href=https://a.example/>A</a>`))).toBe(page(`<a href=https://a.example/ target="_blank" rel="noopener">A${SR}</a>`));
  });

  it("keeps the aria-label's entities as written", () => {
    expect(newTabLinks(page(`<a href="https://a.example/" aria-label="R&amp;D &amp;copy">x</a>`))).toContain(`aria-label="R&amp;D &amp;copy (opens in a new tab)"`);
  });

  it("starts at the real <body>, not one named in a head script", () => {
    const html = `<html lang="en"><head><script>const s = "<body>"; const a = '<a href="https://x.example/">x</a>';</script></head><body><a href="https://y.example/">y</a></body></html>`;
    const out = newTabLinks(html);
    expect(out).toContain(`'<a href="https://x.example/">x</a>'`);
    expect(out).toContain(`<a href="https://y.example/" target="_blank" rel="noopener">y${SR}</a>`);
  });

  it("skips links inside inline SVG", () => {
    const b = `<svg viewBox="0 0 1 1"><a href="https://x.example/"><rect/></a></svg>`;
    expect(newTabLinks(page(b))).toBe(page(b));
  });

  it("reads relative links from the page's address", () => {
    expect(newTabLinks(page(`<a href="animation">A</a>`), "https://htunteza.com/posts/x/")).toBe(page(`<a href="animation">A</a>`));
    expect(newTabLinks(page(`<a href="animation">A</a>`))).toContain('target="_blank"');
  });

  it("returns a page without a body unchanged", () => {
    expect(newTabLinks("<p>x</p>")).toBe("<p>x</p>");
  });
});

describe("linkTab (the runtime helper)", () => {
  afterEach(() => { delete document.documentElement.dataset.i18n; document.body.innerHTML = ""; });
  const a = (html: string) => { document.body.innerHTML = html; return document.body.querySelector("a")! as HTMLAnchorElement; };

  it("marks an external link once", () => {
    const x = linkTab(linkTab(a(`<a href="https://a.example/" rel="noreferrer">A</a>`)));
    expect(x.outerHTML).toBe(`<a href="https://a.example/" rel="noreferrer noopener" target="_blank">A<span class="sr-only">${NEW_TAB_TEXT}</span></a>`);
  });

  it("keeps an explicit other target", () => {
    expect(linkTab(a(`<a href="https://a.example/" target="_self">A</a>`)).outerHTML).toBe(`<a href="https://a.example/" target="_self">A</a>`);
  });

  it("leaves own links alone", () => {
    expect(linkTab(a(`<a href="/posts/">P</a>`)).outerHTML).toBe(`<a href="/posts/">P</a>`);
  });

  it("undoes the mark when the address becomes an own one", () => {
    const x = linkTab(a(`<a href="https://a.example/">A</a>`));
    x.setAttribute("href", "#");
    expect(linkTab(x).outerHTML).toBe(`<a href="#" rel="noopener">A</a>`);
  });

  it("appends to an aria-label, once", () => {
    const x = linkTab(linkTab(a(`<a href="https://a.example/" aria-label="Duck">x</a>`)));
    expect(x.getAttribute("aria-label")).toBe(`Duck${NEW_TAB_TEXT}`);
    expect(x.querySelector(".sr-only")).toBeNull();
  });

  it("uses the page's phrase from <html data-i18n>", () => {
    document.documentElement.dataset.i18n = JSON.stringify({ new_tab: " (tab X)" });
    expect(linkTab(a(`<a href="https://a.example/">A</a>`)).textContent).toBe("A (tab X)");
  });

  it("the build and the browser agree", () => {
    const built = a(newTabLinks(`<html lang="en"><body><a href="https://a.example/" rel="me">A</a></body></html>`).replace(/^.*<body>|<\/body>.*$/g, ""));
    const b = built.cloneNode(true) as HTMLAnchorElement;
    const live = linkTab(a(`<a href="https://a.example/" rel="me">A</a>`));
    for (const x of [b, live]) expect([x.target, x.rel, x.textContent]).toEqual(["_blank", "me noopener", `A${NEW_TAB_TEXT}`]);
  });
});
