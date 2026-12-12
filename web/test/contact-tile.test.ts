/**
 * Contact tile (docs/plans/done/2026-12-07-contact-tile.md), unit: the tile pick (new form and the older list),
 * the address forms, the links (mailto, tel E.164, the map searches encoded), the model per `show`,
 * the layout choice by box size, the markup (no yellow text, accessible names, the chooser) and the
 * browser script (Apple first on Apple devices, Copy address).
 */
import { describe, expect, it } from "vitest";
import { parse } from "node-html-parser";
import { missingPicks, picksOf, tileEntries, tileIds, tilePickOf } from "../src/lib/contacts";
import { addressFormFor, addressForms, contactHtml, contactLayout, contactModel, emailChars, mapLinks, showOf } from "../src/lib/contact-tile";
import { optionErrors, schemaOf } from "../src/lib/tile-options";
import { MIGRATED_TILE, WORK_CONTACTS, withContactTile } from "./contact-fixtures";
// @ts-ignore plain JS module (the browser script)
import { run } from "../public/js/contact-tile.js";

const PROFILE = withContactTile({ identity: { name: "Htun Teza" }, contacts: [], picks: {} });
const PARTS = WORK_CONTACTS[2].parts!;

describe("the tile pick", () => {
  it("reads {email, phone, address, links}", () => {
    expect(picksOf(PROFILE).tile).toEqual(MIGRATED_TILE);
    expect(tileIds(picksOf(PROFILE).tile)).toEqual(["em1", "ph1", "ad1", "ln2"]);
  });
  it("reads an older list by type: the first email, phone and address, every link", () => {
    const old = { ...PROFILE, contacts: [...PROFILE.contacts, { id: "ln9", kind: "link", label: "x", value: "x.org" }, { id: "em9", kind: "email", label: "y", value: "y@x.org" }] };
    expect(tilePickOf(["em1", "ph1", "ad1", "ln2", "em9", "ln9"], old)).toEqual({ email: "em1", phone: "ph1", address: "ad1", links: ["ln2", "ln9"] });
    expect(tilePickOf(["gone"], old)).toEqual({ email: "", phone: "", address: "", links: [] });
    expect(tilePickOf(undefined, old)).toEqual({ email: "", phone: "", address: "", links: [] });
  });
  it("resolves the entries and reports a pick of a removed entry", () => {
    const e = tileEntries(PROFILE);
    expect([e.email?.value, e.phone?.display, e.address?.id, e.links.map((l) => l.id)]).toEqual(["htun.tez@mahidol.ac.th", "+66 2 201 0833", "ad1", ["ln2"]]);
    const gone = withContactTile({ contacts: [], picks: {} }, { email: "em1", phone: "zz", address: "", links: ["yy"] });
    expect(missingPicks(gone)).toEqual([{ path: "tile.phone", id: "zz" }, { path: "tile.links", id: "yy" }]);
  });
});

