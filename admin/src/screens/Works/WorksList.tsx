/**
 * Works list (Round B): search (title, abstract, venue, topic tags, DOI), filters (type,
 * year, status, has DOI, has PubMed ID) and sort (date, title, last edited), kept in the hash.
 * Sorted by date, the list is grouped by year (newest first). Short title if set.
 * Badges "no DOI yet" and "no PMID" mark papers that miss an identifier (journal articles, reviews
 * and conference papers; preprints only for the DOI). Talks, posters, reports and theses get no badge.
 * Owner 2026-12-06: no strict type rule for conferences ("some conferences do have them"); a warning
 * that does not apply is dismissed on the Station page (dismissed_warnings).
 * The list loads only WORKS_FIELDS from the session cache (UX redesign Q1); gone works are hidden.
 */
import { Help } from "../../ui/Help";
import { filterWorks, WORKS_FIELDS, yearsOf } from "../../lists";
import { href, type Route } from "../../route";
import { STATUSES, statusOf } from "../../status";
import { StatusPill, LoadError } from "../../ui";
import { Duck } from "../../duck";
import { ListCount, ListFilters, useCachedList, useListQuery } from "../../ui/ListFilters";
import { TYPE_LABEL, WORK_TYPES } from "./doi";
import { doiError, pmidError } from "@site/lib/identifiers";
import { NEEDS_DOI, NEEDS_PMID } from "@site/lib/work-types";
import "./works.css";
import type { WorkRec } from "../../records";

/** The identifier badges for one work: missing (only where the type normally has one) or malformed. */
export function idBadges(w: WorkRec): string[] {
  const out: string[] = [];
  const doi = String(w.doi ?? "").trim();
  const pmid = String(w.pmid ?? "").trim();
  if (doi && doiError(doi)) out.push("check DOI");
  else if (!doi && NEEDS_DOI.includes(w.type)) out.push("no DOI yet");
  if (pmid && pmidError(pmid)) out.push("check PMID");
  else if (!pmid && NEEDS_PMID.includes(w.type)) out.push("no PMID");
  return out;
}

const HAS: [string, string][] = [["yes", "Has one"], ["no", "Missing"]];

function Row({ w }: { w: WorkRec }) {
  return (
    <li key={w.id}>
      <a href={href("works", w.id)}>
        <span class="w-main">
          <span class="w-title">{w.short_title || w.title || "(no title)"}</span>
          <span class="muted w-type">
            {TYPE_LABEL[w.type] ?? w.type}
            {w.venue ? ` · ${w.venue}` : ""}
            {idBadges(w).map((b) => <span key={b} class="id-badge">{b}</span>)}
          </span>
        </span>
        <StatusPill status={statusOf(w)} />
      </a>
    </li>
  );
}

export function WorksList({ route }: { route?: Route }) {
  const { recs: works, error, retry } = useCachedList("works", { sort: "-date,title", fields: WORKS_FIELDS });
  const [q, setQ] = useListQuery("works", route ?? { screen: "works", params: [] });

  const all = works ?? [];
  const shown = filterWorks(all, q);
  const byYear = !q.sort || q.sort === "date";
  const years = new Map<string, WorkRec[]>();
  if (byYear) {
    for (const w of shown) {
      const y = (w.date ?? "").slice(0, 4) || "No date";
      years.set(y, [...(years.get(y) ?? []), w]);
    }
  }

  return (
    <section class="screen" data-screen="works">
      <div class="row works-head">
        <h1>Works</h1>
        <a class="btn btn-main" href={href("works", "new")}>New work</a>
      </div>
      <Help id="works-list">A badge marks a paper with no DOI or PubMed ID.</Help>
      <ListFilters
        q={q} onChange={setQ} searchHint="Searches title, abstract, journal, topics and DOI."
        filters={[
          { key: "type", label: "Type", options: WORK_TYPES.map((t) => [t, TYPE_LABEL[t] ?? t]) },
          { key: "year", label: "Year", options: yearsOf(all).map((y) => [y, y]) },
          { key: "status", label: "Status", options: STATUSES.map((s) => [s, s]) },
          { key: "doi", label: "DOI", options: HAS },
          { key: "pmid", label: "PubMed ID", options: HAS },
        ]}
      />
      {error && <LoadError what="works" error={error} onRetry={retry} />}
      {works === null && !error && <p class="muted">Loading…</p>}
      {works !== null && <ListCount shown={shown.length} all={all.length} one="work" many="works" q={q} onChange={setQ} />}
      {works !== null && all.length === 0 && <p class="muted adm-empty"><Duck v="grad-cap" size={48} />No works.</p>}
      {byYear
        ? [...years].map(([y, ws]) => (
            <section key={y} class="works-year">
              <h2>{y}</h2>
              <ul class="list">{ws.map((w) => <Row w={w} />)}</ul>
            </section>
          ))
        : shown.length > 0 && <ul class="list works-flat">{shown.map((w) => <Row w={w} />)}</ul>}
    </section>
  );
}
