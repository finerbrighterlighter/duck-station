/**
 * Quick Jump dialog (Admin overhaul, 2026-12-27): native <dialog>, Cmd/Ctrl+K or TopBar "Find".
 * Searches every screen, Settings tab, quick action, and content item in one place.
 */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { listCached } from "../data";
import type { PageRec, PostRec, ResearcherRec, TileRec, WorkRec } from "../records";
import { Modal } from "./Modal";
import { contentJumpItems, matchJump, staticJumpItems, type JumpContent, type JumpItem } from "./jump";

const POST_FIELDS = "id,title,short_title,url,lang,pending,unpublish,published.title";
const WORK_FIELDS = "id,title,short_title,doi,type,pending,unpublish,published.title";
const PAGE_FIELDS = "id,title,url,pending,unpublish,published.title";
const TILE_FIELDS = "id,type,layout_name,settings,pending,unpublish,published.type";
const PEOPLE_FIELDS = "id,name,key,pending,unpublish,published.name";

export function QuickJump({ open, count, onClose }: { open: boolean; count: number; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [idx, setIdx] = useState(0);
  const [content, setContent] = useState<JumpContent>({});
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIdx(0);
    setTimeout(() => inputRef.current?.focus(), 0);
    let alive = true;
    setLoading(true);
    Promise.all([
      listCached("posts", { sort: "-date", fields: POST_FIELDS }).catch((): PostRec[] => []),
      listCached("works", { sort: "-date", fields: WORK_FIELDS }).catch((): WorkRec[] => []),
      listCached("pages", { sort: "url", fields: PAGE_FIELDS }).catch((): PageRec[] => []),
      listCached("tiles", { sort: "position", fields: TILE_FIELDS }).catch((): TileRec[] => []),
      listCached("researchers", { sort: "name", fields: PEOPLE_FIELDS }).catch((): ResearcherRec[] => []),
    ]).then(([posts, works, pages, tiles, people]) => {
      if (!alive) return;
      setContent({ posts, works, pages, tiles, people });
      setLoading(false);
    });
    return () => { alive = false; };
  }, [open]);

  const all = useMemo(() => [...staticJumpItems(count), ...contentJumpItems(content)], [count, content]);
  const hits = useMemo(() => matchJump(all, query), [all, query]);

  useEffect(() => {
    if (idx >= hits.length) setIdx(0);
  }, [hits.length, idx]);

  const jumpTo = (item: JumpItem) => {
    onClose();
    location.hash = item.to;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (hits.length) setIdx((i) => (i + 1) % hits.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (hits.length) setIdx((i) => (i - 1 + hits.length) % hits.length);
    } else if (e.key === "Enter" && hits[idx]) {
      e.preventDefault();
      jumpTo(hits[idx]);
    }
  };

  if (!open) return null;

  return (
    <Modal
      title="Find"
      onCancel={onClose}
      light
      focus="#qj-input"
      class="qj-modal"
      head={<button type="button" class="btn btn-quiet" onClick={onClose}>Close</button>}
    >
      <div class="qj" onKeyDown={onKeyDown}>
        <label class="sr" htmlFor="qj-input">Find a screen, setting or item</label>
        <input
          ref={inputRef}
          id="qj-input"
          class="input qj-input"
          type="search"
          value={query}
          placeholder="Jump to a screen, setting or item…"
          autoComplete="off"
          aria-controls="qj-list"
          aria-activedescendant={hits[idx] ? `qj-opt-${idx}` : undefined}
          onInput={(e) => { setQuery((e.target as HTMLInputElement).value); setIdx(0); }}
        />
        <p class="muted qj-meta" role="status" aria-live="polite">
          {loading ? "Loading items…" : `${hits.length.toLocaleString("en-US")} ${hits.length === 1 ? "result" : "results"}`}
        </p>
        {hits.length === 0 ? (
          <div class="qj-empty">
            <p>Nothing matched "{query}".</p>
            <button type="button" class="btn" onClick={() => { setQuery(""); inputRef.current?.focus(); }}>Clear search</button>
          </div>
        ) : (
          <ul id="qj-list" class="qj-list" role="listbox" aria-label="Results">
            {hits.map((item, i) => (
              <li key={item.id} id={`qj-opt-${i}`} role="option" aria-selected={i === idx}>
                <button
                  type="button"
                  class={`qj-row${i === idx ? " on" : ""}`}
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => jumpTo(item)}
                >
                  <span class="qj-main">
                    <span class="qj-title">{item.title}</span>
                    <span class="qj-detail">{item.detail}</span>
                  </span>
                  <span class="qj-tag">{item.status || item.group}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
