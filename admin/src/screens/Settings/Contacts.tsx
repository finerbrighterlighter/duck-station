/**
 * Settings › Contacts (decisions.md "Profile: one source for identity and contacts", 2026-12-07;
 * one data-entry system, docs/plans/done/2026-12-07-settings-ui.md and mockups/settings-ui.html):
 * the owner's identity, the contact list, and where each entry shows. It edits profile.data
 * identity, contacts and picks (web/src/lib/contacts.ts); the Profile tab edits the other keys
 * of the same item, so each save reads the saved item again and keeps its other keys.
 *
 *   Identity          name, nickname, gender, photo, job title, affiliation, department, faculty
 *   Contact list      one list, one order (drag, or Alt+arrow keys); each row: icon, label, value, the
 *                     "used on" chips (CV, About, vCard, Tile: select one to toggle that pick) and ⋯.
 *                     Select a row to edit it: label dropdown, the number (read by libphonenumber-js,
 *                     with the country of Based in), the address parts, the link.
 *   Where each shows  Full CV, One-page CV ("Same as the full CV"), About page, vCard (entries, photo
 *                     and crop), Contact tile (one email, phone and address, and links; 2026-12-07):
 *                     one folded row each, with the pickers inside.
 *   Dated roles       (2026-12-18, decisions.md "Dated roles") read-only: each role's date, whether it applies
 *                     now, its fields and picks, and its problems. Edit them in Advanced or with `site profile dated`.
 * Every place shows its entries in list order: a pick is a set (contacts.ts withPick).
 */
import { useEffect, useState } from "preact/hooks";
import { listCached } from "../../data";
import type { FileRec } from "../../records";
import { getRecord } from "../../data";
import { moveItem } from "../../forms/json";
import { useRecordForm } from "../../forms/record";
import { Field } from "../../ui";
import { pb } from "../../pb";
import { KINDS, linkHref, newContactId, type ContactKind, type Identity, type SurfaceKey } from "@site/lib/contacts";
import { Chip, ItemList, removeItem } from "../../forms/kit/List";
import { Card, LabelField, Section, urlProblem } from "../../forms/kit/parts";
import { PhoneField } from "../../forms/kit/PhoneField";
import { defaultCountry } from "../../forms/kit/phone";
import { useSaveEntry } from "../../forms/kit/SaveBar";
import {
  ADDRESS_FIELDS, CHIPS, chipFits, chipOn, contactData, contactErrors, contactForm, contactWarnings, datedRows, dropMissing, entryText,
  needsLook, newDatedId, storedDated, surfaceSummary, tileSummary, toggleChip, valueText, withPick,
  type ContactForm, type DatedRow, type FormContact, type FormDated,
} from "./contacts";
import { useSingleton } from "./SettingsForm";
import { SettingsPage, SettingsWait } from "./page";
import { VcardPhoto } from "./VcardPhoto";
import { MediaPathInput } from "../../media/MediaPathPicker";
import "./settings.css";

const IDENTITY: { key: keyof Identity; label: string; sub?: string; hint?: string }[] = [
  { key: "name", label: "Name" },
  { key: "nickname", label: "Nickname", sub: "vCard" },
  { key: "job_title", label: "Job title" },
  { key: "affiliation", label: "Affiliation", hint: "The university or employer." },
  { key: "department", label: "Department" },
  { key: "faculty", label: "Faculty" },
  { key: "gender", label: "Gender", sub: "vCard", hint: "One letter, for example M." },
  { key: "photo", label: "Profile photo", hint: "The Media address of your photo." },
];

/** Label choices by type (Custom… gives a free text). */
const LABELS: Record<ContactKind, string[]> = {
  email: ["Work", "Personal"], phone: ["Work", "Personal", "Mobile", "Home"], fax: ["Work", "Home"],
  address: ["Work", "Home"], link: ["Website", "Work site", "ORCID", "Google Scholar", "LinkedIn", "GitHub"],
};
const ICON: Record<ContactKind, string> = { email: "@", phone: "☎", fax: "⎙", address: "⌂", link: "↗" };
const linkIcon = (label: string) => ({ orcid: "iD", "google scholar": "G", linkedin: "in", github: "gh" } as Record<string, string>)[label.trim().toLowerCase()] ?? "↗";
const kindName = (k: ContactKind) => KINDS.find((x) => x.kind === k)?.label ?? k;

