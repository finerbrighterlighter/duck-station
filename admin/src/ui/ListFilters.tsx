/**
 * Search box and a "Filters (n)" disclosure for a list (Round B, item 2; UX redesign
 * 2026-12-03). The values live in the hash (route.ts setQuery), so a reload keeps them.
 * The filter selects and the sort sit behind one button; n is the number of filters in
 * use. "Clear filters" inside keeps the search and the sort.
 *
 *   const [q, setQ] = useListQuery("posts", route);
 *   <ListFilters q={q} onChange={setQ} filters={[{key: "kind", label: "Kind", options: […]}]} />
 */
import { useEffect, useId, useState } from "preact/hooks";
import { listCached, onCacheUpdate, peekCached, type ListOpts } from "../data";
import { filterCount, SORTS, type ListQuery } from "../lists";
import { visible } from "../status";
import type { CollName, Records } from "../records";
import { setQuery, type Route, type Screen } from "../route";
import { Field } from "./Field";
import "./lists.css";

/**
 * A list from the session cache (data.ts listCached), gone records left out. A revisit
 * opens at once from memory (no "Loading…") and asks the server again in the background,
 * so a change made elsewhere (the CLI, another device) shows up a moment later. A write
 * through data.ts updates the copy in place.
 *   const { recs, error } = useCachedList("posts", { sort: "-date", fields: POSTS_FIELDS });
 */
export function useCachedList<C extends CollName>(coll: C, opts: ListOpts): { recs: Records[C][] | null; error: string; retry: () => void } {
  const key = JSON.stringify(opts);
  const [recs, setRecs] = useState<Records[C][] | null>(() => { const c = peekCached(coll, opts); return c ? visible(c) : null; });
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    listCached(coll, opts, 0).then((r) => { if (live) { setRecs(visible(r)); setError(""); } }, (e) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    const off = onCacheUpdate((c) => {
      const now = c === coll ? peekCached(coll, opts) : undefined;
      if (live && now) setRecs(visible(now));
    });
    return () => { live = false; off(); };
  }, [coll, key, round]);
  return { recs, error, retry: () => setRound((n) => n + 1) };
}

export type FilterSpec = { key: string; label: string; options: [string, string][] };

export function useListQuery(screen: Screen, route: Route): [ListQuery, (q: ListQuery) => void] {
  const [q, setQ] = useState<ListQuery>(() => route.query ?? {});
  const fromRoute = JSON.stringify(route.query ?? {});
  useEffect(() => setQ(route.query ?? {}), [fromRoute]); // a link with other filters (e.g. from Station)
  const update = (next: ListQuery) => {
    const clean: ListQuery = {};
    for (const [k, v] of Object.entries(next)) if (v) clean[k] = v;
    setQ(clean);
    setQuery(screen, clean);
  };
  return [q, update];
}

export function ListFilters(p: {
  q: ListQuery;
  onChange: (q: ListQuery) => void;
  filters: FilterSpec[];
  searchHint: string;
  /** false: no sort select (the list has one fixed order) */
  sort?: boolean;
}) {
  const id = useId();
  const set = (k: string, v: string) => p.onChange({ ...p.q, [k]: v });
  const n = filterCount(p.q);
  const [open, setOpen] = useState(n > 0);
  const clear = () => {
    const keep: ListQuery = {};
    if (p.q.q) keep.q = p.q.q;
    if (p.q.sort) keep.sort = p.q.sort;
    p.onChange(keep);
  };
  const hasPanel = p.filters.length > 0 || p.sort !== false;
  return (
    <div class="lf" role="search">
      <div class="lf-search">
        <Field label="Search" type="search" value={p.q.q ?? ""} onInput={(v) => set("q", v)} hint={p.searchHint} />
      </div>
      {hasPanel && (
        <button type="button" class="btn btn-quiet lf-toggle" aria-expanded={open} aria-controls={`${id}-f`} onClick={() => setOpen(!open)}>
          {p.filters.length ? `Filters (${n})` : "Sort"}
          <span aria-hidden="true" class="lf-caret">{open ? "▲" : "▼"}</span>
        </button>
      )}
      {hasPanel && open && (
        <div class="lf-panel" id={`${id}-f`}>
          <div class="lf-grid">
            {p.filters.map((f) => (
              <Field label={f.label} key={f.key}>
                {(fid) => (
                  <select id={fid} class="input" value={p.q[f.key] ?? ""} onChange={(e) => set(f.key, (e.currentTarget as HTMLSelectElement).value)}>
                    <option value="">All</option>
                    {f.options.map(([v, l]) => <option value={v}>{l}</option>)}
                  </select>
                )}
              </Field>
            ))}
            {p.sort !== false && (
              <Field label="Sort">
                {(fid) => (
                  <select id={fid} class="input" value={p.q.sort ?? "date"} onChange={(e) => { const v = (e.currentTarget as HTMLSelectElement).value; set("sort", v === "date" ? "" : v); }}>
                    {SORTS.map((s) => <option value={s.key}>{s.label}</option>)}
                  </select>
                )}
              </Field>
            )}
          </div>
          {n > 0 && <button type="button" class="btn btn-quiet lf-clear" onClick={clear}>Clear filters</button>}
        </div>
      )}
    </div>
  );
}

/** The line under the filters: "3 of 41 posts", and a way out when nothing matches. */
export function ListCount(p: { shown: number; all: number; one: string; many: string; q: ListQuery; onChange: (q: ListQuery) => void }) {
  const busy = Object.keys(p.q).some((k) => k !== "sort" && p.q[k]);
  const fmt = (x: number) => x.toLocaleString("en-US");
  return (
    <>
      <p class="muted lf-count" role="status">{fmt(p.shown)} of {fmt(p.all)} {p.all === 1 ? p.one : p.many}</p>
      {p.shown === 0 && p.all > 0 && busy && (
        <p class="muted lf-none">
          {p.q.q ? `No ${p.many} match “${p.q.q}”.` : `No ${p.many} match these filters.`}{" "}
          <button type="button" class="btn btn-quiet btn-inline" onClick={() => p.onChange(p.q.sort ? { sort: p.q.sort } : {})}>Clear search and filters</button>
        </p>
      )}
    </>
  );
}
