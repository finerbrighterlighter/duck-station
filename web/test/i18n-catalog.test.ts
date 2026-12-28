/**
 * Localisation S4: the string catalog (web/src/i18n/<id>.json, i18n/catalog.ts).
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import EN from "../src/i18n/en.json";
import registry from "../src/components/tiles/registry.json";
import { CATALOGS, catalogId, has, jsTexts, missingKeys, t, unknownKeys, type Key } from "../src/i18n/catalog";
import { DEFAULTS } from "../src/i18n/languages";

const JS = resolve(__dirname, "../public/js");

describe("t", () => {
  it("gives the language's text, English when it has none", () => {
    expect(t("mm", "nav.works")).toBe("စာတမ်း");
    expect(t("mm", "about.timeline")).toBe("Timeline");
    expect(t("nb", "nav.works")).toBe("Works"); // no nb.json: all English
    expect(t("en", "nav.works")).toBe("Works");
  });
  it("takes an id, an HTML lang or a registry entry", () => {
    expect(catalogId("my")).toBe("mm");
    expect(catalogId(DEFAULTS[1])).toBe("mm");
    expect(catalogId(null)).toBe("en");
    expect(t("my", "nav.posts")).toBe("ပို့စ်");
  });
  it("fills variables and leaves unknown ones", () => {
    expect(t("en", "works.count", { n: 3, total: 9 })).toBe("3 of 9 works");
    expect(t("en", "tile.Clock.label")).toBe("Time in {city}");
  });
  it("throws on an unknown key", () => {
    expect(() => t("en", "no.such.key" as Key)).toThrow(/unknown key/);
  });
  it("has() tells own texts from the fallback", () => {
    expect(has("mm", "nav.works")).toBe(true);
    expect(has("mm", "about.timeline")).toBe(false);
  });
});

describe("catalog files", () => {
  it("every file is a flat map of strings, with no key en.json lacks", () => {
    for (const f of readdirSync(resolve(__dirname, "../src/i18n")).filter((x) => x.endsWith(".json"))) {
      const id = f.slice(0, -5);
      for (const v of Object.values(CATALOGS[id])) expect(typeof v).toBe("string");
      expect(unknownKeys(id), f).toEqual([]);
    }
  });
  it("missingKeys lists what a language lacks", () => {
    expect(missingKeys("en").filter((k) => (EN as any)[k] !== "")).toEqual([]);
    expect(missingKeys("mm")).toContain("about.timeline");
    expect(missingKeys("mm")).not.toContain("nav.works");
    expect(missingKeys("nb")).toHaveLength(Object.keys(EN).length);
  });
  it("the registry's default labels are the catalog's English ones", () => {
    for (const [type, spec] of Object.entries(registry as Record<string, any>)) {
      if (spec.defaultLabel) expect((EN as any)[`tile.${type}.label`], type).toBe(spec.defaultLabel);
    }
  });
});

describe("runtime scripts", () => {
  it("English pages carry no texts; another language only its own js.* texts", () => {
    expect(jsTexts("en")).toEqual({});
    expect(jsTexts("nb")).toEqual({});
  });
  it("every tr(key, English) in public/js matches the catalog's js.<key>", () => {
    const seen = new Set<string>();
    for (const f of readdirSync(JS).filter((x) => x.endsWith(".js"))) {
      const src = readFileSync(join(JS, f), "utf-8");
      // tr("key", "English"), or in a script without imports JSON.parse(…dataset.i18n || "{}").key ?? "English"
      for (const m of src.matchAll(/(?:\btr\("|"\{\}"\)\.)(\w+)(?:",| \?\?) "((?:[^"\\]|\\.)*)"/g)) {
        seen.add(m[1]);
        expect((EN as any)[`js.${m[1]}`], `${f} ${m[1]}`).toBe(JSON.parse(`"${m[2]}"`));
      }
    }
    // keys whose English the script builds from parts (works count) are checked by hand
    for (const k of Object.keys(EN).filter((k) => k.startsWith("js."))) {
      if (k === "js.works_count" || k === "js.works_count_one") continue;
      expect(seen.has(k.slice(3)), k).toBe(true);
    }
  });
});

describe("script variables (R10)", () => {
  it("base.css styles each script's :lang() with the font tiers and line heights of i18n/scripts.ts", async () => {
    const { SCRIPTS } = await import("../src/i18n/scripts");
    const css = readFileSync(resolve(__dirname, "../src/styles/base.css"), "utf-8");
    const tokens = readFileSync(resolve(__dirname, "../src/styles/tokens.css"), "utf-8");
    const my = SCRIPTS.mymr;
    for (const v of Object.values(my.fonts!)) expect(tokens).toContain(`${v}:`);
    expect(css).toContain(`:lang(my) { font-family: var(${my.fonts!.body}); line-height: ${my.lineHeight!.body}; }`);
    expect(css).toContain(`:lang(my) :is(h1, h2, h3) { font-family: var(${my.fonts!.display}); font-weight: 400; line-height: ${my.lineHeight!.heading}; }`);
    expect(css).toContain(`:lang(my) .voice { font-family: var(${my.fonts!.voice}); }`);
  });
});
