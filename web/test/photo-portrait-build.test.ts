/**
 * Portrait art in the Photo tile (docs/plans/done/2026-12-05-portrait-tile.md): the built markup of
 * one fixture board (the no-JS state). Unit tests: photo-portrait.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { FIXTURES_DIR, type TileSize, type TileSpan } from "../src/lib/pb";
import { PORTRAITS } from "../src/lib/portraits";
// portraits are copied in from the private kit (ops/sync_private_assets.py); without them the
// portrait tests skip and the build still passes (the tiles show no portrait art)
const portraitTest = it.skipIf(!PORTRAITS.length);

const WEB = resolvePath(__dirname, "..");
type Slot = { position: number; size: TileSize; span?: TileSpan };
function rec(id: string, desktop: Slot, phone: Slot, settings: Record<string, any>, type = "MyPhoto") {
  const fields = { type, size: desktop.size, position: desktop.position, layout: { desktop, phone }, settings, label_mm: "", show_from: null, show_until: null, successor: "" };
  return { id, collectionId: "pbc_tiles", collectionName: "tiles", published: fields, ...fields, pending: false, unpublish: false };
}
/** Portrait tiles: tall yellow, wide white, small navy, an instant print on light, an old image source left behind. */
export const PORTRAIT_TILES = [
  rec("ptall0000000001", { position: 200, size: "tall", span: { cols: 3, rows: 2 } }, { position: 200, size: "tall", span: { cols: 1, rows: 2 } }, { source: "portrait" }),
  rec("pwide0000000001", { position: 210, size: "wide", span: { cols: 6, rows: 1 } }, { position: 210, size: "wide", span: { cols: 2, rows: 1 } }, { source: "portrait", colour: "white" }),
  rec("pnavy0000000001", { position: 220, size: "small", span: { cols: 3, rows: 1 } }, { position: 220, size: "small", span: { cols: 1, rows: 1 } }, { source: "portrait", colour: "navy" }),
  rec("pinst0000000001", { position: 230, size: "tall", span: { cols: 3, rows: 2 } }, { position: 230, size: "tall", span: { cols: 1, rows: 2 } }, { source: "portrait", style: "instant", colour: "light" }),
  rec("pold00000000001", { position: 240, size: "wide", span: { cols: 6, rows: 1 } }, { position: 240, size: "wide", span: { cols: 2, rows: 1 } }, { source: "portrait", src: "/docs/home/me.webp", alt: "Me", colour: "navy" }),
  // inks: pencil on white (reads: inline), yellow on white (does not read: Automatic, with a warning)
  rec("ppencil00000001", { position: 245, size: "tall", span: { cols: 3, rows: 2 } }, { position: 245, size: "tall", span: { cols: 1, rows: 2 } }, { source: "portrait", colour: "white", ink: "pencil" }),
  rec("pbadink00000001", { position: 246, size: "tall", span: { cols: 3, rows: 2 } }, { position: 246, size: "tall", span: { cols: 1, rows: 2 } }, { source: "portrait", colour: "white", ink: "yellow" }),
  // Unsplash (2026-12-05): one pasted photo of the owner, one of another photographer, a random
  // tile of another photographer's profile, and a photo link the publish has not looked up
  rec("pone00000000001", { position: 260, size: "wide", span: { cols: 6, rows: 1 } }, { position: 260, size: "wide", span: { cols: 2, rows: 1 } },
    { photo_url: "https://unsplash.com/photos/a-lake-ownphoto001" }, "Unsplash"),
  rec("pjane0000000001", { position: 270, size: "wide", span: { cols: 6, rows: 1 } }, { position: 270, size: "wide", span: { cols: 2, rows: 1 } },
    { photo_url: "https://unsplash.com/photos/janephoto01" }, "Unsplash"),
  rec("pjaner000000001", { position: 280, size: "wide", span: { cols: 6, rows: 1 } }, { position: 280, size: "wide", span: { cols: 2, rows: 1 } },
    { source: "unsplash", user_url: "https://unsplash.com/@jane" }, "Unsplash"),
  rec("pmiss0000000001", { position: 290, size: "wide", span: { cols: 6, rows: 1 } }, { position: 290, size: "wide", span: { cols: 2, rows: 1 } },
    { photo_url: "https://unsplash.com/photos/notcached01" }, "Unsplash"),
];
const JANE = { username: "jane", name: "Jane Doe", profile: "https://unsplash.com/@jane" };
const ph = (id: string, w: number, h: number) => ({ raw: `https://images.unsplash.com/photo-${id}?ixid=a`, href: `https://unsplash.com/photos/${id}`, alt: `Photo ${id}`, date: "2024-05-01", width: w, height: h });
/** What py/htb/unsplash.py writes before the build. */
const CACHE = {
  photos: {
    ownphoto001: { ...ph("ownphoto001", 3000, 2000), user: { username: "finerbrighterlighter", name: "Htun Teza", profile: "https://unsplash.com/@finerbrighterlighter" } },
    janephoto01: { ...ph("janephoto01", 3000, 2000), user: JANE },
  },
  users: { jane: { ...JANE, photos: [ph("jane-l00001", 3000, 2000), ph("jane-p00001", 2000, 3000)] } },
};

