/**
 * House style lockup in the top bar (owner, 2026-12-07; house_style guide ch. 1 "Website header:
 * Lockup, single line"). Every page shows the lockup (owner, 2026-12-07, second pass: before, only
 * /works/, the work pages and /cv/ did, and the other pages showed a mascot duck and the name).
 * The mascot stays in the page content and the footer, never in the bar.
 *
 * The bar takes the colour of the first block (styles/base.css "Block tones"), per layout. The
 * mark follows its ground (owner, 2026-12-07; guide ch. 3 and 4):
 *   white, light   the colour navy mark (yellow beak); in dark mode these bars turn near-black
 *                  (styles/dark.css), so they take the colour white mark
 *   navy           the colour white mark (yellow beak)
 *   yellow         the one-colour navy mark (`-mono-navy`: the beak is a navy outline square), so
 *                  no yellow beak sits on yellow; yellow bars stay yellow (a darker one) in dark mode
 * Every source is screen only: print drops the bar background by default, so paper always gets the
 * colour navy lockup (dark.css is screen only too).
 *
 * Phones (owner, 2026-12-07): the phone bar is tight, so it shows the logo duck alone (the duck of
 * the lockup, guide ch. 3), by the same ground rule. The Bar writes one <picture>: the phone
 * sources first, then the desktop ones, and the colour navy lockup as the fallback <img> (a
 * light desktop bar, and print).
 *
 * The Bar cannot see the page's first block, so it writes only the fallback <img>. After the build,
 * integrations/head-tone.ts reads the first block's tones (as for theme-color) and withBarMarks
 * puts the <source> list into the bar <picture data-bar-mark>. A page without a tone has the
 * white bar of Base.astro. `astro dev` skips build hooks: there the bar shows the fallback only.
 *
 * Files: web/public/house-style/lockup/ and logo/ (ops/sync_house_style.py copies them from house_style).
 */
import type { TileColour } from "./tiles";
import { DESKTOP_MEDIA, PHONE_MEDIA } from "./breakpoints";

export type BarTone = TileColour;
/** The bar tone per layout: phone up to 760 px, desktop 761 px and up (as data-head-p / -d). */
export type LockupTones = { phone: BarTone; desktop: BarTone };

export const LOCKUP_NAVY = "/house-style/lockup/lockup-single-navy.svg";
export const LOCKUP_WHITE = "/house-style/lockup/lockup-single-white.svg";
export const DUCK_NAVY = "/house-style/logo/duck-navy.svg";
export const DUCK_WHITE = "/house-style/logo/duck-white.svg";
export const LOCKUP_MONO = "/house-style/lockup/lockup-single-mono-navy.svg";
export const DUCK_MONO = "/house-style/logo/duck-mono-navy.svg";
/** Every file the bar can show (the house-style test checks each is a synced copy). */
export const BAR_MARKS = [LOCKUP_NAVY, LOCKUP_WHITE, LOCKUP_MONO, DUCK_NAVY, DUCK_WHITE, DUCK_MONO];
/** Box of the phone duck (viewBox 556 × 442) and of the desktop lockup (4815.28 × 834.401), in CSS px. */
export const DUCK_BOX = { width: 34, height: 27 };
export const LOCKUP_BOX = { width: 162, height: 28 };

const PHONE = PHONE_MEDIA;
const DESKTOP = DESKTOP_MEDIA;
const SCREEN = "screen";
const DARK = "screen and (prefers-color-scheme: dark)";

export type LockupSource = { media: string; srcset: string; width: number; height: number };

/** The mark of a tone, as [media query, which ink] pairs in order; "navy" (the colour navy mark) is the default. */
function inks(tone: BarTone): [string, "white" | "mono"][] {
  if (tone === "navy") return [[SCREEN, "white"]];
  if (tone === "yellow") return [[SCREEN, "mono"]];
  return [[DARK, "white"]]; // white, light
}

/** The <source> list of a page's bar <picture>, in order (the first match wins; the colour navy lockup <img> covers the rest). */
export function lockupSources(t: LockupTones): LockupSource[] {
  const duck = { white: DUCK_WHITE, mono: DUCK_MONO };
  const lockup = { white: LOCKUP_WHITE, mono: LOCKUP_MONO };
  const out: LockupSource[] = [];
  for (const [q, ink] of inks(t.phone)) out.push({ media: `${q} and ${PHONE}`, srcset: duck[ink], ...DUCK_BOX });
  // the phone default; screen only: a printed page is narrower than 761 px, and paper gets the full navy lockup
  if (t.phone === "white" || t.phone === "light") out.push({ media: `${SCREEN} and ${PHONE}`, srcset: DUCK_NAVY, ...DUCK_BOX });
  for (const [q, ink] of inks(t.desktop)) out.push({ media: `${q} and ${DESKTOP}`, srcset: lockup[ink], ...LOCKUP_BOX });
  return out;
}

/** The <source> tags of a page's bar picture (lockupSources), as HTML. */
export function barSourcesHtml(t: LockupTones): string {
  return lockupSources(t).map((s) => `<source media="${s.media}" srcset="${s.srcset}" width="${s.width}" height="${s.height}">`).join("");
}

/** A built page with the bar's <source> list for its tones (null: the white bar of Base.astro). */
export function withBarMarks(html: string, t: LockupTones | null): string {
  return html.replace(/(<picture data-bar-mark(?:="")?>)\s*/, (_m, open: string) => open + barSourcesHtml(t ?? { phone: "white", desktop: "white" }));
}
