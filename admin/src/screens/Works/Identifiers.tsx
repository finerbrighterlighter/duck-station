/**
 * "Identifiers" section of the work editor: DOI and PubMed ID, both optional
 * (decisions.md "Work identifiers"). Each field accepts a pasted link and keeps
 * the bare value, shows a check message, an "Open" link when the value is valid,
 * and a Fill button that looks the work up (Crossref/OpenAlex, or NCBI efetch). Each fill also
 * looks for the other id (best effort): a DOI fill brings `w.pmid`, a PubMed fill brings the DOI.
 * The editor decides what a fill may change (it asks before it replaces typed text).
 */
import { useState } from "preact/hooks";
import { doiError, doiUrl, normaliseDoi, normalisePmid, pmidError, pubmedUrl } from "@site/lib/identifiers";
import { lookupDoi, type DoiWork } from "./doi";
import { lookupPmid, type PmidWork } from "./pubmed";

type Props = {
  doi: string;
  pmid: string;
  onDoi: (v: string) => void;
  onPmid: (v: string) => void;
  onFillDoi: (w: DoiWork, doi: string) => void;
  onFillPmid: (w: PmidWork, doi: string, pmid: string) => void;
  /** Extra text under the DOI field, e.g. "Another work has this DOI". */
  warning?: string;
  /** Save was pressed: show the check messages even for a field not left yet. */
  showErrors?: boolean;
};

type Lookup = { busy: boolean; ok?: string; error?: string };

/** A pasted link or "doi:"/"PMID:" form becomes the bare value at once; plain typing is left alone until blur. */
const pastedDoi = (v: string) => (/^\s*(https?:\/\/|(dx\.)?doi\.org\/|doi:)/i.test(v) ? normaliseDoi(v) : v);
const pastedPmid = (v: string) => (/^\s*(https?:\/\/|(www\.)?(pubmed\.)?ncbi|pmid)/i.test(v) ? normalisePmid(v) : v);

/** "Filled from PubMed, with its abstract and DOI" / "… with its DOI (from OpenAlex)" / "… (no DOI found yet)" */
export function pmidMessage(doi: string, doiFrom: string, abstract: boolean): string {
  const got = [abstract && "abstract", doi && "DOI"].filter(Boolean).join(" and ");
  return `Filled from PubMed${got ? `, with its ${got}` : ""}${doi && doiFrom === "OpenAlex" ? " (DOI from OpenAlex)" : ""}${doi ? "" : " (no DOI found yet)"}`;
}

export function Identifiers({ doi, pmid, onDoi, onPmid, onFillDoi, onFillPmid, warning, showErrors }: Props) {
  const [byDoi, setByDoi] = useState<Lookup>({ busy: false });
  const [byPmid, setByPmid] = useState<Lookup>({ busy: false });
  // check messages appear once the owner leaves the field (not while typing)
  const [left, setLeft] = useState({ doi: false, pmid: false });
  const doiMsg = left.doi || showErrors ? doiError(doi) : "";
  const pmidMsg = left.pmid || showErrors ? pmidError(pmid) : "";
  const doiOk = doi.trim() && !doiError(doi) ? normaliseDoi(doi) : "";
  const pmidOk = pmid.trim() && !pmidError(pmid) ? normalisePmid(pmid) : "";

  const fillDoi = async () => {
    setByDoi({ busy: true });
    try {
      const w = await lookupDoi(doi);
      onFillDoi(w, normaliseDoi(doi));
      setByDoi({ busy: false, ok: `Filled from ${w.source}${w.pmid ? ", with its PubMed ID" : " (no PubMed ID found)"}` });
    } catch (e) {
      setByDoi({ busy: false, error: e instanceof Error ? e.message : String(e) });
    }
  };

  const fillPmid = async () => {
    setByPmid({ busy: true });
    try {
      const r = await lookupPmid(pmid);
      onFillPmid(r.work, r.doi, normalisePmid(pmid));
      setByPmid({ busy: false, ok: pmidMessage(r.doi, r.doiFrom, !!r.work.abstract) });
    } catch (e) {
      setByPmid({ busy: false, error: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <fieldset class="identifiers">
      <legend class="label">Identifiers</legend>

      <div class="field">
        <label class="label" for="work-doi">DOI</label>
        <div class="row id-row">
          <input
            id="work-doi" class="input" value={doi} placeholder="e.g. 10.xxxx/…" inputMode="url"
            autocomplete="off" spellcheck={false}
            aria-describedby="work-doi-msg" aria-invalid={doiMsg || byDoi.error ? true : undefined}
            onInput={(e) => onDoi(pastedDoi((e.currentTarget as HTMLInputElement).value))}
            onBlur={() => { setLeft((l) => ({ ...l, doi: true })); const n = normaliseDoi(doi); if (n !== doi) onDoi(n); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (doiOk) fillDoi(); } }}
          />
          <button type="button" class="btn btn-navy" disabled={byDoi.busy || !doiOk} onClick={fillDoi}>
            {byDoi.busy ? "Looking up…" : "Fill from DOI"}
          </button>
        </div>
        <div id="work-doi-msg" role="status">
          {doiMsg && <p class="error">{doiMsg} A link like https://doi.org/10.1234/abcd also works.</p>}
          {doiOk && (
            <p class="hint">
              <a href={doiUrl(doiOk)} target="_blank" rel="noreferrer noopener" aria-label={`Open DOI ${doiOk} in a new tab`}>Open</a>
              {" "}<code>{doiUrl(doiOk)}</code>
            </p>
          )}
          {!doi.trim() && <p class="hint">No DOI: the site hides Cite and citation counts.</p>}
          {byDoi.ok && <p class="hint ok">{byDoi.ok}</p>}
          {byDoi.error && <p class="error">{byDoi.error}</p>}
          {warning && <p class="error">{warning}</p>}
        </div>
      </div>

      <div class="field">
        <label class="label" for="work-pmid">PubMed ID</label>
        <div class="row id-row">
          <input
            id="work-pmid" class="input" value={pmid} placeholder="digits only" inputMode="numeric"
            autocomplete="off" spellcheck={false}
            aria-describedby="work-pmid-msg" aria-invalid={pmidMsg || byPmid.error ? true : undefined}
            onInput={(e) => onPmid(pastedPmid((e.currentTarget as HTMLInputElement).value))}
            onBlur={() => { setLeft((l) => ({ ...l, pmid: true })); const n = normalisePmid(pmid); if (n !== pmid) onPmid(n); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (pmidOk) fillPmid(); } }}
          />
          <button type="button" class="btn btn-navy" disabled={byPmid.busy || !pmidOk} onClick={fillPmid}>
            {byPmid.busy ? "Looking up…" : "Fill from PubMed ID"}
          </button>
        </div>
        <div id="work-pmid-msg" role="status">
          {pmidMsg && <p class="error">{pmidMsg} A PubMed link also works.</p>}
          {pmidOk && (
            <p class="hint">
              <a href={pubmedUrl(pmidOk)} target="_blank" rel="noreferrer noopener" aria-label={`Open PubMed ${pmidOk} in a new tab`}>Open</a>
              {" "}<code>{pubmedUrl(pmidOk)}</code>
            </p>
          )}
          {byPmid.ok && <p class="hint ok">{byPmid.ok}</p>}
          {byPmid.error && <p class="error">{byPmid.error}</p>}
        </div>
      </div>
    </fieldset>
  );
}
