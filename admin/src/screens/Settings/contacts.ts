/**
 * Settings › Contacts (decisions.md "Profile: one source for identity and contacts", 2026-12-07;
 * one data-entry system, docs/plans/done/2026-12-07-settings-ui.md), logic without UI. The form edits
 * three keys of profile.data: identity, contacts, picks (web/src/lib/contacts.ts). Every other key
 * of the profile stays as saved now.
 *
 *   contactForm(data)              the form value of profile.data
 *   contactData(form, saved)       profile.data with the three keys from the form
 *   contactErrors(form)            {"contacts.<i>.value": text}: bad email, bad phone, bad link
 *   contactWarnings(form, images)  picks that name a removed entry, a vCard photo not in Media
 *   needsLook(c)                   an entry to check: a phone or fax not read as a number yet
 *   dropMissing(form)              the picks without removed entries
 *   withPick(ids, id, on, order)   a pick list with one entry on or off, in list order
 *   chipsOf(form, c) / toggleChip  the "used on" chips of a row (CV, About, vCard, Tile)
 *   tileSummary(form)              the Contact tile row ("Work email · work phone · work address · Work site")
 *   surfaceSummary(form, key)      one line per place ("Personal email · no phone · Website, ORCID")
 *   datedRows(data, contacts, settings, now)  the dated roles, read-only (edit them in Advanced or `site profile dated`)
 */
import { ADDRESS_KEYS, addressText, contactsOf, identityOf, missingPicks, picksOf, pickLabel, shownValue, tileIds,
  type Address, type Contact, type Identity, type Picks, type SurfaceKey, type TilePick } from "@site/lib/contacts";
import { emailProblem } from "../../forms/kit/parts";
import { MISSING, activeDated, datedProblems, type DatedEntry } from "@site/lib/dated-profile";

/** A row of the form: a contact, and for a phone or fax the typed text and its problem (not stored). */
export type FormContact = Contact & { raw?: string; problem?: string };
export type FormDated = {
  id: string;
  from: string;
  note: string;
  identity: Record<string, string>;
  picks: Record<string, any>;
};
export type ContactForm = { identity: Identity; contacts: FormContact[]; picks: Picks; dated: FormDated[] };

function parseDated(data: Record<string, any> | null | undefined): FormDated[] {
  const raw = Array.isArray(data?.dated) ? data!.dated : [];
  return raw.filter((e: unknown) => !!e && typeof e === "object" && !Array.isArray(e)).map((e: any) => ({
    id: typeof e.id === "string" ? e.id : "",
    from: typeof e.from === "string" ? e.from : "",
    note: typeof e.note === "string" ? e.note : "",
    identity: e.identity && typeof e.identity === "object" && !Array.isArray(e.identity) ? { ...e.identity } : {},
    picks: e.picks && typeof e.picks === "object" && !Array.isArray(e.picks) ? structuredClone(e.picks) : {},
  }));
}

export function newDatedId(existing: string[]): string {
  const taken = new Set(existing);
  for (let n = 1; n < 1000; n++) {
    const id = `role-${n}`;
    if (!taken.has(id)) return id;
  }
  return `role-${Date.now()}`;
}

export function storedDated(list: FormDated[]): DatedEntry[] {
  return list.map((d) => {
    const id = d.id.trim();
    const from = d.from.trim();
    const note = d.note.trim();
    const ident: Record<string, string> = {};
    for (const [k, v] of Object.entries(d.identity ?? {})) {
      const t = String(v ?? "").trim();
      if (t !== "") ident[k] = t;
    }
    const picks: Record<string, any> = {};
    for (const [k, v] of Object.entries(d.picks ?? {})) {
      if (v !== undefined) picks[k] = v;
    }
    return {
      id,
      from,
      ...(note ? { note } : {}),
      ...(Object.keys(ident).length ? { identity: ident } : {}),
      ...(Object.keys(picks).length ? { picks } : {}),
    };
  });
}

export function contactForm(data: Record<string, any> | null | undefined): ContactForm {
  return { identity: identityOf(data), contacts: contactsOf(data), picks: picksOf(data), dated: parseDated(data) };
}

const isPhone = (c: Contact) => c.kind === "phone" || c.kind === "fax";

