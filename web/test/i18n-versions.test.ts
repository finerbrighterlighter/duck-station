/** Localisation S5: which pages each language has (i18n/versions.ts) and the links that follow from it. */
import { describe, expect, it } from "vitest";
import { languages } from "../src/i18n/languages";
import { hasPage, localUrl, pageVersions } from "../src/i18n/versions";
import { citedLink } from "../src/lib/tile-options";
import { existsIn } from "../src/i18n/versions";

const settings = { languages: [{ id: "mm", enabled: true }, { id: "nb", hreflang: "nb", intl: "nb-NO", name: "Norwegian", native: "Norsk", enabled: true }] };
const [en, mm, nb] = languages(settings);
const site = {
  settings,
  pages: [
    { url: "/about/", lang: "en" }, { url: "/mm/about/", lang: "mm" }, { url: "/mm/general/credits/", lang: "mm" },
    { url: "/mm/general/x/", lang: "mm", data: { layout: "protected-document" } }, { url: "/general/x/", lang: "en", data: { layout: "protected-document" } },
    { url: "/nb/", lang: "nb" },
  ],
  posts: [{ id: "p1", lang: "nb", url: "/nb/posts/hei/", private: false }],
} as any;

describe("hasPage", () => {
  it("counts only paths with a template, and protected documents", () => {
    expect(hasPage(site, mm, "/about/")).toBe(true);
    expect(hasPage(site, mm, "/general/credits/")).toBe(false); // a record, but no template builds it
    expect(hasPage(site, mm, "/general/x/")).toBe(true);
    expect(hasPage(site, nb, "/posts/")).toBe(true); // a listed post, no record
    expect(hasPage(site, mm, "/posts/")).toBe(false);
  });
  it("the default language always has its template pages", () => {
    expect(hasPage(site, en, "/posts/")).toBe(true);
    expect(hasPage(site, en, "/works/")).toBe(true);
    expect(pageVersions(site, "/posts/").map((v) => v.href)).toEqual(["/posts/", "/nb/posts/"]);
  });
  it("links fall back to the default page", () => {
    expect(localUrl(site, mm, "/general/credits/")).toEqual({ href: "/general/credits/", own: false });
    expect(localUrl(site, nb, "/posts/")).toEqual({ href: "/nb/posts/", own: true });
  });
  it("the Cited by tile links to /works/ when the language has no works list", () => {
    expect(citedLink({}, "", nb, existsIn(site, nb)).href).toBe("/works/");
    expect(citedLink({ href: "/nb/works/" }, "", nb).dest).toBe("All works");
  });
});
