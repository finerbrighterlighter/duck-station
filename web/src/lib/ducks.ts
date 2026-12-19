/**
 * Duck pass (docs/plans/done/2026-12-04-duck-pass.md): which kit variant a place shows.
 * The site and the admin board look-alike both read these rules (admin: "@site/lib/ducks").
 * Files: web/public/ducks/<name>.svg and admin/public/ducks/<name>.svg, copied from the kit by
 * ops/sync_ducks.py (names from the kit's out/manifest.json; "<style>/<variant>" is a line render,
 * e.g. "blueprint/duck"); the master duck stays at /duck_mascot.svg.
 *
 * Restraint rule (owner, 2026-12-04): at most one duck in view at a time; status ducks
 * (sleep) are exempt; no duck where space is short; when in doubt, no duck.
 */

export type DuckVariant = "duck" | "blueprint/duck" | "blueprint-yellow/duck" | "blueprint" | "quack" | "sleep" | "chonk" | "blink" | "navy" | "blood-donor" | "grad-cap" | "writer"
  | "published" | "speaker" | "reviewer-2" | "web-builder"
  | "phd-defended" | "thinking" | "sceptic" | "librarian" | "coffee" | "conference" | "book" | "laptop" | "sunglasses"
  | "home" | "bust" | "dizzy" | "gold" | "wink" | "station" | "crown";

/* The top bar ducks (BAR_DUCKS, one per page type, and postBarDuck) are gone: every page's bar
   shows the house style lockup since 2026-12-07 (owner; lib/lockup.ts). A post's chosen duck
   (posts.duck) still shows as its contents or end duck (Toc.astro). */

/** The post TOC duck (Toc.astro) shows with at most this many contents entries. */
export const TOC_DUCK_MAX = 8;

/** The entries of the post contents list (Toc.astro): the h2s, or all headings when fewer than two h2s. */
export function tocEntries<H extends { depth: number }>(headings: H[]): H[] {
  const h2 = headings.filter((h) => h.depth === 2);
  return h2.length >= 2 ? h2 : headings;
}

/** Does the post's desktop margin show the scroll duck? (a contents list of 2 to TOC_DUCK_MAX entries, not hidden) */
export function tocDuck(headings: { depth: number }[], hide: boolean | undefined): boolean {
  const n = tocEntries(headings).length;
  return !hide && n >= 2 && n <= TOC_DUCK_MAX;
}

/** The file of a variant below `base` ("/" on the site, BASE_URL in the admin). */
export function duckSrc(v: DuckVariant, base = "/"): string {
  return v === "duck" ? `${base}duck_mascot.svg` : `${base}ducks/${v}.svg`;
}

/**
 * Name tile: the kit's line render of the master duck in the tile's colour (kit 34a28bd: the
 * blueprint renders have the same viewBox and fit as the filled duck). Navy tile:
 * `blueprint-yellow/duck` (yellow lines, 11.4:1 on navy); every other colour (yellow, white,
 * light, photo): `blueprint/duck` (navy lines).
 */
export function nameDuck(colour: string): DuckVariant {
  return colour === "navy" ? "blueprint-yellow/duck" : "blueprint/duck";
}

/**
 * Duck tile and its fillers. `filler`: settings.filler (a column count for a gap filler,
 * "end" for a "When it ends" holder, undefined for a Duck tile the owner placed).
 *   yellow tile        `navy` (the yellow duck does not show on yellow)
 *   end holder         `chonk` on a large tile, else `blink`
 *   Duck tile, large   `chonk`
 *   otherwise          the master duck
 */
export function tileDuck(colour: string, size: string, filler?: unknown): DuckVariant {
  if (colour === "yellow") return "navy";
  if (filler === "end") return size === "large" ? "chonk" : "blink";
  if (filler === undefined && size === "large") return "chonk";
  return "duck";
}
