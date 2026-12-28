/**
 * Posts list (Round B, UX redesign 2026-12-03): search (title, short title, summary,
 * address, tags; not the body, which the list does not load), filters (kind, language,
 * year, status) and sort (date as the site, title, last edited), kept in the hash.
 * A Burmese twin (lang mm, translation_of) shares its English post's row.
 * The list loads only POSTS_FIELDS from the session cache; gone posts are hidden.
 */
import { KIND_LABEL, when } from "@site/lib/posts";
import { filterPosts, pairTwins, POSTS_FIELDS, yearsOf } from "../../lists";
import { go, href, type Route } from "../../route";
import { STATUSES, statusOf } from "../../status";
import { StatusPill, LoadError } from "../../ui";
import { Duck } from "../../duck";
import { MmOffNote, useBurmeseLive } from "../../burmese";
import { ListCount, ListFilters, useCachedList, useListQuery } from "../../ui/ListFilters";
import type { PostRec } from "../../records";

const LANGS: Record<string, string> = { en: "English", mm: "Burmese" };

const MYANMAR = /[က-႟]/;

/**
 * Language words for the list. The Burmese archive posts have a record per site:
 * `lang: "mm"` (the /mm/ copy) and `lang: "en"` (the copy the English site lists,
 * Burmese text under /posts/). The English-site copy says so instead of "English".
 */
export function langLabel(r: PostRec): string {
  if (r.lang === "en" && MYANMAR.test(String(r.title ?? ""))) return "Burmese text on the English site";
  return LANGS[r.lang] ?? r.lang;
}

/** Newest first by the site's date (archive posts at 2018). */
export function sortPosts(recs: PostRec[]): PostRec[] {
  return filterPosts(recs, {});
}

const meta = (r: PostRec) =>
  [KIND_LABEL[r.kind as keyof typeof KIND_LABEL] ?? "Post", langLabel(r), when(r as any), r.private ? "Private" : ""]
    .filter(Boolean).join(" · ");

export function PostsList({ route }: { route?: Route }) {
  const { recs, error, retry } = useCachedList("posts", { sort: "-date", fields: POSTS_FIELDS });
  const [q, setQ] = useListQuery("posts", route ?? { screen: "posts", params: [] });
  const mmLive = useBurmeseLive();

  const all = recs ?? [];
  const shown = filterPosts(all, q);
  const rows = pairTwins(shown, all);
  return (
    <section class="screen posts-list" data-screen="posts">
      <div class="row pl-head">
        <h1>Posts</h1>
        <button type="button" class="btn btn-main" onClick={() => go("posts", "new")}>New post</button>
      </div>
      <ListFilters
        q={q} onChange={setQ}
        searchHint="Searches titles, summary, address and tags, not the post text."
        filters={[
          { key: "kind", label: "Type", options: Object.entries(KIND_LABEL) },
          { key: "lang", label: "Language", options: Object.entries(LANGS) },
          { key: "year", label: "Year", options: yearsOf(all).map((y) => [y, y]) },
          { key: "status", label: "Status", options: STATUSES.map((s) => [s, s]) },
        ]}
      />
      {error && <LoadError what="the posts" error={error} onRetry={retry} />}
      {recs === null && !error && <p class="muted">Loading…</p>}
      {recs !== null && (
        <>
          <ListCount shown={shown.length} all={all.length} one="post" many="posts" q={q} onChange={setQ} />
          {all.length === 0 && <p class="muted adm-empty"><Duck v="writer" size={48} />No posts.</p>}
          <ul class="list pl-list">
            {rows.map(({ main, twins }) => (
              <li key={main.id} class={twins.length ? "pl-pair" : undefined}>
                <a href={href("posts", main.id)}>
                  <span class="pl-main">
                    <strong class="pl-title" lang={main.lang === "mm" ? "my" : undefined}>{main.title || "Untitled"}</strong>
                    <small class="muted">{meta(main)}</small>
                  </span>
                  <StatusPill status={statusOf(main)} />
                </a>
                {twins.map((t) => (
                  <a key={t.id} class="pl-twin" href={href("posts", t.id)}>
                    <span class="pl-main">
                      <span class="pl-twin-k muted">Burmese version</span>
                      <strong class="pl-title" lang="my">{t.title || "Untitled"}</strong>
                      <MmOffNote on={mmLive} inline />
                    </span>
                    <StatusPill status={statusOf(t)} />
                  </a>
                ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
