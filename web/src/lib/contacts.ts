/**
 * The owner's identity and contact list: one source for the CV PDFs, About (JSON-LD), the
 * protected document page, the vCard (built at publish by py/htb/vcard.py) and the future Contact tile (decisions.md "Profile: one
 * source for identity and contacts", 2026-12-07; design docs/plans/done/2026-12-07-profile-contacts.md).
 *
 *   profile.data.identity  { name, nickname, gender, photo, job_title, department, faculty, affiliation }
 *   profile.data.contacts  [{ id, kind, label, value, display?, href?, parts? }]   (list order = display order)
 *   profile.data.picks     { cv_full, cv_short, about: { email, phone, links }, vcard: [id], vcard_photo, vcard_photo_crop,
 *                            tile: { email, phone, address, links: [id] } }
 *
 * Contact tile (2026-12-07, docs/plans/done/2026-12-07-contact-tile.md): `picks.tile` picks ONE entry per
 * kind (email, phone, address) and links in list order. The older form, a list of ids (before
 * `site profile migrate-tile`), reads by kind: the first email, phone and address of the list, and every link.
 *
 * One data-entry system (2026-12-07, docs/plans/done/2026-12-07-settings-ui.md):
 * - phone and fax: `value` is E.164 ("+6622010833", the tel: link) and `display` the international
 *   form ("+66 2 201 0833", what every reader shows). An entry without `display` (before
 *   `site profile migrate-ui`) shows its value.
 * - address: `parts` {unit, building, street, district, city, postcode, country} (unit = floor or room, 2026-12-14); the readers join them
 *   (addressText) and the vCard ADR uses them. An older address is one text with one part per line.
 * - picks are sets: every surface shows its entries in list order; the order inside a pick is ignored.
 * - cv_short.same_as_full: true = the One-page CV shows what the full CV shows.
 *
 * vcard_photo: the site path of a Media image for the vCard PHOTO; empty = identity.photo.
 * vcard_photo_crop: {x, y, size}, a square as fractions of that image (lib/crop.ts); empty = the centred largest square.
 *
 * Each surface names entries by id, so a value edit changes every surface. A pick whose entry is
 * gone, or whose value is empty, is skipped (the admin warns: missingPicks). The kinds, the link
 * href rules and the vCard types live in contacts.json, which py/htb/contacts.py reads too.
 * Pure functions: the site, the admin and the tests share them.
 */
import RULES from "./contacts.json";
import { cropOf, type Crop } from "./crop";

export type ContactKind = "email" | "phone" | "fax" | "address" | "link";
export interface Address { unit: string; building: string; street: string; district: string; city: string; postcode: string; country: string }
export interface Contact { id: string; kind: ContactKind; label: string; value: string; display?: string; href?: string; parts?: Address }
export interface Identity {
  name: string; nickname: string; gender: string; photo: string;
  job_title: string; department: string; faculty: string; affiliation: string;
}
export type SurfaceKey = "cv_full" | "cv_short" | "about";
export interface SurfacePick { email: string; phone: string; links: string[]; same_as_full?: boolean }
/** The Contact tile's pick: one entry per kind ("" = none), links in list order. */
export interface TilePick { email: string; phone: string; address: string; links: string[] }
export interface Picks { cv_full: SurfacePick; cv_short: SurfacePick; about: SurfacePick; vcard: string[]; vcard_photo: string; vcard_photo_crop: Crop | null; tile: TilePick }
/** A surface's entries: the picked email and phone (none: undefined) and links, in pick order. */
export interface Resolved { email?: Contact; phone?: Contact; links: Contact[] }

type Profile = Record<string, any> | null | undefined;

export const KINDS = RULES.kinds as { kind: ContactKind; label: string }[];
export const SURFACES = RULES.surfaces as { key: SurfaceKey; label: string }[];
export const IDENTITY_KEYS: (keyof Identity)[] = ["name", "nickname", "gender", "photo", "job_title", "department", "faculty", "affiliation"];

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

export function identityOf(profile: Profile): Identity {
  const raw = profile?.identity ?? {};
  return Object.fromEntries(IDENTITY_KEYS.map((k) => [k, str(raw[k]).trim()])) as unknown as Identity;
}

export const ADDRESS_KEYS: (keyof Address)[] = ["unit", "building", "street", "district", "city", "postcode", "country"];

