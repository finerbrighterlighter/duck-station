// @vitest-environment jsdom
/**
 * Link targets in the browser (decisions.md "Link targets", 2026-12-06): every script that makes
 * a link or points one to a new address applies public/js/link-target.js linkTab.
 */
import { afterEach, describe, expect, it } from "vitest";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";
// @ts-ignore plain JS module served from /js/
import { renderCovers } from "../public/js/tiles-covers.js";
// @ts-ignore plain JS module served from /js/
import * as fb from "../public/js/tiles-feeds.js";
// @ts-ignore plain JS module served from /js/
import { render as citedRender } from "../public/js/cited-by.js";

const SR = " (opens in a new tab)";
const newTab = (a: Element | null) => [a?.getAttribute("target"), a?.getAttribute("rel")?.split(" ").includes("noopener"), a?.querySelector(".sr-only:last-child")?.textContent];

afterEach(() => { document.body.innerHTML = ""; });

describe("runtime links follow the rule", () => {
  it("covers (Watching, Reading): each item link opens in a new tab", () => {
    document.body.innerHTML = `<div data-covers="anilist" class="cov-list"><ul data-covers-list></ul></div>`;
    renderCovers(document.querySelector("[data-covers]"), [{ title: "One Piece", href: "https://anilist.co/manga/30013", kind: "manga" }, { title: "No link" }]);
    const a = document.querySelector("[data-covers-list] a");
    expect(newTab(a)).toEqual(["_blank", true, SR]);
    expect(a!.getAttribute("rel")).toBe("noreferrer noopener");
  });

  it("top artist list rows and the single link (Listening: our music subdomain)", () => {
    const NOW = { top_artists: { ok: true, data: { href: "https://music.htunteza.com", week: [{ name: "QWER", count: 40, href: "https://music.htunteza.com/artist/16" }] } } };
    document.body.innerHTML = `<div class="ta v-list" data-top-artists data-period="week" data-len="5" data-count="1" data-photo="0"><ol data-ta-list></ol></div>
      <div class="ta v-single" data-top-artists data-period="week" data-len="1" data-count="0" data-photo="0"><div class="ta-one"><span class="stretch ta-name" data-ta-link><span data-ta-name></span></span></div></div>`;
    rt.updateTopArtists(document, NOW);
    expect(newTab(document.querySelector("[data-ta-list] a"))).toEqual(["_blank", true, SR]);
    expect(newTab(document.querySelector("a[data-ta-link]"))).toEqual(["_blank", true, SR]);
    rt.updateTopArtists(document, NOW); // a second draw: still one phrase
    expect(document.querySelectorAll("a[data-ta-link] .sr-only").length).toBe(1);
  });

  it("the Name duck link names the new tab in its aria-label", () => {
    document.body.innerHTML = `<span class="duck"></span>`;
    const a = rt.duckLink(document.querySelector(".duck"), "https://en.wikipedia.org/wiki/X", "Wink — about this day");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("aria-label")).toBe(`Wink — about this day${SR}`);
    expect(rt.duckLink(a, "", "x").getAttribute("aria-label")).toBeNull();
  });

  it("random photo: the re-pointed Unsplash link", () => {
    document.body.innerHTML = `<div class="lay"><img data-pick="l" src="a.jpg"><a class="stretch ph-open" data-pick-link href="#"><span class="sr-only">Open the photo on Unsplash</span></a></div>`;
    const img = document.querySelector("img")!;
    img.getBoundingClientRect = () => ({ width: 300, height: 200 }) as DOMRect;
    rt.pickPhotos(document, { photos: { data: { items: [{ raw: "https://images.unsplash.com/p", href: "https://unsplash.com/photos/p", width: 3, height: 2, date: "2026-01-01" }] } } } as any, () => 0);
    const a = document.querySelector("[data-pick-link]");
    expect(a!.getAttribute("href")).toBe("https://unsplash.com/photos/p");
    expect(newTab(a)).toEqual(["_blank", true, SR]);
  });

  it("feed tiles: a link with live data opens in a new tab, '#' (no data) does not", () => {
    const at = Date.parse("2026-12-06T00:00:00Z");
    document.body.innerHTML = `<div data-fb="48" data-tz="UTC"><a data-b="new_paper" data-f="{title}" data-a="url" href="#">x</a></div>`;
    const sec = (url: string) => ({ new_paper: { ok: true, fetched_at: "2026-12-05T23:00:00Z", data: { title: "A paper", url } } });
    fb.draw(document, sec("https://doi.org/10.1/x") as any, at);
    const a = document.querySelector("a")!;
    expect(newTab(a)).toEqual(["_blank", true, SR]);
    expect(a.textContent).toBe(`A paper${SR}`);
    fb.draw(document, sec("https://doi.org/10.1/x") as any, at);
    expect(a.textContent).toBe(`A paper${SR}`);
    fb.draw(document, sec("ftp://x") as any, at);
    expect(a.getAttribute("href")).toBe("#");
    expect(a.hasAttribute("target")).toBe(false);
    expect(a.textContent).toBe("A paper");
  });

  it("cited by: each citing work opens in a new tab", () => {
    document.body.innerHTML = `<section id="cited-by" hidden><h2></h2><ol></ol></section>`;
    citedRender(document.querySelector("section"), { count: 1, workId: "W1", works: [{ title: "T", url: "https://doi.org/10.1/y", date: "2025-01-01" }] });
    expect(newTab(document.querySelector("ol a"))).toEqual(["_blank", true, SR]);
  });
});
