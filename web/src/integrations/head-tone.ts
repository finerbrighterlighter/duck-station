/**
 * Astro integration (2026-12-03, decisions.md "Top bar follows the first block" and
 * "Safe areas"): after the build, set <meta name="theme-color"> of every page to the colour
 * of its top bar. The first block in <main> names it: data-head-p (phone, up to 760 px) and
 * data-head-d (desktop, 761 px and up), else data-head for both (styles/base.css
 * "Block tones"). When the two layouts differ, the page gets two metas with a width media
 * query, the same breakpoint as the CSS. Chrome on Android, Safari before 26 and desktop
 * Safari tab tinting read it. iOS 26 Safari ignores theme-color and paints the status-bar
 * area from the page background instead (base.css html, body).
 * A page without a tone keeps the white of Base.astro.
 * Dark mode (docs/plans/done/2026-12-05-dark-mode.md): white and light blocks are near-black and
 * graphite in dark mode (styles/dark.css), so those tones get a dark meta first (the first meta
 * whose media matches wins); navy and yellow are the same in both schemes and need none.
 * Bar marks (owner, 2026-12-07): the same tones pick the top bar's lockup files (lib/lockup.ts
 * withBarMarks), so the mark always follows its ground.
 */
import type { AstroIntegration } from "astro";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withBarMarks } from "../lib/lockup";
import { DESKTOP_MEDIA, PHONE_MEDIA } from "../lib/breakpoints";
import { DARK_TONE_HEX, TONE_HEX as LIGHT_TONE_HEX } from "../lib/palette";
import type { TileColour } from "../lib/tiles";

/** Hex of each block tone in light and dark mode (lib/palette.ts). */
export const TONE_HEX: Readonly<Record<string, string>> = LIGHT_TONE_HEX;
export const DARK_HEX: Readonly<Record<string, string>> = DARK_TONE_HEX;
/** Width queries of the two layouts (lib/breakpoints.ts; styles/base.css "Block tones"). */
export { DESKTOP_MEDIA, PHONE_MEDIA };
/** The dark-mode query. */
export const DARK_MEDIA = "(prefers-color-scheme: dark)";
/** Base.astro's default metas (the dark one first), which withThemeColor replaces. */
const DEFAULT_METAS = /(?:<meta name="theme-color" media="\(prefers-color-scheme: dark\)" content="[^"]*"\s*\/?>\s*)?<meta name="theme-color" content="[^"]*"\s*\/?>/;

type Tone = TileColour;

/** Phone and desktop tones of a built page (first block in <main> with a data-head*), or null. */
export function headTones(html: string): { phone: Tone; desktop: Tone } | null {
  const main = html.indexOf("<main");
  if (main < 0) return null;
  const tag = html.slice(main).match(/<[a-z][^>]*\sdata-head(?:-[pd])?="[a-z]+"[^>]*>/);
  if (!tag) return null;
  const attr = (n: string) => (tag[0].match(new RegExp(`\\s${n}="(yellow|navy|light|white)"`)) ?? [])[1] as Tone | undefined;
  const both = attr("data-head");
  const phone = attr("data-head-p") ?? both;
  const desktop = attr("data-head-d") ?? both;
  if (!phone && !desktop) return null;
  return { phone: (phone ?? desktop)!, desktop: (desktop ?? phone)! };
}

/** The phone tone of a built page, or null. */
export function phoneTone(html: string): string | null {
  return headTones(html)?.phone ?? null;
}

/** The theme-color meta tag(s) for a page's tones. */
export function themeMeta(t: { phone: Tone; desktop: Tone }): string {
  const meta = (media: string, hex: string) => `<meta name="theme-color"${media ? ` media="${media}"` : ""} content="${hex}">`;
  const dark = (tone: Tone, media: string) => (DARK_HEX[tone] !== TONE_HEX[tone] ? meta(media ? `${media} and ${DARK_MEDIA}` : DARK_MEDIA, DARK_HEX[tone]) : "");
  if (t.phone === t.desktop) return dark(t.phone, "") + meta("", TONE_HEX[t.phone]);
  return dark(t.phone, PHONE_MEDIA) + dark(t.desktop, DESKTOP_MEDIA)
    + meta(PHONE_MEDIA, TONE_HEX[t.phone]) + meta(DESKTOP_MEDIA, TONE_HEX[t.desktop]);
}

export function withThemeColor(html: string): string {
  const t = headTones(html);
  const marked = withBarMarks(html, t);
  if (!t) return marked;
  return marked.replace(DEFAULT_METAS, themeMeta(t));
}

async function* htmlFiles(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

export default function headTone(): AstroIntegration {
  return {
    name: "htb-head-tone",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        let n = 0;
        for await (const f of htmlFiles(fileURLToPath(dir))) {
          const html = await readFile(f, "utf-8");
          const out = withThemeColor(html);
          if (out !== html) { await writeFile(f, out); n++; }
        }
        logger.info(`theme-color and bar marks set from the first block on ${n} pages`);
      },
    },
  };
}
