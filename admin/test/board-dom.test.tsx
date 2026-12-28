/**
 * Admin board DOM snapshot (streamline plan 2026-12-08, Phase 0): the board's drawing of EVERY tile
 * type, size and view, on both layouts (the fixture board of ops/fixture_board.py), from the checked-in
 * web fixtures at one fixed date. The HTML goes to test/snapshots/board-<layout>.html.
 *
 * A refactor of the board tiles (Phase 6: the shared renderer) must leave both files unchanged;
 * a change on purpose updates them with `vitest -u` and shows in the diff, tile by tile.
 * The data is fixed (no PocketBase, no network), so the snapshot is the same on every machine.
 */
import { render } from "@testing-library/preact";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { TileView, type SiteData } from "../src/screens/Home/TileView";
import { spanOf } from "@site/lib/tiles";

const ROOT = resolve(__dirname, "../..");
const FX = join(ROOT, "web/test/fixtures");
const NOW = new Date("2026-12-08T05:00:00Z");

const out = mkdtempSync(join(tmpdir(), "htb_board_dom_"));
execFileSync("python3", [join(ROOT, "ops/fixture_board.py"), join(out, "fx")], { stdio: "ignore" });
afterAll(() => rmSync(out, { recursive: true, force: true }));

const read = (f: string) => JSON.parse(readFileSync(join(out, "fx", f), "utf-8"));
/** A fixture record as the admin holds it: the snapshot's fields on top, `published` kept. */
const flat = (r: any) => ({ ...(r.published ?? {}), id: r.id, collectionId: r.collectionId, collectionName: r.collectionName, published: r.published, pending: false, unpublish: false });
const tiles = read("tiles.json").map(flat);
const data: SiteData = {
  works: read("works.json").filter((r: any) => r.published).map(flat),
  posts: read("posts.json").filter((r: any) => r.published).map(flat),
  files: read("files.json").filter((r: any) => r.published).map(flat),
  unsplash: [],
  live: JSON.parse(readFileSync(join(FX, "now.json"), "utf-8")),
  now: NOW,
  seed: 7,
  citations: {},
  feeds: {
    openalex: { years_all: JSON.parse(readFileSync(join(FX, "openalex.json"), "utf-8")).years_all ?? [], author_id: "" },
    github: JSON.parse(readFileSync(join(FX, "github.json"), "utf-8")),
    researchers: read("researchers.json").map(flat),
    pages: read("pages.json").filter((r: any) => r.published).map(flat),
    profile: read("profile.json")[0].published.data,
  } as any,
  tiles,
  settings: read("settings.json")[0].published.data,
};

/** One tile's markup, the way the stage draws it at the top left of a grid that fits it. */
function draw(t: any, which: "desktop" | "phone"): string {
  const sp = spanOf(t, which);
  const cols = which === "phone" ? 2 : 12;
  const { container, unmount } = render(<TileView t={t} pl={{ row: 0, col: 0, w: sp.w, h: sp.h } as any} which={which} rows={sp.h} cols={cols} data={data} />);
  const html = container.innerHTML;
  unmount();
  return html;
}

const pretty = (html: string) => html.replace(/></g, ">\n<");

describe("board DOM snapshot", () => {
  for (const which of ["desktop", "phone"] as const) {
    test(`every tile type, size and view on ${which}`, async () => {
      const mine = tiles.filter((t: any) => t.layout_name === which);
      const types = new Set(mine.map((t: any) => t.type));
      expect(types.size).toBe(Object.keys(JSON.parse(readFileSync(join(ROOT, "web/src/components/tiles/registry.json"), "utf-8"))).length);
      const parts = mine.map((t: any) => `<!-- ${t.id} ${t.type} ${t.size} ${JSON.stringify(t.settings)} -->\n${pretty(draw(t, which))}`);
      // the same data draws the same markup twice (no clock, no random outside data.seed)
      expect(pretty(draw(mine[0], which))).toBe(parts[0].split("\n").slice(1).join("\n"));
      await expect(parts.join("\n\n") + "\n").toMatchFileSnapshot(`./snapshots/board-${which}.html`);
    });
  }
});