describe("address forms and links", () => {
  it("short, one-line, tall narrow and full forms", () => {
    expect(addressForms(PARTS)).toEqual({
      short: "Dusit, Bangkok",
      line: "4th Floor, Sukho Place Building, Dusit, Bangkok",
      mid: "Sukho Place Building, Dusit, Bangkok",
      full: ["4th Floor, Sukho Place Building", "Sukhothai Road, Dusit", "Bangkok 10300, Thailand"],
      query: "4th Floor, Sukho Place Building, Sukhothai Road, Dusit, Bangkok 10300, Thailand",
    });
  });
  it("an address without a district or a building keeps a form", () => {
    const f = addressForms({ building: "", street: "1 Main St", district: "", city: "Oslo", postcode: "0150", country: "Norway" });
    expect(f.short).toBe("Oslo");
    expect(f.line).toBe("Oslo");
    expect(f.full).toEqual(["1 Main St", "Oslo 0150, Norway"]);
    expect(addressForms({ building: "", street: "", district: "", city: "", postcode: "", country: "Norway" }).short).toBe("Norway");
  });
  it("map searches are built from the address text, encoded", () => {
    const m = mapLinks("4th Floor, Sukho Place Building & Co, Bangkok 10300");
    const q = "4th%20Floor%2C%20Sukho%20Place%20Building%20%26%20Co%2C%20Bangkok%2010300";
    expect(m).toEqual({
      google: `https://www.google.com/maps/search/?api=1&query=${q}`,
      apple: `https://maps.apple.com/?q=${q}`,
      osm: `https://www.openstreetmap.org/search?query=${q}`,
    });
  });
  it("email is mailto:, phone is tel: + E.164, a link its href", () => {
    const m = contactModel(PROFILE, showOf({}));
    expect(m.items.map((i) => [i.kind, i.href])).toEqual([
      ["email", "mailto:htun.tez@mahidol.ac.th"], ["phone", "tel:+6622010833"], ["address", ""], ["link", "https://www.rama.mahidol.ac.th/ceb/"],
    ]);
    expect(m.items.map((i) => i.text)).toEqual(["htun.tez@mahidol.ac.th", "+66 2 201 0833", "4th Floor, Sukho Place Building, Sukhothai Road, Dusit, Bangkok 10300, Thailand", "ceb-rama.org"]);
  });
});

describe("the model", () => {
  it("show: the ticked types only, in type order; empty or unknown is all", () => {
    expect(showOf({ show: ["link", "email"] })).toEqual(["email", "link"]);
    expect(showOf({ show: [] })).toEqual(["email", "phone", "address", "link"]);
    expect(showOf({ show: "email" })).toEqual(["email", "phone", "address", "link"]);
    expect(contactModel(PROFILE, ["email", "phone"]).items.map((i) => i.kind)).toEqual(["email", "phone"]);
  });
  it("more than 4 items: +N more on short tiles; at most 6 drawn", () => {
    const extra = [1, 2, 3, 4].map((n) => ({ id: `lx${n}`, kind: "link", label: "Site", value: `site${n}.org` }));
    const p = withContactTile({ contacts: [], picks: {} }, { ...MIGRATED_TILE, links: ["ln2", "lx1", "lx2", "lx3", "lx4"] }, extra);
    const m = contactModel(p, showOf({}));
    expect(m.items.length).toBe(6);
    expect(m.more).toBe(4);
    const html = contactHtml(m, { label: "Contact me", id: "x" });
    expect(html).toContain("+4 more");
    expect(parse(html).querySelectorAll("li.ct-x").length).toBe(2);
  });
  it("the schema: Shows (tick boxes, all by default) and the label", () => {
    expect(schemaOf("Contact").map((o) => o.key)).toEqual(["show", "label", "duck", "duck_variant"]);
    expect(schemaOf("Contact")[0]).toMatchObject({ kind: "checks", default: ["email", "phone", "address", "link"] });
    expect(optionErrors("Contact", { show: ["email"] })).toEqual([]);
    expect(optionErrors("Contact", { show: ["fax"] })[0]).toMatch(/not one of/);
    expect(optionErrors("Contact", { show: [] })[0]).toMatch(/at least one/);
  });
});

describe("layout choice (content box, px)", () => {
  it.each([
    // [items, w, h, layout]                 the design's boxes (tile size minus padding)
    [4, 163, 158, "icons"], // phone small 195 x 190
    [4, 358, 158, "two"], // phone wide 390 x 190
    [4, 163, 348, "tall"], // phone tall 195 x 380
    [4, 358, 348, "tall"], // phone large 390 x 380
    [4, 237, 207, "rows"], // desktop small 300 x 270
    [4, 537, 207, "two"], // desktop wide 600 x 270
    [4, 237, 477, "tall"], // desktop tall
    [4, 537, 477, "tall"], // desktop large
    [1, 163, 158, "one"],
    [2, 358, 158, "rows"],
    [2, 163, 158, "icons"],
    [0, 300, 300, "none"],
  ])("%i items at %i x %i: %s", (n, w, h, want) => expect(contactLayout(n as number, w as number, h as number)).toBe(want));
  it("the address form per layout", () => {
    expect(addressFormFor("rows", 237)).toBe("short");
    expect(addressFormFor("two", 358)).toBe("short");
    expect(addressFormFor("two", 537)).toBe("line");
    expect(addressFormFor("tall", 163)).toBe("mid");
    expect(addressFormFor("tall", 537)).toBe("full");
    expect(addressFormFor("one", 163)).toBe("short");
  });
  it("the email fit counts both halves", () => {
    expect(emailChars("htun.tez@mahidol.ac.th")).toEqual({ all: 22, half: 13 });
  });
});