export const FILE_FIELDS = { fields: "id,collectionId,path,file,unpublish,published" };

export function ContactsScreen() {
  const { id, error } = useSingleton("profile");
  if (error || !id) return <SettingsWait on="identity" error={error} />;
  return <ContactsForm id={id} key={id} />;
}

function ContactsForm({ id }: { id: string }) {
  const [files, setFiles] = useState<FileRec[]>([]);
  const [filesLoaded, setFilesLoaded] = useState(false);
  const [country, setCountry] = useState("");
  const [settings, setSettings] = useState<Record<string, any> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [openDated, setOpenDated] = useState<string | null>(null);
  useEffect(() => { listCached("files", FILE_FIELDS).then((r) => { setFiles(r); setFilesLoaded(true); }).catch(() => {}); }, []);
  // the default country of a number without a country code: Based in now (settings.data.based_in)
  useEffect(() => { listCached("settings", { sort: "created", fields: "id,data" }).then((s) => { setCountry(defaultCountry(s[0]?.data)); setSettings(s[0]?.data ?? null); }).catch(() => setCountry(defaultCountry(null))); }, []);
  const f = useRecordForm<ContactForm, "profile">({
    coll: "profile",
    id,
    key: `form/profile/${id}/contacts`,
    toForm: (r) => contactForm(r?.data),
    // only identity, contacts and picks change; the other keys stay as saved now (another tab may have saved)
    toFields: async (form, r) => {
      const fresh = r ? await getRecord("profile", r.id).catch(() => r) : r;
      return { data: contactData(form, fresh?.data) };
    },
    validate: (form) => contactErrors(form),
  });
  useSaveEntry(f);
  if (f.loadError || !f.loaded) return <SettingsWait on="identity" error={f.loadError ? `Could not open the item: ${f.loadError}` : ""} />;

  const form = f.form;
  const list = form.contacts;
  const order = list.map((c) => c.id);
  const setRow = (i: number, part: Partial<FormContact>) => f.set((x) => ({ ...x, contacts: x.contacts.map((c, j) => (j === i ? { ...c, ...part } : c)) }));
  const images = filesLoaded ? files.filter((x) => !x.unpublish && x.file).map((x) => String(x.path)) : undefined;
  const warn = contactWarnings(form, images);
  const look = list.filter(needsLook).length + Object.keys(f.errors).length;
  const dated = datedRows({ ...(f.rec?.data ?? {}), dated: storedDated(form.dated) }, list, settings, new Date());
  const add = (kind: ContactKind) => {
    const nid = newContactId(order);
    const label = kind === "link" ? "" : "Work";
    f.set((x) => ({ ...x, contacts: [...x.contacts, kind === "address"
      ? { id: nid, kind, label, value: "", parts: { unit: "", building: "", street: "", district: "", city: "", postcode: "", country: "" } }
      : { id: nid, kind, label, value: "" }] }));
    setOpen(nid);
  };

  return (
    <SettingsPage on="identity" f={f} yaml={f.rec ? `#/text/profile/${f.rec.id}` : undefined} form="contacts">
      <Section id="ct-id" title="Identity" why="Your name and job. The CVs, the About page and the vCard use them.">
        {dated.some((d) => d.now) && <p class="hint" data-dated-now>A dated role applies now. The site shows its values over these.</p>}
        <Card class="kgrid">
          {IDENTITY.map((s) => s.key === "photo" ? (
            <Field label={s.label} hint={s.hint}>
              {(fid) => (
                <MediaPathInput id={fid} value={form.identity.photo} files={files}
                  onInput={(v) => f.set((x) => ({ ...x, identity: { ...x.identity, photo: v } }))} />
              )}
            </Field>
          ) : (
            <Field label={s.sub ? `${s.label} · ${s.sub}` : s.label} hint={s.hint} value={form.identity[s.key]}
              onInput={(v) => f.set((x) => ({ ...x, identity: { ...x.identity, [s.key]: v } }))} />
          ))}
        </Card>
      </Section>

      <Section id="ct-list" title="Contact list"
        why="Every email, phone and link in one place. Drag to set the order; every place uses this order."
        aside={look > 0 && <p class="ks-pill" data-needs-look><span aria-hidden="true">●</span> {look} {look === 1 ? "needs" : "need"} a look</p>}>
        <Card>
          <ItemList label="Contact list" items={list} keyOf={(c) => c.id} open={open} onOpen={setOpen}
            name={(c, i) => `${c.label || kindName(c.kind)} ${kindName(c.kind).toLowerCase()} (contact ${i + 1})`}
            lead={(c) => (c.kind === "link" ? linkIcon(c.label) : ICON[c.kind])}
            title={(c) => (c.kind === "email" || c.kind === "link" ? c.label || kindName(c.kind) : `${c.label || "No label"} · ${kindName(c.kind)}`)}
            summary={(c, i) => <RowValue c={c} error={f.errors[`contacts.${i}.value`] || f.errors[`contacts.${i}.href`]} />}
            chips={(c) => CHIPS.map((k) => (
              <Chip label={k.label} name={entryText(c)} on={chipOn(form, c, k.key)} disabled={!chipFits(k.key, c)}
                onToggle={() => f.setNow((x) => toggleChip(x, c, k.key))} />
            ))}
            onMove={(a, b) => f.setNow((x) => ({ ...x, contacts: moveItem(x.contacts, a, b) }))}
            menu={(c, i) => [
              ...(i > 0 ? [{ label: "Move to top", run: () => f.setNow((x) => ({ ...x, contacts: moveItem(x.contacts, i, 0) })) }] : []),
              removeItem(`contact ${i + 1} (${entryText(c)})`, () => f.setNow((x) => ({ ...x, contacts: x.contacts.filter((_, j) => j !== i) }))),
            ]}
            form={(c, i) => <ContactFields c={c} i={i} country={country} errors={f.errors} set={(part) => setRow(i, part)} />}
            footer={(
              <div class="ka-btns" role="group" aria-label="Add contact">
                {KINDS.map((k) => <button type="button" class="btn" onClick={() => add(k.kind)}>+ {k.label}</button>)}
              </div>
            )} />
        </Card>
      </Section>

      <Section id="ct-where" title="Where each shows" why="Each place picks from the list. The chips above are a shortcut to the same choices.">
        <Card>
          <ItemList label="Where each shows" items={PLACES} keyOf={(p) => p.key} name={(p) => p.label} title={(p) => p.label}
            lead={(p) => p.icon} open={place} onOpen={setPlace}
            summary={(p) => (p.key === "vcard"
              ? `${form.picks.vcard.length} ${form.picks.vcard.length === 1 ? "entry" : "entries"} · photo ${(form.picks.vcard_photo || form.identity.photo || "none").split("/").pop()}${form.picks.vcard_photo_crop ? " (own crop)" : " (square crop)"}`
              : p.key === "tile" ? tileSummary(form) : surfaceSummary(form, p.key))}
            form={(p) => (
              <div class="kwide" data-pick={p.key}>
                {p.key === "cv_short" && (
                  <div class="field">
                    <label><input type="checkbox" data-field="same-as-full" checked={!!form.picks.cv_short.same_as_full}
                      onChange={(e) => {
                        const on = (e.currentTarget as HTMLInputElement).checked;
                        f.setNow((x) => ({ ...x, picks: { ...x.picks, cv_short: on ? { ...x.picks.cv_short, same_as_full: true } : { ...x.picks.cv_full, same_as_full: undefined } } }));
                      }} /> Same as the full CV</label>
                    <p class="hint">Untick to choose its own email, phone and links.</p>
                  </div>
                )}
                {(p.key === "cv_full" || p.key === "about" || (p.key === "cv_short" && !form.picks.cv_short.same_as_full)) && (
                  <SurfacePicker k={p.key as SurfaceKey} form={form} order={order} set={f.setNow} />
                )}
                {p.key === "vcard" && (
                  <>
                    <p class="hint">The contact card file. Your identity is in it too.</p>
                    <PickList ids={form.picks.vcard} list={list} name="vcard" order={order}
                      onChange={(ids) => f.setNow((x) => ({ ...x, picks: { ...x.picks, vcard: ids } }))} />
                    <VcardPhoto files={files} photo={form.picks.vcard_photo} base={form.identity.photo} crop={form.picks.vcard_photo_crop}
                      onFiles={setFiles}
                      onChange={(photo, crop) => f.setNow((x) => ({ ...x, picks: { ...x.picks, vcard_photo: photo, vcard_photo_crop: crop } }))} />
                  </>
                )}
                {p.key === "tile" && <TilePicker form={form} order={order} set={f.setNow} />}
              </div>
            )} />
        </Card>
        {warn.length > 0 && (
          <div class="rf-warn" role="status" data-contact-warnings>
            <ul>{warn.map((w) => <li>{w}</li>)}</ul>
            {warn.some((w) => w.includes("not in the list")) && (
              <button type="button" class="btn btn-quiet" onClick={() => f.setNow((x) => dropMissing(x))}>Remove missing picks</button>
            )}
          </div>
        )}
      </Section>

      <DatedRolesEditor
        rows={dated}
        items={form.dated}
        contacts={list}
        order={order}
        basePicks={form.picks}
        open={openDated}
        onOpen={setOpenDated}
        onAdd={() => {
          const nid = newDatedId(form.dated.map((d) => d.id));
          f.set((x) => ({ ...x, dated: [...x.dated, { id: nid, from: "", note: "", identity: {}, picks: {} }] }));
          setOpenDated(nid);
        }}
        onChange={(i, next) => f.set((x) => ({ ...x, dated: x.dated.map((d, j) => (j === i ? next : d)) }))}
        onRemove={(i) => f.setNow((x) => ({ ...x, dated: x.dated.filter((_, j) => j !== i) }))}
      />
    </SettingsPage>
  );
}

