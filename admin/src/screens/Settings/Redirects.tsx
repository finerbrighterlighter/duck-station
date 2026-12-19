/** Redirects: list and form. #/settings/redirects, #/settings/redirect/<id|new>. */
import { useEffect, useState } from "preact/hooks";
import { list } from "../../data";
import { REDIRECT_FIELDS } from "../../lists";
import { useCachedList } from "../../ui/ListFilters";
import { SpecForm, type Spec } from "../../forms/SpecForm";
import { go, href } from "../../route";
import { statusOf } from "../../status";
import type { RedirectRec } from "../../records";
import { StatusPill } from "../../ui";
import { knownAddresses, redirectErrors, redirectWarnings, type Known } from "./redirects";
import { SettingsPage } from "./page";
import { ItemList } from "../../forms/kit/List";
import { Card, Section } from "../../forms/kit/parts";

export const REDIRECT: Spec[] = [
  { path: ["from"], label: "Old address", hint: "An address on the site, for example /posts/old-name/." },
  { path: ["to"], label: "New address", hint: "An address on the site, or a link (https://…)." },
  {
    path: ["code"], label: "Type", kind: "select", num: true,
    options: [{ value: "301", label: "301: moved for good" }, { value: "302", label: "302: moved for now" }],
  },
];

export function RedirectList() {
  const { recs, error: err } = useCachedList("redirects", { sort: "from", fields: REDIRECT_FIELDS });
  return (
    <SettingsPage on="redirects" head={<a class="btn btn-main kt-new" href={href("settings", "redirect", "new")}>New redirect</a>}>
      <Section id="set-redirects" title="Redirects" why="Old addresses that send visitors to a new address. Address changes in posts and works add them.">
        {err && <p class="error" role="alert">{err}</p>}
        {!recs && !err && <p class="muted">Loading…</p>}
        {recs && (
          <Card>
            <ItemList label="Redirects" items={recs} keyOf={(r) => r.id} name={(r) => `${r.from} to ${r.to}`}
              href={(r) => href("settings", "redirect", r.id)} lead={() => "↪"} empty="No redirects yet."
              title={(r) => <span class="kl-mono">{r.from}</span>}
              summary={(r) => <>→ <span class="kl-mono">{r.to}</span> · {String(r.code) === "302" ? "302 moved for now" : "301 moved for good"}</>}
              chips={(r) => <StatusPill status={statusOf(r)} />} />
          </Card>
        )}
      </Section>
    </SettingsPage>
  );
}

export function RedirectForm({ id }: { id: string }) {
  const [known, setKnown] = useState<Known | null>(null);
  const [others, setOthers] = useState<RedirectRec[]>([]);
  useEffect(() => {
    Promise.all([list("pages"), list("posts"), list("works"), list("files"), list("redirects")]).then(([pg, po, wo, fi, re]) => {
      setKnown(knownAddresses(pg, po, wo, fi));
      setOthers(re);
    }).catch(() => setKnown({ all: new Set(), live: new Set() }));
  }, []);
  if (!known) return <p class="muted">Loading…</p>;
  return (
    <SpecForm
      key={id} coll="redirects" id={id} specs={REDIRECT} screen="settings" defaults={{ code: "301" }}
      title={(v) => (v.from ? `${v.from} → ${v.to || "…"}` : "New redirect")}
      back={href("settings", "redirects")} backLabel="Redirects"
      validate={(v, r) => redirectErrors(v, known, others.filter((o) => o.id !== r?.id))}
      warnings={(v) => redirectWarnings(v, known)}
      onCreated={(nid) => go("settings", "redirect", nid)} onDeleted={() => go("settings", "redirects")}
    />
  );
}
