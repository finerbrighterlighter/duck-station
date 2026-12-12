/**
 * Links editor for a work's `sources`: the buttons other than PDF, publisher and PubMed
 * (those come from pdf_path, doi and pmid). Each link is a kind (PDF mirror, poster,
 * slides, other with its own label) and a URL; add, remove and reorder.
 * "pubmed" and "fulltext" are not offered: they are the PubMed ID and DOI fields now.
 * A stored label that is not a preset (e.g. "schedule", "code", or an old "fulltext" link
 * to a thesis page without DOI) shows as Other with that label.
 *
 *   linksFrom(sources)  → rows       linksForSave(rows) → [{text, url}]
 *   linkErrors(rows)    → {uid: message}
 */
import { useId } from "preact/hooks";
import { Help } from "../../ui/Help";

export const LINK_KINDS = [
  ["mirror", "PDF mirror"], ["poster", "Poster"], ["slides", "Slides"], ["other", "Other"],
] as const;
const PRESET = new Set(["mirror", "poster", "slides"]);

export type LinkRow = { uid: string; kind: string; label: string; url: string };

let seq = 0;
const uid = () => `l${++seq}`;

export function linksFrom(sources: unknown): LinkRow[] {
  if (!Array.isArray(sources)) return [];
  return sources
    .filter((s): s is { text?: unknown; url?: unknown } => !!s && typeof s === "object")
    .map((s) => {
      const text = String(s.text ?? "").trim();
      const preset = PRESET.has(text.toLowerCase());
      return { uid: uid(), kind: preset ? text.toLowerCase() : "other", label: preset ? "" : text, url: String(s.url ?? "") };
    });
}

export function linksForSave(rows: LinkRow[]): { text: string; url: string }[] {
  return rows
    .filter((r) => r.url.trim() || r.label.trim())
    .map((r) => ({ text: r.kind === "other" ? r.label.trim() : r.kind, url: r.url.trim() }));
}

/** A link needs a URL (http(s) or a site path) and, for Other, a label. */
export function linkErrors(rows: LinkRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (!r.url.trim() && !r.label.trim()) continue; // empty row: dropped on save
    const u = r.url.trim();
    if (!u) out[r.uid] = "Add the link, or remove this row.";
    else if (!/^(https?:\/\/\S+|\/\S*)$/.test(u)) out[r.uid] = "Use a full link (https://…) or an address (/docs/…).";
    else if (r.kind === "other" && !r.label.trim()) out[r.uid] = "Other links need a label, e.g. code.";
    else if (r.kind === "other" && r.label.trim().toLowerCase() === "pubmed") out[r.uid] = "Use the PubMed ID field for this link.";
    else if (r.kind === "other" && /^https?:\/\/(dx\.)?doi\.org\//i.test(u) && r.label.trim().toLowerCase() === "fulltext") {
      out[r.uid] = "Use the DOI field for this link.";
    }
  }
  return out;
}

type Props = { rows: LinkRow[]; onChange: (rows: LinkRow[]) => void; errors?: Record<string, string> };

export function Links({ rows, onChange, errors = {} }: Props) {
  const base = useId();
  const set = (i: number, p: Partial<LinkRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const move = (i: number, to: number) => {
    if (to < 0 || to >= rows.length) return;
    const next = rows.slice();
    const [r] = next.splice(i, 1);
    next.splice(to, 0, r);
    onChange(next);
  };
  const name = (r: LinkRow, i: number) => (r.kind === "other" ? r.label || `link ${i + 1}` : LINK_KINDS.find((k) => k[0] === r.kind)?.[1] ?? r.kind);

  return (
    <fieldset class="links">
      <legend class="label">Links</legend>
      <Help id="work-links">Extra buttons on the work page. An address such as /docs/poster.pdf works.</Help>
      {rows.length === 0 && <p class="muted">No other links.</p>}
      <ol class="link-rows">
        {rows.map((r, i) => {
          const id = `${base}-${r.uid}`;
          const err = errors[r.uid];
          return (
            <li key={r.uid} class="link-row">
              <div class="link-grid">
                <div>
                  <label class="label" for={`${id}-kind`}>Type</label>
                  <select id={`${id}-kind`} class="input" value={r.kind} aria-label={`Type of link ${i + 1}`}
                    onChange={(e) => set(i, { kind: (e.currentTarget as HTMLSelectElement).value })}>
                    {LINK_KINDS.map(([k, l]) => <option value={k} key={k}>{l}</option>)}
                  </select>
                </div>
                {r.kind === "other" && (
                  <div>
                    <label class="label" for={`${id}-label`}>Label</label>
                    <input id={`${id}-label`} class="input" value={r.label} placeholder="code" aria-label={`Label of link ${i + 1}`}
                      onInput={(e) => set(i, { label: (e.currentTarget as HTMLInputElement).value })} />
                  </div>
                )}
                <div class="link-url">
                  <label class="label" for={`${id}-url`}>Link</label>
                  <input id={`${id}-url`} class="input" value={r.url} inputMode="url" placeholder="https://… or /docs/…"
                    aria-label={`Link ${i + 1}`} aria-invalid={err ? true : undefined}
                    aria-describedby={err ? `${id}-err` : undefined}
                    onInput={(e) => set(i, { url: (e.currentTarget as HTMLInputElement).value })} />
                </div>
              </div>
              {err && <p class="error" id={`${id}-err`}>{err}</p>}
              <div class="row link-actions">
                <button type="button" class="btn btn-quiet" disabled={i === 0} aria-label={`Move ${name(r, i)} up`} onClick={() => move(i, i - 1)}>↑</button>
                <button type="button" class="btn btn-quiet" disabled={i === rows.length - 1} aria-label={`Move ${name(r, i)} down`} onClick={() => move(i, i + 1)}>↓</button>
                <button type="button" class="btn btn-quiet" aria-label={`Remove ${name(r, i)}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>Remove</button>
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" class="btn" onClick={() => onChange([...rows, { uid: uid(), kind: "mirror", label: "", url: "" }])}>Add link</button>
    </fieldset>
  );
}
