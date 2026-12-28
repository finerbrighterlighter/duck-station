/** One saved change on the Publish screen: what it is, what changed, why it is ticked, and Discard. */
import { useState } from "preact/hooks";
import type { PendingItem } from "../../data";
import { changedFields } from "../../live";
import { href } from "../../route";
import { StatusPill } from "../../ui";

export { changedFields };

const NOUN: Record<string, string> = {
  works: "Work", posts: "Post", pages: "Page", cv_entries: "CV entry", tiles: "Tile", files: "File",
  redirects: "Redirect", blood_centres: "Blood centre", institutions: "Institution",
  researchers: "Person", profile: "Profile", settings: "Settings",
};

export function title(item: PendingItem): string {
  return `${NOUN[item.coll] ?? item.coll}: ${item.label}`;
}

function summary(item: PendingItem): string {
  if (item.status === "Leaving") return "Leaves the site";
  if (item.status === "New") return "Not live yet";
  const keys = changedFields(item.rec);
  return keys.length ? `Changed: ${keys.join(", ")}` : "No field differs from the live version";
}

export function editHref(coll: string, id: string): string {
  if (coll === "posts") return href("posts", id);
  if (coll === "works") return href("works", id);
  if (coll === "tiles") return href("home", "tile", id);
  if (coll === "pages") return href("pages", id);
  if (coll === "blood_centres") return href("pages", "centre", id);
  if (coll === "cv_entries") return href("cv", id);
  if (coll === "researchers") return href("people", id);
  if (coll === "institutions") return href("people", "institution", id);
  if (coll === "redirects") return href("settings", "redirect", id);
  if (coll === "profile") return href("settings", "profile");
  if (coll === "settings") return href("settings");
  return href("text", coll, id);
}

export function ChangeRow(p: {
  item: PendingItem; busy: boolean; onDiscard: (item: PendingItem) => Promise<void>;
  selected?: boolean; onSelect?: (on: boolean) => void; note?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const t = title(p.item);
  const discardNote = p.item.status === "New" ? "This deletes the new item." : "The live version comes back.";
  return (
    <li class="chg">
      {p.onSelect && (
        <input
          type="checkbox" class="chg-pick" checked={Boolean(p.selected)} disabled={p.busy}
          aria-label={`Publish ${t}`} onChange={(e) => p.onSelect!((e.target as HTMLInputElement).checked)}
        />
      )}
      <div class="chg-main">
        <a class="chg-title" href={editHref(p.item.coll, p.item.rec.id)}>{t}</a>
        <span class="chg-meta">
          <StatusPill status={p.item.status} />
          <small>{summary(p.item)}</small>
        </span>
        {p.note && <small class="chg-note">{p.note}</small>}
      </div>
      <div class="chg-side">
        {!asking ? (
          <button type="button" class="btn btn-quiet" aria-label={`Discard ${t}`} disabled={p.busy} onClick={() => setAsking(true)}>
            Discard
          </button>
        ) : (
          <span class="row chg-ask" role="group" aria-label={`Discard ${t}?`}>
            <span class="muted">{discardNote}</span>
            <button type="button" class="btn btn-quiet" disabled={working} onClick={() => setAsking(false)}>Cancel</button>
            <button
              type="button" class="btn btn-danger" disabled={working || p.busy}
              onClick={async () => {
                setWorking(true);
                try { await p.onDiscard(p.item); } finally { setWorking(false); setAsking(false); }
              }}
            >
              Yes, discard
            </button>
          </span>
        )}
      </div>
    </li>
  );
}
