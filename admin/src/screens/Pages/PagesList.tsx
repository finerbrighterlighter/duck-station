/**
 * Pages: the site's own pages, each with its Burmese twin, then the protected documents.
 * The list loads only PAGES_FIELDS from the session cache (UX redesign Q1); gone pages
 * are hidden. The search (title and address) lives in the hash: #/pages?q=blood
 */
import { matchesText, PAGES_FIELDS } from "../../lists";
import { href, type Route } from "../../route";
import { statusOf } from "../../status";
import type { PageRec } from "../../records";
import { StatusPill, LoadError } from "../../ui";
import { MmOffNote, useBurmeseLive } from "../../burmese";
import { ListCount, ListFilters, useCachedList, useListQuery } from "../../ui/ListFilters";
import { pageGroups, type PageRow } from "./pages";
import "../../forms/forms.css";

const hit = (r: PageRec | undefined, q: string | undefined) => !!r && matchesText({ ...r, title: `${r.title ?? ""} ${r.url ?? ""}` }, q);

export function PagesList({ route }: { route?: Route }) {
  const { recs, error, retry } = useCachedList("pages", { sort: "url", fields: PAGES_FIELDS });
  const [q, setQ] = useListQuery("pages", route ?? { screen: "pages", params: [] });
  const g = recs ? pageGroups(recs) : null;
  const keep = (rows: PageRow[]) => rows.filter((x) => hit(x.rec, q.q) || hit(x.twin, q.q));
  const main = g ? keep(g.main) : [];
  const docs = g ? keep(g.documents) : [];
  const other = g ? g.other.filter((r) => hit(r, q.q)) : [];
  const count = (rows: PageRow[]) => rows.reduce((n, x) => n + 1 + (x.twin ? 1 : 0), 0);
  return (
    <section class="screen" data-screen="pages">
      <div class="row text-head">
        <h1>Pages</h1>
        <a class="btn btn-quiet" href={href("text", "pages")}>Advanced</a>
      </div>
      <ListFilters q={q} onChange={setQ} filters={[]} sort={false} searchHint="Words in the title or the address." />
      {error && <LoadError what="the pages" error={error} onRetry={retry} />}
      {!g && !error && <p class="muted">Loading…</p>}
      {g && recs && (
        <>
          <ListCount shown={count(main) + count(docs) + other.length} all={recs.length} one="page" many="pages" q={q} onChange={setQ} />
          {main.length > 0 && <Rows title="Site pages" rows={main} />}
          {docs.length > 0 && <Rows title="Protected documents (/general/)" rows={docs} />}
          {other.length > 0 && <Rows title="Other" rows={other.map((rec) => ({ rec }))} />}
        </>
      )}
    </section>
  );
}

function Rows({ title, rows }: { title: string; rows: PageRow[] }) {
  const mmLive = useBurmeseLive();
  return (
    <section class="pl-sec">
      <h2>{title}</h2>
      <ul class="list" aria-label={title}>
        {rows.map(({ rec, twin }) => (
          <li class="pl-pair" key={rec.id}>
            <a href={href("pages", rec.id)}>
              <span><strong>{rec.title || rec.url}</strong> <code class="muted">{rec.url}</code></span>
              <StatusPill status={statusOf(rec)} />
            </a>
            {twin && (
              <a class="pl-twin" href={href("pages", twin.id)}>
                <span><span class="muted pl-twin-k">Burmese · </span><span lang="my">{twin.title || twin.url}</span> <code class="muted">{twin.url}</code> <MmOffNote on={mmLive} inline /></span>
                <StatusPill status={statusOf(twin)} />
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
