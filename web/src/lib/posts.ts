/**
 * Post helpers shared by the posts list, the post page and the image endpoint (Task 7).
 * Task 10 (Burmese pages) can reuse them for /mm/posts/.
 */
import type { Post, PostKind, Site } from "./pb";
import { readingMinutes } from "./reading";
import { leadText, plainText } from "./markdown";
import { language, languages, type Language } from "../i18n/languages";
import { t, type Key, type LangRef } from "../i18n/catalog";
import { formatDate } from "../i18n/format";
import { MONTHS_LONG, MONTHS_SHORT } from "./dates";

const KINDS: PostKind[] = ["essay", "conference", "journal_club", "tool", "paper", "life"];

/** A post kind's name in a language (catalog `kind.<kind>`). */
export function kindName(kind: string, lang: LangRef = "en"): string {
  return KINDS.includes(kind as PostKind) ? t(lang, `kind.${kind}` as Key) : t(lang, "kind.post");
}

/** English kind names (the admin lists). */
export const KIND_LABEL: Record<PostKind, string> = Object.fromEntries(KINDS.map((k) => [k, kindName(k)])) as Record<PostKind, string>;

export interface PostFilter { key: string; label: string; lang?: string }

/**
 * Posts-list filters, in order, for a page in `lang`: All and the kinds, then one per
 * language other than the default (its native name; key = the language id, "mm" = Burmese
 * posts, as before the registry: posts-filter.js matches data-mm). `settings`: the registry
 * (lib/pb Site.settings); null = built-in defaults.
 */
export function postFilters(lang: LangRef = "en", settings: Record<string, any> | null = null): PostFilter[] {
  const out: PostFilter[] = [{ key: "all", label: t(lang, "filter.all") }];
  for (const k of ["essay", "conference", "journal_club", "tool"]) out.push({ key: k, label: t(lang, `filter.${k}` as Key) });
  for (const l of languages(settings)) if (!l.default && l.id === "mm") out.push({ key: l.id, label: l.native, lang: l.hreflang });
  return out;
}

/** The English page's filters (built-in registry). */
export const FILTERS: PostFilter[] = postFilters();

const MYANMAR = /[က-႟ꩠ-ꩿꧠ-꧿]/g;

/** True when the text is mostly Myanmar script. */
export function isBurmese(text: string): boolean {
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  const my = (text.match(MYANMAR) ?? []).length;
  return letters > 0 && my / letters > 0.5;
}

/** Burmese content: a /mm/ post, an archive post (written in Burmese) or a Burmese title. */
export function postIsBurmese(p: Post): boolean {
  return p.lang === "mm" || Boolean((p as any).archive) || isBurmese(p.title);
}

/** The language a post is written in: "mm" for Burmese content (postIsBurmese), else its `lang`. */
export function contentLang(p: Post): string {
  return postIsBurmese(p) ? "mm" : p.lang;
}

/**
 * The kind as a list shows it; a post in another language names it ("Burmese essay"; localisation
 * R11). `lang`: the page's language; `settings`: the registry (null = built-in defaults).
 * On a page in the post's own language the kind stands alone.
 */
export function kindLabel(p: Post, lang: LangRef = "en", settings: Record<string, any> | null = null): string {
  const k = kindName(p.kind, lang);
  const l = language(settings, contentLang(p));
  const page = typeof lang === "object" && lang ? lang.id : language(settings, lang ?? "en")?.id;
  return l && !l.default && l.id !== page ? t(lang, "kind.in_language", { language: l.name, kind: k.toLowerCase() }) : k;
}

/**
 * Date used for ordering. Archive posts carry the import day as their date, so they sort
 * at their real era instead: 2018-01-01, the start of "c. 2018–2021".
 */
export const ARCHIVE_SORT_DATE = "2018-01-01";
export function sortDate(p: Post): string {
  return p.archive ? ARCHIVE_SORT_DATE : (p.date ?? "");
}

