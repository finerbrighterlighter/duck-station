/**
 * Profile contacts (lib/contacts.ts, lib/crop.ts; decisions.md "Profile: one source for identity
 * and contacts", 2026-12-07): link rules shared with py/htb/contacts.py (contacts.json), picks by
 * id, skipped and reported missing entries, the crop math shared with py/htb/vcard.py.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addressParts, addressText, contactHref, contactsOf, identityOf, isWebAddress, linkHref, missingPicks, newContactId, picksOf, shownValue, surface } from "../src/lib/contacts";
import { boxCrop, cropBox, cropOf, moveCrop, resizeCrop } from "../src/lib/crop";

const profile = JSON.parse(readFileSync(join(__dirname, "fixtures", "profile.json"), "utf-8"))[0].published.data;
const clone = () => structuredClone(profile);

describe("contacts", () => {
  it("reads identity and the list of the migrated fixture", () => {
    expect(identityOf(profile)).toMatchObject({ name: "Htun Teza", job_title: "Graduate Research Assistant", affiliation: "Mahidol University" });
    expect(contactsOf(profile).map((c) => c.kind)).toEqual(["email", "email", "phone", "fax", "address", "link", "link", "link", "link", "link", "link"]);
  });

  it("links: id links by label, web addresses as URLs, a stored href wins", () => {
    expect(linkHref({ label: "ORCID", value: "0000-0002-1076-9513" })).toBe("https://orcid.org/0000-0002-1076-9513");
    expect(linkHref({ label: "Google Scholar", value: "7waEOqcAAAAJ" })).toBe("https://scholar.google.com/citations?user=7waEOqcAAAAJ");
    expect(linkHref({ label: "Website", value: "htunteza.com" })).toBe("https://htunteza.com");
    expect(linkHref({ label: "x", value: "CEB", href: "http://ceb-rama.org" })).toBe("http://ceb-rama.org");
    expect(isWebAddress("linkedin.com/in/htunteza")).toBe(true);
    expect(isWebAddress("0000-0002-1076-9513")).toBe(false);
    expect(contactHref({ id: "a", kind: "phone", label: "Work", value: "(+66) 0-2201-0833" })).toBe("tel:+6602201" + "0833");
    expect(contactHref({ id: "a", kind: "email", label: "", value: "a@b.no" })).toBe("mailto:a@b.no");
  });

  it("each surface resolves its own picks", () => {
    expect(surface(profile, "about").email?.value).toBe("htun.tez@mahidol.ac.th");
    expect(surface(profile, "about").links.map((c) => c.label)).toEqual(["ORCID", "Google Scholar"]);
    expect(surface(profile, "cv_full").phone).toBeUndefined();
    expect(surface(profile, "cv_short").links.map((c) => c.value)).toEqual(["htunteza.com", "0000-0002-1076-9513"]);
  });

  it("a value edit reaches every surface that picks the entry", () => {
    const p = clone();
    const id = picksOf(p).about.email;
    p.contacts.find((c: any) => c.id === id).value = "teza@ntnu.no";
    expect(surface(p, "about").email?.value).toBe("teza@ntnu.no");
  });

  it("a removed entry is skipped and reported; an empty value is skipped", () => {
    const p = clone();
    const orcid = p.contacts.find((c: any) => c.label === "ORCID").id;
    p.contacts = p.contacts.filter((c: any) => c.id !== orcid);
    expect(surface(p, "about").links.map((c) => c.label)).toEqual(["Google Scholar"]);
    expect(missingPicks(p)).toEqual([{ path: "cv_full.links", id: orcid }, { path: "cv_short.links", id: orcid }, { path: "about.links", id: orcid }]);
    expect(missingPicks(profile)).toEqual([]);
    const q = clone();
    q.contacts.find((c: any) => c.id === picksOf(q).about.email).value = "";
    expect(surface(q, "about").email).toBeUndefined();
  });

  it("new ids are short, random and unused", () => {
    let i = 0;
    const seq = [0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    expect(newContactId(["aaaaaa"], () => seq[i++ % seq.length])).toBe("ssssss");
  });
});

describe("contacts: one data-entry system (2026-12-07)", () => {
  it("a phone shows its display and links tel:+E.164; an older phone shows its value", () => {
    const c = { id: "p", kind: "phone" as const, label: "Work", value: "+6622010833", display: "+66 2 201 0833" };
    expect(shownValue(c)).toBe("+66 2 201 0833");
    expect(contactHref(c)).toBe("tel:+6622010833");
    expect(shownValue({ id: "q", kind: "fax", label: "", value: "(+66) 0-2201-1284" })).toBe("(+66) 0-2201-1284");
    const p = clone();
    const ph = p.contacts.find((x: any) => x.kind === "phone");
    Object.assign(ph, { value: "+6622010833", display: "+66 2 201 0833" });
    expect(contactsOf(p).find((x) => x.kind === "phone")).toMatchObject({ value: "+6622010833", display: "+66 2 201 0833" });
  });

  it("an address reads from parts, and from the older 7-line text", () => {
    const old = { value: "4th Floor\nSukho Place Building\nSukhothai Road\nDusit\nBangkok\n10300\nThailand" };
    const parts = addressParts(old);
    expect(parts).toEqual({ unit: "", building: "4th Floor, Sukho Place Building", street: "Sukhothai Road", district: "Dusit", city: "Bangkok", postcode: "10300", country: "Thailand" });
    expect(addressText(parts)).toBe("4th Floor, Sukho Place Building, Sukhothai Road, Dusit, Bangkok 10300, Thailand");
    expect(addressParts({ value: "x", parts })).toEqual(parts);
    expect(contactsOf(profile).find((c) => c.kind === "address")?.value).toBe(addressText(parts));
  });

  it("picks are sets: surfaces show list order; the One-page CV can follow the full CV", () => {
    const p = clone();
    const links = picksOf(p).about.links;
    p.picks.about.links = [...links].reverse();
    expect(surface(p, "about").links.map((c) => c.label)).toEqual(["ORCID", "Google Scholar"]);
    p.picks.cv_short = { email: "", phone: "", links: [], same_as_full: true };
    expect(surface(p, "cv_short")).toEqual(surface(p, "cv_full"));
    p.picks.cv_short.links = ["gone"];
    expect(missingPicks(p)).toEqual([]); // its own picks are not used
  });
});

describe("crop", () => {
  it("default: the centred largest square", () => {
    expect(cropBox(null, 400, 300)).toEqual({ left: 50, top: 0, side: 300 });
    expect(cropBox(null, 300, 400)).toEqual({ left: 0, top: 50, side: 300 });
  });
  it("fractions give the same box on another image size, clamped inside", () => {
    const c = { x: 0.25, y: 0.1, size: 0.5 };
    expect(cropBox(c, 400, 300)).toEqual({ left: 100, top: 30, side: 150 });
    expect(cropBox(c, 800, 600)).toEqual({ left: 200, top: 60, side: 300 });
    expect(cropBox({ x: 0.9, y: 0.9, size: 0.5 }, 400, 300)).toEqual({ left: 250, top: 150, side: 150 });
    expect(cropBox({ x: -1, y: 0, size: 3 }, 400, 300)).toEqual({ left: 0, top: 0, side: 300 });
    expect(boxCrop(cropBox(c, 400, 300), 400, 300)).toEqual(c);
  });
  it("moves and resizes stay inside the image", () => {
    const c = moveCrop(null, 400, 300, -1, 0);
    expect(cropBox(c, 400, 300)).toEqual({ left: 0, top: 0, side: 300 });
    const s = resizeCrop(null, 400, 300, 0.5);
    expect(cropBox(s, 400, 300)).toEqual({ left: 125, top: 75, side: 150 });
    expect(cropBox(moveCrop(s, 400, 300, 0.1, 0.1), 400, 300)).toEqual({ left: 155, top: 105, side: 150 });
    expect(cropBox(resizeCrop(s, 400, 300, 0.01), 400, 300).side).toBe(30); // at least 10 %
  });
  it("cropOf rejects bad values", () => {
    expect(cropOf({ x: 0, y: 0, size: 0 })).toBeNull();
    expect(cropOf({ x: "1", y: 0, size: 1 })).toBeNull();
    expect(cropOf(undefined)).toBeNull();
  });
});