const DATED_IDENTITY: { key: keyof Identity; label: string }[] = [
  { key: "job_title", label: "Job title" },
  { key: "affiliation", label: "Affiliation" },
  { key: "department", label: "Department" },
  { key: "faculty", label: "Faculty" },
  { key: "photo", label: "Profile photo" },
];

/** Dated roles editor (decisions.md "Dated roles", 2026-12-18; Admin CRUD 2026-12-27). */
function DatedRolesEditor(p: {
  rows: DatedRow[];
  items: FormDated[];
  contacts: FormContact[];
  order: string[];
  basePicks: ContactForm["picks"];
  open: string | null;
  onOpen: (id: string | null) => void;
  onAdd: () => void;
  onChange: (i: number, next: FormDated) => void;
  onRemove: (i: number) => void;
}) {
  return (
    <Section id="ct-dated" title="Dated roles" why="Your job and picks from a start date.">
      <Card>
        <ItemList
          label="Dated roles"
          items={p.items}
          keyOf={(d, i) => d.id || `dated-${i}`}
          open={p.open}
          onOpen={p.onOpen}
          name={(d, i) => `${d.note || d.id || `role ${i + 1}`} (${d.from || "no date"})`}
          lead={(_, i) => (p.rows[i]?.now ? "●" : "◷")}
          title={(d, i) => `${d.from || "(no date)"} · ${p.rows[i]?.now ? "Applies now" : "Coming up"}${d.note ? ` · ${d.note}` : ""}`}
          summary={(_, i) => {
            const r = p.rows[i];
            if (!r) return null;
            return (
              <>
                {r.lines.length ? r.lines.join(" · ") : "No changes set yet"}
                {r.problems.length > 0 && <span class="error"> · {r.problems[0]}</span>}
              </>
            );
          }}
          menu={(d, i) => [removeItem(`role ${d.note || d.id || i + 1}`, () => p.onRemove(i))]}
          form={(d, i) => (
            <DatedRoleFields
              item={d}
              row={p.rows[i]}
              contacts={p.contacts}
              order={p.order}
              basePicks={p.basePicks}
              onChange={(next) => p.onChange(i, next)}
            />
          )}
          footer={(
            <div class="ka-btns">
              <button type="button" class="btn" onClick={p.onAdd}>+ Add role</button>
            </div>
          )}
        />
      </Card>
    </Section>
  );
}

