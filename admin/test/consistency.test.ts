/** Station consistency check (streamline 2026-12-08, audit C Q5): pure rules on the working copies. */
import { describe, expect, test } from "vitest";
import { consistencyWarnings, typedContacts } from "../src/screens/Station/consistency";
import { stationWarnings } from "../src/screens/Station/warnings";

// the owner's board on 2026-12-08, cut down: the Next stop pair, their Contact successors, a Text tile
const slot = (layout: "desktop" | "phone", position: number, size: string, cols?: number, rows = 1) =>
  ({ layout_name: layout, layout: { [layout]: { position, size, ...(cols ? { span: { cols, rows } } : {}) } }, size, position });
const next = (id: string, layout: "desktop" | "phone", successor: string, cols: number) => ({
  id, type: "NextStop", ...slot(layout, 7, "wide", cols), show_until: "2027-01-18 00:00:00.000Z", successor,
  settings: { place: "TRONDHEIM", when: "JAN 2027" },
});
const contact = (id: string, layout: "desktop" | "phone", size: string, cols: number) => ({ id, type: "Contact", ...slot(layout, 23, size, cols), settings: {} });
const SETTINGS = { based_in: { zone: "Asia/Bangkok", city: "Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" }] } };
const PROFILE = { contacts: [
  { id: "em1", kind: "email", label: "Work", value: "htun.tez@mahidol.ac.th" },
  { id: "ph1", kind: "phone", label: "Work", value: "+6622010833", display: "+66 2 201 0833" },
] };
const NOW = new Date("2026-12-08T05:00:00Z");

describe("typedContacts", () => {
  test("emails and phone numbers, not dates, years or web addresses", () => {
    const t = { settings: { text: "Write to htun.tez@mahidol.ac.th or call (+66) 0-2201-0833. Since 2027-01-19; see https://x.org/1234567890." } };
    expect(typedContacts(t as any)).toEqual([{ kind: "email", value: "htun.tez@mahidol.ac.th" }, { kind: "phone", value: "(+66) 0-2201-0833" }]);
    expect(typedContacts({ settings: { title: "Since 2019", text: "12 works, 345 citations" } } as any)).toEqual([]);
    expect(typedContacts({ settings: {}, i18n: { mm: { text: "mail me: a@b.co" } } } as any)).toEqual([{ kind: "email", value: "a@b.co" }]);
  });
});

describe("consistencyWarnings", () => {
  test("the owner's case: Next stop ends a day before the move; the Contact successor is smaller on desktop", () => {
    const tiles = [next("ns-d", "desktop", "ct-d", 5), next("ns-p", "phone", "ct-p", 2), contact("ct-d", "desktop", "small", 5), contact("ct-p", "phone", "wide", 2)];
    const w = consistencyWarnings({ tiles: tiles as any, settings: SETTINGS, profile: PROFILE, now: NOW });
    const kinds = w.map((x) => x.key);
    expect(kinds).toContain("tiles:ns-d:successor-size:desktop");
    expect(kinds).not.toContain("tiles:ns-p:successor-size:phone"); // same size and span on the phone
    expect(w.find((x) => x.key === "tiles:ns-d:successor-size:desktop")!.text)
      .toMatch(/^Next stop \(desktop\) ends .*\. The tile after it, Contact\b.*, has another size \(small, 5 × 1, not wide, 5 × 1\)\. A duck shows in its place until you publish again\./);
    const move = w.filter((x) => x.key.includes(":move-day:"));
    expect(move.map((x) => x.key)).toEqual(["tiles:ns-d:move-day:2027-01-19", "tiles:ns-p:move-day:2027-01-19"]);
    expect(move[0].text).toMatch(/^Next stop \(desktop\) ends 18 Jan 2027 in Bangkok, one day before Based in moves to Trondheim \(19 Jan 2027\)\./);
    expect(move.every((x) => x.group === "Consistency" && x.href?.startsWith("#/home/tile/"))).toBe(true);
  });

  test("an end on the move day, and a move long after the end, give no warning", () => {
    const onDay = { ...next("a", "desktop", "", 5), show_until: "2027-01-18 17:00:00.000Z" }; // 19 Jan 00:00 in Bangkok
    const early = { ...next("b", "desktop", "", 5), show_until: "2026-12-20 00:00:00.000Z" };
    expect(consistencyWarnings({ tiles: [onDay, early] as any, settings: SETTINGS, profile: PROFILE, now: NOW })).toEqual([]);
  });

  test("typed contacts: listed in Contacts or not", () => {
    const text = { id: "tx", type: "Text", ...slot("desktop", 30, "small"), settings: { text: "Mail htun.tez@mahidol.ac.th, phone +66 2 201 0833" } };
    const other = { id: "ty", type: "Text", ...slot("desktop", 31, "small"), settings: { text: "Old: someone@old.example" } };
    const w = consistencyWarnings({ tiles: [text, other] as any, settings: SETTINGS, profile: PROFILE, now: NOW });
    expect(w.map((x) => x.key)).toEqual(["tiles:tx:typed-contact", "tiles:ty:typed-contact"]);
    expect(w[0].text).toBe("Text (desktop): htun.tez@mahidol.ac.th, +66 2 201 0833 typed in the tile. A change in Contacts does not reach it. A Contact tile reads Contacts.");
    expect(w[1].text).toMatch(/someone@old\.example typed in the tile\. Contacts does not have it\./);
  });

  test("phone and desktop pairs that differ; Leaving tiles are left out", () => {
    const d = { id: "d1", type: "Text", ...slot("desktop", 1, "small"), settings: { title: "Hello" } };
    const p = { id: "p1", type: "Text", ...slot("phone", 1, "small"), settings: { title: "Hi" }, pair: "d1" };
    const gone = { id: "g1", type: "Text", ...slot("desktop", 2, "small"), settings: { text: "a@b.co" }, unpublish: true };
    const w = consistencyWarnings({ tiles: [d, p, gone] as any, settings: SETTINGS, profile: PROFILE, now: NOW });
    expect(w.map((x) => x.key)).toEqual(["tiles:d1+p1:pair-differs"]);
  });

  test("the Station lists them under Consistency", () => {
    const tiles = [next("ns-d", "desktop", "", 5)];
    const w = stationWarnings({ tiles: tiles as any, works: [], settings: SETTINGS, profile: PROFILE, now: NOW });
    expect(w.filter((x) => x.group === "Consistency").map((x) => x.key)).toEqual(["tiles:ns-d:move-day:2027-01-19"]);
  });
});
