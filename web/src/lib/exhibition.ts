/**
 * Works data for the exhibition (owner, 2026-12-09; decisions.md "Exhibition data and switches").
 * /exhibition/ is the duck_exhibition poster (ops/sync_exhibition.py copies it to public/exhibition/). Its
 * index.html carries one placeholder, `<script type="application/json" id="exhibition-data">`,
 * with sample JSON. The build (integrations/exhibition-data.ts) replaces that content with the
 * works the site publishes (the /works/ set), oldest first:
 *
 *   {"works":[{"slug","url","date":"YYYY-MM-DD","type","label"}]}
 *
 * label = exhibition_label, else short_title, else title. A work without a date has no place on
 * the poster's time line, so it is left out. The publish check "exhibition" (py/htb/publish/checks.py)
 * warns about missing, long and duplicate labels and crowded periods.
 * Pure module: the admin work editor imports EXHIBITION_LABEL_MAX. The file test: exhibition-copy.ts.
 */
import type { Work } from "./pb";

/** The longest exhibition label (the works field has the same max, migration 1700000044). */
export const EXHIBITION_LABEL_MAX = 18;
/** The exhibition page path. */
export const EXHIBITION_PATH = "/exhibition/";

export interface ExhibitionWork { slug: string; url: string; date: string; type: string; label: string }
export interface ExhibitionData { works: ExhibitionWork[] }

/** The label the poster shows for a work: exhibition_label, else short_title, else title (trimmed). */
export function exhibitionLabel(w: Pick<Work, "title" | "short_title"> & { exhibition_label?: string }): string {
  return (w.exhibition_label ?? "").trim() || (w.short_title ?? "").trim() || (w.title ?? "").trim();
}

/** The data for the poster: every work with a date, oldest first (the same day: by address). */
export function exhibitionData(works: Work[]): ExhibitionData {
  return {
    works: works
      .filter((w) => w.date)
      .map((w) => ({ slug: w.slug, url: w.url, date: String(w.date).slice(0, 10), type: w.type, label: exhibitionLabel(w) }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.url.localeCompare(b.url)),
  };
}

/** JSON safe inside a <script> element: every "<" is written as <. */
export function scriptJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

const OPEN = /<script\b[^>]*\bid="exhibition-data"[^>]*>/g;

/**
 * The page with the placeholder's content replaced by `json`. No placeholder: null (do nothing).
 * More than one placeholder: an error (the build fails).
 */
export function injectExhibitionData(html: string, json: string): string | null {
  const opens = [...html.matchAll(OPEN)];
  if (opens.length === 0) return null;
  if (opens.length > 1) throw new Error(`exhibition: index.html has ${opens.length} placeholders <script id="exhibition-data">; it must have exactly one`);
  const start = opens[0].index! + opens[0][0].length;
  const end = html.indexOf("</script>", start);
  if (end < 0) throw new Error("exhibition: the placeholder <script id=\"exhibition-data\"> has no </script>");
  return html.slice(0, start) + json + html.slice(end);
}
