/**
 * "Link a work" / "Link a post" from the "/" menu: a fuzzy search of the admin's cached
 * works (title, DOI, PubMed ID) or posts (title, address). A pick inserts a plain Markdown
 * link, `[title](/works/…/)`, which the site already renders.
 */
import { useEffect, useId, useMemo, useRef, useState } from "preact/hooks";
import { listCached } from "../data";
import type { PostRec, WorkRec } from "../records";
import { Modal } from "../ui/Modal";
import { fuzzyScore } from "./slash";

export type LinkTarget = { title: string; url: string; extra: string };

const OPTS = {
  works: { sort: "-date", fields: "id,title,url,doi,pmid,date" },
  posts: { sort: "-date", fields: "id,title,url,lang,date" },
} as const;

/** The cached records of `kind` as link targets (records without an address are left out). */
export async function linkTargets(kind: "works" | "posts"): Promise<LinkTarget[]> {
  const recs: (WorkRec | PostRec)[] = await listCached(kind, { ...OPTS[kind] });
  return recs.filter((r) => r.url && !r.unpublish).map((r) => ({
    title: String(r.title || r.url),
    url: String(r.url),
    extra: kind === "works" && "doi" in r ? [r.doi, r.pmid].filter(Boolean).join(" ") : String(r.url),
  }));
}

/** Best matches first: title, then DOI / PubMed ID / address. */
export function searchTargets(all: LinkTarget[], q: string, max = 8): LinkTarget[] {
  if (!q.trim()) return all.slice(0, max);
  return all
    .map((t) => {
      const a = fuzzyScore(t.title, q);
      const b = fuzzyScore(t.extra, q);
      const s = a < 0 ? (b < 0 ? -1 : b + 0.5) : b < 0 ? a : Math.min(a, b + 0.5);
      return { t, s };
    })
    .filter((x) => x.s >= 0)
    .sort((x, y) => x.s - y.s)
    .slice(0, max)
    .map((x) => x.t);
}

export function LinkSearch(p: { kind: "works" | "posts"; onPick: (t: LinkTarget) => void; onClose: () => void }) {
  const id = useId();
  const [all, setAll] = useState<LinkTarget[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let alive = true;
    linkTargets(p.kind).then((t) => alive && setAll(t), (e) => alive && setErr(String(e?.message ?? e)));
    return () => { alive = false; };
  }, [p.kind]);
  const hits = useMemo(() => (all ? searchTargets(all, q) : []), [all, q]);
  useEffect(() => setAt(0), [q]);
  const what = p.kind === "works" ? "work" : "post";
  const onKey = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(hits.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (hits[at]) p.onPick(hits[at]); }
  };
  return (
    <Modal title={`Link a ${what}`} onCancel={p.onClose} class="we-link">
      <label class="label" for={`${id}-q`}>Search {p.kind}</label>
      <input ref={input} id={`${id}-q`} class="input" type="search" value={q} autoComplete="off"
        {...({ role: "combobox" } as Record<string, string>)} aria-autocomplete="list" aria-expanded={hits.length > 0} aria-controls={`${id}-list`}
        aria-activedescendant={hits[at] ? `${id}-o${at}` : undefined}
        placeholder={p.kind === "works" ? "Title, DOI or PubMed ID" : "Title or address"}
        onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} onKeyDown={onKey} />
      {err && <p class="error" role="alert">Could not load the {p.kind}: {err}</p>}
      {!all && !err && <p class="muted" role="status">Loading…</p>}
      <ul id={`${id}-list`} role="listbox" aria-label={`Matching ${p.kind}`} class="we-link-list">
        {hits.map((t, i) => (
          <li id={`${id}-o${i}`} role="option" aria-selected={i === at} class={i === at ? "on" : ""}
            onMouseDown={(e) => { e.preventDefault(); p.onPick(t); }}>
            <span class="we-link-t">{t.title}</span> <span class="muted">{t.url}</span>
          </li>
        ))}
      </ul>
      {all && !hits.length && <p class="muted" role="status">No {what} matches.</p>}
      <div class="modal-actions">
        <button type="button" class="btn btn-quiet" onClick={p.onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
