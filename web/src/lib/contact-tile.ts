/**
 * Contact tile (decisions.md "Contact tile (2026-12-07)"; design docs/plans/done/2026-12-07-contact-tile.md).
 *
 * Pure module, as lib/tiles-a.ts: a model (contactModel) and the markup (contactHtml). The .astro
 * component (components/tiles/Contact.astro) and the admin board look-alike (TileView.tsx) both
 * call them. The CSS is components/tiles/inline/Contact.css; the small script /js/contact-tile.js
 * puts Apple Maps first on Apple devices and turns on "Copy address".
 *
 * Data: the published profile's `picks.tile` (lib/contacts.ts tileEntries): one email, one phone,
 * one address and links in list order. Tile settings: `entries` (the contact ids this tile shows, ticked per
 * entry in the admin; default all; owner 2026-12-14) and `label` (default "Contact me"). An older `show` (kinds)
 * still reads. Items go out in kind order: email, phone, address, links. A size shows at most CT_LIMIT items
 * (small 4, the others 6; owner 2026-12-14): the first ones, no "+N more".
 * Type (owner 2026-12-14, "Even type"): every value has one size and weight; the size comes from the tile height;
 * a value too long for the width wraps after "@" or "/" (a phone number stays on one line).
 *
 * Layout (by the tile's box, in the CSS; contactLayout says the same in numbers for the tests):
 *   one    1 item: one value
 *   rows   a short tile (content height ≤ 260 px) narrower than 330 px: one row per item
 *   two    a short tile from 330 px: the first item full width, then two columns (phone · link),
 *          the address on its own row
 *   tall   content taller than 260 px: one column, the type scales with the tile
 *   icons  a short tile narrower than 200 px with 2 or more items: a line symbol (envelope, handset, pin, globe,
 *          calendar) in a hairline square each (symbols replace the words since 2026-12-14, owner request)
 * Content-box pixels: the tile padding (16 px on the phone, up to 32 px on the desktop) is not in
 * them, so "a short tile ≤ 300 px, wide from 380 px, a small square under 250 px" of the design.
 *
 * The address is a link to the OpenStreetMap search without script. /js/contact-tile.js (small, on the page)
 * loads the chooser on a hover, a focus or the first press, turns the link into a real button, and the press opens /js/contact-map.js and /css/contact-map.css (not on the page:
 * home budget) and opens the map chooser, a native `popover`: Apple Maps first on Apple devices, else
 * Google Maps, then OpenStreetMap and Copy address.
 */
import { t, type LangRef } from "../i18n/catalog";
import { esc } from "./hugo-tiles";
import { addressParts, addressText, contactHref, identityOf, linkHref, shownValue, tileEntries, type Address, type Contact } from "./contacts";
import { applyDated, datedOf } from "./dated-profile";

export const CT_KINDS = ["email", "phone", "address", "link"] as const;
export type CtKind = (typeof CT_KINDS)[number];
/** Items a tile draws at most. */
export const CT_MAX = 6;
/** Items each size shows at most (owner 2026-12-14: a hard limit per size; the admin says when more are ticked). */
export const CT_LIMIT: Record<string, number> = { small: 4, wide: CT_MAX, tall: CT_MAX, large: CT_MAX };
export const limitOf = (size: string | undefined): number => CT_LIMIT[String(size)] ?? CT_MAX;

/** The entries a tile shows (setting `entries`, contact ids), or null for all. */
export function entriesOf(settings: Record<string, any> | null | undefined): string[] | null {
  const v = settings?.entries;
  const list = Array.isArray(v) ? v.map(String).filter(Boolean) : [];
  return list.length ? list : null;
}

/** The kinds a tile shows: settings.show (a list of kinds), else all four. An empty list is all four too. */
export function showOf(settings: Record<string, any> | null | undefined): CtKind[] {
  const v = settings?.show;
  const list = Array.isArray(v) ? v.map(String).filter((k): k is CtKind => (CT_KINDS as readonly string[]).includes(k)) : [];
  return list.length ? CT_KINDS.filter((k) => list.includes(k)) : [...CT_KINDS];
}

