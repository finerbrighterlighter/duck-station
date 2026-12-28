/**
 * Text tile (v3, owner request 2026-12-03): an optional title, an optional short text
 * in light Markdown, and optional links. With no title and no text the tile is a plain
 * colour block (a padder): decorative, hidden from screen readers, with no focusable element.
 *
 * settings:
 *   title, text            English
 *   (Burmese: the tile's i18n.mm title and text. No title: the English title shows (lang="en");
 *    no text: the text does not show on /mm/.)
 *   href                   the whole-tile link
 *   title_href             the title link (the whole title is one link)
 *   text_href              the text link (the whole text box is one link)
 *   link_on                "tile" (migration 1700000020_text_links.js moved the older "title" /
 *                          "text" links to title_href / text_href; nothing reads the key).
 *   feed                   "" | "works" | "posts": a live line from the site data
 *                          works: "{count}" in the text becomes the number of works, and a
 *                                 "Featured: <headline>" line links to `work` (else the newest paper)
 *                          posts: the text is the newest English post (a link), the extra line its date
 *   work, headline, more   feed "works": the featured work id, its headline, and the label ("Featured")
 *
 * Links (owner request 2026-12-04, a "contact me" tile): every Text link and every Markdown
 * link in the text is a site path (/about/), an https:// address, mailto:name@example.com
 * (optional ?subject=...) or tel:+66 2 201 0833 (+, digits, spaces, dashes). Any other link
 * (http:, javascript:, data:, //host, a bare word) is unsafe: the site shows plain text.
 * No link inside a link: a whole-tile link turns off the title link, the text link and the
 * Markdown links; a text link turns off the Markdown links in its text. A title link and
 * Markdown links in the text go together (separate elements).
 *
 * Pure functions, used by Text.astro, the admin board preview and the admin form.
 */
import { langIdOf, langOf, type LangArg } from "../i18n/languages";
import type { TileText } from "./tile-i18n";

/** Older records: where `href` applies (see textLinks). */
export type LinkOn = "title" | "text" | "tile";
export type TextFeed = "" | "works" | "posts";
export const TEXT_FEEDS: TextFeed[] = ["", "works", "posts"];

/** Internal pages every prefixed language has (pages/[locale]/): a page in that language links to its own. */
const LANG_TWINS = new Set(["/", "/works/", "/posts/", "/about/", "/blood/"]);

/** True for http(s) and protocol-relative links (they get rel="noopener"). */
export function isExternal(href: string): boolean {
  return /^(https?:)?\/\//i.test(href.trim());
}

