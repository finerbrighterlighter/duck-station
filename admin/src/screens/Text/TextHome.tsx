/**
 * Text home: pick a collection, then a record (label + status). "New record"
 * opens an empty template of the collection's editable fields.
 */
import { useEffect, useState } from "preact/hooks";
import { labelOf, list } from "../../data";
import { statusOf } from "../../status";
import type { CollName, Rec } from "../../records";
import { href } from "../../route";
import { StatusPill, LoadError } from "../../ui";
import { COLLECTIONS, SINGLETONS } from "./yamlRecord";
import "./text.css";

/** List order per collection (as the site shows them). */
const SORT: Record<string, string> = {
  pages: "url", cv_entries: "section,order", tiles: "position", works: "-date", posts: "-date",
  redirects: "from", profile: "created", settings: "created",
};

export function CollectionPicker() {
  return (
    <section class="screen" data-screen="text">
      <h1>Advanced</h1>
      <p class="muted">Edit any item as YAML or Markdown.</p>
      <ul class="text-colls">
        {COLLECTIONS.map((c) => (
          <li><a class="btn btn-quiet" href={href("text", c.coll)}>{c.label}</a></li>
        ))}
      </ul>
    </section>
  );
}

export function RecordList({ coll }: { coll: CollName }) {
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [round, setRound] = useState(0);
  const label = COLLECTIONS.find((c) => c.coll === coll)?.label ?? coll;

  useEffect(() => {
    setRecs(null);
    setErr("");
    list(coll, { sort: SORT[coll] ?? "name" }).then(setRecs, (e) => setErr(String(e?.message ?? e)));
  }, [coll, round]);

  const shown = (recs ?? []).filter((r) => !q || labelOf(coll, r).toLowerCase().includes(q.toLowerCase()));
  return (
    <section class="screen" data-screen="text">
      <p class="muted"><a class="back" href={href("text")}>← Advanced</a></p>
      <div class="row text-head">
        <h1>{label}</h1>
        {!SINGLETONS.includes(coll) && <a class="btn btn-main" href={href("text", coll, "new")}>New item</a>}
      </div>
      {err && <LoadError what="the list" error={err} onRetry={() => setRound((n) => n + 1)} />}
      {recs && recs.length > 8 && (
        <div class="field">
          <label class="label" for="text-filter">Find</label>
          <input id="text-filter" class="input" type="search" value={q} onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />
        </div>
      )}
      {!recs && !err && <p class="muted">Loading…</p>}
      {recs && (
        <ul class="list" aria-label={`${label} items`}>
          {shown.map((r) => (
            <li>
              <a href={href("text", coll, r.id)}>
                <span>{labelOf(coll, r)}</span>
                <StatusPill status={statusOf(r)} />
              </a>
            </li>
          ))}
          {shown.length === 0 && <li class="muted" style="padding:10px 12px">No items.</li>}
        </ul>
      )}
    </section>
  );
}

export default function TextHome({ coll }: { coll?: CollName }) {
  return coll ? <RecordList coll={coll} /> : <CollectionPicker />;
}
