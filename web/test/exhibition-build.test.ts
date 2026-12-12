/**
 * The exhibition on the built fixtures: the gate (unit tests and the rule: exhibition.test.ts) and
 * the works data in /exhibition/ (lib/exhibition.ts; unit tests: exhibition-data.test.ts).
 * The gate switched off (settings exhibition_gate: false): burmese-off.test.ts, which builds a copy
 * of the fixtures with changed settings anyway.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { GATE_JS, SEEN_KEY } from "../src/lib/exhibition-gate";
import { exhibitionData } from "../src/lib/exhibition";
import { loadAll } from "../src/lib/pb";
import { plainDist } from "./kit";

// a public clone has no copy (ops/export_public.py drops web/public/exhibition/)
const SRC = resolve(__dirname, "..", "public", "exhibition", "index.html");
const placeholder = existsSync(SRC) && readFileSync(SRC, "utf-8").includes('id="exhibition-data"');

describe("exhibition gate (built fixtures)", () => {
  it("the English home page has the gate first in the head, the other pages do not", () => {
    const dist = plainDist();
    const home = readFileSync(join(dist, "index.html"), "utf-8");
    const head = home.split("</head>")[0];
    const at = head.indexOf(`<script>${GATE_JS}</script>`);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(head.indexOf("<title>"));
    expect([...head.matchAll(/<script>/g)]).toHaveLength(1);
    for (const f of ["about/index.html", "works/index.html", "404.html"]) {
      if (existsSync(join(dist, f))) expect(readFileSync(join(dist, f), "utf-8")).not.toContain(SEEN_KEY);
    }
    for (const lang of ["mm"]) {
      const f = join(dist, lang, "index.html");
      if (existsSync(f)) expect(readFileSync(f, "utf-8")).not.toContain(SEEN_KEY);
    }
  });
});

describe("exhibition works data (built fixtures)", () => {
  it.skipIf(!placeholder)("the placeholder holds the published works, oldest first, and nothing else changed", async () => {
    const dist = plainDist();
    const built = readFileSync(join(dist, "exhibition", "index.html"), "utf-8");
    const m = [...built.matchAll(/<script type="application\/json" id="exhibition-data">([\s\S]*?)<\/script>/g)];
    expect(m).toHaveLength(1);
    const site = await loadAll({ source: "fixtures" });
    const data = JSON.parse(m[0][1]);
    expect(data).toEqual(exhibitionData(site.works));
    expect(data.works.length).toBe(site.works.filter((w) => w.date).length);
    expect(data.works.length).toBeGreaterThan(5);
    const dates = data.works.map((w: any) => w.date);
    expect([...dates].sort()).toEqual(dates);
    for (const w of data.works) {
      expect(Object.keys(w)).toEqual(["slug", "url", "date", "type", "label"]);
      expect(w.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(existsSync(join(dist, w.url, "index.html")), w.url).toBe(true);
      expect(w.label.length).toBeGreaterThan(0);
    }
    expect(m[0][1]).not.toContain("<");
    // the rest of the page is the copy as it was (link-targets adds its hidden words to outside links)
    const src = readFileSync(SRC, "utf-8");
    const cut = (h: string) => h.replace(/(<script type="application\/json" id="exhibition-data">)[\s\S]*?(<\/script>)/, "$1$2")
      .replaceAll('<span class="sr-only"> (opens in a new tab)</span>', "");
    expect(cut(built)).toBe(cut(src));
  });

  it.skipIf(!existsSync(SRC))("the English sitemap lists /exhibition/ once, without alternates", () => {
    const en = readFileSync(join(plainDist(), "en", "sitemap.xml"), "utf-8");
    expect(en.match(/<url><loc>https:\/\/htunteza\.com\/exhibition\/<\/loc><\/url>/g)).toHaveLength(1);
  });
});