/** The parts of an address entry: stored `parts`, else the older one-text form (one part per line). */
export function addressParts(c: { value?: unknown; parts?: unknown }): Address {
  if (c.parts && typeof c.parts === "object") {
    const p = c.parts as Record<string, unknown>;
    return Object.fromEntries(ADDRESS_KEYS.map((k) => [k, str(p[k]).trim()])) as unknown as Address;
  }
  const lines = str(c.value).split(/\r?\n/).map((x) => x.trim());
  while (lines.length > 7 && lines[lines.length - 1] === "") lines.pop();
  const empty = { unit: "", building: "", street: "", district: "", city: "", postcode: "", country: "" };
  if (lines.length !== 7) return { ...empty, street: lines.filter(Boolean).join(", ") };
  // the 7 vCard parts: PO box, extended, street, locality, region, postal code, country
  const [box, ext, street, loc, region, postcode, country] = lines;
  return { unit: "", building: [box, ext].filter(Boolean).join(", "), street, district: loc, city: region, postcode, country };
}

/** One line: "4th Floor, Sukho Place Building, Sukhothai Road, Dusit, Bangkok 10300, Thailand". */
export function addressText(a: Address): string {
  return [a.unit, a.building, a.street, a.district, [a.city, a.postcode].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ");
}

/** What a reader shows for an entry: a phone's `display`, an address joined, else the value. */
export const shownValue = (c: Contact): string => ((c.kind === "phone" || c.kind === "fax") && c.display ? c.display : c.value);

/** The contact list as stored, entries without an id or a known kind dropped. An address's value is its joined text. */
export function contactsOf(profile: Profile): Contact[] {
  const list = Array.isArray(profile?.contacts) ? profile!.contacts : [];
  const kinds = new Set(KINDS.map((k) => k.kind));
  return list
    .filter((c: any) => c && typeof c === "object" && str(c.id) && kinds.has(c.kind))
    .map((c: any) => {
      const base = { id: str(c.id), kind: c.kind as ContactKind, label: str(c.label).trim() };
      if (c.kind === "address") { const parts = addressParts(c); return { ...base, value: addressText(parts), parts }; }
      const display = (c.kind === "phone" || c.kind === "fax") && str(c.display).trim() ? { display: str(c.display).trim() } : {};
      return { ...base, value: str(c.value).trim(), ...display, ...(str(c.href).trim() ? { href: str(c.href).trim() } : {}) };
    });
}

const EMPTY_PICK: SurfacePick = { email: "", phone: "", links: [] };

/** The picks as stored, with every key present. */
export function picksOf(profile: Profile): Picks {
  const raw = profile?.picks ?? {};
  const one = (p: any): SurfacePick => ({
    email: str(p?.email), phone: str(p?.phone), links: Array.isArray(p?.links) ? p.links.map(str).filter(Boolean) : [],
    ...(p?.same_as_full === true ? { same_as_full: true } : {}),
  });
  const ids = (v: any): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
  return { cv_full: one(raw.cv_full ?? EMPTY_PICK), cv_short: one(raw.cv_short ?? EMPTY_PICK), about: one(raw.about ?? EMPTY_PICK), vcard: ids(raw.vcard), vcard_photo: str(raw.vcard_photo).trim(), vcard_photo_crop: cropOf(raw.vcard_photo_crop), tile: tilePickOf(raw.tile, profile) };
}

/** The tile pick as stored; an older list of ids reads by kind (the kinds of the profile's list). */
export function tilePickOf(v: unknown, profile: Profile): TilePick {
  if (Array.isArray(v)) {
    const kind = new Map((Array.isArray(profile?.contacts) ? profile!.contacts : []).map((c: any) => [str(c?.id), str(c?.kind)]));
    const ids = v.map(str).filter(Boolean);
    const first = (k: string) => ids.find((i) => kind.get(i) === k) ?? "";
    return { email: first("email"), phone: first("phone"), address: first("address"), links: ids.filter((i) => kind.get(i) === "link") };
  }
  const p = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { email: str(p.email), phone: str(p.phone), address: str(p.address), links: Array.isArray(p.links) ? p.links.map(str).filter(Boolean) : [] };
}

/** The ids of a tile pick, in kind order (email, phone, address, links). */
export const tileIds = (t: TilePick): string[] => [t.email, t.phone, t.address, ...t.links].filter(Boolean);

/** The Contact tile's entries: the picked email, phone and address (none: undefined) and links (list order). */
export function tileEntries(profile: Profile): { email?: Contact; phone?: Contact; address?: Contact; links: Contact[] } {
  const t = picksOf(profile).tile;
  const one = (id: string) => (id ? resolve(profile, [id])[0] : undefined);
  return { email: one(t.email), phone: one(t.phone), address: one(t.address), links: resolve(profile, t.links) };
}

/** A web address: a scheme ("https://…", "mailto:" is not one) or a host name ("htunteza.com/cv/"). */
export const isWebAddress = (v: string): boolean => /^[a-z][a-z0-9+.-]*:\/\//i.test(v) || /^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(v);

/** The href of a link entry: the stored href; else an id link (ORCID, Google Scholar) by label; else the value as a URL. */
export function linkHref(c: Pick<Contact, "label" | "value" | "href">): string {
  if (c.href) return c.href;
  const v = c.value.trim();
  if (!v) return "";
  if (!isWebAddress(v)) {
    const rule = RULES.id_links.find((r) => r.label.toLowerCase() === c.label.trim().toLowerCase());
    if (rule) return rule.href.replace("{value}", encodeURIComponent(v));
  }
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
}

/** The link of any entry: mailto: for an email, tel: + the E.164 value for a phone or fax, none for an address. */
export function contactHref(c: Contact): string {
  if (!c.value) return "";
  if (c.kind === "email") return `mailto:${c.value}`;
  if (c.kind === "phone" || c.kind === "fax") return `tel:${c.value.replace(/[^\d+]/g, "")}`;
  if (c.kind === "link") return linkHref(c);
  return "";
}

/** The entries of `ids` in list order (a pick is a set); a missing id or an empty value is skipped. */
export function resolve(profile: Profile, ids: string[]): Contact[] {
  const want = new Set(ids);
  return contactsOf(profile).filter((c) => want.has(c.id) && !!c.value);
}

/** The pick a surface uses: the One-page CV with "Same as the full CV" uses the full CV's. */
export function pickOf(picks: Picks, key: SurfaceKey): SurfacePick {
  return key === "cv_short" && picks.cv_short.same_as_full ? picks.cv_full : picks[key];
}

/** A surface's picked entries (the CVs and About). */
export function surface(profile: Profile, key: SurfaceKey): Resolved {
  const p = pickOf(picksOf(profile), key);
  const [email] = p.email ? resolve(profile, [p.email]) : [];
  const [phone] = p.phone ? resolve(profile, [p.phone]) : [];
  return { email, phone, links: resolve(profile, p.links) };
}

/** Where each pick is shown in the admin, by pick path. */
export function pickLabel(path: string): string {
  const [key, part] = path.split(".");
  const where = SURFACES.find((s) => s.key === key)?.label ?? (key === "vcard" ? "vCard" : key === "tile" ? "Contact tile" : key);
  return part ? `${where}, ${part}` : where;
}

/** Picks that name an entry that is not in the list: [{path, id}] ("cv_full.email", "vcard"). */
export function missingPicks(profile: Profile): { path: string; id: string }[] {
  const have = new Set(contactsOf(profile).map((c) => c.id));
  const p = picksOf(profile);
  const out: { path: string; id: string }[] = [];
  for (const s of SURFACES) {
    if (s.key === "cv_short" && p.cv_short.same_as_full) continue; // it uses the full CV's picks
    for (const part of ["email", "phone"] as const) if (p[s.key][part] && !have.has(p[s.key][part])) out.push({ path: `${s.key}.${part}`, id: p[s.key][part] });
    for (const id of p[s.key].links) if (!have.has(id)) out.push({ path: `${s.key}.links`, id });
  }
  for (const id of p.vcard) if (!have.has(id)) out.push({ path: "vcard", id });
  for (const part of ["email", "phone", "address"] as const) if (p.tile[part] && !have.has(p.tile[part])) out.push({ path: `tile.${part}`, id: p.tile[part] });
  for (const id of p.tile.links) if (!have.has(id)) out.push({ path: "tile.links", id });
  return out;
}

/** A new id that is not in `taken`: 6 lower-case letters and digits, made once (never from the value). */
export function newContactId(taken: Iterable<string>, rand: () => number = Math.random): string {
  const used = new Set(taken);
  for (;;) {
    let id = "";
    while (id.length < 6) id += "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(rand() * 36)];
    if (!used.has(id)) return id;
  }
}
