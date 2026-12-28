/** Institutions (work page logos and names): list and form. #/people/institutions, #/people/institution/<id|new>. */
import { useEffect, useState } from "preact/hooks";
import { list } from "../../data";
import { errText } from "../../forms/json";
import { SpecForm, type Spec } from "../../forms/SpecForm";
import { go, href } from "../../route";
import { statusOf } from "../../status";
import { StatusPill } from "../../ui";
import { PeopleTabs } from "./PeopleList";
import type { InstitutionRec } from "../../records";

export const INSTITUTION: Spec[] = [
  { path: ["name"], label: "Name", required: true },
  { path: ["short_name"], label: "Short name" },
  { path: ["key"], label: "ID", hint: "Lower case, for example mahidol.", required: true },
  { path: ["country"], label: "Country" },
  { path: ["url"], label: "Web site", kind: "url" },
  { path: ["data", "logo"], label: "Logo file", kind: "media", stripLeadingSlash: true, hint: "Pick from Media, or type an address." },
  { path: ["data", "fit"], label: "Logo fit", kind: "select", options: [{ value: "fill", label: "Fill the box" }, { value: "contain", label: "Fit inside the box" }] },
  { path: ["data", "source"], label: "Logo source", kind: "long" },
  { path: ["data", "rights"], label: "Trademark note", kind: "long" },
];

export function validateInstitution(v: Record<string, any>, others: InstitutionRec[], self: string | undefined): Record<string, string> {
  const e: Record<string, string> = {};
  if (!String(v.name ?? "").trim()) e.name = "Write the name.";
  const key = String(v.key ?? "").trim();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(key)) e.key = "Use lower-case letters, digits and hyphens.";
  else if (others.some((o) => o.key === key && o.id !== self)) e.key = "Another institution has this ID.";
  if (String(v.url ?? "").trim() && !/^https?:\/\//.test(String(v.url).trim())) e.url = "Use a full link (https://…).";
  return e;
}

export function InstitutionList() {
  const [recs, setRecs] = useState<InstitutionRec[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { list("institutions", { sort: "name" }).then(setRecs, (e) => setErr(errText(e))); }, []);
  return (
    <section class="screen" data-screen="people">
      <div class="row text-head">
        <h1>Institutions</h1>
        <a class="btn btn-main" href={href("people", "institution", "new")}>New institution</a>
      </div>
      <PeopleTabs on="institutions" />
      {err && <p class="error" role="alert">{err}</p>}
      {!recs && !err && <p class="muted">Loading…</p>}
      {recs && (
        <ul class="list" aria-label="Institutions">
          {recs.map((r) => (
            <li><a href={href("people", "institution", r.id)}><span><strong>{r.name}</strong> <span class="muted">{r.key}{r.country ? ` · ${r.country}` : ""}</span></span><StatusPill status={statusOf(r)} /></a></li>
          ))}
          {recs.length === 0 && <li class="muted" style="padding:10px 12px">No institutions.</li>}
        </ul>
      )}
    </section>
  );
}

export function InstitutionForm({ id }: { id: string }) {
  const [others, setOthers] = useState<InstitutionRec[]>([]);
  useEffect(() => { list("institutions").then(setOthers).catch(() => {}); }, []);
  return (
    <SpecForm
      coll="institutions" id={id} specs={INSTITUTION} screen="people" defaults={{ "data.fit": "fill" }}
      title={(v) => v.name} back={href("people", "institutions")} backLabel="Institutions"
      validate={(v, r) => validateInstitution(v, others, r?.id)}
      onCreated={(nid) => go("people", "institution", nid)} onDeleted={() => go("people", "institutions")}
    />
  );
}