describe("the markup", () => {
  const html = contactHtml(contactModel(PROFILE, showOf({})), { label: "Contact me", id: "ctdabc" });
  const doc = parse(html);
  it("each row is a real link; the address links to the OpenStreetMap search without script; names hold the visible text", () => {
    const a = doc.querySelectorAll("a.ct-v");
    expect(a.map((x) => x.getAttribute("aria-label") ?? null)).toEqual(["Email Htun Teza at htun.tez@mahidol.ac.th", "Call +66 2 201 0833", null, "ceb-rama.org (Work site)"]);
    expect(doc.querySelector(".ct-email .ct-t")!.innerHTML).toBe("htun.tez@<wbr>mahidol.ac.th");
    const ad = doc.querySelector(".ct-address a.ct-v")!;
    expect(ad.getAttribute("href")).toBe(mapLinks("4th Floor, Sukho Place Building, Sukhothai Road, Dusit, Bangkok 10300, Thailand").osm);
    expect(ad.getAttribute("data-h")).toBe("open the work address in");
    expect(ad.querySelector(".sr-only")!.text).toBe(". Open the work address in a map app");
    expect(doc.querySelectorAll(".ct-l, .ct-w").every((i) => i.getAttribute("aria-hidden") === "true")).toBe(true);
  });
  it("no chooser markup on the page: the script makes it on the first press", () => {
    expect(doc.querySelector("[popover]")).toBeNull();
    expect(html).not.toContain("maps.apple.com");
  });
  it("field labels (lowercase, no glyph marks), the small square's words, and the label", () => {
    expect(doc.querySelectorAll(".ct-l").map((l) => l.text)).toEqual(["email", "phone", "office", "web"]);
    expect(doc.querySelectorAll(".ct-w").map((l) => l.text)).toEqual(["email", "call", "map", "web"]);
    expect(html).not.toMatch(/ct-i|[☎⌂↗]/);
    expect(doc.querySelector(".k")!.text).toBe("Contact me");
    expect(doc.querySelector("ul")!.classList.contains("ct-n4")).toBe(true);
  });
  it("nothing picked: a status line", () => {
    expect(contactHtml(contactModel({}, showOf({})), { label: "Contact me", id: "x" })).toContain("No contact picked yet.");
  });
});

