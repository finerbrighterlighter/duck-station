/**
 * Site and Tiles settings tabs (the settings singleton's `data`):
 *   Site   Search description, Exhibition switch, searchable Redirects, folded Topics, folded Languages
 *   Tiles  Name tile duck + Weather rules, folded IELTS sittings, folded GitHub repositories
 */
import { useEffect, useState } from "preact/hooks";
import { list, listCached, getRecord } from "../../data";
import { errText, moveItem, setIn } from "../../forms/json";
import { useRecordForm } from "../../forms/record";
import { humanKey, TypedValue } from "../../forms/TypedValue";
import { href } from "../../route";
import { fieldsOf, type WorkRec } from "../../records";
import { BANDS, ieltsProblems, SETTINGS_KNOWN, tagSuggestions, TOPIC_GROUPS, type Sitting } from "./settings";
import { type SettingsSection } from "./SettingsTabs";
import { SettingsPage, SettingsWait } from "./page";
import { ItemList, removeItem } from "../../forms/kit/List";
import { AddInput, Card, Section } from "../../forms/kit/parts";
import { useSaveEntry } from "../../forms/kit/SaveBar";
import { duckRuleProblems, DuckRulesSection } from "./DuckRules";
import { RedirectsSection } from "./Redirects";
import { fmtDay } from "../../ui/date";
import "../../forms/forms.css";
import { langOn, setLanguageOn } from "@site/i18n/languages";
import { gateOn } from "@site/lib/exhibition-gate";
import { SEARCH_DESCRIPTION_MAX } from "@site/lib/search-description";
import { Field } from "../../ui/Field";
import { Help } from "../../ui/Help";

/** The Burmese switch as the build reads it (the registry entry, else burmese_enabled); a bad registry reads the legacy key. */
function burmeseOnIn(d: Record<string, any>): boolean {
  try { return langOn(d, "mm"); } catch { return d?.burmese_enabled === true; }
}

/** The search description (settings search_description, 2026-12-09): an empty text removes the key. */
export function withSearchDescription(data: Record<string, any>, text: string): Record<string, any> {
  const { search_description: _old, ...rest } = data;
  return text.trim() ? { ...rest, search_description: text } : rest;
}

/** The exhibition gate switch (settings exhibition_gate; missing = on): on removes the key, off writes false. */
export function withGate(data: Record<string, any>, on: boolean): Record<string, any> {
  const { exhibition_gate: _old, ...rest } = data;
  return on ? rest : { ...rest, exhibition_gate: false };
}

type Form = { data: Record<string, any> };

/** The id of a one-record collection (profile, settings), or an error text. */
export function useSingleton(coll: "profile" | "settings"): { id: string | null; error: string } {
  const [state, setState] = useState<{ id: string | null; error: string }>({ id: null, error: "" });
  useEffect(() => {
    list(coll, { sort: "created", fields: "id" }).then(
      (rs) => setState(rs[0] ? { id: rs[0].id, error: "" } : { id: null, error: `The ${coll} item is missing. Make one in Advanced.` }),
      (e) => setState({ id: null, error: errText(e) }),
    );
  }, [coll]);
  return state;
}

export function SettingsScreen({ section = "site", sub }: { section?: SettingsSection; sub?: string }) {
  const { id, error } = useSingleton("settings");
  if (error || !id) return <SettingsWait on={section} error={error} />;
  return <SettingsForm id={id} key={id} section={section} sub={sub} />;
}

type Data = { [k: string]: any };

/**
 * The data to store: the stored item now (`fresh`), with the keys that this form changed since it
 * loaded (`loaded`) taken from the form. Another form's save of other keys stays (based_in and work,
 * Settings › Schedule).
 */
export function mergeChanged(form: Data, loaded: Data, fresh: Data): Data {
  const was: Data = JSON.parse(JSON.stringify(loaded ?? {}));
  const out: Data = { ...JSON.parse(JSON.stringify(fresh ?? {})) };
  for (const k of new Set([...Object.keys(form), ...Object.keys(was)])) {
    if (JSON.stringify(form[k]) === JSON.stringify(was[k])) continue;
    if (k in form) out[k] = form[k]; else delete out[k];
  }
  return out;
}