export interface AddressForms {
  /** "Dusit, Bangkok" (narrow short tiles) */
  short: string;
  /** "Sukho Place Building, Dusit, Bangkok": building, district, city (wide short tiles) */
  line: string;
  /** the same as line (tall narrow tiles); before 2026-12-14 it cut the building at its last comma */
  mid: string;
  /** the parts on 3 lines: floor or room and building; street, district; city postcode, country (tall wide tiles).
   *  Only this form shows the floor or room (unit). */
  full: string[];
  /** every part on one line, for the map search and Copy address */
  query: string;
}

const join = (xs: string[], sep = ", ") => xs.map((x) => x.trim()).filter(Boolean).join(sep);

/** The forms of an address (design table: short, one-line, full; plus the tall narrow form). */
export function addressForms(a: Address): AddressForms {
  const query = addressText(a);
  const place = join([a.district, a.city]);
  // field by field, never inside a field: only the full form shows the floor or room (unit; owner 2026-12-14)
  const building = join([a.building, a.district, a.city]);
  const full = [join([a.unit, a.building]), join([a.street, a.district]), join([join([a.city, a.postcode], " "), a.country])].filter(Boolean);
  return {
    short: place || join([a.street, a.city, a.country]) || query,
    line: building || query,
    mid: building || query,
    full: full.length ? full : [query],
    query,
  };
}

export interface MapLinks { google: string; apple: string; osm: string }
/** Search links built from the address text (no server redirector). */
export function mapLinks(text: string): MapLinks {
  const q = encodeURIComponent(text.trim());
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${q}`,
    apple: `https://maps.apple.com/?q=${q}`,
    osm: `https://www.openstreetmap.org/search?query=${q}`,
  };
}

/** The small square's line symbols (24 px grid, stroke only; ContactSq.css draws them in the text colour). */
export const CT_ICONS = {
  email: '<rect x="3" y="5.5" width="18" height="13" rx="1"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>',
  call: '<path d="M6.5 3.5h3l1.5 4.5-2 1.5a11 11 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>',
  map: '<path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  web: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c-2.6 2.4-3.8 5.2-3.8 8.5s1.2 6.1 3.8 8.5c2.6-2.4 3.8-5.2 3.8-8.5S14.6 5.9 12 3.5z"/>',
  book: '<rect x="3.5" y="5" width="17" height="15.5" rx="1"/><path d="M3.5 9.5h17M8 3v4M16 3v4M8 13.5h2M14 13.5h2M8 16.5h2"/>',
} as const;
export type CtIcon = keyof typeof CT_ICONS;

export interface CtItem {
  /** the contact entry's id */
  id: string;
  kind: CtKind;
  /** what the tile shows (a phone's display form, a link's value) */
  text: string;
  href: string;
  /** the accessible name; it holds the visible text */
  aria: string;
  /** the field label before the value, lowercase: email, phone, office, web, orcid */
  field: string;
  /** the small square's symbol (CT_ICONS) */
  icon: CtIcon;
  /** an address: its forms */
  forms?: AddressForms;
  /** an address: "the work address" (from the entry label) */
  what?: string;
}

/** items: what the tile shows; cut: ticked items past the size's limit (the admin names them, the site shows none) */
export interface ContactModel { items: CtItem[]; cut: number; name: string }

/** A booking link: a link whose label starts with "Book" (any case), e.g. "Book a meeting" (2026-12-14). */
const isBooking = (c: Contact): boolean => c.kind === "link" && /^book\b/i.test(c.label.trim());