let tmp = "";
let out = "";
beforeAll(() => {
  const base = join(WEB, "node_modules", ".htb-test");
  mkdirSync(base, { recursive: true });
  tmp = mkdtempSync(join(base, "portrait-"));
  const fx = join(tmp, "fixtures");
  cpSync(FIXTURES_DIR, fx, { recursive: true, filter: (src) => !src.startsWith(join(FIXTURES_DIR, "files")) });
  symlinkSync(join(FIXTURES_DIR, "files"), join(fx, "files"));
  const tiles = JSON.parse(readFileSync(join(fx, "tiles.json"), "utf-8"));
  writeFileSync(join(fx, "tiles.json"), JSON.stringify([...tiles, ...PORTRAIT_TILES]));
  out = join(tmp, "dist");
  writeFileSync(join(tmp, "unsplash.json"), JSON.stringify(CACHE));
  const env = { ...process.env, HTB_UNSPLASH_CACHE: join(tmp, "unsplash.json"), HTB_SOURCE: "fixtures", HTB_FIXTURES_DIR: fx, ASTRO_TELEMETRY_DISABLED: "1" };
  execFileSync(join(WEB, "node_modules/.bin/astro"), ["build", "--outDir", out], { cwd: WEB, env, stdio: "pipe", timeout: 240_000 });
}, 300_000);
afterAll(() => { if (tmp) rmSync(tmp, { recursive: true, force: true }); });

const page = (): HTMLElement => parse(readFileSync(join(out, "index.html"), "utf-8"));
const tileOf = (doc: HTMLElement, id: string, w: "d" | "p" = "d") => doc.querySelector(`.tiles-${w} [data-tile-id="${id}"]`)!;
const art = (t: HTMLElement) => t.querySelector(".ph-pt")!;
const url = (el: HTMLElement) => /--pt0:url\(([^)]+)\)/.exec(el.getAttribute("style") ?? "")?.[1];

