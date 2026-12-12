/**
 * Localisation S1: the language registry (settings.data.languages with legacy defaults),
 * the script table (line breaks by script, R1), the Intl display helpers and the off-marks.
 */
import { describe, expect, it } from "vitest";
import { DEFAULTS, defaultLanguage, enabledLanguages, langOffMark, langOn, language, languages, offMarkIds, prefixPath, setLanguageOn } from "../src/i18n/languages";
import { breakingScripts, scriptBreaks, SCRIPTS } from "../src/i18n/scripts";
import { formatDate, formatNumber, formatYear } from "../src/i18n/format";
import { breakableHtml } from "../src/lib/burmese";

describe("languages", () => {
  it("defaults: English (default, no prefix) and Burmese (id and prefix mm, hreflang my)", () => {
    const all = languages({});
    expect(all.map((l) => [l.id, l.prefix, l.hreflang, l.intl, l.enabled, l.default ?? false])).toEqual([
      ["en", "", "en", "en-GB", true, true],
      ["mm", "mm", "my", "my-MM-u-nu-mymr", false, false],
    ]);
    expect(language({}, "mm")!.native).toBe("မြန်မာ");
    expect(defaultLanguage(null).id).toBe("en");
  });

  it("Burmese follows the legacy burmese_enabled when the registry has no mm entry (missing = off)", () => {
    expect(langOn({ burmese_enabled: true }, "mm")).toBe(true);
    expect(langOn({ burmese_enabled: "true" }, "mm")).toBe(false);
    expect(langOn(undefined, "mm")).toBe(false);
    expect(langOn({ languages: [{ id: "mm", name: "Myanmar" }], burmese_enabled: true }, "mm")).toBe(true);
    expect(langOn({ languages: [{ id: "mm", enabled: false }], burmese_enabled: true }, "mm")).toBe(false);
  });

  it("finds an entry by id or by HTML lang", () => {
    expect(language({}, "my")!.id).toBe("mm");
    expect(language({}, "en")!.id).toBe("en");
    expect(language({}, "xx")).toBeUndefined();
    expect(langOn({}, "xx")).toBe(false);
  });

  it("a third language needs only a registry entry", () => {
    const s = { languages: [{ id: "nb", hreflang: "nb", intl: "nb-NO", name: "Norwegian", native: "Norsk", enabled: true }] };
    const nb = language(s, "nb")!;
    expect(nb).toMatchObject({ prefix: "nb", script: "latn", dir: "ltr", enabled: true });
    expect(enabledLanguages(s).map((l) => l.id)).toEqual(["en", "nb"]);
    expect(prefixPath(nb)).toBe("/nb/");
    expect(prefixPath(DEFAULTS[0])).toBe("/");
  });

  it("the default language is always on; bad entries throw", () => {
    expect(langOn({ languages: [{ id: "en", enabled: false }] }, "en")).toBe(true);
    expect(() => languages({ languages: [{ id: "nb", prefix: "no" }] })).toThrow(/prefix of nb/);
    expect(() => languages({ languages: [{ id: "nb", default: true }] })).toThrow(/one default/);
    expect(() => languages({ languages: [{ id: "NB" }] })).toThrow(/bad id/);
    expect(() => languages({ languages: ["x"] })).toThrow(/bad entry/);
  });
});

describe("off-marks", () => {
  it("writes '# lang off: <id>' and reads it", () => {
    expect(langOffMark("mm")).toBe("# lang off: mm");
    expect([...offMarkIds("# lang off: mm\n# lang off: nb\n")]).toEqual(["mm", "nb"]);
    expect(offMarkIds("/a /b 301\n# a comment\n").size).toBe(0);
  });
});

describe("scripts", () => {
  it("line breaks run by script, on any page", () => {
    expect(breakingScripts().map((s) => s.id)).toEqual(["mymr"]);
    const html = "<html><body><h1>Title</h1><p>ကျောင်းသားများ</p></body></html>";
    expect(scriptBreaks(html)).toBe(breakableHtml(html));
    expect(scriptBreaks("<p>English only</p>")).toBe("<p>English only</p>");
    expect(SCRIPTS.mymr.preload).toEqual(["/fonts/MyanmarTagu.woff2"]);
    expect(SCRIPTS.latn.preload).toEqual([]);
  });
});

describe("display formats", () => {
  const mm = language({}, "mm")!;
  it("match the former mmDate / mmYear / mmNumber output (Myanmar digits, Bangkok day)", () => {
    const old = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("my-MM-u-nu-mymr", { ...o, timeZone: "Asia/Bangkok" });
    const iso = "2026-02-01T20:00:00.000Z"; // already 2 February in Bangkok
    expect(formatDate(iso, mm)).toBe(old({ year: "numeric", month: "long", day: "numeric" }).format(new Date(iso)));
    expect(formatYear(iso, mm)).toBe(old({ year: "numeric" }).format(new Date(iso)));
    expect(formatYear(iso, mm)).toContain("၂၀၂၆");
    expect(formatNumber(12345, mm)).toBe(new Intl.NumberFormat("my-MM-u-nu-mymr").format(12345));
    expect(formatDate(null, mm)).toBe("");
    expect(formatYear("", mm)).toBe("");
  });
});

describe("setLanguageOn (admin Settings switch)", () => {
  it("writes the registry entry when there is one, and the legacy key for mm", () => {
    const data = { burmese_enabled: false, languages: [{ id: "mm", enabled: false }] };
    const on = setLanguageOn(data, "mm", true);
    expect(on).toEqual({ burmese_enabled: true, languages: [{ id: "mm", enabled: true }] });
    expect(langOn(on, "mm")).toBe(true);
    expect(langOn(setLanguageOn(on, "mm", false), "mm")).toBe(false);
    expect(data.languages[0].enabled).toBe(false); // input unchanged
  });
  it("without a registry, only the legacy key", () => {
    expect(setLanguageOn({ x: 1 }, "mm", true)).toEqual({ x: 1, burmese_enabled: true });
  });
});