describe("contact-tile.js and contact-map.js (the lazy chooser)", () => {
  const dom = () => {
    const { JSDOM } = require("jsdom");
    const w = new JSDOM(`<body><div class="t-Contact">${contactHtml(contactModel(PROFILE, showOf({})), { label: "Contact me", id: "x" })}</div></body>`).window;
    // jsdom has no popover API: enough of it for the module
    w.HTMLElement.prototype.showPopover = function () { this.dataset.open = "1"; };
    Object.defineProperty(w.HTMLButtonElement.prototype, "popoverTargetElement", { get() { return this.ownerDocument.getElementById(this.getAttribute("popovertarget")); } });
    (globalThis as any).document = w.document;
    return w.document;
  };
  it("the map links are the build's", async () => {
    const m = await import("../public/js/contact-map.js");
    const q = "4th Floor, Sukho Place Building & Co";
    expect(m.links(q)).toEqual(mapLinks(q));
  });
  it("loader: a press loads the module, makes the link a button and opens the chooser (Google first elsewhere)", async () => {
    const d = dom();
    const m = await import("../public/js/contact-map.js");
    run(d, async () => ({ button: m.button, open: (b: any) => m.open(b, false) }));
    const a = d.querySelector(".ct-address a") as any;
    const ev = new d.defaultView!.MouseEvent("click", { bubbles: true, cancelable: true });
    a.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    const b = d.querySelector(".ct-address button.ct-v") as any;
    expect(b).toBeTruthy();
    expect(b.textContent).toContain("Dusit, Bangkok");
    const p = d.getElementById(b.getAttribute("popovertarget"))!;
    expect(p.dataset.open).toBe("1");
    expect(p.previousElementSibling).toBe(b);
    expect([...p.querySelectorAll("a")].map((x: any) => x.dataset.map)).toEqual(["google", "apple", "osm"]);
    expect(p.querySelector(".ct-dev")!.textContent).toBe("Google Mapsthis device (opens in a new tab)"); // the site link rule
    expect(p.querySelector(".ct-ph")!.textContent).toBe("open the work address in");
    expect((p.querySelector(".ct-copy") as any).hidden).toBe(false);
  });
  it("Apple Maps first on an Apple device", async () => {
    const d = dom();
    const m = await import("../public/js/contact-map.js");
    const p = m.open(m.button(d.querySelector(".ct-address a")), true);
    expect([...p.querySelectorAll("a")].map((x: any) => x.dataset.map)).toEqual(["apple", "google", "osm"]);
    expect(m.open(p.previousElementSibling)).toBe(p); // made once
  });
});

describe("field labels", () => {
  it("an address by its label, an ID link by its name, other links 'web'", () => {
    const extra = [
      { id: "lo", kind: "link", label: "ORCID", value: "0000-0002-1076-9513" },
      { id: "ls", kind: "link", label: "Google Scholar", value: "7waEOqcAAAAJ" },
      { id: "ah", kind: "address", label: "Home", parts: { building: "", street: "", district: "", city: "Oslo", postcode: "", country: "Norway" } },
    ];
    const p = withContactTile({ contacts: [], picks: {} }, { email: "", phone: "", address: "ah", links: ["lo", "ls", "ln2"] }, extra);
    const m = contactModel(p, showOf({}));
    expect(m.items.map((i) => i.text)).toEqual(["Oslo, Norway", "ceb-rama.org", "ORCID", "Google Scholar"]);
    expect(m.items.map((i) => i.field)).toEqual(["home", "web", "orcid", "scholar"]);
  });
});

describe("page weight: extra layout CSS only where a slot needs it", () => {
  it("the owner's slots (desktop small 5 x 1, phone small 2 x 1) get none: no small square, no tall narrow", async () => {
    const { contactCss } = await import("../src/lib/contact-tile");
    expect(contactCss("desktop", "small", { w: 5, h: 2 }, 4)).toEqual([]);
    expect(contactCss("phone", "small", { w: 2, h: 2 }, 4)).toEqual([]);
    expect(contactCss("phone", "small", { w: 1, h: 2 }, 4)).toEqual(["ContactSq"]);
    expect(contactCss("desktop", "small", { w: 3, h: 2 }, 4)).toEqual(["ContactSq"]);
    expect(contactCss("desktop", "wide", { w: 3, h: 2 }, 4)).toEqual([]);
    expect(contactCss("desktop", "tall", { w: 3, h: 4 }, 4)).toEqual(["ContactTn"]);
    expect(contactCss("desktop", "small", { w: 2, h: 2 }, 6)).toEqual(["ContactMore", "ContactSq", "ContactTn"]);
    expect(contactCss("phone", "wide", { w: 2, h: 2 }, 1)).toEqual(["ContactOne"]);
    const html = contactHtml(contactModel(PROFILE, showOf({})), { label: "Contact me", id: "x", words: false });
    expect(html).not.toContain("ct-w");
  });
});
