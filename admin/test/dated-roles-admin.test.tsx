/**
 * Dated roles in the admin (decisions.md "Dated roles", 2026-12-18): the read-only rows of Settings › Contacts
 * (screens/Settings/contacts.ts datedRows), the Contacts tab warning, and the board preview on its date
 * (TileView: the Contact tile and the Name tile role line take the profile of the board's date). Example values only.
 */
import { cleanup, render } from "@testing-library/preact";
import { afterEach, describe, expect, test } from "vitest";
import type { TileRec } from "../src/records";
import { contactData, contactErrors, contactForm, datedRows, newDatedId } from "../src/screens/Settings/contacts";
import { tabWarnings } from "../src/screens/Settings/SettingsTabs";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { contactsOf } from "@site/lib/contacts";

afterEach(cleanup);

const DATA = {
  identity: { name: "A Person", job_title: "Research Assistant", affiliation: "Old University" },
  contacts: [
    { id: "em1", kind: "email", label: "Work", value: "a@old.example" },
    { id: "em3", kind: "email", label: "Work", value: "a@new.example" },
    { id: "ph1", kind: "phone", label: "Work", value: "+6622010000", display: "+66 2 201 0000" },
  ],
  picks: { cv_full: { email: "em1", phone: "", links: [] }, cv_short: { email: "", phone: "", links: [] }, about: { email: "em1", phone: "", links: [] },
    vcard: ["em1", "ph1"], tile: { email: "em1", phone: "ph1", address: "", links: [] } },
  dated: [
    { id: "move", from: "2027-01-19", note: "The move", identity: { job_title: "PhD Candidate", affiliation: "New University" },
      picks: { tile: { email: "em3", phone: "" }, vcard: ["em3"] } },
    { id: "bad", from: "2027-1-1", picks: { about: { email: "gone" } } },
  ],
};
const SETTINGS = { based_in: { zone: "Asia/Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo" }] } };
const BEFORE = new Date("2027-01-18T12:00:00Z");
const AFTER = new Date("2027-01-19T12:00:00Z");

describe("Settings › Contacts: dated roles, read-only", () => {
  test("one row per role: date, now or coming up, fields, places, problems", () => {
    const [move, bad] = datedRows(DATA, contactsOf(DATA), SETTINGS, BEFORE);
    expect(move).toEqual({ id: "move", from: "2027-01-19", note: "The move", now: false, problems: [], lines: [
      "Job title: PhD Candidate", "Affiliation: New University",
      "Contact tile: email: Work: a@new.example · phone: none", "vCard: Work: a@new.example"] });
    expect(bad.now).toBe(false);
    expect(bad.problems).toEqual(["Write the start date as YYYY-MM-DD.", "Not in the contact list: gone."]);
    expect(bad.lines).toEqual(["About page: email: gone (not in the list)"]);
    expect(datedRows(DATA, contactsOf(DATA), SETTINGS, AFTER)[0].now).toBe(true);
    // a contact removed in the form: the role warns at once
    expect(datedRows(DATA, contactsOf(DATA).filter((c) => c.id !== "em3"), SETTINGS, AFTER)[0].problems).toEqual(["Not in the contact list: em3."]);
    expect(datedRows({ ...DATA, dated: undefined }, [], SETTINGS, AFTER)).toEqual([]);
  });
  test("the Identity tab warns about a dated role with a problem", () => {
    expect(tabWarnings(null, DATA).identity).toBe("A dated role has a problem");
    expect(tabWarnings(null, { ...DATA, dated: [DATA.dated[0]] }).identity).toBeUndefined();
  });
  test("contactForm and contactData round-trip dated roles and validate fatal errors", () => {
    const f = contactForm(DATA);
    expect(f.dated).toHaveLength(2);
    expect(f.dated[0].id).toBe("move");
    expect(contactErrors(f)["dated.1"]).toBe("Write the start date as YYYY-MM-DD.");
    const nid = newDatedId(f.dated.map((d) => d.id));
    expect(nid).toBe("role-1");
    f.dated = [{ id: "ntnu", from: "2027-01-19", note: "NTNU", identity: { job_title: "PhD Fellow", affiliation: "" }, picks: { vcard: ["em3"] } }];
    expect(contactErrors(f)).toEqual({});
    const saved = contactData(f, DATA);
    expect(saved.dated).toEqual([{ id: "ntnu", from: "2027-01-19", note: "NTNU", identity: { job_title: "PhD Fellow" }, picks: { vcard: ["em3"] } }]);
    f.dated = [];
    expect("dated" in contactData(f, DATA)).toBe(false);
  });
});

const site = (now: Date): SiteData => ({ works: [], posts: [], files: [], unsplash: [], live: {}, now, seed: 1, tiles: [], settings: SETTINGS, feeds: { profile: DATA } }) as any;
const rec = (type: string, settings: Record<string, unknown>, size = "wide") =>
  ({ id: "t1", type, size, position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;

describe("the board on its date", () => {
  test("Contact tile: the picks of the board's date", () => {
    const at = (now: Date) => render(<TileView t={rec("Contact", {})} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={site(now)} />).container.textContent;
    expect(at(BEFORE)).toContain("a@old.example");
    cleanup();
    const after = at(AFTER);
    expect(after).toContain("a@new.example");
    expect(after).not.toContain("+66 2 201 0000");
  });
  test("Name tile: {Job title} and {Affiliation} on the board's date", () => {
    const role = (now: Date) => render(<TileView t={rec("Name", { name: "A Person", role: "{Job title}, {Affiliation}" }, "large")} pl={{ row: 0, col: 0, w: 6, h: 4 } as any}
      which="desktop" rows={4} cols={12} data={site(now)} />).container.querySelector(".role")!.textContent;
    expect(role(BEFORE)).toBe("Research Assistant, Old University");
    cleanup();
    expect(role(AFTER)).toBe("PhD Candidate, New University");
  });
});
