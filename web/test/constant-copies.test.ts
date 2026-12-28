/**
 * A-F16 (streamline 2026-12-08): constants that a browser file in public/js and the build code
 * (or the admin) both spell out. The browser files are the truth and stay as they are (their
 * bytes ship as-is); this test fails when a copy drifts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NOW_URL_DEFAULT } from "../src/lib/now";
import { TEXTS } from "../src/lib/work-plan";
import en from "../src/i18n/en.json";
import registry from "../src/components/tiles/registry.json";
import OWNER from "../src/lib/owner.json";

const WEB = resolve(__dirname, "..");
const read = (p: string) => readFileSync(resolve(WEB, p), "utf8");
const literal = (text: string, name: string) => text.match(new RegExp(`const ${name} = "([^"]+)";`))?.[1];

describe("constant copies", () => {
  it("the /now.json path: lib/now.ts = public/js/tiles-covers.js", () => {
    expect(literal(read("public/js/tiles-covers.js"), "NOW_DEFAULT")).toBe(NOW_URL_DEFAULT);
  });
  it("the Mermaid URL: admin Preview.tsx = public/js/mermaid-init-v2.js, and the CSP allows it", () => {
    const site = literal(read("public/js/mermaid-init-v2.js"), "MERMAID_URL");
    expect(site).toMatch(/^https:\/\//);
    expect(literal(read("../admin/src/screens/Posts/Preview.tsx"), "MERMAID_URL")).toBe(site);
    // the site-wide policy (the first one in _headers; the later ones are for single pages)
    const csp = read("public/_headers").match(/Content-Security-Policy:[^\n]*?script-src ([^;]+);/)![1].split(/\s+/);
    expect(csp.some((src) => src.startsWith("https://") && site!.startsWith(src))).toBe(true);
  });
  it("the working-hours texts: public/js/work-plan.js TEXTS = en.json work.text.* = the WorkHours placeholders", () => {
    const cat = Object.fromEntries(Object.entries(en).filter(([k]) => k.startsWith("work.text.")).map(([k, v]) => [k.slice(10), v]));
    expect(TEXTS).toEqual(cat);
    const schema = (registry as Record<string, { schema?: { key: string; placeholder?: string }[] }>).WorkHours.schema!;
    const ph = Object.fromEntries(schema.filter((f) => f.key.startsWith("text_")).map((f) => [f.key.slice(5), f.placeholder]));
    expect(ph).toEqual(cat);
  });
  it("the owner's name: lib/owner.json = the English catalog texts that spell it out", () => {
    expect(en["site.name"]).toBe(OWNER.name);
    for (const k of ["bar.home", "name.about", "photo.caption", "photo.portrait"] as const) expect(en[k], k).toContain(OWNER.name);
  });
});
