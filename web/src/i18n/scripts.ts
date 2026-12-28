/**
 * Script properties (localisation plan R3, R10): what a writing system needs, whatever
 * language uses it. A code table, not data: the owner never edits it.
 *
 *   id         key the registry's `script` names (ISO 15924, lower case)
 *   test       does a text contain this script? (null: Latin, the default)
 *   fonts      the font tier variables (styles/base.css): body, display, voice.
 *              The `:lang()` selectors stay in the CSS; only the variable values belong
 *              to the script (R10).
 *   lineHeight body and heading line heights (styles/base.css `:lang(my)`)
 *   breaks     the build-time line-break rule for this script's text, or null. It runs on
 *              EVERY built page (R1): English pages carry Burmese titles and posts today.
 *   preload    font files a page in a language of this script preloads (Base.astro)
 */
import { breakableHtml } from "../lib/burmese";

export interface Script {
  id: string;
  test: RegExp | null;
  fonts: { body: string; display: string; voice: string } | null;
  lineHeight: { body: number; heading: number } | null;
  breaks: ((html: string) => string) | null;
  preload: string[];
}

export const SCRIPTS: Record<string, Script> = {
  latn: {
    id: "latn",
    test: null,
    fonts: null,
    lineHeight: null,
    breaks: null,
    preload: [],
  },
  mymr: {
    id: "mymr",
    test: /[က-႟]/u,
    fonts: { body: "--mm-body", display: "--mm-display", voice: "--mm-voice" },
    lineHeight: { body: 1.8, heading: 1.5 },
    breaks: breakableHtml, // lib/burmese.ts: U+200B at syllable boundaries + nowrap syllables
    preload: ["/fonts/MyanmarTagu.woff2"],
  },
};

export function script(id: string): Script {
  const s = SCRIPTS[id];
  if (!s) throw new Error(`unknown script: ${id}`);
  return s;
}

/** Scripts that have a line-break rule (the build runs each on every page). */
export function breakingScripts(): Script[] {
  return Object.values(SCRIPTS).filter((s) => s.breaks);
}

/** Apply every script's break rule to one built HTML page. */
export function scriptBreaks(html: string): string {
  let out = html;
  for (const s of breakingScripts()) if (!s.test || s.test.test(out)) out = s.breaks!(out);
  return out;
}