export function SettingsForm({ id, section = "site", sub }: { id: string; section?: SettingsSection; sub?: string }) {
  const [works, setWorks] = useState<WorkRec[]>([]);
  useEffect(() => { listCached("works", { fields: "conditions,datasource,methods,unpublish" }).then(setWorks).catch(() => {}); }, []);
  const f = useRecordForm<Form, "settings">({
    coll: "settings",
    id,
    toForm: (r) => ({ data: JSON.parse(JSON.stringify(r?.data ?? {})) }),
    toFields: async (form, r) => {
      const fresh = r ? await getRecord("settings", r.id).catch(() => r) : r;
      return { data: mergeChanged(form.data, (r?.data ?? {}) as Data, (fresh?.data ?? {}) as Data) };
    },
    validate: (form) => ({ ...ieltsProblems(form.data.ielts?.sittings ?? []), ...duckRuleProblems(form.data) }),
  });
  useSaveEntry(f);
  if (f.loadError || !f.loaded) return <SettingsWait on={section} error={f.loadError ? `Could not open the item: ${f.loadError}` : ""} />;
  const d = f.form.data;
  const setD = (path: (string | number)[], v: unknown) => f.set((x) => ({ data: setIn(x.data, path, v) }));
  const unknown = Object.keys(d).filter((k) => !SETTINGS_KNOWN.includes(k));
  const yaml = href("text", "settings", id);
  const sittings: Sitting[] = d.ielts?.sittings ?? [];
  const ghGroups: unknown[] = d.github_repository?.groups ?? [];
  const hasIeltsErr = Object.keys(f.errors).some((k) => k.startsWith("ielts."));
  const burmeseOn = burmeseOnIn(d);

  return (
    <SettingsPage on={section} f={f} yaml={yaml} form="settings">
      {section === "site" && (
        <>
          <Section id="set-search" title="Search" why="The description shown in search results and link previews.">
            <Card class="kgrid">
              <div class="kwide">
                <Field label="Search description" multiline rows={4} value={String(d.search_description ?? "")} maxLength={SEARCH_DESCRIPTION_MAX}
                  onInput={(v) => f.set((x) => ({ data: withSearchDescription(x.data ?? {}, v) }))}
                  hint={`${String(d.search_description ?? "").length} of ${SEARCH_DESCRIPTION_MAX} characters. Empty: the Name tile line.`} />
              </div>
            </Card>
          </Section>

          <Section id="set-exhibition" title="Exhibition" why="Controls whether first visits open the exhibition poster.">
            <Card class="kgrid">
              <div class="field kwide">
                <label><input type="checkbox" data-field="exhibition_gate" checked={gateOn(d)}
                  onChange={(e) => f.setNow((x) => ({ data: withGate(x.data ?? {}, (e.currentTarget as HTMLInputElement).checked) }))} /> Show the exhibition to first visits</label>
                <p class="hint">Off: every visit opens the home page. The exhibition page stays.</p>
              </div>
            </Card>
          </Section>

          <RedirectsSection />

          <Section id="set-topics" title="Topics shown first"
            why="The Works filters show these first, in this order. Other topics follow by how often works use them.">
            <details class="set-fold" open={sub === "topics" || undefined}>
              <summary>Edit priority topics</summary>
              <div class="set-fold-body">
                <Topics data={d} works={works} onChange={(k, v) => setD(["work_filters", k], v)} />
              </div>
            </details>
          </Section>

          <Section id="set-langs" title="Languages" why="English only while Burmese stays off.">
            <details class="set-fold" open={sub === "languages" || burmeseOn || undefined}>
              <summary>{burmeseOn ? "Languages (English and Burmese)" : "Languages (English only)"}</summary>
              <div class="set-fold-body">
                <Card class="kgrid">
                  <div class="field kwide">
                    <label><input type="checkbox" data-field="burmese_enabled" checked={burmeseOn}
                      onChange={(e) => f.setNow((x) => ({ data: setLanguageOn(x.data ?? {}, "mm", (e.currentTarget as HTMLInputElement).checked) }))} /> Show Burmese site</label>
                    <p class="hint">Off: the site has no Burmese pages. /mm/ links go to English.</p>
                  </div>
                </Card>
              </div>
            </details>
          </Section>
        </>
      )}

      {section === "tiles" && (
        <>
          <Section id="set-ducks" title="Name tile duck" why="The first rule that matches today picks the Name tile duck.">
            <DuckRulesSection data={d} errors={f.errors} onChange={(v) => setD(["duck_rules"], v)} />
          </Section>

          <Section id="set-ielts" title="IELTS sittings" why="One row per test, oldest first. Only the IELTS tile shows them.">
            <details class="set-fold" open={sub === "ielts" || hasIeltsErr || undefined}>
              <summary>IELTS sittings ({sittings.length.toLocaleString("en-US")})</summary>
              <div class="set-fold-body">
                <Ielts sittings={sittings} errors={f.errors} onChange={(v) => setD(["ielts", "sittings"], v)} />
              </div>
            </details>
          </Section>

          <Section id="set-gh" title="GitHub repositories" why="Repositories that the GitHub tile and its feed show.">
            <details class="set-fold" open={sub === "github" || undefined}>
              <summary>GitHub groups ({ghGroups.length.toLocaleString("en-US")})</summary>
              <div class="set-fold-body">
                {d.github_repository
                  ? <Card class="kfold"><p class="hint">Open a group to change its name or repositories.</p>
                    <TypedValue label="Groups" value={d.github_repository.groups ?? []} onChange={(v) => setD(["github_repository", "groups"], v)} /></Card>
                  : (
                    <Card class="kpad">
                      <p class="muted set-empty">No GitHub groups yet.</p>
                      <div class="ka-btns">
                        <button type="button" class="btn" onClick={() => setD(["github_repository"], { groups: [{ owner: "", label: "", repos: [] }] })}>
                          + Add group
                        </button>
                      </div>
                    </Card>
                  )}
              </div>
            </details>
          </Section>
        </>
      )}

      {unknown.length > 0 && (
        <Section id="set-other" title="Other settings" why="Read-only here. Edit them in Advanced.">
          <details class="field rf-extra set-other kcard">
            <summary>Other settings (read-only)</summary>
            <dl>{unknown.map((k) => <><dt>{humanKey(k)}</dt><dd><code>{JSON.stringify(d[k]).slice(0, 200)}</code></dd></>)}</dl>
            <p><a href={yaml}>Edit in Advanced</a></p>
          </details>
        </Section>
      )}
    </SettingsPage>
  );
}