/** A link that is safe to put in href: an internal path, a fragment, http(s) or mailto. Else "". (Photo links.) */
export function safeHref(href: unknown): string {
  const h = String(href ?? "").trim();
  if (!h) return "";
  if (/^(\/|#)/.test(h) && !h.startsWith("//")) return h;
  if (/^(https?:\/\/|mailto:)/i.test(h)) return h;
  if (h.startsWith("//")) return `https:${h}`;
  return "";
}

export type LinkKind = "internal" | "external" | "mail" | "tel";

const MAILTO = /^mailto:([^\s@?&#/:]+@[^\s@?&#/:]+\.[a-z]{2,})(\?subject=([^&#]*))?$/i;
const TEL = /^tel:(\+?[0-9][0-9 -]*[0-9])$/i;

/**
 * A Text link as the site writes it, or "" when the link is not allowed:
 *   /path        a site path (not //host)
 *   https://...  an https address
 *   mailto:a@b.c an email address, optional ?subject= (spaces become %20)
 *   tel:+66 2... a phone number: +, digits, spaces and dashes (spaces are dropped)
 */
export function textHref(href: unknown): string {
  const h = String(href ?? "").trim();
  if (!h || /[\u0000-\u001f\u007f]/.test(h)) return "";
  if (h.startsWith("/") && !h.startsWith("//") && !h.startsWith("/\\") && !/\s/.test(h)) return h;
  if (/^https:\/\/[^\s/?#:@]+(:\d+)?([/?#]\S*)?$/i.test(h)) return h;
  const m = MAILTO.exec(h);
  if (m) return `mailto:${m[1]}${m[2] ? `?subject=${m[3].replace(/ /g, "%20")}` : ""}`;
  const t = TEL.exec(h);
  if (t && t[1].replace(/\D/g, "").length >= 3) return `tel:${t[1].replace(/ /g, "")}`;
  return "";
}

/** Why a Text link is not allowed (for the admin form and the CLI); "" when it is fine or empty. */
export function textHrefError(href: unknown): string {
  const h = String(href ?? "").trim();
  if (!h || textHref(h)) return "";
  if (/^mailto:/i.test(h)) return "Write mailto: and an email address, for example mailto:you@example.com (optional ?subject=Hello).";
  if (/^tel:/i.test(h)) return "Write tel: and the number: +, digits, spaces or dashes, for example tel:+66 2 201 0833.";
  if (/^http:\/\//i.test(h)) return "Use https://, not http://. The site does not link to plain http addresses.";
  return "The site shows this as plain text. Use a path such as /about/, a full https:// address, mailto: or tel:.";
}

/** The kind of a link from textHref: a site path, an https address, an email or a phone number. */
export function linkKind(href: string): LinkKind {
  if (/^mailto:/i.test(href)) return "mail";
  if (/^tel:/i.test(href)) return "tel";
  return isExternal(href) ? "external" : "internal";
}

/** Words a screen reader reads before the link text: "Email: " or "Phone: " (visually hidden). */
export function linkHint(kind: LinkKind): string {
  return kind === "mail" ? "Email: " : kind === "tel" ? "Phone: " : "";
}

export interface TextLink {
  href: string;
  kind: LinkKind;
  /** rel="noopener" (an https address) */
  external: boolean;
  /** "Email: " / "Phone: " / "" */
  hint: string;
}

function linkOf(raw: unknown, lang: LangArg, exists?: (url: string) => boolean): TextLink | undefined {
  const h = textHref(raw);
  if (!h) return undefined;
  const kind = linkKind(h);
  return { href: kind === "internal" ? localHref(h, lang, exists) : h, kind, external: kind === "external", hint: linkHint(kind) };
}

/** The three Text links of the settings. Raw values (not checked). Used by the admin form and textParts. */
export function textLinks(settings: Record<string, any> | undefined): { href: string; title_href: string; text_href: string } {
  const s = settings ?? {};
  const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
  return { href: str(s.href), title_href: str(s.title_href), text_href: str(s.text_href) };
}

/**
 * The link as a page in `lang` shows it: /about/ becomes /mm/about/ on a Burmese page.
 * `lang`: a registry entry (the live registry) or an HTML lang (built-in registry).
 * `exists`: does that language's copy exist? (i18n/versions.ts; default: yes.) A copy the
 * language does not have keeps the default-language link.
 */
export function localHref(href: string, lang: LangArg, exists?: (url: string) => boolean): string {
  const l = langOf(lang);
  if (l && !l.default && LANG_TWINS.has(href)) {
    const own = `/${l.prefix}${href}`;
    if (!exists || exists(own)) return own;
  }
  return href;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** HTML escape for text and attribute values (& < > "). */
export const escHtml = esc;

/** `<span class="sr-only">Email: </span>` for a mail or phone link, else "". */
export function hintHtml(hint: string): string {
  return hint ? `<span class="sr-only">${esc(hint)}</span>` : "";
}

/**
 * Light Markdown to HTML (escaped first): [text](url) links, **strong**, *em* or _em_,
 * and line breaks. With `links: false` a link keeps only its text (the text is inside
 * another link). An unsafe URL (textHref) keeps only its text too. A mail or phone link
 * starts with visually hidden "Email: " / "Phone: ".
 */
export function inlineMd(src: string, opts: { links?: boolean } = {}): string {
  const links = opts.links ?? true;
  let out = esc(String(src ?? "").replace(/\r\n?/g, "\n").trim());
  // link openings wait as placeholders, so the emphasis rules never touch an address (2026-12-06)
  const opens: string[] = [];
  out = out.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, text: string, url: string) => {
    const raw = url.replace(/&amp;/g, "&");
    const href = textHref(raw);
    if (!links || !href) return text;
    const kind = linkKind(href);
    const rel = kind === "external" ? ' rel="noopener"' : "";
    opens.push(`<a href="${esc(href)}"${rel}>${hintHtml(linkHint(kind))}`);
    return `\u0000${opens.length - 1}\u0001${text}</a>`;
  });
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>");
  out = out.replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>");
  out = out.replace(/\u0000(\d+)\u0001/g, (_m, i: string) => opens[Number(i)]);
  return out.replace(/\n/g, "<br>");
}

/**
 * The blocks of a Text tile text (2026-12-06): a blank line ends a block; lines that start with
 * "- " (or "* ") make a bullet list, lines that start with "1. " (or "1) ") a numbered list (its
 * first number is the start); other lines make a paragraph, where a single new line stays a line
 * break. A list may follow a paragraph line directly. Empty blocks are dropped.
 */
export type MdBlock = { kind: "p"; lines: string[] } | { kind: "ul"; items: string[] } | { kind: "ol"; items: string[]; start: number };

const UL_ITEM = /^\s{0,3}[-*]\s+(\S.*)$/;
const OL_ITEM = /^\s{0,3}(\d{1,3})[.)]\s+(\S.*)$/;

export function mdBlocks(src: string): MdBlock[] {
  const out: MdBlock[] = [];
  let cur: MdBlock | null = null;
  for (const raw of String(src ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { cur = null; continue; }
    const ul = UL_ITEM.exec(raw);
    const ol = ul ? null : OL_ITEM.exec(raw);
    if (ul) {
      if (cur?.kind !== "ul") out.push((cur = { kind: "ul", items: [] }));
      cur.items.push(ul[1].trim());
    } else if (ol) {
      if (cur?.kind !== "ol") out.push((cur = { kind: "ol", items: [], start: Number(ol[1]) }));
      cur.items.push(ol[2].trim());
    } else {
      if (cur?.kind !== "p") out.push((cur = { kind: "p", lines: [] }));
      cur.lines.push(line);
    }
  }
  return out;
}

/**
 * Light Markdown in blocks: a one-paragraph text is inline HTML (`flow` false, no <p>); else one
 * <p>, <ul> or <ol> per block (`flow` true). `blocks` counts them (the gaps are blocks - 1).
 */
export function renderMd(src: string, opts: { links?: boolean } = {}): { html: string; blocks: number; flow: boolean } {
  const blocks = mdBlocks(src);
  const li = (items: string[]) => items.map((x) => `<li>${inlineMd(x, opts)}</li>`).join("");
  if (blocks.length === 1 && blocks[0].kind === "p") return { html: inlineMd(blocks[0].lines.join("\n"), opts), blocks: 1, flow: false };
  const html = blocks.map((b) => (b.kind === "p" ? `<p>${inlineMd(b.lines.join("\n"), opts)}</p>`
    : b.kind === "ul" ? `<ul>${li(b.items)}</ul>` : `<ol${b.start !== 1 ? ` start="${b.start}"` : ""}>${li(b.items)}</ol>`)).join("");
  return { html, blocks: blocks.length, flow: blocks.length > 0 };
}

/** The ghost copy of body HTML: links become spans (keeping `lang`), hidden hints go. */
export function ghostOf(html: string): string {
  return html
    .replace(/<span class="sr-only">[^<]*<\/span>/g, "")
    .replace(/<a\b[^>]*>/g, (m) => `<span${/\slang="[^"]*"/.exec(m)?.[0] ?? ""}>`)
    .replace(/<\/a>/g, "</span>");
}

export interface TextBody {
  /** the text as Markdown (a feed text already filled in) */
  text?: string;
  /** a live line instead of the text: one link (feed "posts") */
  feedLine?: { href: string; text: string; lang?: string };
  /** a link on the text: `stretch` = the whole-tile link (no title), else the text link */
  link?: { href: string; external: boolean; hint: string; stretch: boolean };
  /** Markdown links in the text are links */
  mdLinks: boolean;
  /** hide the body from screen readers (its words are already in the tile link's name: the number style) */
  hidden?: boolean;
}

/**
 * The body of a Text tile (2026-12-06, decisions "Text tile: clamp by the box"): the visible
 * text in `.tx-f` (a size container; its container queries set the line clamp) and an
 * aria-hidden ghost copy that gives the body its natural height. "" when there is no text.
 * A whole-tile link on the text makes the body itself the link, outside the size container
 * (a containing block that would shrink the link's cover). Shared by Text.astro and the
 * admin board (TileView.tsx).
 */
export function textBodyHtml(b: TextBody): string {
  const l = b.link;
  const rel = l?.external ? ' rel="noopener"' : "";
  let inner: string;
  let gaps = 0;
  let flow = false;
  let cls = "tx-text";
  if (b.feedLine) {
    const f = b.feedLine;
    inner = `<a class="above" href="${esc(f.href)}"${f.lang ? ` lang="${esc(f.lang)}"` : ""}>${esc(f.text)}</a>`;
  } else {
    const text = String(b.text ?? "").trim();
    if (!text) return "";
    const md = renderMd(text, { links: l ? false : b.mdLinks });
    gaps = md.blocks - 1;
    flow = md.flow;
    inner = md.html;
    if (l && !l.stretch) {
      cls += " tx-has-link";
      inner = `<a class="tx-link" href="${esc(l.href)}"${rel}>${hintHtml(l.hint)}${inner}</a>`;
    }
  }
  const tag = flow ? "div" : "p";
  const style = (gaps ? ` style="--g:${gaps}"` : "") + (b.hidden ? ' aria-hidden="true"' : "");
  const stretch = !!l?.stretch && !b.feedLine;
  const open = stretch ? `<a class="stretch tx-b" href="${esc(l!.href)}"${rel}${style}>${hintHtml(l!.hint)}` : `<div class="tx-b"${style}>`;
  return `${open}<div class="tx-f"><${tag} class="${cls}">${inner}</${tag}></div>`
    + `<${tag} class="${cls} tx-g" aria-hidden="true">${ghostOf(inner)}</${tag}>${stretch ? "</a>" : "</div>"}`;
}

/** The Markdown links in `src` whose URL the site does not allow: [{ text, url, error }]. */
export function badMdLinks(src: unknown): { text: string; url: string; error: string }[] {
  const out: { text: string; url: string; error: string }[] = [];
  for (const m of String(src ?? "").matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)) {
    const error = textHrefError(m[2]);
    if (error) out.push({ text: m[1], url: m[2], error });
  }
  return out;
}

/** Plain text of light Markdown (for accessible names): links keep their text, marks go. */
export function plainMd(src: string): string {
  return String(src ?? "")
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1$2")
    .replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

export interface TextParts {
  title: string;
  /** "en" when an English title stands in on a Burmese page */
  titleLang?: "en";
  text: string;
  /** the whole-tile link: when set, the title and text links are off */
  tileLink?: TextLink;
  /** the title link (only with a title and no tile link) */
  titleLink?: TextLink;
  /** the text link (only with a shown text, no tile link and no "posts" live line) */
  textLink?: TextLink;
  /** Markdown links in the text are links (false with a tile link or a text link) */
  mdLinks: boolean;
  feed: TextFeed;
  /** nothing to read: a padder (decorative colour block) */
  empty: boolean;
}

/**
 * What one Text tile shows on a page in `lang` (HTML lang). Another language's title and text
 * come from `tr` (the tile's i18n entry, lib/tile-i18n.ts tileText).
 */
export function textParts(settings: Record<string, any> | undefined, lang: LangArg = "en", tr?: TileText, exists?: (url: string) => boolean): TextParts {
  const s = settings ?? {};
  const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
  const feed: TextFeed = TEXT_FEEDS.includes(s.feed) ? s.feed : "";
  let title = str(s.title);
  let titleLang: "en" | undefined;
  let text = str(s.text);
  if (langIdOf(lang) !== null) {
    const tm = str(tr?.title);
    if (tm) title = tm;
    else if (title) titleLang = "en";
    text = str(tr?.text);
  }
  const empty = !title && !text && !feed;
  const raw = textLinks(s);
  const tileLink = empty ? undefined : linkOf(raw.href, lang, exists);
  const titleLink = empty || tileLink || !title ? undefined : linkOf(raw.title_href, lang, exists);
  const textLink = empty || tileLink || !text || feed === "posts" ? undefined : linkOf(raw.text_href, lang, exists);
  return {
    title, ...(titleLang ? { titleLang } : {}), text,
    ...(tileLink ? { tileLink } : {}), ...(titleLink ? { titleLink } : {}), ...(textLink ? { textLink } : {}),
    mdLinks: !tileLink && !textLink, feed, empty,
  };
}

/** "{count}" in a feed text becomes the number. */
export function withCount(text: string, count: number): string {
  return text.replace(/\{count\}/g, count.toLocaleString("en-US"));
}
