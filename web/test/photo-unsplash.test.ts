// @vitest-environment jsdom
/**
 * Photo tile, random Unsplash source and instant print (owner requests 2026-12-03):
 * lib/unsplash.ts (build side), tiles.photoShape, and the picker in tiles-runtime.js.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SettingsFor } from "../src/lib/tile-types";
import { firstFor, firstForPrint, matching, monthOf, nowPhotos, pickUrl, printOf, printPool, shapeOf, toPhotos, toPicks, unsplashCredit, unsplashLinkError, unsplashPhotoId, unsplashPhotos, unsplashUser } from "../src/lib/unsplash";
import { photoShape, tileColour } from "../src/lib/tiles";
// @ts-ignore plain JS module served from /js/
import * as rt from "../public/js/tiles-runtime.js";
import type { NowDoc } from "../src/lib/now";

/** tiles-runtime.js has `now = null`, so TS infers a null-only `now`. */
const pickPhotos = rt.pickPhotos as (root: Document, now: NowDoc | null, rand: () => number) => void;

const row = (id: string, w: number, h: number, extra: Record<string, any> = {}) => ({
  id, width: w, height: h, created_at: "2023-07-14T10:00:00Z",
  urls: { raw: `https://images.unsplash.com/photo-${id}?ixid=abc&ixlib=rb-4.1.0` },
  links: { html: `https://unsplash.com/photos/${id}` }, alt_description: `a ${id} photo`, ...extra,
});
const API = [row("wide", 1080, 720), row("tall", 720, 1080), row("square", 1000, 1000), row("plain", 1200, 800, { alt_description: null, description: null })];

describe("lib/unsplash", () => {
  it("toPhotos keeps base URL, page, alt (else 'Photo by Htun Teza'), date and size", () => {
    const p = toPhotos(API);
    expect(p).toHaveLength(4);
    expect(p[0]).toEqual({ raw: API[0].urls.raw, href: "https://unsplash.com/photos/wide", alt: "A wide photo", date: "2023-07-14", width: 1080, height: 720 });
    expect(p[3].alt).toBe("Photo by Htun Teza");
    expect(toPhotos(Array.from({ length: 40 }, (_, i) => row(String(i), 10, 10)))).toHaveLength(30);
    expect(toPhotos({ error: "x" })).toEqual([]);
  });

  it("shapes, matching, the first photo for a shape, and the shipped list", () => {
    expect([shapeOf(1080, 720), shapeOf(720, 1080), shapeOf(1000, 1000)]).toEqual(["l", "p", "s"]);
    const photos = toPhotos(API);
    expect(matching(photos, "p").map((p) => p.href)).toEqual(["https://unsplash.com/photos/tall"]);
    expect(matching(photos, "s")).toHaveLength(4);
    expect(firstFor(photos, "p")!.month).toBe("Jul 2023");
    expect(firstFor([], "l")).toBeUndefined();
    expect(toPicks(photos).map((p) => p.o)).toEqual(["l", "p", "s", "l"]);
    expect(toPicks(photos)[0]).not.toHaveProperty("width");
    expect(monthOf("")).toBe("");
  });

  it("pickUrl crops to whole pixels and keeps the API's own parameters", () => {
    const u = new URL(pickUrl(API[0].urls.raw, 960.4, 540));
    expect(u.host).toBe("images.unsplash.com");
    expect(u.searchParams.get("ixid")).toBe("abc");
    expect([u.searchParams.get("w"), u.searchParams.get("h"), u.searchParams.get("fit")]).toEqual(["960", "540", "crop"]);
  });

  describe("unsplashPhotos (build time, from now.json)", () => {
    let dir = "";
    afterEach(() => {
      vi.unstubAllEnvs();
      if (dir) rmSync(dir, { recursive: true, force: true });
    });

    it("reads the photos section of now.json; missing file or off gives none", async () => {
      dir = mkdtempSync(join(tmpdir(), "now-"));
      const p = join(dir, "now.json");
      vi.stubEnv("HTB_NOW_FILE", p);
      vi.stubEnv("HTB_UNSPLASH", "on");
      expect(await unsplashPhotos()).toEqual([]);
      const items = toPhotos(API).map((x) => ({ ...x, loc: "" }));
      writeFileSync(p, JSON.stringify({ version: 1, photos: { ok: false, fetched_at: "2026-12-03T10:00:00Z", data: { items: [...items, { raw: "" }] } } }));
      const got = await unsplashPhotos();
      expect(got).toHaveLength(4);
      expect(got[0]).toEqual(toPhotos(API)[0]);
      expect(nowPhotos(undefined)).toEqual([]);
      vi.stubEnv("HTB_UNSPLASH", "off");
      expect(await unsplashPhotos()).toEqual([]);
    });
  });
});