/** The field label of an entry (lowercase, as the site writes labels): an address by its label (Work: office). */
function fieldOf(c: Contact, lang: LangRef): string {
  const l = c.label.trim().toLowerCase();
  if (c.kind === "address") return l === "work" ? t(lang, "ct.f_office") : l === "home" ? t(lang, "ct.f_home") : t(lang, "ct.f_address");
  if (c.kind === "link") return l === "orcid" ? "orcid" : l === "google scholar" ? t(lang, "ct.f_scholar") : isBooking(c) ? t(lang, "ct.f_book") : t(lang, "ct.f_web");
  return t(lang, c.kind === "email" ? "ct.f_email" : "ct.f_phone");
}

/** A link's text: the value without a scheme and a trailing slash; an ID link (ORCID) shows its label. */
function linkText(c: Contact): string {
  const v = c.value.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(c.value) || /\./.test(c.value) ? v : c.label || v;
}

/** What a tile shows: the kinds (older setting `show`), the entries (setting `entries`, contact ids; null: all),
 *  and the size's limit. */
export interface CtPick { show?: CtKind[]; entries?: string[] | null; limit?: number }
/** The pick of a tile record: its settings and its size. */
export const pickOf = (settings: Record<string, any> | null | undefined, size?: string): CtPick =>
  ({ show: showOf(settings), entries: entriesOf(settings), limit: limitOf(size) });

/** Every entry the profile offers the tile (picks.tile), in tile order: the admin's choices. */
function allItems(profile: Record<string, any> | null | undefined, lang: LangRef, name: string): CtItem[] {
  const e = tileEntries(profile);
  const items: CtItem[] = [];
  if (e.email) {
    const v = e.email.value;
    items.push({ id: e.email.id, kind: "email", text: v, href: contactHref(e.email), aria: name ? t(lang, "ct.email_to", { name, v }) : t(lang, "ct.email", { v }), field: fieldOf(e.email, lang), icon: "email" });
  }
  if (e.phone) {
    const v = shownValue(e.phone);
    items.push({ id: e.phone.id, kind: "phone", text: v, href: contactHref(e.phone), aria: t(lang, "ct.call", { v }), field: fieldOf(e.phone, lang), icon: "call" });
  }
  if (e.address) {
    const forms = addressForms(addressParts(e.address));
    const what = e.address.label ? t(lang, "ct.the_label_address", { label: e.address.label.toLowerCase() }) : t(lang, "ct.the_address");
    items.push({ id: e.address.id, kind: "address", text: forms.query, href: "", aria: "", field: fieldOf(e.address, lang), icon: "map", forms, what });
  }
  for (const l of e.links) {
    const text = linkText(l);
    items.push({ id: l.id, kind: "link", text, href: linkHref(l), aria: l.label && l.label !== text ? `${text} (${l.label})` : text, field: fieldOf(l, lang), icon: isBooking(l) ? "book" : "web" });
  }
  return items;
}

/** The admin's choices for setting `entries`: each entry the profile offers the tile, "field: value", now and
 *  after each dated role (lib/dated-profile.ts), so the owner can tick an entry before its date. */
export function contactChoices(profile: Record<string, any> | null | undefined): { value: string; label: string }[] {
  const ids = datedOf(profile).map((e) => e.id);
  const states = [profile, ...ids.map((_, i) => applyDated(profile, ids.slice(0, i + 1)))];
  const seen = new Set<string>();
  return states.flatMap((p) => allItems(p, "en", "")).filter((it) => !seen.has(it.id) && !!seen.add(it.id))
    .map((it) => ({ value: it.id, label: `${it.field}: ${it.kind === "address" ? it.forms!.line : it.text}` }));
}

/** The tile's items from a profile's data (the published one on the site). `pick`: a CtPick, or (older callers)
 *  the kinds to show. A size shows at most its limit; `cut` counts the ticked items past it. */
