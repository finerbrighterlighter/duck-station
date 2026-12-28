import { describe, expect, it } from "vitest";
import { cvWhen } from "../src/lib/cvdates";

// Same cases as py/tests/test_cvpdf.py::test_date_rule: one rule for the web CV and the PDF CVs.
describe("CV date text", () => {
  const cases: [unknown, string, string][] = [
    ["2021 - 2027", "2021–2027", ""],
    ["2027 - Present", "2027–now", ""],
    ["2021 to now", "2021–now", ""],
    ["2027 -", "2027", ""],
    ["From 2027", "From 2027", ""],
    ["2027 - 2030 (expected)", "2027–2030", "(expected)"],
    ["2019", "2019", ""],
    [null, "", ""],
  ];
  for (const [raw, main, note] of cases) {
    it(`${String(raw)} -> ${main} ${note}`, () => {
      expect(cvWhen(raw)).toEqual({ main, note });
    });
  }
  it("never leaves a breakable hyphen in a date", () => {
    for (const [raw] of cases) expect(cvWhen(raw).main).not.toMatch(/-| to /);
  });
});
