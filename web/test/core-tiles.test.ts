// Core tiles on the shared renderer (streamline Phase 6, lib/core-tiles.ts). The byte-for-byte proof
// against the old Astro templates is ops/compare_dist.py; these tests pin the Astro-like rules.
import { describe, expect, it } from "vitest";
import { astroAttr, astroText, citedByHtml, citedByModel, duckHtml, duckModel, duckParts, flapHtml, nextStopHtml, nextStopModel } from "../src/lib/core-tiles";

describe("Astro-like escaping", () => {
  it("text escapes & < > ' \"; attributes escape & and \" only; an empty attribute is its bare name", () => {
    expect(astroText(`a & <b> 'c' "d"`)).toBe("a &amp; &lt;b&gt; &#39;c&#39; &quot;d&quot;");
    expect(astroAttr("href", `/x?a=1&b="2"<'`)).toBe(` href="/x?a=1&amp;b=&quot;2&quot;<'"`);
    expect(astroAttr("alt", "")).toBe(" alt");
    expect(astroAttr("lang", undefined)).toBe("");
  });
});

describe("Duck", () => {
  const about = { href: "/about/", label: "About Htun Teza" };
  it("the station master: the duck and the whole-tile About link, two spaces apart", () => {
    const m = duckModel({ type: "Duck", settings: { colour: "yellow" } } as any, "yellow", "small");
    expect(m.art).toBe("/ducks/navy.svg");
    expect(duckHtml(m, { about })).toBe('<img class="duck" src="/ducks/navy.svg" alt="A low-poly duck, the station master" width="300" height="300" loading="lazy">  ' +
      '<a class="stretch" href="/about/"><span class="sr-only">About Htun Teza</span></a>');
  });
  it("a line: the line is the link, the About name follows it hidden", () => {
    const m = duckModel({ type: "Duck", settings: { line: "Hi & bye" } } as any, "white", "small");
    expect(duckParts(m, { about, srLang: "my" })[1]).toBe(' <p class="line" lang="en"><a class="stretch" href="/about/">Hi &amp; bye<span class="sr-only" lang="my"> About Htun Teza</span></a></p>');
  });
  it("a filler: decorative (bare alt, data-quack), no link; a blank filler draws nothing", () => {
    const m = duckModel({ type: "Duck", settings: { filler: "end" } } as any, "white", "large");
    expect(duckParts(m, { about })).toEqual(['<img class="duck" src="/ducks/chonk.svg" alt width="300" height="300" loading="lazy" data-quack> ', " "]);
    expect(duckHtml(duckModel({ type: "Duck", settings: { filler: "", blank: true } } as any, "light", "small"), { about })).toBe("  ");
  });
});

describe("split-flap value", () => {
  it("one cell per character; separators are sp cells; numbers get commas", () => {
    expect(flapHtml(1234, { size: "l" })).toBe('<span class="flap flap--l" role="img" aria-label="1,234" data-flap data-flap-max="9" style="--n:5">' +
      '<span class="c" aria-hidden="true">1</span><span class="c sp" aria-hidden="true">,</span><span class="c" aria-hidden="true">2</span>' +
      '<span class="c" aria-hidden="true">3</span><span class="c" aria-hidden="true">4</span></span>');
  });
  it("longer than max: plain text; extra attributes come last", () => {
    expect(flapHtml("A VERY LONG PLACE", { attrs: { "data-countdown": "2027-01-18" } })).toBe('<span class="flap flap--m flap--plain" role="img" aria-label="A VERY LONG PLACE" ' +
      'data-flap data-flap-max="12" style="--n:1" data-countdown="2027-01-18"><span class="c plain" aria-hidden="true">A VERY LONG PLACE</span></span>');
  });
});

describe("Next stop", () => {
  const now = new Date("2026-12-08T05:00:00Z");
  it("parts joined by one space; a part that is off keeps its space", () => {
    const m = nextStopModel({ place: "OSLO" }, now);
    expect(nextStopHtml(m, { label: "Next stop", size: "small" })).toMatch(/^<span class="k">Next stop<\/span> <span class="flap flap--l"[^]*<\/span>  $/);
  });
  it("a countdown date: the browser keeps the count (data-countdown); wide sizes", () => {
    const m = nextStopModel({ place: "TRONDHEIM", date: "2027-01-18", format: "countdown", status: "Fish & chips" }, now);
    const html = nextStopHtml(m, { label: "Next stop", size: "wide" });
    expect(html).toContain('class="flap flap--xl"');
    expect(html).toContain('class="flap flap--m" role="img" aria-label="IN 41 DAYS"');
    expect(html).toContain(' data-countdown="2027-01-18">');
    expect(html).toMatch(/<span class="status">Fish &amp; chips<\/span>$/);
  });
});

describe("Cited by", () => {
  const works = [{ doi: "10.1000/a", authors: [{ highlight: true }] }, { doi: "10.1000/b", authors: [{}] }] as any;
  const counts = { "10.1000/a": 1200, "10.1000/b": 34 };
  const link = { href: "https://openalex.org/authors/A1", external: true, dest: "OpenAlex profile" };
  it("the link names the total and where it goes; the number; the works line", () => {
    const html = citedByHtml(citedByModel(works, counts, {}), { label: "Cited by", link, size: "wide" });
    expect(html).toMatch(/^<a class="stretch k" href="https:\/\/openalex.org\/authors\/A1" rel="noopener">Cited by<span class="sr-only"> 1,234, across 2 works\. Open OpenAlex profile<\/span><\/a> <span class="flap flap--xl"/);
    expect(html).toMatch(/<\/span> <span class="status cb-sub" aria-hidden="true">across 2 works, OpenAlex<\/span>$/);
  });
  it("first-author scope; no counts: the quiet line and no works line", () => {
    expect(citedByModel(works, counts, { scope: "first" })).toEqual({ scope: "first", total: 1200, works: 1, known: true });
    const html = citedByHtml(citedByModel(works, {}, {}), { label: "Cited by", link: { ...link, external: false, href: "/works/" }, size: "small" });
    expect(html).toBe('<a class="stretch k" href="/works/">Cited by<span class="sr-only">: no count yet. Open OpenAlex profile</span></a> <span class="cb-none">No count yet.</span> ');
  });
});
