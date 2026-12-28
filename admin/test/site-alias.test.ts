/** The admin imports the site's own renderer and tile rules through "@site". */
import { describe, expect, test } from "vitest";
import { render } from "@site/lib/markdown";
import { REGISTRY } from "@site/lib/tiles";

describe("@site alias", () => {
  test("markdown renders galleries and math in the browser build", () => {
    const html = render(':::gallery{match="*.jpg"}\n:::\n\nArea $a^2$', { math: true, images: { "a.jpg": "/x/a.jpg" } });
    expect(html).toContain('class="gallery"');
    expect(html).toContain("/x/a.jpg");
    expect(html).toContain("katex");
  });
  test("tile registry is readable", () => {
    expect(Object.keys(REGISTRY).length).toBeGreaterThan(0);
  });
});