/** How many published works use each tag of a topic group. */
export function tagCounts(works: WorkRec[], key: string): Map<string, number> {
  const count = new Map<string, number>();
  for (const w of works) {
    if (w.unpublish) continue;
    for (const t of ([] as unknown[]).concat(fieldsOf(w)[key] ?? [])) {
      const s = String(t ?? "").trim();
      if (s) count.set(s, (count.get(s) ?? 0) + 1);
    }
  }
  return count;
}

const works = (n: number) => `${n} work${n === 1 ? "" : "s"}`;

/** Topics shown first: three lists (Conditions, Data sources, Methods), each with Add and suggestions. */
function Topics(p: { data: Record<string, any>; works: WorkRec[]; onChange: (key: string, v: string[]) => void }) {
  return (
    <>
      <div class="kcols">
        {TOPIC_GROUPS.map((g) => {
          const items: string[] = (p.data.work_filters?.[g.key] ?? []).map(String);
          const counts = tagCounts(p.works, g.key);
          const has = (t: string) => items.some((x) => x.toLowerCase() === t.toLowerCase());
          const set = (v: string[]) => p.onChange(g.key, v);
          return (
            <div data-topics={g.key}>
              <p class="kcol-h"><span>{g.label}</span><span>{items.length}</span></p>
              <Card>
                <ItemList label={`${g.label}, in order`} items={items} keyOf={(t) => t} name={(t) => t} title={(t) => t}
                  summary={(t) => works(counts.get(t) ?? 0)} lead="number" empty="None yet."
                  onMove={(a, b) => set(moveItem(items, a, b))}
                  menu={(t, i) => [
                    ...(i > 0 ? [{ label: "Move to top", run: () => set(moveItem(items, i, 0)) }] : []),
                    removeItem(`“${t}”`, () => set(items.filter((_, j) => j !== i))),
                  ]} />
                <AddInput what={g.label.toLowerCase().replace(/s$/, "").replace("data source", "data source")} label={g.label}
                  has={has} onAdd={(t) => set([...items, t])} suggestions={tagSuggestions(p.works, g.key)} />
              </Card>
            </div>
          );
        })}
      </div>
      <Help id="work-filters">Each group shows 6 at first. Drag a row, or press Alt and the arrow keys, to move it.</Help>
    </>
  );
}

