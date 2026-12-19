/**
 * ops/check_layout.js findOverflows, sideways (plan 2026-12-06-text-tile.md D8): in a Text tile a
 * long word or address that runs past the content box, or is clipped inside its own box, fails;
 * the same word with the Text tile's wrapping rules passes; other tile types are not checked
 * sideways (they clip on purpose).
 */
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { testBrowser } from "./kit";

const require = createRequire(import.meta.url);
const { findOverflows } = require(join(resolve(__dirname, ".."), "..", "ops", "check_layout.js"));

const WORD = "Pharmacoepidemiologically-https://doi.org/10.1016/j.jclinepi.2024.111234567";
const page = (wrap: string) => `<!doctype html><style>
  .tiles{display:grid;grid-template-columns:200px 200px;grid-auto-rows:300px}
  .tile{overflow:hidden;padding:10px;display:flex;flex-direction:column}
  .tx-text{overflow:hidden;${wrap}}
</style><div class="tiles">
  <div class="tile t-Text" data-tile-id="a"><div class="tx"><h2 class="tx-title" style="${wrap}">Hi</h2><div class="tx-b"><p class="tx-text tx-g">${WORD}</p></div></div></div>
  <div class="tile t-Covers" data-tile-id="b"><p style="white-space:nowrap;overflow:hidden">${WORD}</p></div>
</div>`;

describe("findOverflows sideways", () => {
  it("names a Text tile with a clipped long word; passes when the word wraps; skips other tiles", async () => {
    const browser = await testBrowser();
    try {
      const pg = await browser.newPage();
      await pg.setViewport({ width: 600, height: 400 });
      await pg.setContent(page("overflow-wrap:normal;word-break:keep-all"));
      const bad = (await pg.evaluate(findOverflows)) as string[];
      expect(bad).toHaveLength(1);
      expect(bad[0]).toMatch(/^Text \(a\) content is \d+ px wider than the tile/);
      await pg.setContent(page("overflow-wrap:anywhere"));
      expect(await pg.evaluate(findOverflows)).toEqual([]);
      await pg.close();
    } finally {
      await browser.close();
    }
  }, 60_000);
});
