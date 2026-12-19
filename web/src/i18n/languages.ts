/**
 * Language registry (localisation plan L1, R2, R3, R8, R12).
 *
 * The registry lives in the settings record: `settings.data.languages`, a list of
 *   { id, prefix, hreflang, intl, name, native, dir, script, enabled, default }
 *   id        the language id in data and URLs (`mm` for Burmese: R2, no rename)
 *   prefix    the URL prefix ("" for the default language; for the others it equals id,
 *             because the off-marks and the URL checks name the prefix by the id)
 *   hreflang  BCP 47 code for HTML `lang`, hreflang and sitemaps (`my` for Burmese)
 *   intl      Intl locale for build-time display formats (`my-MM-u-nu-mymr`: Myanmar digits)
 *   script    key of web/src/i18n/scripts.ts (fonts, line breaks, line height, preload)
 *   enabled   the language's pages are built (the default language is always on)
 * A settings record without `languages` (every record before 2026-12-04) gets DEFAULTS,
 * with Burmese on only when the legacy key `burmese_enabled` is true (missing = off).
 * Entries in the record are merged over DEFAULTS by id; an entry without `enabled` takes
 * the legacy key for `mm`.
 *
 * Pure module (no node imports): the admin imports it too (@site/i18n/languages).
 */

export interface Language {
  id: string;
  prefix: string;
  hreflang: string;
  intl: string;
  name: string;
  native: string;
  dir: "ltr" | "rtl";
  script: string;
  enabled: boolean;
  default?: boolean;
}

export const DEFAULTS: readonly Language[] = Object.freeze([
  { id: "en", prefix: "", hreflang: "en", intl: "en-GB", name: "English", native: "English", dir: "ltr", script: "latn", enabled: true, default: true },
  { id: "mm", prefix: "mm", hreflang: "my", intl: "my-MM-u-nu-mymr", name: "Burmese", native: "မြန်မာ", dir: "ltr", script: "mymr", enabled: false },
] as Language[]);

type Settings = Record<string, any> | null | undefined;

const ID = /^[a-z][a-z0-9-]*$/;

/** The registry for a settings `data` object (see the module comment). Throws on a bad entry. */
export function languages(settings: Settings): Language[] {
  const legacyMm = settings?.burmese_enabled === true;
  const stored: any[] = Array.isArray(settings?.languages) ? settings!.languages : [];
  const out: Language[] = DEFAULTS.map((d) => ({ ...d, enabled: d.id === "mm" ? legacyMm : d.enabled }));
  for (const raw of stored) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "string") throw new Error(`languages: bad entry ${JSON.stringify(raw)}`);
    const i = out.findIndex((l) => l.id === raw.id);
    const base: Language = i >= 0 ? out[i] : {
      id: raw.id, prefix: raw.id, hreflang: raw.id, intl: raw.hreflang ?? raw.id, name: raw.id, native: raw.id,
      dir: "ltr", script: "latn", enabled: false,
    };
    const merged: Language = { ...base, ...raw };
    if (raw.enabled === undefined) merged.enabled = merged.id === "mm" ? legacyMm : base.enabled;
    merged.enabled = merged.enabled === true;
    if (i >= 0) out[i] = merged;
    else out.push(merged);
  }
  const defaults = out.filter((l) => l.default);
  if (defaults.length !== 1) throw new Error(`languages: exactly one default language, found ${defaults.length}`);
  for (const l of out) {
    if (!ID.test(l.id)) throw new Error(`languages: bad id ${l.id}`);
    if (l.default) {
      l.enabled = true;
      if (l.prefix !== "") throw new Error(`languages: the default language ${l.id} has no prefix`);
    } else if (l.prefix !== l.id) {
      throw new Error(`languages: prefix of ${l.id} must be "${l.id}"`);
    } else if (RESERVED_SEGMENTS.has(l.id)) {
      throw new Error(`languages: ${l.id} is a reserved top-level path segment`);
    }
  }
  return out;
}

/**
 * Settings with one language switched on, whatever the record says (admin Preview of a
 * record in a language that is off: localisation R5). Unknown ids leave them as they are.
 */
export function withLanguageOn(settings: Record<string, any>, id: string | null | undefined): Record<string, any> {
  if (!id || !languages(settings).some((l) => l.id === id && !l.enabled)) return settings;
  return { ...settings, languages: languages(settings).map((l) => (l.id === id ? { ...l, enabled: true } : l)) };
}