describe("built portrait tiles (no script)", () => {
  portraitTest("tall yellow tile: a tall portrait, the fine engraving, the light master, the others listed", () => {
    const t = tileOf(page(), "ptall0000000001");
    expect(t.classList.contains("c-yellow")).toBe(true);
    expect(t.getAttribute("aria-hidden")).toBeUndefined();
    const a = art(t);
    expect([a.getAttribute("role"), a.getAttribute("aria-label")]).toEqual(["img", "Engraved portrait of Htun Teza"]);
    expect(url(a)).toBe("/portraits/engraving/closeup.svg");
    expect(a.getAttribute("data-pt")).toBe("closeup eyes pout");
    expect(t.querySelector("img")).toBeNull();
    expect(existsSync(join(out, url(a)!))).toBe(true);
  });

  portraitTest("wide white tile: a wide portrait in bold; small navy tile: the dark master", () => {
    const w = art(tileOf(page(), "pwide0000000001"));
    expect(url(w)).toBe("/portraits/engraving_bold/laugh.svg");
    expect(w.getAttribute("data-pt")).toBe("laugh hood boat steps calton");
    const n = tileOf(page(), "pnavy0000000001");
    expect(n.classList.contains("c-navy")).toBe(true);
    expect(url(art(n))).toBe("/portraits/engraving_bold-dark/laugh.svg");
    // the phone copy is near square (195 x 190 px): a near-square tile takes a tall portrait
    expect(url(art(tileOf(page(), "pnavy0000000001", "p")))).toBe("/portraits/engraving_bold-dark/closeup.svg");
  });

  portraitTest("instant print: the portrait sits in the print's window, in the print's orientation", () => {
    const t = tileOf(page(), "pinst0000000001");
    expect(t.querySelector(".ph-window.ph-pt-win .ph-img.ph-pt")).not.toBeNull();
    expect(url(art(t))).toBe("/portraits/engraving/closeup.svg");
  });

  portraitTest("an image left in the settings never loads while the source is portrait art", () => {
    const t = tileOf(page(), "pold00000000001");
    expect(t.querySelector("img")).toBeNull();
    expect(readFileSync(join(out, "index.html"), "utf-8")).not.toContain("/docs/home/me.webp");
    expect(url(art(t))).toBe("/portraits/engraving_bold-dark/laugh.svg");
  });

  portraitTest("a chosen ink that reads is inline; one that does not falls back to Automatic", () => {
    expect(art(tileOf(page(), "ppencil00000001")).getAttribute("style")).toBe("--pt0:url(/portraits/engraving/closeup.svg);--pt-ink:#3A3A3A");
    expect(art(tileOf(page(), "pbadink00000001")).getAttribute("style")).toBe("--pt0:url(/portraits/engraving/closeup.svg)");
    expect(art(tileOf(page(), "ptall0000000001")).getAttribute("style")).not.toContain("--pt-ink");
  });

  it("My photo links the whole tile to About; Unsplash does not", () => {
    for (const id of ["ptall0000000001", "pinst0000000001"]) {
      const a = tileOf(page(), id).querySelector("a.stretch.ph-about")!;
      expect(a.getAttribute("href")).toBe("/about/");
      expect(a.text.trim()).toBe("About Htun Teza");
      expect(tileOf(page(), id).classList.contains("t-Photo")).toBe(true);
    }
    expect(tileOf(page(), "ptall0000000001").classList.contains("t-MyPhoto")).toBe(true);
    expect(tileOf(page(), "pone00000000001").querySelector("a.ph-about")).toBeNull();
  });

  it("Unsplash, the owner's photo: sized to the tile, today's caption, the tile opens the photo page", () => {
    const t = tileOf(page(), "pone00000000001");
    expect(t.classList.contains("t-Unsplash")).toBe(true);
    const img = t.querySelector(".ph-window img")!;
    const u = new URL(img.getAttribute("src")!);
    expect([u.pathname, u.searchParams.get("fit"), u.searchParams.get("ixid")]).toEqual(["/photo-ownphoto001", "crop", "a"]);
    expect(img.getAttribute("data-pick")).toBeUndefined(); // one photo: no pick in the browser
    expect(t.querySelector(".ph-note")!.text.trim()).toBe("Photo: Htun Teza, Unsplash");
    expect(t.querySelectorAll("a").map((a) => a.getAttribute("href"))).toEqual(["https://unsplash.com/photos/ownphoto001"]);
    expect(t.querySelector("a.stretch.ph-open")!.text.trim()).toBe("Open the photo on Unsplash (opens in a new tab)");
  });

  it("Unsplash, another photographer: the credit line with utm links, the tile opens the photo page", () => {
    const t = tileOf(page(), "pjane0000000001");
    expect(t.querySelector(".ph-note")!.text.replace(/\s+/g, " ").trim()).toBe("Photo by Jane Doe (opens in a new tab) on Unsplash (opens in a new tab)");
    expect(t.querySelectorAll("a").map((a) => a.getAttribute("href"))).toEqual([
      "https://unsplash.com/@jane?utm_source=htunteza&utm_medium=referral",
      "https://unsplash.com/?utm_source=htunteza&utm_medium=referral",
      "https://unsplash.com/photos/janephoto01",
    ]);
  });

  it("Unsplash, random from another profile: its list ships with the image, with the credit", () => {
    const t = tileOf(page(), "pjaner000000001");
    const img = t.querySelector(".ph-window img")!;
    expect(img.getAttribute("data-pick")).toBe("l");
    const picks = JSON.parse(img.getAttribute("data-picks")!);
    expect(picks.map((p: any) => [p.href, p.o])).toEqual([["https://unsplash.com/photos/jane-l00001", "l"], ["https://unsplash.com/photos/jane-p00001", "p"]]);
    expect(t.querySelector(".ph-note")!.text).toContain("Photo by Jane Doe (opens in a new tab) on Unsplash (opens in a new tab)");
    expect(t.querySelector("a.ph-open")!.getAttribute("data-pick-link")).toBe("");
  });

  it("Unsplash, a link not looked up yet: an empty print, no link, never a broken image", () => {
    const t = tileOf(page(), "pmiss0000000001");
    expect(t.querySelector("img")).toBeNull();
    expect(t.querySelector("a")).toBeNull();
  });

  it("only the public set is in the build", () => {
    for (const name of ["scrubs", "labcoat", "egg", "shrine", "ayutthaya", "bench", "grass"]) {
      expect(existsSync(join(out, "portraits", "engraving", `${name}.svg`))).toBe(false);
    }
  });
});