function DatedRoleFields(p: {
  item: FormDated;
  row?: DatedRow;
  contacts: FormContact[];
  order: string[];
  basePicks: ContactForm["picks"];
  onChange: (next: FormDated) => void;
}) {
  const { item, contacts, order, basePicks } = p;
  const setIdent = (k: string, v: string) => {
    const next = { ...item.identity };
    if (v.trim()) next[k] = v;
    else delete next[k];
    p.onChange({ ...item, identity: next });
  };
  const togglePlace = (k: SurfaceKey | "vcard" | "tile", on: boolean) => {
    const next = { ...item.picks };
    if (!on) { delete next[k]; }
    else if (k === "vcard") next.vcard = [...basePicks.vcard];
    else if (k === "tile") next.tile = { ...basePicks.tile, links: [...basePicks.tile.links] };
    else next[k] = { ...basePicks[k], links: [...basePicks[k].links] };
    p.onChange({ ...item, picks: next });
  };
  const setPlacePick = (k: string, val: unknown) => p.onChange({ ...item, picks: { ...item.picks, [k]: val } });

  return (
    <div class="kwide" data-dated={item.id || undefined}>
      <div class="kgrid kgrid-flat">
        <Field label="ID" value={item.id} hint="Short unique name." onInput={(v) => p.onChange({ ...item, id: v })} />
        <Field label="Start date" type="date" value={item.from} onInput={(v) => p.onChange({ ...item, from: v })} />
        <Field label="Note" value={item.note} onInput={(v) => p.onChange({ ...item, note: v })} />
      </div>
      <div class="kgrid kgrid-flat">
        {DATED_IDENTITY.map((s) => (
          <Field key={s.key} label={s.label} value={item.identity[s.key] ?? ""} hint="Empty: keeps the current value."
            onInput={(v) => setIdent(s.key, v)} />
        ))}
      </div>
      <div class="ct-dated-picks">
        {PLACES.map((pl) => {
          const on = pl.key in item.picks;
          const val = item.picks[pl.key];
          return (
            <div key={pl.key} class="field">
              <label>
                <input type="checkbox" checked={on} onChange={(e) => togglePlace(pl.key, (e.currentTarget as HTMLInputElement).checked)} /> Override {pl.label}
              </label>
              {on && pl.key === "vcard" && (
                <PickList ids={Array.isArray(val) ? val : []} list={contacts} name={`dated-${item.id}-vcard`} order={order}
                  onChange={(ids) => setPlacePick("vcard", ids)} />
              )}
              {on && pl.key === "tile" && (
                <DatedTilePick pick={val ?? {}} contacts={contacts} order={order} onChange={(v) => setPlacePick("tile", v)} />
              )}
              {on && (pl.key === "cv_full" || pl.key === "cv_short" || pl.key === "about") && (
                <DatedSurfacePick k={pl.key} pick={val ?? {}} contacts={contacts} order={order} onChange={(v) => setPlacePick(pl.key, v)} />
              )}
            </div>
          );
        })}
      </div>
      {p.row && p.row.problems.length > 0 && (
        <ul class="error" data-dated-errors>{p.row.problems.map((x) => <li>{x}</li>)}</ul>
      )}
    </div>
  );
}

