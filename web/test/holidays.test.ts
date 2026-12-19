/**
 * Holidays (2026-12-05): computed holiday dates (lib/holidays.ts) against known years.
 * The Myanmar full-moon festivals are fixed every-year rules (owner, 2026-12-05), not computed.
 */
import { describe, expect, it } from "vitest";
import { HOLIDAYS, holidayRange, holidayRanges } from "../src/lib/holidays";


describe("computed holidays", () => {
  it("Easter 2026-2030 and the påske week around it", () => {
    const want: Record<number, string> = { 2026: "2026-04-05", 2027: "2027-03-28", 2028: "2028-04-16", 2029: "2029-04-01", 2030: "2030-04-21" };
    for (const [y, d] of Object.entries(want)) expect(holidayRange("easter", Number(y))).toEqual([d, d]);
    expect(holidayRange("paaske", 2027)).toEqual(["2027-03-21", "2027-03-29"]); // Palm Sunday to Easter Monday
  });

  it("Lunar New Year 2026-2030 (and the next day)", () => {
    const want: Record<number, string> = { 2026: "2026-02-17", 2027: "2027-02-06", 2028: "2028-01-26", 2029: "2029-02-13", 2030: "2030-02-03" };
    for (const [y, d] of Object.entries(want)) expect(holidayRange("lunar-new-year", Number(y))![0]).toBe(d);
    expect(holidayRange("lunar-new-year", 2027)![1]).toBe("2027-02-07");
  });

  it("Mother's and Father's Days: Norway and global", () => {
    expect(holidayRange("morsdag", 2027)![0]).toBe("2027-02-14");
    expect(holidayRange("farsdag", 2026)![0]).toBe("2026-11-08");
    expect(holidayRange("mothers-day", 2027)![0]).toBe("2027-05-09");
    expect(holidayRange("fathers-day", 2026)![0]).toBe("2026-06-21");
  });

  it("every id computes for 2020-2035; ranges before a day are left out", () => {
    for (const id of HOLIDAYS) for (let y = 2020; y <= 2035; y++) {
      const r = holidayRange(id, y)!;
      expect(r[0] <= r[1] && r[0].startsWith(String(y))).toBe(true);
    }
    expect(holidayRange("thanksgiving", 2026)).toBeNull();
    expect(holidayRange("thadingyut", 2027)).toBeNull(); // fixed every-year rule, not computed
    expect(holidayRanges("easter", 2026, 2, "2026-12-01")).toEqual([["2027-03-28", "2027-03-28"]]);
  });
});