export function contactModel(profile: Record<string, any> | null | undefined, pick: CtPick | CtKind[], lang: LangRef = "en"): ContactModel {
  const p: CtPick = Array.isArray(pick) ? { show: pick } : pick;
  const name = identityOf(profile).name;
  const show = p.show ?? [...CT_KINDS];
  // ticked entries win over the older kinds; an id that is no longer offered is skipped
  const want = allItems(profile, lang, name).filter((it) => (p.entries ? p.entries.includes(it.id) : show.includes(it.kind)));
  const limit = Math.min(p.limit ?? CT_MAX, CT_MAX);
  return { items: want.slice(0, limit), cut: Math.max(0, want.length - limit), name };
}

export type CtLayout = "none" | "one" | "rows" | "two" | "tall" | "icons";
/** The layout the CSS gives a tile with `n` items and a content box of w × h px (inline/Contact.css). */
export function contactLayout(n: number, w: number, h: number): CtLayout {
  if (n === 0) return "none";
  if (n === 1) return "one";
  if (h > 260) return "tall";
  if (w < 200) return "icons";
  return w >= 330 && n >= 3 ? "two" : "rows";
}

/** The address form a layout shows (contactLayout; the CSS picks the same). */
export function addressFormFor(layout: CtLayout, w: number): keyof Omit<AddressForms, "query"> {
  if (layout === "tall" || layout === "one") return w >= 330 ? "full" : layout === "one" ? "short" : "mid";
  if (layout === "two") return w >= 480 ? "line" : "short";
  return "short";
}

/** The email with a break chance after "@" (it wraps there, never mid-word, never cut). */
const emailHtml = (v: string) => esc(v).replace("@", "@<wbr>");
/** A value longer than this takes a whole row in the two-column layout (it would wrap in a half cell). */
export const CT_LONG = 20;
/** The longest piece of a value that cannot break (Even type: breaks after "@", "/", "-" and spaces; a phone
 *  number never breaks): the CSS caps the one size so this piece fits the width. The address is left out (its forms). */
export function longestPiece(items: Pick<CtItem, "kind" | "text">[]): number {
  return Math.max(1, ...items.filter((it) => it.kind !== "address")
    .flatMap((it) => (it.kind === "phone" ? [it.text] : it.text.split(/(?<=[@/\s-])/)))
    .map((x) => x.trim().length));
}
/** The longest value that wraps (not the address, not a phone): the CSS caps the one size so it takes at most
 *  two lines (a third line is not in the line budget). */
export function longestValue(items: Pick<CtItem, "kind" | "text">[]): number {
  return Math.max(1, ...items.filter((it) => it.kind !== "address" && it.kind !== "phone").map((it) => it.text.length));
}
/** Rows of the two-column layout: the first item, each long one and the address on a row of their own, the rest
 *  two to a row (Contact.css .ct-m; the line budget counts these rows). */