function DatedSurfacePick(p: { k: SurfaceKey; pick: Record<string, any>; contacts: FormContact[]; order: string[]; onChange: (v: Record<string, any>) => void }) {
  const sel = (part: "email" | "phone", label: string) => (
    <div class="field">
      <label class="label">{label}</label>
      <select class="input" value={String(p.pick[part] ?? "")} onChange={(e) => p.onChange({ ...p.pick, [part]: (e.currentTarget as HTMLSelectElement).value })}>
        <option value="">None</option>
        {p.contacts.filter((c) => c.kind === part).map((c) => <option value={c.id}>{entryText(c)}</option>)}
      </select>
    </div>
  );
  return (
    <div class="ct-pick">
      <div class="kgrid kgrid-flat">{sel("email", "Email")}{sel("phone", "Phone")}</div>
      <PickList ids={Array.isArray(p.pick.links) ? p.pick.links : []} list={p.contacts.filter((c) => c.kind === "link")} name={`dated-${p.k}-links`} legend="Links" order={p.order}
        onChange={(ids) => p.onChange({ ...p.pick, links: ids })} />
    </div>
  );
}

function DatedTilePick(p: { pick: Record<string, any>; contacts: FormContact[]; order: string[]; onChange: (v: Record<string, any>) => void }) {
  const sel = (part: "email" | "phone" | "address", label: string) => (
    <div class="field">
      <label class="label">{label}</label>
      <select class="input" value={String(p.pick[part] ?? "")} onChange={(e) => p.onChange({ ...p.pick, [part]: (e.currentTarget as HTMLSelectElement).value })}>
        <option value="">None</option>
        {p.contacts.filter((c) => c.kind === part).map((c) => <option value={c.id}>{entryText(c)}</option>)}
      </select>
    </div>
  );
  return (
    <div class="ct-pick">
      <div class="kgrid kgrid-flat">{sel("email", "Email")}{sel("phone", "Phone")}{sel("address", "Address")}</div>
      <PickList ids={Array.isArray(p.pick.links) ? p.pick.links : []} list={p.contacts.filter((c) => c.kind === "link")} name="dated-tile-links" legend="Links" order={p.order}
        onChange={(ids) => p.onChange({ ...p.pick, links: ids })} />
    </div>
  );
}

