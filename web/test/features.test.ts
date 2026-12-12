/** Math hint and Mermaid detection (lib/features.ts, plan 2026-12-04 bug 4). */
import { describe, expect, it } from "vitest";
import { findsMath, mermaidIn } from "../src/lib/features";
import { render } from "../src/lib/markdown";

describe("findsMath", () => {
  it.each([
    ["inline", "The mean is $\\mu$ here."],
    ["inline at the end", "So $x^2$"],
    ["inline then punctuation", "Let $a=b$, then go."],
    ["one character", "a $x$ b"],
    ["block", "Before\n\n$$\nE = mc^2\n$$\n\nAfter"],
    ["block on one line", "$$E = mc^2$$"],
    ["inline double dollar", "Text $$a+b$$ text."],
    ["in a list", "- item $\\alpha$"],
    ["in a directive", ":::pull\nsee $\\beta$\n:::"],
    ["math then a price", "We have $x$ and pay $5 later."],
  ])("finds %s", (_n, body) => {
    expect(findsMath(body)).toBe(true);
  });

  it.each([
    ["no dollar", "Plain text."],
    ["empty", ""],
    ["prices", "It cost $5 and $10."],
    ["prices with slash", "Tickets were $5/$10."],
    ["prices on two lines", "From $20\nto $30 each."],
    ["price ranges", "Between $1,000 and $2,000 a month."],
    ["space inside", "a $ x $ b"],
    ["closing followed by a digit", "pay $a$5 now"],
    ["one dollar", "Only $5."],
    ["escaped", "Use \\$x\\$ for that."],
    ["code span", "Write `$x$` in TeX."],
    ["fenced code", "```sh\necho $HOME $PATH\nx=$y$\n```"],
    ["indented code", "    $x$ in code\n"],
    ["empty block", "$$\n$$"],
    ["\\( \\) delimiters (not rendered)", "Inline \\(x^2\\) and \\[y\\]."],
    ["html", "<span>$5</span> and <b>$6</b>"],
    ["price with a bracket", "VPS: $6 for 6 months ($1/month)."],
    ["null", null],
  ])("ignores %s", (_n, body) => {
    expect(findsMath(body)).toBe(false);
  });

  it("matches what the renderer turns into KaTeX", () => {
    const body = "Area $\\pi r^2$.";
    expect(findsMath(body)).toBe(true);
    expect(render(body, { math: true })).toContain("katex");
  });
});

describe("mermaidIn", () => {
  it("finds a ```mermaid fence in the rendered HTML", () => {
    expect(mermaidIn(render("Intro\n\n```mermaid\ngraph TD; A-->B\n```\n"))).toBe(true);
    expect(mermaidIn(render("~~~mermaid\nflowchart LR\n~~~"))).toBe(true);
  });
  it("ignores other mentions", () => {
    for (const body of ["I like mermaid diagrams.", "Use `mermaid` fences.", "```js\nconst mermaid = 1;\n```", "```\nmermaid\n```", "```mermaidx\nA\n```", ""]) {
      expect(mermaidIn(render(body))).toBe(false);
    }
    expect(mermaidIn(null)).toBe(false);
  });
});
