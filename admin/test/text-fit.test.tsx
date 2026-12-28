/**
 * Text tile fit warning and Burmese preview on the board (plan 2026-12-06-text-tile.md D14, D15):
 *   - measureTextFit names a cut text, a cut-off link, and content too big for the tile
 *     (jsdom has no layout, so the boxes are set by hand)
 *   - TileView draws the Burmese title and text with lang="my" when the board shows Burmese
 *   - the board's "Text in" toggle shows only while the Burmese site is on
 */
import { cleanup, render, screen } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { TileRec } from "../src/records";
import { measureTextFit } from "../src/screens/Home/textFit";
import { TileView, type SiteData } from "../src/screens/Home/TileView";

const mm = vi.hoisted(() => ({ on: false }));
vi.mock("../src/data", async (orig) => ({
  ...(await orig<any>()),
  listCached: vi.fn(async (c: string) => (c === "settings" ? [{ id: "s", published: { data: { burmese_enabled: mm.on } } }] : [])),
  onChange: () => () => {},
}));

afterEach(() => cleanup());

const box = (el: Element, top: number, height: number, left = 10, width = 200) =>
  Object.defineProperty(el, "getBoundingClientRect", { value: () => ({ top, bottom: top + height, left, right: left + width, width, height, x: left, y: top }) });

function tile(id: string, html: string): HTMLElement {
  const d = document.createElement("div");
  d.innerHTML = `<div class="tile t-Text" data-tile-id="${id}" style="padding:10px"><div class="tx">${html}</div></div>`;
  document.body.append(d);
  const t = d.firstElementChild as HTMLElement;
  box(t, 0, 120, 0, 220);
  return t;
}
const BODY = '<div class="tx-b"><div class="tx-f"><p class="tx-text">x <a href="/a/">a</a></p></div><p class="tx-text tx-g">x a</p></div>';

describe("measureTextFit", () => {
  test("a cut text, a link in the cut part, and a title too tall for the tile", () => {
    const fits = tile("fits", `<h2 class="tx-title">T</h2>${BODY}`);
    box(fits.querySelector(".tx-title")!, 10, 30); box(fits.querySelector(".tx-b")!, 50, 40);
    box(fits.querySelector(".tx-f .tx-text")!, 50, 40); box(fits.querySelector(".tx-g")!, 50, 40); box(fits.querySelector("a")!, 60, 20);

    const cut = tile("cut", `<h2 class="tx-title">T</h2>${BODY}`);
    box(cut.querySelector(".tx-title")!, 10, 30); box(cut.querySelector(".tx-b")!, 50, 58);
    box(cut.querySelector(".tx-f .tx-text")!, 50, 58); box(cut.querySelector(".tx-g")!, 50, 150); box(cut.querySelector("a")!, 120, 20);

    const tall = tile("tall", `<h2 class="tx-title">T</h2>`);
    box(tall.querySelector(".tx-title")!, 5, 140);

    const fit = measureTextFit(document);
    expect(fit.has("fits")).toBe(false);
    expect(fit.get("cut")).toMatch(/^The text is cut to fit the tile.*Visitors cannot see a link in the cut part/);
    expect(fit.get("tall")).toMatch(/^The content is taller than the tile\. Publish stops until it fits/);
  });
});

const SITE: SiteData = { works: [], posts: [], files: [], unsplash: [], live: {}, now: new Date("2026-12-06T12:00:00Z"), seed: 1 } as any;

function textTile(settings: Record<string, unknown>, i18n: Record<string, unknown> = {}): TileRec {
  const slot = { position: 1, size: "small" };
  const base = { type: "Text", size: "small", position: 1, layout_name: "desktop", layout: { desktop: slot }, settings, i18n,
    label_mm: "", show_from: "", show_until: "", successor: "", pair: "" };
  return { id: "t1", collectionId: "", collectionName: "tiles", ...base, pending: false, unpublish: false, published: structuredClone(base) } as TileRec;
}

describe("Burmese preview", () => {
  test("TileView draws the Burmese title and text with lang my; no Burmese title: the English one with lang en", () => {
    const t = textTile({ title: "About", text: "Hello" }, { mm: { title: "အကြောင်း", text: "မင်္ဂလာပါ" } });
    const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 1 } as any} which="desktop" rows={2} cols={12} data={{ ...SITE, lang: "my" }} />);
    const tx = container.querySelector(".tx")!;
    expect(tx.getAttribute("lang")).toBe("my");
    expect(tx.querySelector(".tx-title")!.textContent!.replace(/​/g, "")).toBe("အကြောင်း");
    expect(tx.querySelector(".tx-f .tx-text")!.textContent!.replace(/​/g, "")).toBe("မင်္ဂလာပါ");
    cleanup();
    const en = render(<TileView t={textTile({ title: "About", text: "Hello" })} pl={{ row: 0, col: 0, w: 6, h: 1 } as any} which="desktop" rows={2} cols={12} data={{ ...SITE, lang: "my" }} />);
    expect(en.container.querySelector(".tx-title")!.getAttribute("lang")).toBe("en");
    expect(en.container.querySelector(".tx-b")).toBeNull(); // no Burmese text: none on /mm/
  });

  test("the board's Text in toggle shows only while the Burmese site is on", async () => {
    const { Board } = await import("../src/screens/Home/Board");
    const props = { tiles: [textTile({ title: "About" }, { mm: { title: "အကြောင်း" } })], columns: 4 as const, now: SITE.now, onSelect: () => {}, onSwap: () => {} };
    mm.on = false;
    render(<Board {...props} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: /^Text in:/ })).toBeNull();
    cleanup();
    mm.on = true;
    render(<Board {...props} />);
    const b = await screen.findByRole("button", { name: "Text in: English" });
    await userEvent.click(b);
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(b.textContent).toBe("Text in: Burmese");
  });
});
