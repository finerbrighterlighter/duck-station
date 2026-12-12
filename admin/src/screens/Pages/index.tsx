/**
 * Pages screen: #/pages, #/pages/<id>, #/pages/blood (the /blood/ page),
 * #/pages/centre/<id|new> (a blood donation centre).
 */
import { editorKey } from "../../forms/editor";
import { useEffect, useState } from "preact/hooks";
import { list } from "../../data";
import { SpecForm, type Spec } from "../../forms/SpecForm";
import { go, href, type Route } from "../../route";
import { PageEditor } from "./PageForm";
import { PagesList } from "./PagesList";

export const CENTRE: Spec[] = [
  { path: ["name"], label: "Name", group: "English", required: true },
  { path: ["url"], label: "Web site", kind: "url" },
  { path: ["data", "note"], label: "Note after the name", hint: "For example “in Thai”." },
  { path: ["data", "phone"], label: "Telephone" },
  { path: ["data", "address"], label: "Street address", kind: "long" },
  { path: ["data", "geo"], label: "Map link", kind: "url" },
  { path: ["data", "mm", "name"], label: "Name (Burmese)", lang: "my", group: "Burmese page (empty: English value)" },
  { path: ["data", "mm", "link"], label: "Web site (Burmese page)", kind: "url" },
  { path: ["data", "mm", "note"], label: "Note (Burmese)", lang: "my" },
  { path: ["data", "mm", "phone"], label: "Telephone (Burmese)", lang: "my" },
  { path: ["data", "mm", "address"], label: "Street address (Burmese)", kind: "long", lang: "my" },
  { path: ["data", "mm", "geo"], label: "Map link (Burmese page)", kind: "url" },
];

export function validateCentre(v: Record<string, any>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!String(v.name ?? "").trim()) e.name = "Write the name.";
  for (const k of ["url", "data.geo", "data.mm.link", "data.mm.geo"]) {
    const s = String(v[k] ?? "").trim();
    if (s && !/^https?:\/\/\S+$/.test(s)) e[k] = "Use a full link (https://…).";
  }
  return e;
}

function BloodPage() {
  const [id, setId] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    list("pages", { filter: 'url = "/blood/"' }).then(([r]) => (r ? setId(r.id) : setMissing(true)), () => setMissing(true));
  }, []);
  if (missing) return <p class="error" role="alert">The Blood page is missing.</p>;
  return id ? <PageEditor id={id} key={id} /> : <p class="muted">Loading…</p>;
}

export default function PagesScreen({ route }: { route: Route }) {
  const [a, b] = route.params;
  if (!a) return <PagesList route={route} />;
  if (a === "blood") return <BloodPage />;
  if (a === "centre" && b) {
    return (
      <SpecForm
        key={editorKey(b)} coll="blood_centres" id={b} specs={CENTRE} screen="pages" title={(v) => v.name}
        back={href("pages", "blood")} backLabel="Blood page" validate={validateCentre}
        onCreated={(nid) => go("pages", "centre", nid)} onDeleted={() => go("pages", "blood")}
      />
    );
  }
  return <PageEditor id={a} key={a} />;
}
