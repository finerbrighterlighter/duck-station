/**
 * Burmese line breaking (Task 10).
 *
 * Burmese writes words without spaces. Browsers either break anywhere or rely
 * on a dictionary they may not have, so long words break mid-cluster. The build
 * does two things to the text of every built page:
 *   1. It inserts U+200B (zero-width space) at every Myanmar syllable boundary,
 *      so a line can end between syllables.
 *   2. It wraps each syllable of more than one character (nearly all: consonant
 *      plus signs, finals with asat, stacks, kinzi, digit runs) in
 *      <span class="my-w">, which base.css sets to `white-space: nowrap`.
 *      Chrome's own Burmese breaker otherwise still splits syllables (seen:
 *      "ခု|န်း" at 390px), and `word-break: keep-all` does not stop it.
 *      The spans repeat, so they compress well (Cloudflare serves brotli).
 *
 * Syllable rule (the usual "sylbreak" regex, tightened):
 *   a syllable starts at a consonant, an independent vowel, a symbol (၌ ၍ ၎ ၏, ဿ)
 *   or the first digit of a digit run, EXCEPT a consonant that
 *     - follows U+1039 (virama: stacked consonant, e.g. ပ္ပ), or
 *     - carries asat U+103A next (it closes the syllable before it, e.g. ကျောင်း),
 *       which also keeps kinzi (င်္) with its stacked consonant.
 *   A break goes in only between two Myanmar characters, so a break never lands
 *   before punctuation (၊ ။), a space, or Latin text, and running it twice
 *   changes nothing.
 *
 * Applied at build time to every text node of every built HTML page
 * (integrations/burmese-breaks.ts), never inside URLs, code, scripts or <head>.
 * Breaks go in the text itself; nowrap spans only around whole syllables, so
 * shaping (stacks, kinzi, medials) is never split across elements.
 */
import { fromHtml } from "hast-util-from-html";
import type { Root, Element, Text, RootContent } from "hast";
import { SYLLABLE_BOUNDARY } from "./reading"; // the syllable rule above

export const ZWSP = "​";

const MYANMAR = /[က-႟]/;

const URL_TOKEN = /((?:https?:\/\/|www\.)\S+)/u;

/** Insert U+200B at Myanmar syllable boundaries. Idempotent. URLs are left alone. */
export function breakable(text: string): string {
  if (!MYANMAR.test(text)) return text;
  return text
    .split(URL_TOKEN)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(SYLLABLE_BOUNDARY, ZWSP)))
    .join("");
}

/** Elements whose text never gets breaks. */
const SKIP = new Set([
  "head", "title", "script", "style", "code", "pre", "kbd", "samp", "textarea", "template", "svg", "math",
  "noscript", "option", "iframe",
]);

/** Class of the nowrap span around a syllable (base.css). */
export const WORD_CLASS = "my-w";

// A Myanmar run between two break opportunities (ZWSP, space, Latin) is one syllable.
const MM_RUN = /[\u1000-\u109F]{2,}/gu;

/**
 * Split already-broken text into plain parts and syllables to keep whole:
 * `[text, keep, text, keep, ...]` (odd indexes are syllables to wrap).
 */
function keepParts(text: string): string[] {
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(MM_RUN)) {
    out.push(text.slice(last, m.index), m[0]);
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

function isWordSpan(el: Element): boolean {
  const cls = el.properties?.className;
  return el.tagName === "span" && Array.isArray(cls) && cls.includes(WORD_CLASS);
}

function eligibleTexts(node: Root | Element, out: { parent: Root | Element; text: Text }[]) {
  for (const child of node.children as RootContent[]) {
    if (child.type === "text") {
      if (MYANMAR.test(child.value)) out.push({ parent: node, text: child });
    } else if (child.type === "element") {
      const cls = child.properties?.className;
      const katex = Array.isArray(cls) && cls.some((c) => String(c).startsWith("katex"));
      if (!SKIP.has(child.tagName) && !katex && !isWordSpan(child)) eligibleTexts(child, out);
    }
  }
  return out;
}

/** rehype plugin: breaks and wraps Burmese text in a hast tree (Markdown pipelines). */
export function rehypeBurmeseBreaks() {
  return (tree: Root) => {
    for (const { parent, text } of eligibleTexts(tree, [])) {
      const parts = keepParts(breakable(text.value));
      const nodes: RootContent[] = parts.flatMap((p, i): RootContent[] => {
        if (i % 2 === 0) return p ? [{ type: "text", value: p }] : [];
        return [{ type: "element", tagName: "span", properties: { className: [WORD_CLASS] }, children: [{ type: "text", value: p }] }];
      });
      const at = parent.children.indexOf(text as any);
      (parent.children as RootContent[]).splice(at, 1, ...nodes);
    }
  };
}

/**
 * Break the Burmese text of a whole HTML document. Only the source ranges of
 * eligible text nodes change; everything else (attributes, entities, scripts,
 * formatting) stays byte for byte. HTML without Myanmar text is returned as is.
 * Running it twice changes nothing.
 */
export function breakableHtml(html: string): string {
  if (!MYANMAR.test(html)) return html;
  const tree = fromHtml(html);
  const spans = eligibleTexts(tree, [])
    .map(({ text }) => [text.position?.start.offset, text.position?.end.offset] as const)
    .filter((s): s is readonly [number, number] => s[0] !== undefined && s[1] !== undefined)
    .sort((a, b) => b[0] - a[0]);
  let out = html;
  for (const [start, end] of spans) {
    // The raw source slice: entities are ASCII, so Myanmar runs never cut one.
    const parts = keepParts(breakable(out.slice(start, end)));
    const piece = parts.map((p, i) => (i % 2 === 0 ? p : `<span class="${WORD_CLASS}">${p}</span>`)).join("");
    out = out.slice(0, start) + piece + out.slice(end);
  }
  return out;
}

// Burmese dates, years and numbers: i18n/format.ts (formatDate, formatYear, formatNumber with the
// registry's `intl` locale, my-MM-u-nu-mymr).
