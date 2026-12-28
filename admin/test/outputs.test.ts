/** "What goes out" on Publish (streamline 2026-12-08, audit C Q2). */
import { describe, expect, test } from "vitest";
import { changedKeys, goesOut, outputsOf } from "../src/screens/Publish/outputs";

const whats = (coll: string, r: Record<string, any>) => outputsOf(coll, r).map((o) => `${o.what} | ${o.when}`);

describe("outputsOf", () => {
  test("a journal work: its page, the lists, the CV files, citations later", () => {
    expect(whats("works", { url: "/works/journal/x/", type: "journal", doi: "10.1/x", published: null })).toEqual([
      "Page /works/journal/x/ | at publish",
      "Works list /works/ and the Works and Featured paper tiles | at publish",
      "CV page /cv/ | at publish",
      "CV PDFs (full and one-page) and the Markdown CV | at publish",
      "Citation counts for this work | when you publish after the 6-hour collector",
    ]);
    expect(whats("works", { url: "/works/report/y/", type: "report", published: { url: "/works/report/old/" } })).toEqual([
      "Page /works/report/y/ | at publish", "Redirect /works/report/old/ → /works/report/y/ | at publish",
      "Works list /works/ and the Works and Featured paper tiles | at publish",
    ]);
  });

  test("settings: Away and Based in reach the data server after the upload; GitHub after the collector", () => {
    const r = { data: { work: { away: [1] }, based_in: { zone: "Europe/Oslo" }, github_repository: ["a"] }, published: { data: { work: {}, based_in: {}, github_repository: [] } } };
    expect(changedKeys(r)).toEqual(["based_in", "github_repository", "work"]);
    expect(whats("settings", r)).toEqual([
      "Place file /data/place.json and the clocks, weather and ducks of the home page | at publish",
      "Working hours copy to the data server (work.json) | within 10 minutes after the upload",
      "GitHub list /data/github-list.json | at publish",
      "GitHub tile | when you publish after the 6-hour collector",
    ]);
  });

  test("settings: the search description goes to the home page (2026-12-09)", () => {
    const r = { data: { search_description: "x" }, published: { data: {} } };
    expect(whats("settings", r)).toEqual(["Home page: the search description and its data for search engines | at publish"]);
  });

  test("profile contacts: CV files, vCard, About and Contact tiles", () => {
    const r = { data: { contacts: [1] }, published: { data: { contacts: [] } } };
    expect(whats("profile", r)).toEqual([
      "CV page /cv/ | at publish", "CV PDFs (full and one-page) and the Markdown CV | at publish",
      "vCard /general/hteza.vcf | at publish", "About page, Contact tiles and the data for search engines | at publish",
    ]);
  });

  test("tiles, a removed post, a private post, a redirect", () => {
    expect(whats("tiles", { layout_name: "phone" })).toEqual(["Home page (phone board) and the home pages of other languages | at publish"]);
    expect(whats("posts", { unpublish: true, published: { url: "/posts/a/", lang: "en" } })[0]).toBe("Removes /posts/a/ | at publish");
    expect(whats("posts", { url: "/posts/p/", private: true, published: null })).toEqual(["Page /posts/p/ | at publish"]);
    expect(whats("redirects", { from: "/a/", to: "/b/" })).toEqual(["Redirect /a/ → /b/ | at publish"]);
  });
});

test("goesOut: each output once, the later ones last", () => {
  const out = goesOut([
    { coll: "works", rec: { url: "/works/journal/x/", type: "journal", doi: "10.1/x" } },
    { coll: "cv_entries", rec: { section: "experience" } },
  ]);
  expect(out.map((o) => o.what)).toEqual([
    "Page /works/journal/x/", "Works list /works/ and the Works and Featured paper tiles", "CV page /cv/",
    "CV PDFs (full and one-page) and the Markdown CV", "Home page and About data for search engines (JSON-LD)", "Citation counts for this work",
  ]);
});
