/**
 * The exhibition (owner request 2026-12-09; decisions.md "Exhibition"): the duck_exhibition poster at
 * /exhibition/ (ops/sync_exhibition.py) and the gate in the English home page head
 * (src/lib/exhibition-gate.ts) that sends a first visit there, then again after 30 days.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { GATE_JS, SEEN_KEY } from "../src/lib/exhibition-gate";

const PUB = resolve(__dirname, "..", "public");
const DAY = 864e5;

/** Run the gate as a browser would; returns where it sent the visitor (null: it stayed). */
function gate(o: { seen?: number | null; ua?: string; search?: string; saveData?: boolean; webdriver?: boolean; throws?: boolean } = {}) {
  let to: string | null = null;
  const store = new Map<string, string>();
  if (o.seen != null) store.set(SEEN_KEY, String(o.seen));
  runInNewContext(GATE_JS, {
    navigator: { userAgent: o.ua ?? "Mozilla/5.0 (iPhone) Safari/604.1", webdriver: o.webdriver ?? false, connection: o.saveData ? { saveData: true } : undefined },
    localStorage: { getItem: (k: string) => { if (o.throws) throw new Error("SecurityError"); return store.get(k) ?? null; } },
    location: { search: o.search ?? "", replace: (u: string) => { to = u; } },
    Date,
  });
  return to;
}

describe("exhibition gate (unit)", () => {
  it("sends a first visit and a visit 30 days or more after the last view", () => {
    expect(gate()).toBe("/exhibition/");
    expect(gate({ seen: Date.now() - 30 * DAY - 1000 })).toBe("/exhibition/");
    expect(gate({ seen: Number.NaN })).toBe("/exhibition/");
  });

  it("keeps a visit within 30 days on the home page", () => {
    expect(gate({ seen: Date.now() - 1000 })).toBeNull();
    expect(gate({ seen: Date.now() - 29 * DAY })).toBeNull();
  });

  it("never sends crawlers, headless browsers, Data Saver, /?home or blocked storage", () => {
    expect(gate({ ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" })).toBeNull();
    expect(gate({ ua: "Mozilla/5.0 HeadlessChrome/131.0" })).toBeNull();
    expect(gate({ ua: "facebookexternalhit/1.1" })).toBeNull();
    expect(gate({ webdriver: true })).toBeNull();
    expect(gate({ saveData: true })).toBeNull();
    expect(gate({ search: "?home" })).toBeNull();
    expect(gate({ search: "?a=1&home=1" })).toBeNull();
    expect(gate({ search: "?homes" })).toBe("/exhibition/");
    expect(gate({ throws: true })).toBeNull();
  });

  it("the site CSP allows the gate by its hash", () => {
    const h = `'sha256-${createHash("sha256").update(GATE_JS, "utf8").digest("base64")}'`;
    const csp = readFileSync(join(PUB, "_headers"), "utf-8").split("\n/*\n")[1].split("\n\n")[0];
    expect(csp).toContain(`script-src 'self' ${h} `);
  });

  // a public clone has no copy (ops/export_public.py drops web/public/exhibition/)
  const copied = existsSync(join(PUB, "exhibition", "index.html"));

  it.skipIf(!copied)("duck_exhibition writes the same key the gate reads", () => {
    const html = readFileSync(join(PUB, "exhibition", "index.html"), "utf-8");
    const app = readFileSync(join(PUB, "exhibition", "app.js"), "utf-8");
    expect(app).toContain(SEEN_KEY);
    expect(html).toContain('class="site-link" href="/"');
    expect(html).toContain('<script type="module" src="/js/count-main-v2.js"></script>');
  });

  it.skipIf(!copied)("every file the exhibition names is there: relative ones in /exhibition/, root ones at the site root", () => {
    const html = readFileSync(join(PUB, "exhibition", "index.html"), "utf-8");
    const css = readFileSync(join(PUB, "exhibition", "styles.css"), "utf-8");
    const refs = [...html.matchAll(/(?:href|src)="([^"#?]+)/g), ...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1])
      // files only: links to site pages (they end in "/") are built pages, not public files
      .filter((u) => !/^(https?:|data:|mailto:)/.test(u) && !u.endsWith("/"));
    expect(refs.length).toBeGreaterThan(8);
    for (const u of refs) {
      const f = u.startsWith("/") ? join(PUB, u) : join(PUB, "exhibition", u);
      // the quack is a private asset: the build copies it in (ops/sync_private_assets.py)
      if (u.startsWith("/sounds/")) continue;
      expect(existsSync(f), u).toBe(true);
    }
  });
});
