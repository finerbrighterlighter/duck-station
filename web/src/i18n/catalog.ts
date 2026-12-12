/**
 * String catalog (localisation plan L3, R7; stage S4).
 *
 * One JSON file per language in this folder, named by the language id: `en.json` (the keys,
 * from the repo; English is the fallback for every key), `mm.json`, later `nb.json`. A flat
 * map key -> text. `{name}` in a text is a variable (t's `vars`).
 *
 *   t(lang, key, vars?)   the text of `key` in `lang` (an id "mm", an HTML lang "my" or a
 *                         registry entry); a language without the key gives the English
 *                         text. An unknown key throws (a typo must fail the build).
 *   missingKeys(id)       keys of en.json that <id>.json lacks (or has empty): the build
 *                         warning (integrations/i18n-catalog.ts) and `site i18n missing <id>`.
 *   jsTexts(lang)         the `js.*` texts the runtime scripts read from <html data-i18n>,
 *                         without the prefix; only keys the language has (English: none, so
 *                         the English pages carry no attribute and the scripts keep their
 *                         built-in English).
 *
 * Adding a language needs no code: a settings entry (i18n/languages.ts) plus `<id>.json`.
 * Pure module (JSON imports only): the site, the admin (through lib/posts, lib/tile-options)
 * and the tests share it.
 */
import EN from "./en.json";
import { DEFAULTS, type Language } from "./languages";

export type Catalog = Record<string, string>;
export type Key = keyof typeof EN;

const files = import.meta.glob<Catalog>("./*.json", { eager: true, import: "default" });
/** Every catalog by language id (the file name without ".json"). */
export const CATALOGS: Readonly<Record<string, Catalog>> = Object.freeze(
  Object.fromEntries(Object.entries(files).map(([p, c]) => [p.replace(/^.*\/|\.json$/g, ""), c])),
);

export type LangRef = string | Pick<Language, "id"> | null | undefined;

/** The catalog id for a language reference: an id with a catalog, else a built-in HTML lang ("my" -> "mm"). */
export function catalogId(lang: LangRef): string {
  if (!lang) return "en";
  if (typeof lang === "object") return lang.id;
  if (CATALOGS[lang]) return lang;
  return DEFAULTS.find((l) => l.hreflang === lang)?.id ?? lang;
}

const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/** The text of `key` in `lang`, English when that language has none. */
export function t(lang: LangRef, key: Key, vars?: Record<string, string | number>): string {
  const own = CATALOGS[catalogId(lang)]?.[key];
  const s = own !== undefined && own !== "" ? own : (EN as Catalog)[key];
  if (s === undefined) throw new Error(`i18n: unknown key ${String(key)}`);
  return vars ? fill(s, vars) : s;
}

/** Does `lang` have its own text for `key`? (English: always.) */
export function has(lang: LangRef, key: Key): boolean {
  const v = CATALOGS[catalogId(lang)]?.[key];
  return v !== undefined && v !== "";
}

/** Keys of en.json that the language's catalog lacks or leaves empty (all keys when it has no file). */
export function missingKeys(id: string): string[] {
  const c = CATALOGS[id] ?? {};
  return Object.keys(EN).filter((k) => c[k] === undefined || c[k] === "");
}

/** Keys a catalog has that en.json does not (old or misspelt keys). */
export function unknownKeys(id: string): string[] {
  return Object.keys(CATALOGS[id] ?? {}).filter((k) => !(k in EN));
}

/** The runtime scripts' texts for a page in `lang` (see the module comment); {} for English. */
export function jsTexts(lang: LangRef): Record<string, string> {
  const id = catalogId(lang);
  if (id === "en") return {};
  const c = CATALOGS[id] ?? {};
  const out: Record<string, string> = {};
  for (const k of Object.keys(EN)) if (k.startsWith("js.") && c[k]) out[k.slice(3)] = c[k];
  return out;
}
