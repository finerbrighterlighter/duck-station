// Post meta description: the summary, or else the opening paragraphs (project pass 2026-12-18).
import { describe, expect, it } from "vitest";
import { leadText } from "../src/lib/markdown";
import { postDescription } from "../src/lib/posts";

describe("leadText", () => {
  it("takes top-level paragraphs and skips headings, images, lists and directives", () => {
    const body = "## Intro\n\n![a](x.jpg)\n\n:::gallery{match=\"*\"}\n:::\n\n- a list\n\nFirst [linked](https://e.x) words, `code` too.\n\nSecond.";
    expect(leadText(body, 10)).toBe("First linked words, code too.");
    expect(leadText(body, 200)).toBe("First linked words, code too. Second.");
  });
  it("is empty for a body without paragraphs", () => {
    expect(leadText("![only](x.jpg)")).toBe("");
    expect(leadText("")).toBe("");
  });
});

describe("postDescription", () => {
  it("prefers the summary", () => {
    expect(postDescription({ summary: "A summary.", body: "Body text." })).toBe("A summary.");
  });
  it("falls back to the body and clips at about 160 characters", () => {
    const long = "word ".repeat(80);
    const got = postDescription({ summary: "", body: long });
    expect(got.length).toBeLessThanOrEqual(161);
    expect(got.endsWith("…")).toBe(true);
  });
});

import { galleryAlt } from "../src/lib/markdown";
describe("galleryAlt", () => {
  it("names the page and the place in the gallery, never the file", () => {
    expect(galleryAlt(1, 5, "NHIA Ghana visit")).toBe("NHIA Ghana visit, photo 2 of 5");
    expect(galleryAlt(0, 3)).toBe("Photo 1 of 3");
  });
});
