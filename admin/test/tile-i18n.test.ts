/** Localisation S3: the History restore maps a tile version from before migration 1700000026. */
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { currentDraft, restoreFields, versionDiff } from "../src/history";

const I18N_CASES: { id: string; type: string; before: any; after: any }[] =
  JSON.parse(readFileSync(resolve(__dirname, "../../py/tests/fixtures/tile_i18n_cases.json"), "utf-8")).cases;

describe("History restore of an old tile version", () => {
  const current: any = {
    id: "t1", type: "Text", label_mm: "", settings: { title: "Works" }, i18n: { mm: { label: "new", title: "အသစ်" } },
  };
  // the shared cases of the legacy shape (web legacyToI18n, the py migration test)
  test.each(I18N_CASES)("label_mm, title_my and text_my come back as i18n.mm: $id", ({ type, before, after }) => {
    const old = { type, ...before };
    const cur = { ...current, type, settings: after.settings };
    expect(versionDiff("tiles", old, cur).map((r) => r.key)).toEqual(["i18n"]);
    expect(restoreFields("tiles", old, cur)).toEqual({ i18n: after.i18n });
  });
  test("a version with no Burmese text clears it; a new-shape version restores as it is", () => {
    expect(restoreFields("tiles", { type: "Text", label_mm: "", settings: { title: "Works" } }, current)).toEqual({ i18n: {} });
    expect(restoreFields("tiles", { settings: { title: "Works" }, i18n: { mm: { label: "new", title: "အသစ်" } } }, current)).toEqual({});
  });
  test("other collections are unchanged", () => {
    expect(restoreFields("posts", { title: "A", label_mm: "x" }, { id: "p", title: "B", label_mm: "" } as any)).toEqual({ title: "A", label_mm: "x" });
  });
});

describe("An Inspector draft this browser kept from before migration 1700000026", () => {
  test("labelMm, title_my and text_my come back as i18n.mm; the old keys go", () => {
    const old = { size: "small", settings: { title: "Works", title_my: "အဟောင်း", text_my: "စာ" }, showFrom: "", showUntil: "", successor: "", labelMm: "old" };
    const d = currentDraft(old);
    expect(d.i18n).toEqual({ mm: { label: "old", title: "အဟောင်း", text: "စာ" } });
    expect(d.settings).toEqual({ title: "Works" });
    expect("labelMm" in d).toBe(false);
    expect(d.size).toBe("small");
  });
  test("an old draft with no Burmese text gets an empty i18n (never undefined)", () => {
    expect(currentDraft({ settings: { title: "A" }, labelMm: "" }).i18n).toEqual({});
  });
  test("a current draft stays as it is", () => {
    const d = { settings: { title: "A" }, i18n: { mm: { label: "x" } } };
    expect(currentDraft(d)).toEqual(d);
  });
});

test("History restore of an old tile version keeps the other languages' texts", () => {
  const current: any = { id: "t1", type: "Text", label_mm: "", settings: {}, i18n: { mm: { label: "new" }, nb: { label: "ny" } } };
  expect(restoreFields("tiles", { type: "Text", label_mm: "old", settings: {} }, current))
    .toEqual({ i18n: { nb: { label: "ny" }, mm: { label: "old" } } });
});
