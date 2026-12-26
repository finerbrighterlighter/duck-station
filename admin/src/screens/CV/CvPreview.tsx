/** One CV entry as the CV page (web/src/pages/cv.astro) shows it, from the unsaved form. */
import { bulletsOut, type CvForm, when } from "./cv";

const DEGREE = /^(Master|Bachelor|Doctor)/;

export function CvPreview({ form }: { form: CvForm }) {
  const e = form.values;
  const live = Boolean(e.until) && new Date() < new Date(`${e.until}T23:59:59Z`);
  let body;
  switch (form.section) {
    case "interests":
      return (
        <div class="cvp" aria-label="Preview as on the CV" role="region">
          <p class="cvp-note">Research interests show in the CV PDF, not on the CV page.</p>
          <ul><li>{e.text || "…"}</li></ul>
        </div>
      );
    case "skills":
      return (
        <div class="cvp" aria-label="Preview as on the CV" role="region">
          <div class="cvp-skill"><b>{e.area || "…"}</b>{(e.items ?? []).join(", ")}</div>
        </div>
      );
    case "education":
      body = (
        <>
          <h3>{DEGREE.test(e.field ?? "") ? `${e.field}, ${e.degree}` : e.degree || "…"}</h3>
          <p>{DEGREE.test(e.field ?? "") ? e.university : [e.field, e.university].filter(Boolean).join(", ")}</p>
          {e.thesis && <p class="cvp-muted">Thesis: {e.thesis}</p>}
          {e.note && <p class="cvp-muted">{e.note}</p>}
          {e.proof && <p><a href={e.proof} target="_blank" rel="noreferrer">{e.proof_label || "Certificate"}</a></p>}
        </>
      );
      return <Row when={when(e.time)}>{body}</Row>;
    case "experience":
      body = (
        <>
          <h3>{live && <span class="cvp-live" aria-label="Next: " />}{e.role || "…"}{e.institution && `, ${e.institution}`}</h3>
          {e.place && <p>{e.place}</p>}
          {e.summary && <p>{e.summary}</p>}
          <BulletList form={form} />
          {e.proof && <p><a href={e.proof} target="_blank" rel="noreferrer">{e.proof_label || "Certificate"}</a></p>}
        </>
      );
      return <Row when={when(e.time)} next={!!e.next}>{body}</Row>;
    case "projects":
      return (
        <Row when={e.time ? when(e.time) : e.role}>
          <h3>{e.link ? <a href={e.link} target="_blank" rel="noreferrer">{e.title || "…"}</a> : e.title || "…"}</h3>
          {e.tagline && <p>{e.tagline}</p>}
        </Row>
      );
    case "awards":
      return <Row when={String(e.year ?? "")}><h3>{e.title || "…"}</h3><p>{e.institution}</p></Row>;
    case "additional":
      return (
        <Row when={e.time ? when(e.time) : ""}>
          <h3>{e.title || "…"}</h3>
          <p>{e.institution}</p>
          <BulletList form={form} />
        </Row>
      );
  }
}

function BulletList({ form }: { form: CvForm }) {
  const bs = bulletsOut(form.values.bullets ?? []);
  if (!bs.length) return null;
  return (
    <ul>
      {bs.map((b) => typeof b === "string" ? <li>{b}</li> : (
        <li>{b.text}<span class="cvp-links">{b.links.map((l, i) => <>{i > 0 && " · "}<a href={l.url} target="_blank" rel="noreferrer">{l.label}</a></>)}</span></li>
      ))}
    </ul>
  );
}

function Row(p: { when: string; next?: boolean; children: any }) {
  return (
    <div class="cvp" aria-label="Preview as on the CV" role="region">
      <div class={`cvp-row${p.next ? " cvp-next" : ""}`}>
        <span class="cvp-when">{p.when}</span>
        <div>{p.children}</div>
      </div>
    </div>
  );
}