describe("tile shape and colour", () => {
  it("photoShape per layout from the span in grid cells", () => {
    expect(photoShape({ w: 9, h: 4 }, "desktop")).toBe("l");
    expect(photoShape({ w: 3, h: 4 }, "desktop")).toBe("p");
    expect(photoShape({ w: 4, h: 4 }, "desktop")).toBe("s");
    expect(photoShape({ w: 2, h: 3 }, "phone")).toBe("l");
    expect(photoShape({ w: 1, h: 4 }, "phone")).toBe("p");
  });

  it("an instant print lies on a white tile; Unsplash defaults to instant", () => {
    const t = (settings: SettingsFor<"Unsplash">) => ({ type: "Unsplash" as const, settings });
    expect(tileColour(t({ source: "unsplash" }))).toBe("white");
    expect(tileColour(t({ style: "instant", src: "/x.webp" }))).toBe("white");
    expect(tileColour(t({ source: "unsplash", style: "bleed" }))).toBe("photo");
    expect(tileColour(t({ source: "unsplash", colour: "yellow" }))).toBe("yellow");
  });
});

describe("tiles-runtime pickPhotos", () => {
  afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

  const NOW = { photos: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { items: toPhotos(API) } } };

  function mount(w: number, h: number) {
    document.body.innerHTML = `<div class="tile"><div class="lay"><figure><img src="first.jpg" alt="first" data-pick>
      <figcaption><a href="https://unsplash.com/photos/first" data-pick-link>Photo: Htun Teza, Unsplash</a> <span data-pick-date>x</span></figcaption></figure></div></div>`;
    const img = document.querySelector("img")!;
    img.getBoundingClientRect = () => ({ width: w, height: h, top: 0, left: 0, right: w, bottom: h, x: 0, y: 0, toJSON() {} }) as DOMRect;
    return img;
  }

  it("a portrait box gets a portrait photo, sized to the box; alt, link and date follow", () => {
    vi.stubGlobal("devicePixelRatio", 2);
    const img = mount(200, 300);
    pickPhotos(document, NOW, () => 0.99);
    const u = new URL(img.src);
    expect(u.pathname).toBe("/photo-tall");
    expect([u.searchParams.get("w"), u.searchParams.get("h")]).toEqual(["400", "600"]);
    expect(img.alt).toBe("A tall photo");
    expect(document.querySelector("[data-pick-link]")!.getAttribute("href")).toBe("https://unsplash.com/photos/tall");
    expect(document.querySelector("[data-pick-date]")!.textContent).toBe("Jul 2023");
  });

  it("a landscape box picks among landscape photos only; a hidden copy is left alone", () => {
    const img = mount(600, 300);
    pickPhotos(document, NOW, () => 0.99);
    expect(new URL(img.src).pathname).toBe("/photo-plain");
    const hidden = mount(0, 0);
    pickPhotos(document, NOW, () => 0);
    expect(hidden.getAttribute("src")).toBe("first.jpg");
  });

  it("no now.json (or no photos in it): the built photo stays", () => {
    const img = mount(200, 300);
    pickPhotos(document, null, () => 0.5);
    pickPhotos(document, { photos: { ok: false, fetched_at: null, data: null } }, () => 0.5);
    expect(img.getAttribute("src")).toBe("first.jpg");
    expect(rt.picksOf(NOW).map((p: any) => [p.o, p.month])).toEqual([["l", "Jul 2023"], ["p", "Jul 2023"], ["s", "Jul 2023"], ["l", "Jul 2023"]]);
  });
});

describe("instant prints: strict orientation (owner rule 2026-12-03)", () => {
  afterEach(() => { document.body.innerHTML = ""; });
  // landscape, portrait, near square both ways (within 5 %), exact square
  const MIX = toPhotos([row("l1", 1600, 900), row("l2", 1200, 1000), row("p1", 900, 1600), row("p2", 1000, 1200),
    row("nsl", 1040, 1000), row("nsp", 1000, 1040), row("sq", 1000, 1000)]);
  const name = (p: { raw: string }) => new URL(p.raw).pathname.replace("/photo-", "");

  it("the print follows the tile: landscape tile -> landscape print, portrait and near square -> portrait", () => {
    expect([printOf("l"), printOf("p"), printOf("s")]).toEqual(["l", "p", "p"]);
  });

  it("pools hold only their orientation and never a near-square photo", () => {
    expect(printPool(MIX, "l").map(name)).toEqual(["l1", "l2"]);
    expect(printPool(MIX, "p").map(name)).toEqual(["p1", "p2"]);
    expect(name(firstForPrint(MIX, "p")!)).toBe("p1");
  });

  it("an empty pool takes the closest ratio, never more than one photo", () => {
    const onlyTall = toPhotos([row("p1", 900, 1600), row("nsl", 1040, 1000), row("p2", 1000, 1200)]);
    expect(printPool(onlyTall, "l").map(name)).toEqual(["nsl"]);
    const onlyWide = toPhotos([row("l1", 1600, 900), row("sq", 1000, 1000)]);
    expect(printPool(onlyWide, "p").map(name)).toEqual(["sq"]);
    expect(printPool([], "l")).toEqual([]);
  });

  it("the browser picker: a landscape print never gets a portrait photo, and back, over many seeds", () => {
    const NOWMIX = { photos: { ok: true, fetched_at: "2026-12-03T10:00:00Z", data: { items: MIX } } };
    const ratio: Record<string, number> = Object.fromEntries(MIX.map((p) => [name(p), p.width / p.height]));
    for (const [want, w, h] of [["l", 600, 300], ["p", 300, 600], ["p", 400, 380], ["l", 300, 600]] as const) {
      // the box may even be turned (a landscape print's image is rotated): data-pick decides
      document.body.innerHTML = `<div class="lay"><img src="x.jpg" alt="" data-pick="${want}"></div>`;
      const img = document.querySelector("img")!;
      img.getBoundingClientRect = () => ({ width: w, height: h, top: 0, left: 0, right: w, bottom: h, x: 0, y: 0, toJSON() {} }) as DOMRect;
      for (let i = 0; i < 200; i++) {
        pickPhotos(document, NOWMIX, () => (i * 0.6180339887) % 1);
        const r = ratio[new URL(img.src).pathname.replace("/photo-", "")];
        if (want === "l") expect(r).toBeGreaterThan(1.05);
        else expect(r).toBeLessThan(1 / 1.05);
      }
    }
  });
});

