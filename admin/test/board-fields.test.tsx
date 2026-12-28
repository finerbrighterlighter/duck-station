/**
 * Board look-alike fields (v1 fixes, 2026-12-05). The Home board loads works and posts with only
 * the fields in WORK_OPTS / POST_OPTS (PocketBase `fields`). Each tile renderer must find every
 * field it reads there: the Cited by tile counted 0 (no `doi`, `authors`) and the Posts tile
 * ignored `archive`. With the site's fixtures cut to those fields, the look-alike shows what the
 * site shows.
 */
import { cleanup, render } from "@testing-library/preact";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { citedTotal } from "@site/lib/tile-options";
import { listed } from "@site/lib/posts";
import { fieldsOf, type PostRec, type Rec, type TileRec, type WorkRec } from "../src/records";
import { POST_OPTS, WORK_OPTS } from "../src/screens/Home/Home";
import { TileView, type SiteData } from "../src/screens/Home/TileView";

const FX = resolve(__dirname, "../../web/test/fixtures");
/** Live fixture records as the admin reads them: the snapshot's fields at the top level. */
const load = <T extends Rec>(coll: string): T[] =>
  JSON.parse(readFileSync(resolve(FX, `${coll}.json`), "utf-8")).map((r: any) => ({ ...r.published, ...r, unpublish: false }));

/** What PocketBase returns for `fields` (data.ts adds the bookkeeping fields, here id and unpublish). */
function cut<T extends Rec>(recs: T[], fields: string): T[] {
  const want = [...fields.split(","), "id", "unpublish"];
  return recs.map((rec) => {
    const r: Record<string, any> = fieldsOf(rec);
    const out: Record<string, any> = {};
    for (const f of want) {
      const [a, b] = f.split(".");
      if (!(a in r)) continue;
      if (b) out[a] = r[a] == null ? r[a] : { ...(out[a] ?? {}), [b]: r[a][b] };
      else out[a] = r[a];
    }
    return out as T;
  });
}

const tile = (type: string, settings: Record<string, unknown> = {}) =>
  ({ id: "t", type, size: "wide", position: 1, layout_name: "desktop", layout: { desktop: { position: 1, size: "wide" } }, settings, label_mm: "", unpublish: false }) as unknown as TileRec;

function view(t: TileRec, data: SiteData): HTMLElement {
  const { container } = render(<TileView t={t} pl={{ row: 0, col: 0, w: 6, h: 2 } as any} which="desktop" rows={2} cols={12} data={data} />);
  return container.querySelector(".tile") as HTMLElement;
}

const works = load<WorkRec>("works");
const posts = load<PostRec>("posts");
// a count per fixture DOI (the build fetches them from OpenAlex; the numbers do not matter)
const citations: Record<string, number> = Object.fromEntries(
  works.filter((w) => w.doi).map((w, i) => [String(w.doi).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, ""), 10 + i]),
);
const board = (): SiteData => ({
  works: cut(works, WORK_OPTS.fields!), posts: cut(posts, POST_OPTS.fields!), files: [], unsplash: [], live: {},
  now: new Date("2026-12-05T05:00:00Z"), seed: 1, citations, tiles: [],
});

afterEach(cleanup);

describe("board look-alike reads the fields its tiles need", () => {
  test("Cited by shows the same count as the site (all works and first-author works)", () => {
    for (const scope of ["all", "first"]) {
      const site = citedTotal(works as any, citations, scope);
      expect(site.total, scope).toBeGreaterThan(0);
      const el = view(tile("CitedBy", { scope }), board());
      expect(el.querySelector(".flap")!.getAttribute("aria-label"), scope).toBe(site.total.toLocaleString("en-US"));
    }
  });

  test("Posts lists the posts in the site's order (archive posts sort at their era)", () => {
    expect(posts.some((p) => p.archive)).toBe(true);
    const site = listed({ posts } as any, "en").slice(0, 6).map((p: any) => String(p.short_title || p.title));
    const el = view(tile("Posts", { count: 6 }), board());
    const shown = [...el.querySelectorAll(".e-title .cut-d")].map((x) => x.textContent);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown).toEqual(site.slice(0, shown.length).map((t) => expect.stringContaining(t.slice(0, 10))));
  });
});
