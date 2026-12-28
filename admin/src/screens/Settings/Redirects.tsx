/** Redirects: searchable inline list + quick inline add (embedded in Settings › Site) and single editor (#/settings/redirect/<id|new>). */
import { useEffect, useMemo, useState } from "preact/hooks";
import { createDraft, invalidate, list } from "../../data";
import { REDIRECT_FIELDS } from "../../lists";
import { useCachedList } from "../../ui/ListFilters";
import { SpecForm, type Spec } from "../../forms/SpecForm";
import { go, href } from "../../route";
import { statusOf } from "../../status";
import type { RedirectRec } from "../../records";
import { StatusPill, LoadError, toast } from "../../ui";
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

/** Searchable Redirects section with inline add (shown inside Settings › Site). */
export function RedirectsSection() {
  const { recs, error: err, retry } = useCachedList("redirects", { sort: "from", fields: REDIRECT_FIELDS });
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [code, setCode] = useState("301");
  const [addErr, setAddErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [known, setKnown] = useState<Known | null>(null);

  useEffect(() => {
    if (!adding || known) return;
    Promise.all([list("pages"), list("posts"), list("works"), list("files"), list("redirects")])
      .then(([pg, po, wo, fi]) => setKnown(knownAddresses(pg, po, wo, fi)))
      .catch(() => setKnown({ all: new Set(), live: new Set() }));
  }, [adding, known]);

  const filtered = useMemo(() => {
    const items = recs ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const toks = q.split(/\s+/).filter(Boolean);
    return items.filter((r) => {
      const hay = `${r.from ?? ""} ${r.to ?? ""} ${r.code ?? ""}`.toLowerCase();
      return toks.every((t) => hay.includes(t));
    });
  }, [recs, query]);

  const submitAdd = async (e: Event) => {
    e.preventDefault();
    const errs = redirectErrors({ from, to, code }, known ?? { all: new Set(), live: new Set() }, recs ?? []);
    const first = Object.values(errs)[0];
    if (first) { setAddErr(first); return; }
    setBusy(true);
    setAddErr("");
    try {
      await createDraft("redirects", { from: from.trim(), to: to.trim(), code: Number(code) || 301 });
      invalidate("redirects");
      setFrom("");
      setTo("");
      setCode("301");
      setAdding(false);
      toast("Saved redirect.");
      retry();
    } catch (ex) {
      setAddErr(`Could not save: ${ex instanceof Error ? ex.message : String(ex)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section id="set-redirects" title="Redirects" why="Old addresses that send visitors to a new address. Address changes in posts and works add them.">
      {err && <LoadError what="the redirects" error={err} onRetry={retry} />}
      {!recs && !err && <p class="muted">Loading…</p>}
      {recs && (
        <Card>
          <div class="rd-bar">
            {recs.length > 5 && (
              <div class="rd-search">
                <label class="sr" htmlFor="rd-filter">Search redirects</label>
                <input
                  id="rd-filter"
                  type="search"
                  class="input"
                  value={query}
                  placeholder={`Search ${recs.length.toLocaleString("en-US")} redirects…`}
                  onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
                />
              </div>
            )}
            <button type="button" class="btn" onClick={() => { setAdding((v) => !v); setAddErr(""); }}>
              {adding ? "Cancel" : "+ Add redirect"}
            </button>
          </div>
          {adding && (
            <form class="rd-add" onSubmit={submitAdd}>
              <div class="field">
                <label class="label req" htmlFor="rd-new-from">Old address</label>
                <input id="rd-new-from" class="input" value={from} placeholder="/posts/old-name/" required
                  onInput={(e) => { setFrom((e.currentTarget as HTMLInputElement).value); setAddErr(""); }} />
              </div>
              <div class="field">
                <label class="label req" htmlFor="rd-new-to">New address</label>
                <input id="rd-new-to" class="input" value={to} placeholder="/posts/new-name/ or https://…" required
                  onInput={(e) => { setTo((e.currentTarget as HTMLInputElement).value); setAddErr(""); }} />
              </div>
              <div class="field">
                <label class="label" htmlFor="rd-new-code">Type</label>
                <select id="rd-new-code" class="input" value={code} onChange={(e) => setCode((e.currentTarget as HTMLSelectElement).value)}>
                  <option value="301">301: moved for good</option>
                  <option value="302">302: moved for now</option>
                </select>
              </div>
              {addErr && <p class="error kwide" role="alert">{addErr}</p>}
              <div class="row kwide">
                <button type="submit" class="btn btn-main" disabled={busy}>{busy ? "Saving…" : "Add redirect"}</button>
              </div>
            </form>
          )}
          {query.trim() && (
            <p class="muted rd-count">
              {filtered.length.toLocaleString("en-US")} of {recs.length.toLocaleString("en-US")} shown.
              {filtered.length === 0 && (
                <> <button type="button" class="btn-link save-undo" onClick={() => setQuery("")}>Clear search</button></>
              )}
            </p>
          )}
          <ItemList label="Redirects" items={filtered} keyOf={(r) => r.id} name={(r) => `${r.from} to ${r.to}`}
            href={(r) => href("settings", "redirect", r.id)} lead={() => "↪"} empty={query.trim() ? "No matching redirects." : "No redirects yet."}
            title={(r) => <span class="kl-mono">{r.from}</span>}
            summary={(r) => <>→ <span class="kl-mono">{r.to}</span> · {String(r.code) === "302" ? "302 moved for now" : "301 moved for good"}</>}
            chips={(r) => <StatusPill status={statusOf(r)} />} />
        </Card>
      )}
    </Section>
  );
}

/** Standalone wrapper kept for backwards-compatible imports. */
export function RedirectList() {
  return (
    <SettingsPage on="site">
      <RedirectsSection />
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
      back={href("settings", "site")} backLabel="Site"
      validate={(v, r) => redirectErrors(v, known, others.filter((o) => o.id !== r?.id))}
      warnings={(v) => redirectWarnings(v, known)}
      onCreated={(nid) => go("settings", "redirect", nid)} onDeleted={() => go("settings", "site")}
    />
  );
}
