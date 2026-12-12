/**
 * Astro integration (decisions.md "Link targets", owner 2026-12-06): after the build, every
 * link in every built page follows one rule. Own pages: same tab. Anything else (our
 * subdomains, other sites, the screensaver showcase): target="_blank", rel gains "noopener",
 * and the hidden words " (opens in a new tab)" (catalog js.new_tab; in the aria-label when the
 * link has one). Markdown bodies, components and tiles follow without their own code.
 *
 * Kept as they are: links in <head>, <script>, <style>, inline <svg> and comments, and a link
 * that already sets another target (an explicit choice); a target="_blank" link gets
 * "noopener" and the hidden words. The
 * rule itself is public/js/link-target.js, shared with the scripts that make links in the
 * browser. Only the <a> tags change; every other byte stays (a string pass, no re-serialising).
 */
import type { AstroIntegration } from "astro";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-ignore plain JS module served from /js/
import { opensNewTab } from "../../public/js/link-target.js";
import { t } from "../i18n/catalog";

const TOKEN = /(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<svg\b[\s\S]*?<\/svg>|<!--[\s\S]*?-->)|<a(\s(?:[^>"']|"[^"]*"|'[^']*')*)?>([\s\S]*?)<\/a>/g;
const ATTR = /\s([^\s"'=<>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;

/** name -> [raw value with its quotes, start, end] of each attribute in an opening tag's attribute text. */
function attrsOf(s: string): Map<string, { raw: string; value: string; start: number; end: number }> {
  const m = new Map();
  for (const x of s.matchAll(ATTR)) {
    const raw = x[2] ?? "";
    const value = /^["']/.test(raw) ? raw.slice(1, -1) : raw;
    m.set(x[1].toLowerCase(), { raw, value: value.replace(/&amp;/g, "&"), start: x.index!, end: x.index! + x[0].length });
  }
  return m;
}

/** `attrs` with attribute `name` set to `value` (in place, its own quote kept) or added at the end. */
function setAttr(attrs: string, name: string, value: string): string {
  const a = attrsOf(attrs).get(name);
  if (!a) return `${attrs} ${name}="${value}"`;
  const q = a.raw[0] === "'" ? "'" : '"';
  return `${attrs.slice(0, a.start)} ${name}=${q}${value}${q}${attrs.slice(a.end)}`;
}

/** One built page with the link rule applied (pure: the tests call it on strings); `base` is the page's address. */
export function newTabLinks(html: string, base = "https://htunteza.com/"): string {
  const head = Math.max(0, html.indexOf("</head>")); // a "<body" in a head script is not the body
  const found = html.slice(head).search(/<body[\s>]/);
  if (found < 0) return html;
  const body = head + found;
  const lang = /<html[^>]*\slang="([^"]+)"/.exec(html)?.[1] ?? "en";
  const phrase = t(lang, "js.new_tab");
  const sr = `<span class="sr-only">${phrase}</span>`;
  const rest = html.slice(body).replace(TOKEN, (all, skip: string | undefined, attrs = "", inner: string) => {
    if (skip) return all;
    const at = attrsOf(attrs);
    const target = at.get("target");
    if (target ? target.value !== "_blank" : !opensNewTab(at.get("href")?.value ?? null, base)) return all;
    let out = attrs;
    const label = at.get("aria-label");
    if (label) {
      // the raw text (entities as written) plus the phrase: nothing else in the value changes
      const raw = /^["']/.test(label.raw) ? label.raw.slice(1, -1) : label.raw;
      if (!raw.endsWith(phrase)) out = setAttr(out, "aria-label", raw + phrase);
    } else if (!inner.endsWith(sr)) inner += sr;
    if (!target) out = `${out} target="_blank"`;
    const rel = at.get("rel")?.value.split(/\s+/).filter(Boolean) ?? [];
    if (!rel.includes("noopener")) out = setAttr(out, "rel", [...rel, "noopener"].join(" "));
    return `<a${out}>${inner}</a>`;
  });
  return html.slice(0, body) + rest;
}

async function* htmlFiles(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

export default function linkTargets(): AstroIntegration {
  return {
    name: "htb-link-targets",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        let n = 0;
        const root = fileURLToPath(dir);
        for await (const f of htmlFiles(root)) {
          const html = await readFile(f, "utf-8");
          // the page's address, for relative links ("animation.html" on /posts/x/ is /posts/x/animation.html)
          const path = relative(root, f).split(sep).join("/").replace(/(^|\/)index\.html$/, "$1");
          const out = newTabLinks(html, `https://htunteza.com/${path}`);
          if (out !== html) {
            await writeFile(f, out);
            n++;
          }
        }
        logger.info(`New-tab links marked in ${n} pages`);
      },
    },
  };
}