export function twoColRows(items: Pick<CtItem, "kind" | "text">[]): number {
  const rest = items.slice(1).filter((it) => it.kind !== "address");
  const long = rest.filter((it) => it.text.length > CT_LONG).length;
  return 1 + long + Math.ceil((rest.length - long) / 2) + (items.slice(1).some((it) => it.kind === "address") ? 1 : 0);
}
/** A link with a break chance after each "/" (a long link wraps there, Even type 2026-12-14). */
const linkHtml = (v: string) => esc(v).replace(/\//g, "/<wbr>");

/**
 * The tile's markup. `id`: unique on the page (the popover id and anchor name); `lang` for the texts.
 * Items: ul.ct > li.ct-r.ct-<kind>: a field label (.ct-l, lowercase mono, hidden from screen readers:
 * the link's name says it) and the value, a link (the address a button) holding the small square's
 * symbol (svg.ct-w, shown only there) and the text (.ct-t); the address holds its four forms (.ct-a-s, -l,
 * -m, -f); the CSS adds the chooser hint after them.
 */
/** Whether a slot can be a small square (under 200 px of content and short): size small, one board row at most
 *  (2 grid rows), phone 1 of 2 columns, desktop up to 3 of 12. Only then does the page get the square's CSS and words. */
export const canBeSquare = (which: string, size: string, span: { w: number; h: number }): boolean =>
  size === "small" && span.h <= 2 && (which === "phone" ? span.w <= 1 : span.w <= 3);

/**
 * The extra CSS files (components/tiles/inline/<name>.css) a tile needs besides Contact.css: ContactOne for one
 * item; ContactMore for 5 or 6 items (their line budgets); ContactSq where the slot can be a small square; ContactTn where it can be tall and narrow (more than one
 * board row, or a desktop slot of 2 columns or fewer: one row is taller than 260 px only on screens of about
 * 1730 px and wider, where 3 columns are wider than 330 px). Each goes on a page only where a tile needs it.
 */
export function contactCss(which: string, size: string, span: { w: number; h: number }, n: number): string[] {
  if (n <= 1) return n ? ["ContactOne"] : [];
  return [...(n >= 5 ? ["ContactMore"] : []), ...(canBeSquare(which, size, span) ? ["ContactSq"] : []),
    ...(span.h > 2 || (which === "desktop" && span.w <= 2) ? ["ContactTn"] : [])];
}

export function contactHtml(m: ContactModel, o: { label: string; id: string; lang?: LangRef; words?: boolean }): string {
  const lang = o.lang ?? "en";
  const k = `<span class="k">${esc(o.label)}</span>`;
  const n = m.items.length;
  if (!n) return `${k}<span class="status ct-none">${esc(t(lang, "ct.none"))}</span>`;
  const rows = m.items.map((it) => {
    // Even type (owner 2026-12-14): one size for every value; a phone stays on one line; an email wraps after "@",
    // a link after "/" or "-"; a long value has a whole row in the two-column layout (ct-long)
    const long = it.kind !== "address" && it.text.length > CT_LONG ? " ct-long" : "";
    const field = `<span class="ct-l" aria-hidden="true">${esc(it.field)}</span>`;
    // the small square's symbol: only where the slot can be a small square (o.words; default on), to save bytes elsewhere
    const word = o.words === false ? "" : `<svg class="ct-w" data-i="${it.icon}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${CT_ICONS[it.icon]}</svg>`;
    if (it.kind !== "address") {
      const ext = it.kind === "link" ? ` rel="noopener"` : "";
      const text = it.kind === "email" ? emailHtml(it.text) : it.kind === "link" ? linkHtml(it.text) : esc(it.text);
      return `<li class="ct-r ct-${it.kind}${long}">${field}<a class="ct-v" href="${esc(it.href)}"${ext} aria-label="${esc(it.aria)}">${word}<span class="ct-t">${text}</span></a></li>`;
    }
    // the address: without script a link to the OpenStreetMap search (every device, no app; a form would need a
    // CSP form-action change). /js/contact-tile.js makes it a button that opens the map chooser (/js/contact-map.js).
    const f = it.forms!;
    return `<li class="ct-r ct-address">${field}<a class="ct-v" href="${esc(mapLinks(f.query).osm)}" data-h="${esc(t(lang, "ct.open_in", { what: it.what ?? "" }))}">` +
      `${word}<span class="ct-t"><span class="ct-a-s">${esc(f.short)}</span><span class="ct-a-l">${esc(f.line)}</span><span class="ct-a-m">${esc(f.mid)}</span>` +
      `<span class="ct-a-f">${f.full.map(esc).join("<br>")}</span></span><span class="sr-only">. ${esc(t(lang, "ct.open_aria", { what: it.what ?? "" }))}</span></a></li>`;
  }).join("");
  // --ct-s: the longest piece that cannot break, --ct-vl: the longest value (the size caps); --ct-r2: the rows of the two-column layout
  return `${k}<ul class="ct ct-n${n}${n >= 3 ? " ct-m" : ""}" style="--ct-s:${longestPiece(m.items)};--ct-vl:${longestValue(m.items)};--ct-r2:${twoColRows(m.items)}">${rows}</ul>`;
}
