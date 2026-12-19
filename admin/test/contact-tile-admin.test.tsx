/**
 * Contact tile in the admin (docs/plans/done/2026-12-07-contact-tile.md):
 *   - Settings › Contacts: the tile pick is one email, phone and address and links; the "Tile" chip
 *     replaces the tile's one email, phone or address and adds or removes a link; an older list reads by type;
 *     the saved form is {email, phone, address, links}; the folded row summary
 *   - the Contact tile card: one picker per type, links as tick boxes
 *   - fit.ts and the board look-alike (the site's markup, lib/contact-tile.ts); the tile editor's Shows ticks (one per entry)
 */
import { cleanup, fireEvent, render } from "@testing-library/preact";
import { afterEach, describe, expect, test } from "vitest";
import type { TileRec } from "../src/records";
import { chipFits, chipOn, contactData, contactForm, contactWarnings, dropMissing, tileSummary, toggleChip } from "../src/screens/Settings/contacts";
import { MIN_ROWS, WHAT, categoryOf, fits } from "../src/screens/Home/fit";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { SchemaForm } from "../src/screens/Home/SchemaForm";

afterEach(cleanup);

const DATA = {
  identity: { name: "Htun Teza" },
  contacts: [
    { id: "em1", kind: "email", label: "Work", value: "htun.tez@mahidol.ac.th" },
    { id: "em2", kind: "email", label: "Personal", value: "me@example.com" },
    { id: "ph1", kind: "phone", label: "Work", value: "+6622010833", display: "+66 2 201 0833" },
    { id: "fx1", kind: "fax", label: "Work", value: "+6622011284", display: "+66 2 201 1284" },
    { id: "ad1", kind: "address", label: "Work", parts: { building: "4th Floor, Sukho Place Building", street: "Sukhothai Road", district: "Dusit", city: "Bangkok", postcode: "10300", country: "Thailand" } },
    { id: "ln1", kind: "link", label: "Website", value: "htunteza.com" },
    { id: "ln2", kind: "link", label: "Work site", value: "ceb-rama.org", href: "https://www.rama.mahidol.ac.th/ceb/" },
  ],
  picks: { cv_full: { email: "", phone: "", links: [] }, cv_short: { email: "", phone: "", links: [] }, about: { email: "", phone: "", links: [] }, vcard: [],
    tile: ["em1", "ph1", "ad1", "ln2"] },
};
const by = (f: ReturnType<typeof contactForm>, id: string) => f.contacts.find((c) => c.id === id)!;

describe("Settings › Contacts: the tile pick", () => {
  test("an older list reads by type and saves as {email, phone, address, links}", () => {
    const f = contactForm(DATA);
    expect(f.picks.tile).toEqual({ email: "em1", phone: "ph1", address: "ad1", links: ["ln2"] });
    expect(contactData(f, DATA).picks.tile).toEqual({ email: "em1", phone: "ph1", address: "ad1", links: ["ln2"] });
    expect(tileSummary(f)).toBe("Work email · work phone · work address · work site");
  });
  test("the Tile chip: an email replaces the email, a link joins the links in list order, a fax does not fit", () => {
    let f = contactForm(DATA);
    f = toggleChip(f, by(f, "em2"), "tile");
    expect(f.picks.tile.email).toBe("em2");
    expect(chipOn(f, by(f, "em1"), "tile")).toBe(false);
    f = toggleChip(f, by(f, "ln1"), "tile");
    expect(f.picks.tile.links).toEqual(["ln1", "ln2"]);
    f = toggleChip(f, by(f, "ad1"), "tile");
    expect(f.picks.tile.address).toBe("");
    expect(chipFits("tile", by(f, "fx1"))).toBe(false);
    expect(chipFits("tile", by(f, "ad1"))).toBe(true);
  });
  test("a pick of a removed entry warns; Remove missing picks clears it", () => {
    const f = contactForm({ ...DATA, picks: { ...DATA.picks, tile: { email: "gone", phone: "ph1", address: "", links: ["x"] } } });
    expect(contactWarnings(f)).toEqual([
      "Contact tile, email: the picked entry is not in the list. The site skips it.",
      "Contact tile, links: the picked entry is not in the list. The site skips it.",
    ]);
    expect(dropMissing(f).picks.tile).toEqual({ email: "", phone: "ph1", address: "", links: [] });
  });
});

const NOW = new Date("2026-12-07T05:00:00Z");
const SITE: SiteData = { works: [], posts: [], files: [], unsplash: [], live: {}, now: NOW, seed: 1, tiles: [], settings: {}, feeds: { profile: DATA } } as any;
const tile = (settings: Record<string, unknown>, size = "wide") =>
  ({ id: "c1", type: "Contact", size, position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;

describe("the board", () => {
  test("fit.ts: Personal group, a line, a whole board row, every size", () => {
    expect(categoryOf("Contact")).toBe("personal");
    expect(WHAT.Contact).toBeTruthy();
    expect(MIN_ROWS.Contact).toBe(1);
    expect(fits("Contact", { cols: 3, rows: 1 }, "desktop")).toBe(true);
    expect(fits("Contact", { cols: 6, rows: 2 }, "desktop")).toBe(true);
  });
  test("TileView draws the site's markup, with the kinds the tile shows", () => {
    const { container } = render(<TileView t={tile({})} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={SITE} />);
    const el = container.querySelector(".tile.t-Contact")!;
    expect(el.querySelector(".k")!.textContent).toBe("Contact me");
    expect([...el.querySelectorAll(".ct-r")].map((r) => r.className.split(" ")[1])).toEqual(["ct-email", "ct-phone", "ct-address", "ct-link"]);
    expect(el.querySelector(".ct-address a")!.getAttribute("href")).toMatch(/^https:\/\/www.openstreetmap.org\/search\?query=4th%20Floor/);
    cleanup();
    const two = render(<TileView t={tile({ show: ["email", "link"], label: "Write to me" })} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="phone" rows={2} cols={2} data={SITE} />);
    expect([...two.container.querySelectorAll(".ct-r")].length).toBe(2);
    expect(two.container.querySelector(".k")!.textContent).toBe("Write to me");
  });
  test("the tile editor: a tick box per entry, all on; the last one stays; a note when the size shows fewer", () => {
    let saved: Record<string, unknown> = {};
    const { container } = render(<SchemaForm part="options" type="Contact" settings={{}} profile={DATA} size="small" onChange={(fn) => { saved = fn({}); }} />);
    const boxes = [...container.querySelectorAll<HTMLInputElement>('[data-key="entries"] input[type="checkbox"]')];
    expect(boxes.length).toBeGreaterThan(1);
    expect(boxes.every((b) => b.checked)).toBe(true);
    expect(!!container.querySelector(".home-ct-cut")).toBe(boxes.length > 4);
    fireEvent.click(boxes[0]);
    expect(saved.entries).toEqual(boxes.slice(1).map((b) => b.value));
    cleanup();
    const one = render(<SchemaForm part="options" type="Contact" settings={{ entries: [boxes[0].value] }} profile={DATA} size="wide" onChange={() => {}} />);
    const on = [...one.container.querySelectorAll<HTMLInputElement>('[data-key="entries"] input:checked')];
    expect(on.map((b) => [b.value, b.disabled])).toEqual([[boxes[0].value, true]]);
  });
});
