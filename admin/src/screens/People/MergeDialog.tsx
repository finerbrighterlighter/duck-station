/**
 * "Merge into…": move every work author reference of this person to another person,
 * map the affiliation keys, and mark this person for removal. Everything is a saved
 * change until Publish. The dialog lists the affected works before the owner confirms.
 */
import { useMemo, useState } from "preact/hooks";
import { affiliationsOf } from "@site/lib/people";
import { errText } from "../../forms/json";
import { href } from "../../route";
import { Modal, toast } from "../../ui";
import { Duck } from "../../duck";
import { applyMerge, defaultKeyMap, planMerge, searchPeople } from "./people";
import type { ResearcherRec, WorkRec } from "../../records";

type Props = { source: ResearcherRec; people: ResearcherRec[]; works: WorkRec[]; onCancel: () => void; onDone: (targetId: string) => void };

export function MergeDialog(p: Props) {
  const [q, setQ] = useState("");
  const [target, setTarget] = useState<ResearcherRec | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const others = p.people.filter((x) => x.id !== p.source.id && !x.unpublish);
  const hits = q.trim() ? searchPeople(q, others).slice(0, 8) : [];
  const plan = useMemo(() => (target ? planMerge(p.source, target, p.works, choice) : null), [target, choice, p.works]);

  const pick = (t: ResearcherRec) => { setTarget(t); setChoice(defaultKeyMap(p.source, t)); };

  async function confirmMerge() {
    if (!target) return;
    setBusy(true);
    try {
      const done = await applyMerge(p.source.id, target.id, choice);
      toast(`Merged into ${target.name}. ${done.works.length.toLocaleString("en-US")} works changed.`);
      p.onDone(target.id);
    } catch (e) {
      toast(`Could not merge: ${errText(e)}`, "error");
      setBusy(false);
    }
  }

  const sAffs = affiliationsOf(p.source);
  const tAffs = target ? affiliationsOf(target) : [];
  return (
    <Modal title={`Merge ${p.source.name || p.source.key} into another person`} icon={<Duck v="data-janitor" size={40} />} onCancel={p.onCancel} wide class="merge">
      <p class="hint">For a duplicate person. Works move to the other person.</p>
      {!target ? (
        <div class="field">
          <label class="label" for="merge-q">Merge into</label>
          <input id="merge-q" class="input" type="search" value={q} placeholder="Type a name" onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />
          <ul class="list merge-hits" aria-label="People found">
            {hits.map((t) => (
              <li><button type="button" class="item" onClick={() => pick(t)}><span>{t.name} <span class="muted">{t.key}{t.orcid ? ` · ${t.orcid}` : ""}</span></span></button></li>
            ))}
            {q.trim() && hits.length === 0 && <li class="muted" style="padding:10px 12px">Nobody matches.</li>}
          </ul>
        </div>
      ) : (
        <>
          <p>Into <strong>{target.name}</strong> <span class="muted">({target.key}{target.orcid ? `, ORCID ${target.orcid}` : ""})</span>{" "}
            <button type="button" class="btn btn-quiet" onClick={() => setTarget(null)}>Pick another person</button></p>
          {sAffs.length > 0 && (
            <table class="conflict-table merge-map">
              <thead><tr><th scope="col">Affiliation of {p.source.name}</th><th scope="col">Becomes</th></tr></thead>
              <tbody>
                {sAffs.map((a) => (
                  <tr>
                    <th scope="row"><code>{a.key}</code> {a.text}</th>
                    <td>
                      <select class="input" aria-label={`Map ${a.key}`} value={choice[a.key] ?? ""}
                        onChange={(e) => setChoice({ ...choice, [a.key]: (e.currentTarget as HTMLSelectElement).value })}>
                        <option value="">Add as new affiliation</option>
                        {tAffs.map((t) => <option value={t.key}>{t.key}: {t.text}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {plan && (
            <div class="merge-works">
              <p><strong>{plan.works.length.toLocaleString("en-US")} work{plan.works.length === 1 ? "" : "s"} change:</strong></p>
              {plan.works.length > 0 ? (
                <ul>{plan.works.map((w) => <li><a href={href("works", w.id)} target="_blank" rel="noreferrer">{w.label}</a></li>)}</ul>
              ) : <p class="hint">No work names {p.source.name}.</p>}
              <p class="hint">
                {target.name} keeps the ORCID iD {plan.orcid || "(none)"}. {p.source.name} {p.source.published == null ? "is deleted (it was never live)" : "is leaving"}.
              </p>
            </div>
          )}
        </>
      )}
      <div class="row conflict-actions">
        <button type="button" class="btn btn-main" disabled={!target || busy} onClick={() => void confirmMerge()}>
          {target ? `Merge into ${target.name}` : "Merge"}
        </button>
        <button type="button" class="btn btn-quiet" onClick={p.onCancel} disabled={busy}>Cancel</button>
      </div>
    </Modal>
  );
}
