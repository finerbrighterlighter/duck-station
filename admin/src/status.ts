/**
 * Status words, used on every screen (UX redesign Q4, 2026-12-03):
 *
 *   New      never live (published = null, pending)
 *   Changed  live, with edits that are not live yet (pending)
 *   Live     live, nothing waits
 *   Leaving  removed at the next publish (unpublish)
 *
 * A chip shows only when the state is not Live (ui/StatusPill.tsx).
 * A record whose removal went live (published = null, not pending, not unpublish) is
 * "gone": the publish deletes it after the swap (py/htb/publish/run.py, version history
 * kept in `versions`), and until then the admin hides it from the board and the lists.
 */
import type { Rec } from "./records";

export type { Rec } from "./records";

export type Status = "New" | "Changed" | "Live" | "Leaving";

export const STATUSES: Status[] = ["New", "Changed", "Live", "Leaving"];

/** One short line per status, for hints and the guide. */
export const STATUS_HINT: Record<Status, string> = {
  New: "Not live yet.",
  Changed: "Live, with changes.",
  Live: "Live.",
  Leaving: "Leaves the site when you publish.",
};

export function statusOf(r: Rec): Status {
  if (r.unpublish) return "Leaving";
  if (r.published == null) return "New";
  return r.pending ? "Changed" : "Live";
}

/** A published removal that already went live: hidden everywhere in the admin. */
export function isGone(r: Rec): boolean {
  return r.published == null && !r.pending && !r.unpublish;
}

/** The records the admin shows (gone ones left out). */
export function visible<T extends Rec>(recs: T[]): T[] {
  return recs.filter((r) => !isGone(r));
}
