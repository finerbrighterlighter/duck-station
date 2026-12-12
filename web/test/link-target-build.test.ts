/**
 * Link targets on the built fixtures (decisions.md "Link targets", 2026-12-06): every link in
 * every page body follows the rule of public/js/link-target.js.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "node-html-parser";
// @ts-ignore plain JS module served from /js/
import { opensNewTab } from "../public/js/link-target.js";
import { t } from "../src/i18n/catalog";
import { plainDist } from "./kit";

const pages = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith(".html"))
    .map((e) => join(e.parentPath, e.name));

describe("built pages: link targets", () => {
  it("other hosts open in a new tab with the hidden words; own pages in the same tab", () => {
    const dist = plainDist();
    let marked = 0, own = 0;
    for (const f of pages(dist)) {
      const doc = parse(readFileSync(f, "utf-8"));
      const lang = doc.querySelector("html")?.getAttribute("lang") ?? "en";
      const phrase = t(lang, "js.new_tab");
      for (const a of doc.querySelectorAll("body a")) {
        const where = `${f.slice(dist.length)} ${a.outerHTML.slice(0, 120)}`;
        const target = a.getAttribute("target");
        if (target && target !== "_blank") continue; // an explicit choice
        if (target === "_blank" || opensNewTab(a.getAttribute("href") ?? null)) {
          expect(target, where).toBe("_blank");
          if (opensNewTab(a.getAttribute("href") ?? null)) expect((a.getAttribute("rel") ?? "").split(/\s+/), where).toContain("noopener");
          const label = a.getAttribute("aria-label");
          if (label != null) expect(label.endsWith(phrase), where).toBe(true);
          else expect(a.querySelector(".sr-only:last-child")?.text, where).toBe(phrase);
          marked++;
        } else {
          expect(target, where).toBeUndefined();
          own++;
        }
      }
    }
    expect(marked).toBeGreaterThan(20);
    expect(own).toBeGreaterThan(20);
  });

  it("a Burmese page names the new tab in Burmese", () => {
    const html = readFileSync(join(plainDist(), "mm", "index.html"), "utf-8");
    expect(html).toContain(`<span class="sr-only">${t("mm", "js.new_tab")}</span></a>`);
    expect(html).not.toContain("opens in a new tab");
  });
});