describe("Unsplash tile links (2026-12-05): parsing, credit, the browser's list", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("photo links and profile links, the same rules as py/htb/unsplash.py", () => {
    expect(unsplashPhotoId("https://unsplash.com/photos/abcdefghijk")).toBe("abcdefghijk");
    expect(unsplashPhotoId("https://unsplash.com/photos/a-red-boat-Q1E2TH9lXj0")).toBe("Q1E2TH9lXj0");
    expect(unsplashPhotoId("https://unsplash.com/de/fotos/ein-boot-Q1E2TH9lXj0")).toBe("Q1E2TH9lXj0");
    expect([unsplashPhotoId("https://unsplash.com/@jane"), unsplashPhotoId("https://example.com/photos/abcdefghijk"), unsplashPhotoId("x")]).toEqual([undefined, undefined, undefined]);
    expect(unsplashUser("https://unsplash.com/@jane_doe/")).toBe("jane_doe");
    expect([unsplashUser("https://unsplash.com/@jane/likes"), unsplashUser("https://unsplash.com/photos/abcdefghijk")]).toEqual([undefined, undefined]);
  });

  it("the admin's message names the wrong kind of link per source", () => {
    expect(unsplashLinkError("", "https://unsplash.com/photos/abcdefghijk")).toBe("");
    expect(unsplashLinkError("", "https://unsplash.com/@jane")).toMatch(/^This is a profile link/);
    expect(unsplashLinkError("", "")).toMatch(/^Paste the link of an Unsplash photo/);
    expect(unsplashLinkError("unsplash", "")).toBe("");
    expect(unsplashLinkError("unsplash", "https://unsplash.com/photos/abcdefghijk")).toMatch(/^This is a photo link/);
    expect(unsplashLinkError("unsplash", "https://example.com/@jane")).toMatch(/^Paste an Unsplash profile link/);
  });

  it("credit: none for the owner, 'Photo by <name> on Unsplash' links with utm for anyone else", () => {
    expect(unsplashCredit({ username: "finerbrighterlighter", name: "Htun Teza", profile: "https://unsplash.com/@finerbrighterlighter" })).toBeUndefined();
    expect(unsplashCredit(undefined)).toBeUndefined();
    // a profile that is not https unsplash.com never reaches the href
    expect(unsplashCredit({ username: "jane", name: "J", profile: "javascript:alert(1)" })!.profile).toBe("https://unsplash.com/@jane?utm_source=htunteza&utm_medium=referral");
    expect(unsplashCredit({ username: "bad name", name: "x", profile: "" })).toBeUndefined();
    expect(unsplashCredit({ username: "jane", name: "Jane Doe", profile: "https://unsplash.com/@jane" })).toEqual({
      name: "Jane Doe", profile: "https://unsplash.com/@jane?utm_source=htunteza&utm_medium=referral", unsplash: "https://unsplash.com/?utm_source=htunteza&utm_medium=referral",
    });
  });

  it("an image with its own list (data-picks) picks from it, also with no now.json; the tile link follows", () => {
    const own = toPicks(toPhotos([row("janeL", 1600, 900), row("janeP", 900, 1600)]));
    document.body.innerHTML = `<div class="lay"><img src="x.jpg" alt="" data-pick="p" data-picks='${JSON.stringify(own)}'><a class="stretch" href="first" data-pick-link></a></div>`;
    const img = document.querySelector("img")!;
    img.getBoundingClientRect = () => ({ width: 300, height: 600, top: 0, left: 0, right: 300, bottom: 600, x: 0, y: 0, toJSON() {} }) as DOMRect;
    pickPhotos(document, null, () => 0.5);
    expect(new URL(img.src).pathname).toBe("/photo-janeP");
    expect(document.querySelector("a")!.getAttribute("href")).toBe("https://unsplash.com/photos/janeP");
  });
});