/** The stored entry: trimmed text; a phone with value and display; an address as parts; an href only on a link. */
export function storedContact(c: FormContact): Record<string, any> {
  const base = { id: c.id, kind: c.kind, label: c.label.trim() };
  if (c.kind === "address") {
    const p = c.parts ?? { unit: "", building: "", street: c.value, district: "", city: "", postcode: "", country: "" };
    return { ...base, parts: Object.fromEntries(ADDRESS_KEYS.map((k) => [k, String(p[k] ?? "").trim()])) };
  }
  const href = c.kind === "link" ? String(c.href ?? "").trim() : "";
  const display = isPhone(c) && c.display?.trim() ? { display: c.display.trim() } : {};
  return { ...base, value: c.value.trim(), ...display, ...(href ? { href } : {}) };
}

/** The saved form: the entries (storedContact), the picks in list order, no empty crop. */
export function contactData(form: ContactForm, saved: Record<string, any> | null | undefined): Record<string, any> {
  const contacts = form.contacts.map(storedContact);
  const order = form.contacts.map((c) => c.id);
  const sorted = (ids: string[]) => withPick(ids, "", false, order);
  const one = (s: Picks["about"]) => ({ email: s.email, phone: s.phone, links: sorted(s.links), ...(s.same_as_full ? { same_as_full: true } : {}) });
  const { vcard_photo_crop, ...rest } = form.picks;
  const picks = {
    ...rest, cv_full: one(rest.cv_full), cv_short: one(rest.cv_short), about: one(rest.about),
    vcard: sorted(rest.vcard), tile: { ...rest.tile, links: sorted(rest.tile.links) }, vcard_photo: rest.vcard_photo.trim(), ...(vcard_photo_crop ? { vcard_photo_crop } : {}),
  };
  const identity = Object.fromEntries(Object.entries(form.identity).map(([k, v]) => [k, String(v ?? "").trim()]));
  const dated = storedDated(form.dated ?? []);
  const base: Record<string, any> = { ...(saved ?? {}), identity, contacts, picks };
  if (dated.length) base.dated = dated;
  else delete base.dated;
  return base;
}

export function contactErrors(form: ContactForm): Record<string, string> {
  const e: Record<string, string> = {};
  form.contacts.forEach((c, i) => {
    const v = c.value.trim();
    if (c.kind === "email" && emailProblem(v)) e[`contacts.${i}.value`] = emailProblem(v);
    if (isPhone(c) && c.problem) e[`contacts.${i}.value`] = c.problem;
    else if (isPhone(c) && v && !/\d/.test(v)) e[`contacts.${i}.value`] = "Write the number with digits.";
    const h = String(c.href ?? "").trim();
    if (c.kind === "link" && h && !/^https?:\/\/\S+$/.test(h)) e[`contacts.${i}.href`] = "Start the link with https://.";
  });
  const dProbs = datedProblems({ contacts: form.contacts, dated: storedDated(form.dated ?? []) });
  for (const [idx, list] of Object.entries(dProbs)) {
    const fatal = list.find((msg) => !msg.startsWith(MISSING));
    if (fatal) e[`dated.${idx}`] = fatal;
  }
  return e;
}

/** A phone or fax whose number was never read (typed before 2026-12-07): open it once to check. */
export const needsLook = (c: Contact): boolean => isPhone(c) && !!c.value && !c.display;

/** Warnings for the owner: picks that name an entry that is not in the list, a vCard photo not in Media. */
export function contactWarnings(form: ContactForm, images?: string[]): string[] {
  const data = { contacts: form.contacts, picks: form.picks };
  const out = missingPicks(data).map((m) => `${pickLabel(m.path)}: the picked entry is not in the list. The site skips it.`);
  const photo = form.picks.vcard_photo || form.identity.photo;
  if (images && photo && !images.includes(photo)) out.push(`vCard photo: ${photo} is not in Media. The vCard has no photo.`);
  return out;
}

/** The picks without ids that are not in the list. */
export function dropMissing(form: ContactForm): ContactForm {
  const have = new Set(form.contacts.map((c) => c.id));
  const p = form.picks;
  const one = (s: Picks["about"]) => ({ ...s, email: have.has(s.email) ? s.email : "", phone: have.has(s.phone) ? s.phone : "", links: s.links.filter((i) => have.has(i)) });
  return { ...form, picks: { ...p, cv_full: one(p.cv_full), cv_short: one(p.cv_short), about: one(p.about), vcard: p.vcard.filter((i) => have.has(i)),
    tile: { email: have.has(p.tile.email) ? p.tile.email : "", phone: have.has(p.tile.phone) ? p.tile.phone : "", address: have.has(p.tile.address) ? p.tile.address : "", links: p.tile.links.filter((i) => have.has(i)) } } };
}

