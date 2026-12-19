/**
 * Text tile body (plan 2026-12-06-text-tile.md, D1, D3, D4): blocks, the ghost copy and the
 * body HTML that Text.astro and the admin board share (lib/text-tile.ts textBodyHtml).
 */
import { describe, expect, it } from "vitest";
import { ghostOf, mdBlocks, renderMd, textBodyHtml } from "../src/lib/text-tile";

describe("mdBlocks and renderMd", () => {
  it("a blank line starts a paragraph; one new line stays a line break", () => {
    expect(mdBlocks("a\nb\n\n  \nc\r\n\r\nd")).toEqual([{ kind: "p", lines: ["a", "b"] }, { kind: "p", lines: ["c"] }, { kind: "p", lines: ["d"] }]);
    expect(renderMd("a\nb")).toEqual({ html: "a<br>b", blocks: 1, flow: false });
    expect(renderMd("a\n\n**b**")).toEqual({ html: "<p>a</p><p><strong>b</strong></p>", blocks: 2, flow: true });
    expect(renderMd("  ")).toEqual({ html: "", blocks: 0, flow: false });
  });

  it("lists: '- ' and '1. ' lines, also right after a paragraph line; a numbered list keeps its start", () => {
    expect(renderMd("- **Dementia** cohort\n- *Stroke* care")).toEqual({ html: "<ul><li><strong>Dementia</strong> cohort</li><li><em>Stroke</em> care</li></ul>", blocks: 1, flow: true });
    expect(renderMd("Now:\n1. one\n2. two\n\nMore.").html).toBe("<p>Now:</p><ol><li>one</li><li>two</li></ol><p>More.</p>");
    expect(renderMd("3) c\n4) d").html).toBe('<ol start="3"><li>c</li><li>d</li></ol>');
    expect(renderMd("-not a list\n2024 was good").html).toBe("-not a list<br>2024 was good");
    // a year with a dot is no list; an empty item is no item
    expect(renderMd("2026. was good\n-   ").html).toBe("2026. was good<br>-");
  });

  it("emphasis never reaches into a link address", () => {
    expect(renderMd("[x](https://a.org/_b_/) *y*").html).toBe('<a href="https://a.org/_b_/" rel="noopener">x</a> <em>y</em>');
  });
});

describe("ghostOf", () => {
  it("links become spans with their lang; hidden hints go", () => {
    expect(ghostOf('<a href="mailto:a@b.co"><span class="sr-only">Email: </span>Mail</a> <a class="above" href="/p/" lang="en">P</a>'))
      .toBe('<span>Mail</span> <span lang="en">P</span>');
  });
});

describe("textBodyHtml", () => {
  it("one paragraph: the text in .tx-f and an aria-hidden ghost", () => {
    expect(textBodyHtml({ text: "16 and ongoing.", mdLinks: true })).toBe(
      '<div class="tx-b"><div class="tx-f"><p class="tx-text">16 and ongoing.</p></div>'
      + '<p class="tx-text tx-g" aria-hidden="true">16 and ongoing.</p></div>');
  });

  it("paragraphs: a div with one <p> each and the gap count in --g", () => {
    const h = textBodyHtml({ text: "One.\n\nTwo [x](/x/).", mdLinks: true });
    expect(h).toBe('<div class="tx-b" style="--g:1"><div class="tx-f"><div class="tx-text"><p>One.</p><p>Two <a href="/x/">x</a>.</p></div></div>'
      + '<div class="tx-text tx-g" aria-hidden="true"><p>One.</p><p>Two <span>x</span>.</p></div></div>');
  });

  it("a text link wraps the text; the ghost has its classes and no link", () => {
    const h = textBodyHtml({ text: "+66 2", mdLinks: false, link: { href: "tel:+662", external: false, hint: "Phone: ", stretch: false } });
    expect(h).toBe('<div class="tx-b"><div class="tx-f"><p class="tx-text tx-has-link"><a class="tx-link" href="tel:+662"><span class="sr-only">Phone: </span>+66 2</a></p></div>'
      + '<p class="tx-text tx-has-link tx-g" aria-hidden="true"><span>+66 2</span></p></div>');
  });

  it("a whole-tile link on the text: the body is the link, outside the size container", () => {
    const h = textBodyHtml({ text: "See [the CV](/cv/).", mdLinks: false, link: { href: "https://x.org/", external: true, hint: "", stretch: true } });
    expect(h).toBe('<a class="stretch tx-b" href="https://x.org/" rel="noopener"><div class="tx-f"><p class="tx-text">See the CV.</p></div>'
      + '<p class="tx-text tx-g" aria-hidden="true">See the CV.</p></a>');
  });

  it("a list is a div of blocks; the gap count counts the list", () => {
    expect(textBodyHtml({ text: "Now:\n- a", mdLinks: true })).toBe('<div class="tx-b" style="--g:1"><div class="tx-f"><div class="tx-text"><p>Now:</p><ul><li>a</li></ul></div></div>'
      + '<div class="tx-text tx-g" aria-hidden="true"><p>Now:</p><ul><li>a</li></ul></div></div>');
    expect(textBodyHtml({ text: "- a", mdLinks: true, hidden: true })).toBe('<div class="tx-b" aria-hidden="true"><div class="tx-f"><div class="tx-text"><ul><li>a</li></ul></div></div>'
      + '<div class="tx-text tx-g" aria-hidden="true"><ul><li>a</li></ul></div></div>');
  });

  it("a live line: one link above the tile link; no text: nothing", () => {
    expect(textBodyHtml({ feedLine: { href: "/posts/a/", text: "A & B", lang: "en" }, mdLinks: true })).toBe(
      '<div class="tx-b"><div class="tx-f"><p class="tx-text"><a class="above" href="/posts/a/" lang="en">A &amp; B</a></p></div>'
      + '<p class="tx-text tx-g" aria-hidden="true"><span lang="en">A &amp; B</span></p></div>');
    expect(textBodyHtml({ text: " ", mdLinks: true })).toBe("");
  });
});