/** Posts shown in lists and older/newer links: one language, never private. Newest first, by real date. */
export function listed<P extends Post>(site: { posts: P[] }, lang: string = "en"): P[] {
  return site.posts
    .filter((p) => p.lang === lang && !p.private)
    .sort((a, b) => sortDate(b).localeCompare(sortDate(a)));
}

/** Year group label: archive posts share one group, "2018–2021". */
export function yearLabel(p: Post, lang: LangRef = "en"): string {
  return p.archive ? t(lang, "posts.archive_years") : (p.date ?? "").slice(0, 4) || t(lang, "posts.undated");
}

const MONTHS = MONTHS_SHORT;

/** "2026-05-06T..." -> "6 May 2026" (long months) or "6 May 2026" short form for tiles. */
export function fmtDate(iso: string | null, long = false): string {
  if (!iso) return "";
  const d = new Date(iso);
  const m = (long ? MONTHS_LONG : MONTHS)[d.getUTCMonth()];
  return `${d.getUTCDate()} ${m} ${d.getUTCFullYear()}`;
}

/** Archive posts were written c. 2018-2021 on Facebook; their date is the import day. */
export const ARCHIVE_WHEN = t("en", "posts.archive_when");

/**
 * The date line of a post: English "6 May 2026"; another language its long date
 * (i18n/format.ts, the language's digits); archive posts "Facebook, c. 2018–2021".
 */
export function when(p: Post, long = false, lang?: Language): string {
  if ((p as any).archive) return t(lang, "posts.archive_when");
  return lang && !lang.default ? formatDate(p.date, lang) : fmtDate(p.date, long);
}

/** Minutes to read: 213 words a minute as Hugo ReadingTime; Burmese by syllables (lib/reading.ts). */
export function minutes(body: string): number {
  return readingMinutes(plainText(body));
}

/** Public href of one stored post image: next to the post, e.g. /posts/DScHc/a_x1y2.jpg */
export function imageHref(p: Post, stored: string): string {
  return `${p.url}${encodeURIComponent(stored)}`;
}

/**
 * Names the author wrote -> public hrefs. Keys are the original file names
 * (`image_names` in the snapshot maps original -> stored) plus the stored names.
 */
export function imageMap(p: Post): Record<string, string> {
  const out: Record<string, string> = {};
  const stored = new Set(p.images ?? []);
  const names: Record<string, string> = p.image_names ?? {};
  for (const [orig, st] of Object.entries(names)) if (stored.has(st)) out[orig] = imageHref(p, st);
  for (const st of stored) if (!Object.values(names).includes(st)) out[st] = imageHref(p, st);
  return out;
}

/**
 * Public href of the post's cover image, or null. `cover` is an original file name
 * (mapped through `image_names`) or a stored name in `images`; a name that no
 * longer resolves gives null, so pages fall back to the site image.
 */
export function coverHref(p: Post): string | null {
  const c = (p.cover ?? "").trim();
  if (!c) return null;
  if ((p.images ?? []).includes(c)) return imageHref(p, c);
  return imageMap(p)[c] ?? null;
}

/** Text for og:image:alt: the cover's alt text, else the post title. */
export function coverAlt(p: Post): string {
  return (p.cover_alt ?? "").trim() || p.title;
}

/** Older and newer neighbours in the listed order (newest first). */
export function neighbours(p: Post, list: Post[]): { older?: Post; newer?: Post } {
  const i = list.findIndex((x) => x.id === p.id);
  if (i < 0) return {};
  return { newer: list[i - 1], older: list[i + 1] };
}

/** The same post in the other language, if any. */
export function twin(p: Post, site: Site): Post | undefined {
  if (p.translation_of) return site.posts.find((x) => x.id === p.translation_of && !x.private);
  return site.posts.find((x) => x.translation_of === p.id && !x.private);
}

/** The page description: the summary, or else the opening text of the body; about 160 characters. */
export function postDescription(p: Pick<Post, "summary" | "body">): string {
  return clip(p.summary || leadText(p.body ?? ""), 160);
}

/** Shorten a summary to about `max` characters at a word boundary. */
export function clip(text: string, max = 180): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:၊။]+$/, "")}…`;
}
