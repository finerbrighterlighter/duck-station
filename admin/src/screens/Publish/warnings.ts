/**
 * Publish warnings: things the owner may want to fix before a publish. They never
 * block the Publish button and never fail a publish.
 *
 *   publishWarnings({ works, researchers, posts, uploading })
 *     → ["Work “Title”: Nobody Smith has no affiliation for this work.", ...]
 *
 * Add a new warning kind as one more function below and one more line in publishWarningItems.
 * Inputs are the working copies (what the next publish shows); absent inputs give no warnings.
 * Each warning has a stable key (source:record:kind, dismiss.ts) so the owner can dismiss it;
 * the `...Warnings` functions return the texts only.
 */
import type { PostRec, ResearcherRec, WorkRec } from "../../records";
import { authorParts, personOf, type AuthorEntry } from "@site/lib/people";
import { doiError, pmidError } from "@site/lib/identifiers";
import { warnKey, type Keyed } from "../../dismiss";

const texts = (xs: Keyed[]) => xs.map((x) => x.text);

export type WarningInput = {
  works?: WorkRec[];
  researchers?: ResearcherRec[];
  posts?: PostRec[];
  /** image uploads running in a post editor now (ui/safety.tsx uploadsRunning) */
  uploading?: number;
};

/**
 * Authors with no affiliation ticked, in works that the next publish puts live
 * (saved changes and drafts; works marked for removal are left out). Some preprints
 * have no affiliation, so this is a warning, never a failure.
 */
export function affiliationItems(works: WorkRec[], researchers: ResearcherRec[]): Keyed[] {
  const byKey = new Map(researchers.map((r) => [String(r.key ?? ""), r]));
  const out: Keyed[] = [];
  for (const w of works) {
    if (!w.pending || w.unpublish) continue;
    for (const a of w.authors ?? []) {
      if (authorParts(a, byKey).affiliations.length) continue;
      const key = personOf(a);
      out.push({ key: warnKey("works", w.id, "no-affiliation", key),
        text: `Work “${w.title || w.url}”: ${byKey.get(key)?.name || key} has no affiliation for this work.` });
    }
  }
  return out;
}
export const affiliationWarnings = (works: WorkRec[], researchers: ResearcherRec[]) => texts(affiliationItems(works, researchers));

/**
 * A malformed DOI or PubMed ID in a work that the next publish puts live. A work without
 * a DOI or PubMed ID is fine: the owner may add a paper before its DOI is live.
 */
export function identifierItems(works: WorkRec[]): Keyed[] {
  const out: Keyed[] = [];
  for (const w of works) {
    if (!w.pending || w.unpublish) continue;
    const name = w.title || w.url;
    if (doiError(w.doi)) out.push({ key: warnKey("works", w.id, "bad-doi"), text: `Work “${name}”: the DOI “${w.doi}” looks wrong. ${doiError(w.doi)}` });
    if (pmidError(w.pmid)) out.push({ key: warnKey("works", w.id, "bad-pmid"), text: `Work “${name}”: the PubMed ID “${w.pmid}” looks wrong. ${pmidError(w.pmid)}` });
  }
  return out;
}
export const identifierWarnings = (works: WorkRec[]) => texts(identifierItems(works));

/**
 * Image uploads that did not finish (Writing Phase 1): an upload running now, or a post
 * whose saved text still has an "Uploading…" placeholder (`![Uploading…](pending-3)`).
 */
export function uploadItems(posts: PostRec[], uploading = 0): Keyed[] {
  const out: Keyed[] = [];
  if (uploading > 0) out.push({ key: warnKey("uploads", "now", "running"), text: uploading === 1 ? "An image is still uploading in a post. Wait for it, then publish." : `${uploading} images are still uploading in a post. Wait for them, then publish.` });
  for (const p of posts) {
    if (p.unpublish || !/!\[[^\]]*\]\(pending-\d+\)/.test(String(p.body ?? ""))) continue;
    out.push({ key: warnKey("posts", p.id, "upload-unfinished"), text: `Post “${p.title || p.url}”: an image upload did not finish. Delete its “Uploading…” line, or add the image again.` });
  }
  return out;
}
export const uploadWarnings = (posts: PostRec[], uploading = 0) => texts(uploadItems(posts, uploading));

export function publishWarningItems(input: WarningInput): Keyed[] {
  return [
    ...(input.works && input.researchers ? affiliationItems(input.works, input.researchers) : []),
    ...(input.works ? identifierItems(input.works) : []),
    ...(input.posts || input.uploading ? uploadItems(input.posts ?? [], input.uploading) : []),
  ];
}
export const publishWarnings = (input: WarningInput) => texts(publishWarningItems(input));
