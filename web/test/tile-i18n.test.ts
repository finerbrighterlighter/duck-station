/**
 * Localisation S3: tile text per language (tiles.i18n, lib/tile-i18n.ts). The readers take i18n
 * only; the old keys (label_mm, settings.title_my / text_my) are no longer read (migration
 * 1700000045 gave every snapshot i18n). legacyToI18n still maps them for the History restore.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { legacyToI18n, setTileText, tileI18n, tileText } from "../src/lib/tile-i18n";
import { choiceLang, citedLink, labelOf, optionErrors, pageLabel } from "../src/lib/tile-options";
import { localHref, textParts } from "../src/lib/text-tile";
import { kindLabel } from "../src/lib/posts";

const I18N_CASES: { id: string; type: string; before: any; after: any }[] =
  JSON.parse(readFileSync(join(__dirname, "..", "..", "py", "tests", "fixtures", "tile_i18n_cases.json"), "utf-8")).cases;

describe("tileI18n", () => {
  it("reads i18n only (the old keys are never read: every record and snapshot has i18n)", () => {
    expect(tileI18n({ i18n: { mm: { label: "နာရီ" } } })).toEqual({ mm: { label: "နာရီ" } });
    expect(tileI18n({ settings: { title_my: "ခေါင်း", text_my: "" } })).toEqual({});
    expect(tileText(null, "mm")).toEqual({});
  });

  it("setTileText sets and removes one field; an empty entry goes", () => {
    let x = setTileText({}, "mm", "label", "a");
    expect(x).toEqual({ mm: { label: "a" } });
    x = setTileText(x, "nb", "title", "Hei");
    expect(x).toEqual({ mm: { label: "a" }, nb: { title: "Hei" } });
    expect(setTileText(x, "mm", "label", "")).toEqual({ nb: { title: "Hei" } });
  });

  // the shared cases: py/tests/test_tile_i18n.py runs the real migration on them, admin's History restore reads them too
  it.each(I18N_CASES)("legacyToI18n moves a snapshot from before the migration: $id", ({ type, before, after }) => {
    const old = structuredClone({ type, ...before });
    expect(legacyToI18n(old)).toEqual({ type, ...after });
    expect(old).toEqual({ type, ...before }); // input untouched
  });
});

describe("readers: i18n gives the Burmese page; the old keys are not read", () => {
  const oldTile = { type: "Clock", label_mm: "အချိန်", settings: {} };
  const newTile = { type: "Clock", label_mm: "", i18n: { mm: { label: "အချိန်" } }, settings: {} };
  it("labels", () => {
    expect(labelOf(newTile, "my", { city: "BANGKOK" })).toBe("အချိန် BANGKOK");
    expect(pageLabel(newTile, "my")).toBe("အချိန်");
    for (const t of [oldTile, newTile]) {
      expect(labelOf(t, "en", { city: "BANGKOK" })).not.toContain("အချိန်");
      expect(pageLabel(t, "en")).toBe("");
    }
    // label_mm alone: the Burmese page shows the English label
    expect(labelOf(oldTile, "my", { city: "BANGKOK" })).toBe(labelOf({ type: "Clock", settings: {} }, "my", { city: "BANGKOK" }));
    expect(labelOf(oldTile, "my", { city: "BANGKOK" })).not.toContain("အချိန်");
    expect(pageLabel(oldTile, "my")).toBe("");
  });

  it("Text title and text", () => {
    const s = { title: "Works", text: "English" };
    const now = textParts(s, "my", { title: "စာတမ်း", text: "မြန်မာ" });
    expect(now).toMatchObject({ title: "စာတမ်း", text: "မြန်မာ" });
    expect(now.titleLang).toBeUndefined();
    expect(textParts(s, "my", {})).toMatchObject({ title: "Works", titleLang: "en", text: "" });
    // title_my / text_my in the settings: the same page as no Burmese at all
    expect(textParts({ ...s, title_my: "စာတမ်း", text_my: "မြန်မာ" }, "my")).toEqual(textParts(s, "my", {}));
  });

  it("links to a language's own pages come from the registry prefix", () => {
    expect(localHref("/works/", "my")).toBe("/mm/works/");
    expect(localHref("/", "my")).toBe("/mm/");
    expect(localHref("/cv/", "my")).toBe("/cv/");
    expect(localHref("/works/", "en")).toBe("/works/");
    expect(citedLink({}, "", "my").href).toBe("/mm/works/");
    expect(citedLink({}, "", "en").href).toBe("/works/");
  });
});

describe("a choice that needs a language (Posts `lang`)", () => {
  it("reads lang, and the older mm flag", () => {
    expect(choiceLang({ value: "my", label: "x", lang: "mm" })).toBe("mm");
    expect(choiceLang({ value: "my", label: "x", mm: true })).toBe("mm");
    expect(choiceLang({ value: "en", label: "x" })).toBeUndefined();
    expect(optionErrors("Posts", { lang: "my" }, (id) => id !== "mm")[0]).toMatch(/needs the Burmese site/);
    expect(optionErrors("Posts", { lang: "my" }, () => true)).toEqual([]);
  });
});

describe("kind label", () => {
  it("names the post's language from the registry", () => {
    expect(kindLabel({ kind: "essay", lang: "mm", title: "x" } as any)).toBe("Burmese essay");
    expect(kindLabel({ kind: "essay", lang: "en", title: "Hello" } as any)).toBe("Essay");
  });
});
