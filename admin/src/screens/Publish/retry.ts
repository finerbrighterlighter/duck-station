/**
 * "Nothing changed since the last failed publish" (owner-efficiency plan A7, 2026-12-05).
 * A publish that failed a check fails the same way again when neither the code nor the
 * records changed. The Publish screen warns before such a retry; the button still works.
 *
 * Same code:    the failed row's `commit` equals the git HEAD now (GET /api/station `head`).
 * Same records: the ticked changes are the failed row's `changes` (same ids), and each has
 *               the `updated` stamp the row stored (py/htb/publish/run.py collect).
 * Only a failed check (or a refused selection) counts: a failure in the build, the CV, the
 * upload, the commit, the swap or the lock may pass on a retry, and so may a check that
 * timed out or crashed. No warning either when a stamp, the commit or HEAD is unknown.
 */
import type { PendingItem } from "../../data";
import type { PublishRec } from "../../records";

/** Steps whose failure repeats when nothing changed (py/htb/publish/checks.py and the --only refusal). */
const REPEATS = new Set(["urls", "pdfs", "burmese", "headers", "layout", "a11y", "only"]);
/** Check messages of a run that broke rather than found a problem. */
const BROKE = /timed out|crashed|pa11y failed/i;

type Change = { id?: string; updated?: string };

/** The failed publish row `last` would fail the same way for the ticked `picked` changes, at git `head`. */
export function sameAsLastFailure(last: PublishRec | null, head: string | undefined, picked: PendingItem[]): boolean {
  if (!last || !last.finished || last.ok) return false;
  if (last.kind && last.kind !== "publish") return false;
  if (!REPEATS.has(String(last.step || ""))) return false;
  const checks = (last.checks ?? {}) as Record<string, unknown>;
  const lines = Object.values(checks).flatMap((m) => (Array.isArray(m) ? m.map(String) : []));
  if (lines.some((l) => BROKE.test(l))) return false;
  if (!head || !last.commit || last.commit !== head) return false;
  const before: Change[] = Array.isArray(last.changes) ? last.changes : [];
  if (!before.length || before.length !== picked.length) return false;
  const stamps = new Map(before.map((c) => [String(c.id ?? ""), c.updated]));
  return picked.every((it) => {
    const was = stamps.get(String(it.rec.id));
    return !!was && was === it.rec.updated;
  });
}

/** The first failure line of a publishes row ("Tile layout: 390px: 1 hole(s) ..."), or "". */
export function firstFailure(last: PublishRec | null, names: Record<string, string>): string {
  const checks = (last?.checks ?? {}) as Record<string, unknown>;
  for (const [name, msgs] of Object.entries(checks)) {
    if (name === "warnings" || name === "skipped" || !Array.isArray(msgs) || !msgs.length) continue;
    return `${names[name] ?? name}: ${String(msgs[0])}`;
  }
  return "";
}