/**
 * Settings `data` with a language switched on or off: the registry entry's `enabled` when
 * `languages` holds one (it beats the legacy key), and for `mm` also the legacy
 * `burmese_enabled`, so both readers agree (admin Settings, Languages). Returns a new object.
 */
export function setLanguageOn(data: Record<string, any>, id: string, on: boolean): Record<string, any> {
  const out: Record<string, any> = { ...data };
  if (id === "mm") out.burmese_enabled = on;
  if (Array.isArray(data.languages)) {
    out.languages = data.languages.map((l: any) => (l && typeof l === "object" && l.id === id ? { ...l, enabled: on } : l));
  }
  return out;
}

export function defaultLanguage(settings: Settings): Language {
  return languages(settings).find((l) => l.default)!;
}

/** The registry entry for an id ("mm") or an HTML lang ("my"); undefined when unknown. */
export function language(settings: Settings, idOrHtml: string): Language | undefined {
  const all = languages(settings);
  return all.find((l) => l.id === idOrHtml) ?? all.find((l) => l.hreflang === idOrHtml);
}

/**
 * A page's language as the tile and label helpers take it: a registry entry (the live
 * registry, from the page's settings: localisation S5) or an HTML lang ("my"; looked up in
 * the built-in registry, for older callers and the admin).
 */
export type LangArg = string | Language;

/** The non-default language id of a page language ("my" -> "mm"); null for the default language. */
export function langIdOf(lang: LangArg | null | undefined): string | null {
  if (lang && typeof lang === "object") return lang.default ? null : lang.id;
  const l = language(null, lang ?? "");
  return l && !l.default ? l.id : null;
}

/** The registry entry of a page language (an entry stays as it is; an HTML lang: built-in registry). */
export function langOf(lang: LangArg | null | undefined): Language | undefined {
  if (lang && typeof lang === "object") return lang;
  return language(null, lang || "en");
}

/** Is this language built? The default language always is; an unknown id is not. */
export function langOn(settings: Settings, id: string): boolean {
  return language(settings, id)?.enabled === true;
}

export function enabledLanguages(settings: Settings): Language[] {
  return languages(settings).filter((l) => l.enabled);
}

/** Non-default languages that are switched off. */
export function offLanguages(settings: Settings): Language[] {
  return languages(settings).filter((l) => !l.enabled);
}

/** URL prefix with slashes ("/mm/"; "/" for the default language). */
export function prefixPath(l: Pick<Language, "prefix">): string {
  return l.prefix ? `/${l.prefix}/` : "/";
}

/** The non-default language whose prefix this URL path is under ("/mm/x/" -> mm), else undefined. */
export function underPrefix(settings: Settings, url: string | null | undefined): Language | undefined {
  if (!url) return undefined;
  return languages(settings).find((l) => l.prefix && (url === `/${l.prefix}` || url.startsWith(`/${l.prefix}/`)));
}

/** The language that is off whose prefix this URL path is under, else undefined. */
export function offPrefix(settings: Settings, url: string | null | undefined): Language | undefined {
  const l = underPrefix(settings, url);
  return l && !l.enabled ? l : undefined;
}

/**
 * Top-level URL segments that a language id (= its prefix) may never take (R8): the
 * site's own folders and files, the URL contract's paths and Astro's output. A test keeps
 * it in step with web/public and web/src/pages.
 */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set([
  "en", "posts", "works", "general", "about", "blood", "cv", "fonts", "js", "css", "vendor", "docs", "_astro",
  "images", "theme", "assets", "api", "admin", "index.xml", "feed.xml", "sitemap.xml", "llms.txt", "llms-full.txt",
  "robots.txt", "humans.txt", "site.webmanifest", "404.html", "now.json", "share", "blood-records", "ducks", "portraits", "sounds", "data", "animation", "animation.html", "house-style", "exhibition",
]);

// ------------------------------------------------------------------ off-marks (R8)

/**
 * The comment line in _redirects that tells the checks a language is off: "# lang off: <id>".
 * Readers: lib/mm.ts via offMarkIds, py/htb/publish/checks.py, check_urls.py, ops/serve_static.js.
 */
export const langOffMark = (id: string): string => `# lang off: ${id}`;
const MARK = /^# lang off: ([a-z][a-z0-9-]*)$/;

/** Ids of the languages a _redirects text marks as off. */
export function offMarkIds(redirects: string): Set<string> {
  const out = new Set<string>();
  for (const raw of redirects.split("\n")) {
    const l = raw.trim();
    const m = MARK.exec(l);
    if (m) out.add(m[1]);
  }
  return out;
}
