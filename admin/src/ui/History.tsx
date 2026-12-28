/**
 * History panel (Round B, item 3), one per editor (post, work, tile, text record):
 *
 *   <History coll="posts" rec={rec} onRestore={(fields) => …normal save…} />
 *
 * Lists the published versions of the record, newest first, each with its date and a
 * field diff against the current editable state (the stored record, not unsaved typing).
 * "Restore this version" hands the differing fields to `onRestore`: the editor puts them
 * in its form and its autosave stores them (conflict check included, Undo on the save line).
 * A restore is a pending change; the live site changes only at Publish.
 */
import { useState } from "preact/hooks";
import { listVersions, restoreFields, versionDiff, type Version } from "../history";
import type { Rec } from "../status";
import { ask } from "./ask";
import { fmtDayTime } from "./date";

const KIND: Record<string, string> = {
  publish: "Published",
  initial: "Live before history began",
  removed: "Last version before it left the site",
};

export function History(p: { coll: string; rec: Rec | null; onRestore: (fields: Record<string, unknown>) => Promise<unknown> | void; busy?: boolean }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  if (!p.rec) return null;
  const rec = p.rec;

  const load = async () => {
    try {
      setVersions(await listVersions(p.coll, rec.id));
      setError("");
    } catch (e) {
      setError(`Could not load the history: ${(e as Error)?.message ?? e}`);
    }
  };
  const toggle = () => {
    if (!open && versions === null) void load();
    setOpen(!open);
  };

  const restore = async (v: Version) => {
    const fields = restoreFields(p.coll, v.snapshot ?? {}, rec);
    const n = Object.keys(fields).length;
    if (!n) return;
    if (!(await ask({
      title: `Restore the version from ${fmtDayTime(v.published_at || v.created)}?`,
      body: `${n} ${n === 1 ? "field changes" : "fields change"} (${Object.keys(fields).join(", ")}). ` + "The form saves them as a change. Undo takes it back.",
      yes: "Restore",
    }))) return;
    setWorking(true);
    try {
      await p.onRestore(fields);
    } finally {
      setWorking(false);
    }
  };

  return (
    <section class="history" aria-label="Version history">
      <button type="button" class="btn btn-quiet" aria-expanded={open} onClick={toggle}>
        {open ? "Hide history" : "History"}
      </button>
      {open && (
        <div class="history-body">
          {error && <p class="error" role="alert">{error}</p>}
          {versions === null && !error && <p class="muted">Loading…</p>}
          {versions !== null && versions.length === 0 && (
            <p class="muted">No versions yet.</p>
          )}
          {versions !== null && versions.length > 0 && (
            <ol class="history-list">
              {versions.map((v, i) => {
                const diff = versionDiff(p.coll, v.snapshot ?? {}, rec);
                const isOpen = shown === v.id;
                return (
                  <li key={v.id} class="history-item">
                    <p>
                      <strong>{fmtDayTime(v.published_at || v.created)}</strong>
                      {i === 0 && <span class="pill pill-live">Latest</span>}
                      <br />
                      <span class="muted">{KIND[v.kind] ?? "Published"} · {diff.length === 0 ? "same as now" : `${diff.length} ${diff.length === 1 ? "field differs" : "fields differ"} from now`}</span>
                    </p>
                    {diff.length > 0 && (
                      <div class="row">
                        <button type="button" class="btn btn-quiet" aria-expanded={isOpen} onClick={() => setShown(isOpen ? null : v.id)}>
                          {isOpen ? "Hide differences" : "Show differences"}
                        </button>
                        <button type="button" class="btn btn-navy" disabled={working || p.busy} onClick={() => void restore(v)}>
                          Restore this version
                        </button>
                      </div>
                    )}
                    {isOpen && (
                      <table class="conflict-table history-diff">
                        <caption class="sr">Differences between this version and now</caption>
                        <thead><tr><th scope="col">Field</th><th scope="col">This version</th><th scope="col">Now</th></tr></thead>
                        <tbody>
                          {diff.map((d) => (
                            <tr key={d.key}>
                              <th scope="row">{d.key}</th>
                              <td class="hd-then">{d.then || <em>empty</em>}</td>
                              <td class="hd-now">{d.now || <em>empty</em>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <p class="hint">“Now” is the saved form. Restore saves a version as a change.</p>
        </div>
      )}
    </section>
  );
}