const RETAKE = ["", "listening", "reading", "writing", "speaking"];

function Ielts(p: { sittings: Sitting[]; errors: Record<string, string>; onChange: (s: Sitting[]) => void }) {
  const s = p.sittings;
  const at = (i: number, k: string, v: unknown) => p.onChange(setIn(s, [i, k], v));
  const [open, setOpen] = useState<string | null>(null);
  const bad = (i: number) => Object.keys(p.errors).some((k) => k.startsWith(`ielts.${i}.`));
  const name = (x: Sitting, i: number) => `Sitting ${i + 1}${x.date ? ` · ${fmtDay(x.date)}` : ""}`;
  return (
    <Card>
      <ItemList label="IELTS sittings" items={s} keyOf={(_, i) => `s${i}`} name={name} title={name}
        summary={(x) => (bad(s.indexOf(x)) ? <span class="error">Needs a look</span>
          : `Overall ${x.overall === "" ? "–" : x.overall} · L ${x.listening} · R ${x.reading} · W ${x.writing} · S ${x.speaking}${x.retake ? ` · retake ${x.retake}` : ""}`)}
        lead="number" empty="No sittings yet." open={open ?? s.map((_, i) => (bad(i) ? `s${i}` : "")).find(Boolean) ?? null} onOpen={setOpen}
        onMove={(a, b) => p.onChange(moveItem(s, a, b))}
        menu={(x, i) => [removeItem(name(x, i).toLowerCase(), () => p.onChange(s.filter((_, j) => j !== i)))]}
        form={(x, i) => (
          <fieldset class="ielts-set kwide" aria-label={name(x, i)}>
            <legend class="kl-legend">{name(x, i)}</legend>
            <div class="field">
              <label class="label req" for={`ielts-${i}-date`}>Test day</label>
              <input id={`ielts-${i}-date`} class="input" type="date" value={x.date} aria-required="true" aria-invalid={p.errors[`ielts.${i}.date`] ? true : undefined}
                onInput={(e) => at(i, "date", (e.currentTarget as HTMLInputElement).value)} />
            </div>
            {BANDS.map((b) => (
              <div class="field ielts-band">
                <label class="label req" for={`ielts-${i}-${b}`}>{humanKey(b)}</label>
                <input id={`ielts-${i}-${b}`} class="input" type="number" min="0" max="9" step="0.5" inputMode="decimal" value={String(x[b] ?? "")}
                  aria-required="true" aria-invalid={p.errors[`ielts.${i}.${b}`] ? true : undefined}
                  onInput={(e) => { const t = (e.currentTarget as HTMLInputElement).value; at(i, b, t === "" ? "" : Number(t)); }} />
              </div>
            ))}
            <div class="field">
              <label class="label" for={`ielts-${i}-retake`}>One Skill Retake</label>
              <select id={`ielts-${i}-retake`} class="input" value={x.retake ?? ""}
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  const next = { ...x } as any;
                  if (v) next.retake = v; else delete next.retake;
                  p.onChange(setIn(s, [i], next));
                }}>
                {RETAKE.map((r) => <option value={r}>{r ? humanKey(r) : "No"}</option>)}
              </select>
            </div>
            {Object.entries(p.errors).filter(([k]) => k.startsWith(`ielts.${i}.`)).map(([k, m]) => <p class="error kwide">{humanKey(k.split(".")[2])}: {m}</p>)}
          </fieldset>
        )}
        footer={<div class="ka-btns"><button type="button" class="btn" onClick={() => { p.onChange([...s, { date: "", listening: "", reading: "", writing: "", speaking: "", overall: "" }]); setOpen(`s${s.length}`); }}>+ Sitting</button></div>} />
    </Card>
  );
}
