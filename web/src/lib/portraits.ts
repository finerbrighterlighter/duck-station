/**
 * Portrait art in the Photo tile (docs/plans/done/2026-12-05-portrait-tile.md, P2-P4). Pure helpers
 * (no Node modules): the site build (Photo.astro), the admin board look-alike and the tests.
 *
 * The portraits are the public set that ops/sync_portraits.py copies from the portrait kit to
 * public/portraits/<style>[-dark]/<name>.svg, listed in portraits.json (name, aspect = width /
 * height). Each file is a transparent SVG: the page uses it as a CSS mask (same origin), the
 * element's background colour is the ink and the tile colour is the paper.
 *
 *   portraitPool(list, want)   the portraits of a tile's shape: "p" tall (aspect < 1), "l" wide (> 1);
 *                              none of that shape: the closest one (as unsplash printPool)
 *   portraitStyle(size)        "engraving" on tall and large tiles, "engraving_bold" on small and wide ones
 *   portraitInk(colour, ink, instant)  ink and master per tile colour (owner mapping 2026-12-05):
 *                              Automatic: yellow, white: navy ink on the light master; light: pencil
 *                              (graphite, owner 2026-12-06);
 *                              navy: white ink on the dark master (light ink on dark paper must
 *                              come from the inverted master; a colour swap gives a negative).
 *                              A chosen ink (settings.ink: navy, yellow, white, pencil, black)
 *                              only where its WCAG ratio on the paper is at least 4.5 (portraitInks)
 *   portraitUrl(name, style, dark, base)  <base>portraits/<style>[-dark]/<name>.svg (the admin passes /admin/)
 */
import type { Orient } from "./unsplash-pick";
import { TONE_HEX } from "./palette";

export interface Portrait { name: string; aspect: number }
// portraits.json is not in git (the portraits are all rights reserved): ops/sync_private_assets.py
// writes it with the copies. A tree without it (a public clone) has no portrait art: an empty list.
const found = import.meta.glob<{ default: unknown }>("./portraits.json", { eager: true });
const list: unknown = Object.values(found)[0]?.default ?? [];
export const PORTRAITS: Portrait[] = (Array.isArray(list) ? (list as Portrait[]) : []).filter((p) => p && typeof p.name === "string" && p.aspect > 0);
export type PortraitStyle = "engraving" | "engraving_bold";

/** The portraits a tile of orientation `want` shows, in list order. */
export function portraitPool(portraits: Portrait[], want: Orient): Portrait[] {
  const ok = portraits.filter((p) => (want === "l" ? p.aspect > 1 : p.aspect < 1));
  if (ok.length || !portraits.length) return ok;
  return [portraits.reduce((a, b) => (want === "l" ? (b.aspect > a.aspect ? b : a) : b.aspect < a.aspect ? b : a))];
}

/** P2: the fine engraving where the tile is two rows high, the bold one where it is one row high. */
export function portraitStyle(size: string): PortraitStyle {
  return size === "tall" || size === "large" ? "engraving" : "engraving_bold";
}

/** The inks a portrait can take (owner 2026-12-05): the site palette, plus pencil (graphite) and black (the kit's "ink" palette). */
export const PORTRAIT_INKS: Readonly<Record<string, string>> = {
  navy: TONE_HEX.navy, yellow: TONE_HEX.yellow, white: TONE_HEX.white, pencil: "#3A3A3A", black: "#111111",
};
export const INK_LABELS: Readonly<Record<string, string>> = { navy: "Navy", yellow: "Yellow", white: "White", pencil: "Pencil (graphite)", black: "Black" };
const TILE_PAPER: Readonly<Record<string, string>> = { ...TONE_HEX, photo: TONE_HEX.navy };
/** The paper behind the portrait: the tile colour; in an instant print the window (Photo.astro .ph-pt-win). */
export function portraitPaper(colour: string, instant = false): string {
  if (!instant) return TILE_PAPER[colour] ?? TILE_PAPER.yellow;
  return colour === "navy" ? TILE_PAPER.navy : colour === "white" ? TILE_PAPER.light : TILE_PAPER.white;
}
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
/** WCAG contrast ratio of two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** The inks that read on this paper (WCAG ratio at least 4.5), in PORTRAIT_INKS order. */
export function portraitInks(colour: string, instant = false): string[] {
  const paper = portraitPaper(colour, instant);
  return Object.keys(PORTRAIT_INKS).filter((k) => contrast(PORTRAIT_INKS[k], paper) >= 4.5);
}
/**
 * Ink and master for a tile (owner mapping 2026-12-05, "Automatic"): navy ink on yellow, white and
 * light tiles (light master); white ink on navy (dark master: light ink on dark paper must come from
 * the inverted master). `ink` names a chosen ink; one that does not read on this paper falls back to
 * Automatic (`fallback`: the build warns). `custom`: a chosen ink, set inline on the element.
 */
export function portraitInk(colour: string, ink?: unknown, instant = false): { ink: string; dark: boolean; custom: boolean; fallback: boolean } {
  const dark = portraitPaper(colour, instant) === TILE_PAPER.navy;
  // light tile: pencil, like an engraving on paper (owner 2026-12-06); Photo.astro .c-light sets the same in CSS
  const auto = dark ? PORTRAIT_INKS.white : colour === "light" && !instant ? PORTRAIT_INKS.pencil : PORTRAIT_INKS.navy;
  const name = typeof ink === "string" ? ink : "";
  if (!name) return { ink: auto, dark, custom: false, fallback: false };
  if (!portraitInks(colour, instant).includes(name)) return { ink: auto, dark, custom: false, fallback: true };
  return { ink: PORTRAIT_INKS[name], dark, custom: PORTRAIT_INKS[name] !== auto, fallback: false };
}

export function portraitUrl(name: string, style: PortraitStyle, dark: boolean, base = "/"): string {
  return `${base}portraits/${style}${dark ? "-dark" : ""}/${name}.svg`;
}