/** `ids` with `id` on or off, in the order of `order` (the list order is the display order). */
export function withPick(ids: string[], id: string, on: boolean, order: string[]): string[] {
  const set = new Set(ids.filter((x) => x !== id));
  if (on && id) set.add(id);
  const known = order.filter((x) => set.has(x));
  return [...known, ...ids.filter((x) => set.has(x) && !order.includes(x))];
}

/** The text of an entry: a phone's display, an address joined, else the value. */
export const valueText = (c: FormContact): string =>
  c.kind === "address" ? addressText(c.parts ?? { unit: "", building: "", street: c.value, district: "", city: "", postcode: "", country: "" }) : shownValue(c);

/** One line for an entry in a picker: "Work: htun.tez@mahidol.ac.th". */
export const entryText = (c: FormContact): string => `${c.label || c.kind}: ${valueText(c) || "(empty)"}`;

// ------------------------------------------------------------------ chips

export type ChipKey = "cv" | "about" | "vcard" | "tile";
export const CHIPS: { key: ChipKey; label: string }[] = [
  { key: "cv", label: "CV" }, { key: "about", label: "About" }, { key: "vcard", label: "vCard" }, { key: "tile", label: "Tile" },
];

/** Can this place show this kind? The CVs and About show an email, a phone and links; the Contact tile also an address. */
export const chipFits = (k: ChipKey, c: Contact): boolean =>
  k === "cv" || k === "about" ? ["email", "phone", "link"].includes(c.kind) : k === "tile" ? c.kind !== "fax" : true;

/** The tile pick with the entry on or off: an email, phone or address replaces the tile's one; a link joins the links. */
export function withTilePick(t: TilePick, c: Contact, on: boolean, order: string[]): TilePick {
  if (c.kind === "link") return { ...t, links: withPick(t.links, c.id, on, order) };
  if (c.kind === "email" || c.kind === "phone" || c.kind === "address") return { ...t, [c.kind]: on ? c.id : t[c.kind] === c.id ? "" : t[c.kind] };
  return t;
}

const surfaceOf = (k: ChipKey): SurfaceKey => (k === "cv" ? "cv_full" : "about");

/** Is the entry on that place? (CV = the full CV.) */
export function chipOn(form: ContactForm, c: Contact, k: ChipKey): boolean {
  if (k === "vcard") return form.picks.vcard.includes(c.id);
  if (k === "tile") return tileIds(form.picks.tile).includes(c.id);
  const s = form.picks[surfaceOf(k)];
  return c.kind === "link" ? s.links.includes(c.id) : c.kind === "email" ? s.email === c.id : c.kind === "phone" ? s.phone === c.id : false;
}

/** The form with the entry on or off at that place. An email or phone replaces the place's one email or phone. */
export function toggleChip(form: ContactForm, c: Contact, k: ChipKey): ContactForm {
  const on = !chipOn(form, c, k);
  const order = form.contacts.map((x) => x.id);
  if (k === "vcard") return { ...form, picks: { ...form.picks, vcard: withPick(form.picks.vcard, c.id, on, order) } };
  if (k === "tile") return { ...form, picks: { ...form.picks, tile: withTilePick(form.picks.tile, c, on, order) } };
  const key = surfaceOf(k);
  const s = form.picks[key];
  const next = c.kind === "link" ? { ...s, links: withPick(s.links, c.id, on, order) }
    : c.kind === "email" ? { ...s, email: on ? c.id : "" }
    : { ...s, phone: on ? c.id : "" };
  return { ...form, picks: { ...form.picks, [key]: next } };
}

// ------------------------------------------------------------------ summaries

const lowFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Personal email · no phone · Website, ORCID" for a CV or About; "Same as the full CV". */
export function surfaceSummary(form: ContactForm, key: SurfaceKey): string {
  const s = form.picks[key];
  if (key === "cv_short" && s.same_as_full) return "Same as the full CV";
  const by = new Map(form.contacts.map((c) => [c.id, c]));
  const one = (id: string, what: string) => (by.get(id) ? `${lowFirst(by.get(id)!.label || "")} ${what}`.trim() : `no ${what}`);
  const links = form.contacts.filter((c) => s.links.includes(c.id)).map((c) => c.label || c.value);
  return upFirst([one(s.email, "email"), one(s.phone, "phone"), links.length ? links.join(", ") : "no links"].join(" · "));
}

