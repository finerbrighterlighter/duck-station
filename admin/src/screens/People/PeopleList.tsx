/**
 * People (researchers): search, ORCID, "Used in N works". Institutions are the second tab.
 * Both lists load only the fields they show from the session cache (UX redesign Q1);
 * gone people are hidden. The search lives in the hash: #/people?q=htun
 */
import { useMemo } from "preact/hooks";
import { PEOPLE_FIELDS, WORK_AUTHORS_FIELDS } from "../../lists";
import { href, type Route } from "../../route";
import { statusOf } from "../../status";
import { StatusPill, LoadError } from "../../ui";
import { ListCount, ListFilters, useCachedList, useListQuery } from "../../ui/ListFilters";
import { searchPeople, worksOf } from "./people";
import "../../forms/forms.css";
import type { WorkRec } from "../../records";

export function PeopleTabs({ on }: { on: "people" | "institutions" }) {
  return (
    <nav class="seg rf-tabs" aria-label="People and institutions">
      <a class="btn" aria-current={on === "people" ? "page" : undefined} href={href("people")}>People</a>
      <a class="btn" aria-current={on === "institutions" ? "page" : undefined} href={href("people", "institutions")}>Institutions</a>
    </nav>
  );
}

export function PeopleList({ route }: { route?: Route }) {
  const { recs: people, error: err, retry } = useCachedList("researchers", { sort: "name", fields: PEOPLE_FIELDS });
  const works: WorkRec[] = useCachedList("works", { fields: WORK_AUTHORS_FIELDS }).recs ?? [];
  const [q, setQ] = useListQuery("people", route ?? { screen: "people", params: [] });
  const shown = useMemo(() => searchPeople(q.q ?? "", people ?? []), [q.q, people]);
  return (
    <section class="screen" data-screen="people">
      <div class="row text-head">
        <h1>People</h1>
        <a class="btn btn-main" href={href("people", "new")}>New person</a>
      </div>
      <PeopleTabs on="people" />
      <ListFilters q={q} onChange={setQ} filters={[]} sort={false} searchHint="Words in the name, short name, ID or ORCID." />
      {err && <LoadError what="the people" error={err} onRetry={retry} />}
      {!people && !err && <p class="muted">Loading…</p>}
      {people && <ListCount shown={shown.length} all={people.length} one="person" many="people" q={q} onChange={setQ} />}
      {people && (
        <ul class="list ppl-list" aria-label="People">
          {shown.map((p) => {
            const n = worksOf(works, p.key).length;
            return (
              <li>
                <a href={href("people", p.id)}>
                  <span class="ppl-name">
                    <strong>{p.name || p.key || "(no name)"}</strong>{p.self && <span class="pill pill-live">you</span>}
                    <span class="muted"> {p.key}{p.orcid ? ` · ORCID ${p.orcid}` : ""} · {(p.affiliations ?? []).length.toLocaleString("en-US")} affiliations</span>
                  </span>
                  <span class="row ppl-meta">
                    <span class="muted">{n === 0 ? "Not in a work" : `Used in ${n.toLocaleString("en-US")} work${n === 1 ? "" : "s"}`}</span>
                    <StatusPill status={statusOf(p)} />
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