const PLACES: { key: SurfaceKey | "vcard" | "tile"; label: string; icon: string }[] = [
  { key: "cv_full", label: "Full CV", icon: "CV" },
  { key: "cv_short", label: "One-page CV", icon: "cv" },
  { key: "about", label: "About page", icon: "A" },
  { key: "vcard", label: "vCard", icon: "◧" },
  { key: "tile", label: "Contact tile", icon: "▦" },
];

/** The value line of a row: mono value (a phone's display), a link's target, or what needs a look. */
function RowValue({ c, error }: { c: FormContact; error?: string }) {
  const v = valueText(c);
  return (
    <>
      <span class={c.kind === "address" ? undefined : "kl-mono"}>{v || "(empty)"}</span>
      {c.kind === "link" && c.href && <> → {c.href.replace(/^https?:\/\//, "").replace(/\/$/, "")}</>}
      {error ? <span class="error"> · {error}</span> : needsLook(c) && <span class="kl-look"> · open to check the number</span>}
    </>
  );
}

/** The fields of one entry, inside its open row. */
function ContactFields(p: { c: FormContact; i: number; country: string; errors: Record<string, string>; set: (part: Partial<FormContact>) => void }) {
  const { c, i } = p;
  const err = (k: string) => p.errors[`contacts.${i}.${k}`];
  return (
    <>
      <div class="field">
        <label class="label" for={`ct-${i}-type`}>Type</label>
        <select id={`ct-${i}-type`} class="input" value={c.kind}
          onChange={(e) => {
            const kind = (e.currentTarget as HTMLSelectElement).value as ContactKind;
            p.set(kind === "address"
              ? { kind, parts: c.parts ?? { unit: "", building: "", street: c.value, district: "", city: "", postcode: "", country: "" }, raw: undefined, problem: undefined, display: undefined }
              : { kind, raw: undefined, problem: undefined, ...(kind === "phone" || kind === "fax" ? {} : { display: undefined }) });
          }}>
          {KINDS.map((k) => <option value={k.kind}>{k.label}</option>)}
        </select>
      </div>
      <LabelField id={`ct-${i}-label`} value={c.label} options={LABELS[c.kind]} onChange={(v) => p.set({ label: v })} />
      {(c.kind === "phone" || c.kind === "fax") && (
        <div class="kwide-2">
          <PhoneField id={`ct-${i}-value`} label="Number" raw={c.raw} value={c.value} display={c.display} country={p.country}
            onChange={(x) => p.set({ raw: x.raw, value: x.value, display: x.display, problem: x.problem })} />
        </div>
      )}
      {c.kind === "email" && (
        <Field label="Email" type="email" value={c.value} error={err("value")} onInput={(v) => p.set({ value: v })} />
      )}
      {c.kind === "link" && (
        <>
          <Field label="Value" value={c.value} error={err("value")} hint="A web address, or an ID (ORCID, Google Scholar)." onInput={(v) => p.set({ value: v })} />
          <Field label="Link" value={c.href ?? ""} placeholder={linkHref({ ...c, href: "" })} error={err("href") || (c.href ? urlProblem(c.href, true) : "")}
            hint="Empty: made from the value." onInput={(v) => p.set({ href: v })} />
        </>
      )}
      {c.kind === "address" && ADDRESS_FIELDS.map((a) => (
        <Field label={a.label} value={c.parts?.[a.key] ?? ""}
          onInput={(v) => p.set({ parts: { ...(c.parts ?? { unit: "", building: "", street: "", district: "", city: "", postcode: "", country: "" }), [a.key]: v } })} />
      ))}
    </>
  );
}

type SetForm = (fn: (x: ContactForm) => ContactForm) => void;

/** Email and phone (with None) and the links of one place. A removed entry shows as "(not in the list)". */
function SurfacePicker(p: { k: SurfaceKey; form: ContactForm; order: string[]; set: SetForm }) {
  const pick = p.form.picks[p.k];
  const list = p.form.contacts;
  const setPick = (part: Partial<typeof pick>) => p.set((x) => ({ ...x, picks: { ...x.picks, [p.k]: { ...x.picks[p.k], ...part } } }));
  const select = (part: "email" | "phone", label: string) => {
    const opts = list.filter((c) => c.kind === part);
    const gone = pick[part] && !list.some((c) => c.id === pick[part]);
    return (
      <div class="field">
        <label class="label" for={`ct-${p.k}-${part}`}>{label}</label>
        <select id={`ct-${p.k}-${part}`} class="input" value={pick[part]} onChange={(e) => setPick({ [part]: (e.currentTarget as HTMLSelectElement).value })}>
          <option value="">None</option>
          {gone && <option value={pick[part]}>(not in the list)</option>}
          {opts.map((c) => <option value={c.id}>{entryText(c)}</option>)}
        </select>
      </div>
    );
  };
  return (
    <div class="ct-pick" data-surface={p.k}>
      {p.k === "about" && <p class="hint">Search engines read the links. The email is on protected documents.</p>}
      <div class="kgrid kgrid-flat">
        {select("email", "Email")}
        {select("phone", "Phone")}
      </div>
      <PickList ids={pick.links} list={list.filter((c) => c.kind === "link")} name={`${p.k}-links`} legend="Links" order={p.order}
        onChange={(ids) => setPick({ links: ids })} />
    </div>
  );
}

/** The Contact tile: one email, phone and address (each with None), and links. Each tile ticks what it shows. */
function TilePicker(p: { form: ContactForm; order: string[]; set: SetForm }) {
  const pick = p.form.picks.tile;
  const list = p.form.contacts;
  const setPick = (part: Partial<typeof pick>) => p.set((x) => ({ ...x, picks: { ...x.picks, tile: { ...x.picks.tile, ...part } } }));
  const select = (part: "email" | "phone" | "address", label: string) => {
    const opts = list.filter((c) => c.kind === part);
    const gone = pick[part] && !list.some((c) => c.id === pick[part]);
    return (
      <div class="field">
        <label class="label" for={`ct-tile-${part}`}>{label}</label>
        <select id={`ct-tile-${part}`} class="input" value={pick[part]} onChange={(e) => setPick({ [part]: (e.currentTarget as HTMLSelectElement).value })}>
          <option value="">None</option>
          {gone && <option value={pick[part]}>(not in the list)</option>}
          {opts.map((c) => <option value={c.id}>{entryText(c)}</option>)}
        </select>
      </div>
    );
  };
  return (
    <div class="ct-pick" data-surface="tile">
      <p class="hint">Every Contact tile uses these. Each tile ticks what it shows.</p>
      <div class="kgrid kgrid-flat">
        {select("email", "Email")}
        {select("phone", "Phone")}
        {select("address", "Address")}
      </div>
      <PickList ids={pick.links} list={list.filter((c) => c.kind === "link")} name="tile-links" legend="Links" order={p.order}
        onChange={(ids) => setPick({ links: ids })} />
    </div>
  );
}

/** Check boxes for entries, saved in list order; picks of removed entries show and can be unticked. */
function PickList(p: { ids: string[]; list: FormContact[]; name: string; legend?: string; order: string[]; onChange: (ids: string[]) => void }) {
  const gone = p.ids.filter((i) => !p.order.includes(i));
  return (
    <div class="ct-checks" role="group" aria-label={p.legend ?? "Entries"}>
      {p.legend && <span class="label">{p.legend}</span>}
      {p.list.length === 0 && <p class="hint">No entries of this type yet.</p>}
      {p.list.map((c) => (
        <label class="ct-check"><input type="checkbox" checked={p.ids.includes(c.id)}
          onChange={(e) => p.onChange(withPick(p.ids, c.id, (e.currentTarget as HTMLInputElement).checked, p.order))} /> {entryText(c)}</label>
      ))}
      {gone.map((id) => (
        <label class="ct-check ct-gone"><input type="checkbox" checked onChange={() => p.onChange(p.ids.filter((x) => x !== id))} /> (not in the list)</label>
      ))}
    </div>
  );
}