/** "Work email · work phone" for the vCard or the tile (list order). */
export function setSummary(form: ContactForm, ids: string[], inPickOrder = false): string {
  const picked = inPickOrder ? ids.map((i) => form.contacts.find((c) => c.id === i)).filter((c): c is FormContact => !!c) : form.contacts.filter((c) => ids.includes(c.id));
  if (!picked.length) return "Nothing yet";
  return upFirst(picked.map((c) => lowFirst(`${c.label} ${c.kind === "link" ? "" : c.kind}`.trim() || c.kind)).join(" · "));
}

/** The Contact tile row: its email, phone, address and links, in that order. */
export const tileSummary = (form: ContactForm): string => setSummary(form, tileIds(form.picks.tile), true);

/** Address parts: the labels of the seven fields, in order. Floor or room: only the full address on a large tile shows it. */
export const ADDRESS_FIELDS: { key: keyof Address; label: string }[] = [
  { key: "unit", label: "Floor or room" }, { key: "building", label: "Building" }, { key: "street", label: "Street" }, { key: "district", label: "District" },
  { key: "city", label: "City" }, { key: "postcode", label: "Postcode" }, { key: "country", label: "Country" },
];

// ------------------------------------------------------------------ dated roles (read-only)

/** One dated role as Settings › Contacts shows it (decisions.md "Dated roles", 2026-12-18): read-only; edit in Advanced. */
export type DatedRow = { id: string; from: string; note: string; now: boolean; lines: string[]; problems: string[] };

const IDENTITY_LABEL: Record<string, string> = {
  name: "Name", nickname: "Nickname", gender: "Gender", photo: "Profile photo",
  job_title: "Job title", affiliation: "Affiliation", department: "Department", faculty: "Faculty",
};
const PLACE_LABEL: Record<string, string> = {
  cv_full: "Full CV", cv_short: "One-page CV", about: "About page", vcard: "vCard", tile: "Contact tile",
  vcard_photo: "vCard photo", vcard_photo_crop: "vCard photo crop",
};

/**
 * The dated roles of the saved profile data, one row each, in list order: the start date, the note, whether it
 * applies now (the date where you are based, Based in), one line per field and place, and its problems.
 * `contacts`: the form's list (a removed entry warns at once).
 */
export function datedRows(data: Record<string, any> | null | undefined, contacts: Contact[], settings: Record<string, any> | null | undefined,
  now: Date): DatedRow[] {
  const raw: any[] = Array.isArray(data?.dated) ? data!.dated : [];
  const probs = datedProblems({ ...(data ?? {}), contacts });
  const active = new Set(activeDated({ ...(data ?? {}), contacts }, settings, now));
  const by = new Map(contacts.map((c) => [c.id, c]));
  const name = (id: string) => (by.get(id) ? entryText(by.get(id)!) : `${id} (not in the list)`);
  return raw.map((e, i) => {
    const o = e && typeof e === "object" ? e : {};
    const lines: string[] = [];
    for (const [k, v] of Object.entries(o.identity && typeof o.identity === "object" ? o.identity : {}))
      lines.push(`${IDENTITY_LABEL[k] ?? k}: ${String(v) || "(empty)"}`);
    for (const [k, v] of Object.entries(o.picks && typeof o.picks === "object" ? o.picks : {})) {
      const where = PLACE_LABEL[k] ?? k;
      if (Array.isArray(v)) lines.push(`${where}: ${v.length ? v.map(String).map(name).join(" · ") : "nothing"}`);
      else if (v && typeof v === "object") {
        const parts = Object.entries(v as Record<string, unknown>).map(([part, x]) => (Array.isArray(x)
          ? `${part}: ${x.length ? x.map(String).map(name).join(", ") : "none"}`
          : part === "same_as_full" ? (x ? "same as the full CV" : "") : k === "vcard_photo_crop" ? `${part} ${x}` : `${part}: ${x ? name(String(x)) : "none"}`)).filter(Boolean);
        lines.push(`${where}: ${parts.join(" · ")}`);
      } else lines.push(`${where}: ${String(v ?? "") || "none"}`);
    }
    const id = typeof o.id === "string" ? o.id.trim() : "";
    return { id, from: String(o.from ?? ""), note: String(o.note ?? ""), now: !!id && active.has(id) && !probs[i]?.some((p) => !p.startsWith(MISSING)),
      lines, problems: probs[i] ?? [] };
  });
}
