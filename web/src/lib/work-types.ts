/**
 * Work types (A-F9, streamline 2026-12-08): the ids, their order and every label, in one pure
 * module (no file reads), so the site and the admin (`@site/lib/work-types`) both import it.
 * The ids are the `works.type` select of PocketBase (pb/pb_migrations/1700000000_init.js);
 * admin/test/work-types.test.ts checks them against a running PocketBase.
 * The labels keep today's text: "review" is "Review" on a work, "Under review" in the feeds
 * (owner item, audit A §4).
 */

/** The ids, in the PocketBase select order. */
export const WORK_TYPES = ["journal", "conference", "dissertation", "preprint", "report", "review"] as const;
export type WorkType = (typeof WORK_TYPES)[number];

/** The llms.txt section order (since the Hugo site). */
export const WORK_TYPE_ORDER: readonly WorkType[] = ["journal", "conference", "preprint", "review", "dissertation", "report"];

/** The label on a work page, a work tile and the admin. */
export const TYPE_LABEL: Readonly<Record<WorkType, string>> = {
  journal: "Journal article",
  conference: "Conference paper",
  dissertation: "Dissertation",
  preprint: "Preprint",
  report: "Report",
  review: "Review",
};

/** The short label in the /works/ list. */
export const TYPE_SHORT: Readonly<Record<WorkType, string>> = {
  journal: "Journal",
  conference: "Conference",
  dissertation: "Dissertation",
  preprint: "Preprint",
  report: "Report",
  review: "Review",
};

/** The section label in llms.txt. */
export const FEED_LABEL: Readonly<Record<WorkType, string>> = {
  journal: "Journal",
  preprint: "Preprint",
  dissertation: "Dissertation",
  conference: "Conference",
  report: "Report",
  review: "Under review",
};

/** The RSS category (plural); conference works take theirs from the subtype (lib/rss.ts workCategory). */
export const FEED_PLURAL: Readonly<Record<Exclude<WorkType, "conference">, string>> = {
  journal: "Journal articles",
  preprint: "Preprints",
  dissertation: "Dissertations",
  report: "Reports",
  review: "Under review",
};

/** Types that normally have a DOI, and a PMID (the admin's "no DOI yet" and "no PMID" badges). */
export const NEEDS_DOI: readonly string[] = ["journal", "review", "preprint", "conference"];
export const NEEDS_PMID: readonly string[] = ["journal", "review", "conference"];

/** A paper, not a talk, poster or report: what the home Works tile and the RSS feed list. */
export function isPaper(w: { type: string; subtype?: string | null }): boolean {
  return !["conference", "report"].includes(w.type) || w.subtype === "conference-proceeding";
}
