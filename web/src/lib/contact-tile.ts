/**
 * Contact tile (decisions.md "Contact tile (2026-12-07)"; design docs/plans/done/2026-12-07-contact-tile.md).
 *
 * Pure module, as lib/tiles-a.ts: a model (contactModel) and the markup (contactHtml). The .astro
 * component (components/tiles/Contact.astro) and the admin board look-alike (TileView.tsx) both
 * call them. The CSS is components/tiles/inline/Contact.css; the small script /js/contact-tile.js
 * puts Apple Maps first on Apple devices and turns on "Copy address".
 *
 * Data: the published profile's `picks.tile` (lib/contacts.ts tileEntries): one email, one phone,
 * one address and links in list order. Tile settings: `show` (the kinds this tile shows, default
 * all) and `label` (default "Contact me"). Items go out in kind order: email, phone, address, links.
 *
 * Layout (by the tile's box, in the CSS; contactLayout says the same in numbers for the tests):
 *   one    1 item: one large value
 *   rows   a short tile (content height ≤ 260 px) narrower than 330 px: one row per item
 *   two    a short tile from 330 px: the first item large and full width, then two columns
 *          (phone · link), the address on its own row; past 4 items "+N more"
 *   tall   content taller than 260 px: one column, the type scales with the tile
 *   icons  a short tile narrower than 200 px with 2 or more items: a word (email, call, map, web) in a hairline square each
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

export const CT_KINDS = ["email", "phone", "address", "link"] as const;
export type CtKind = (typeof CT_KINDS)[number];
/** Items a tile draws at most (short tiles show 4 and "+N more"). */
export const CT_MAX = 6;
/** Items a short tile shows before "+N more". */
export const CT_SHORT = 4;

/** The kinds a tile shows: settings.show (a list of kinds), else all four. An empty list is all four too. */
export function showOf(settings: Record<string, any> | null | undefined): CtKind[] {
  const v = settings?.show;
  const list = Array.isArray(v) ? v.map(String).filter((k): k is CtKind => (CT_KINDS as readonly string[]).includes(k)) : [];
  return list.length ? CT_KINDS.filter((k) => list.includes(k)) : [...CT_KINDS];
}

export interface AddressForms {
  /** "Dusit, Bangkok" (narrow short tiles) */
  short: string;
  /** "4th Floor, Sukho Place Building, Dusit, Bangkok" (wide short tiles) */
  line: string;
  /** "Sukho Place Building, Dusit, Bangkok" (tall narrow tiles: the last part of the building) */
  mid: string;
  /** the parts on 3 lines: building; street, district; city postcode, country (tall wide tiles) */
  full: string[];
  /** every part on one line, for the map search and Copy address */
  query: string;
}

const join = (xs: string[], sep = ", ") => xs.map((x) => x.trim()).filter(Boolean).join(sep);

/** The forms of an address (design table: short, one-line, full; plus the tall narrow form). */
export function addressForms(a: Address): AddressForms {
  const query = addressText(a);
  const place = join([a.district, a.city]);
  const lastBuilding = a.building.split(",").map((x) => x.trim()).filter(Boolean).pop() ?? "";
  const full = [a.building.trim(), join([a.street, a.district]), join([join([a.city, a.postcode], " "), a.country])].filter(Boolean);
  return {
    short: place || join([a.street, a.city, a.country]) || query,
    line: join([a.building, a.district, a.city]) || query,
    mid: join([lastBuilding, a.district, a.city]) || query,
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

export interface CtItem {
  kind: CtKind;
  /** what the tile shows (a phone's display form, a link's value) */
  text: string;
  href: string;
  /** the accessible name; it holds the visible text */
  aria: string;
  /** the field label before the value, lowercase: email, phone, office, web, orcid */
  field: string;
  /** the word in the small square's button, lowercase: email, call, map, web */
  caption: string;
  /** an address: its forms */
  forms?: AddressForms;
  /** an address: "the work address" (from the entry label) */
  what?: string;
}

export interface ContactModel { items: CtItem[]; more: number; name: string }

/** The field label of an entry (lowercase, as the site writes labels): an address by its label (Work: office). */
function fieldOf(c: Contact, lang: LangRef): string {
  const l = c.label.trim().toLowerCase();
  if (c.kind === "address") return l === "work" ? t(lang, "ct.f_office") : l === "home" ? t(lang, "ct.f_home") : t(lang, "ct.f_address");
  if (c.kind === "link") return l === "orcid" ? "orcid" : l === "google scholar" ? t(lang, "ct.f_scholar") : t(lang, "ct.f_web");
  return t(lang, c.kind === "email" ? "ct.f_email" : "ct.f_phone");
}

/** A link's text: the value without a scheme and a trailing slash; an ID link (ORCID) shows its label. */
function linkText(c: Contact): string {
  const v = c.value.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(c.value) || /\./.test(c.value) ? v : c.label || v;
}

/** The tile's items from a profile's data (the published one on the site). */
export function contactModel(profile: Record<string, any> | null | undefined, show: CtKind[], lang: LangRef = "en"): ContactModel {
  const e = tileEntries(profile);
  const name = identityOf(profile).name;
  const items: CtItem[] = [];
  const on = (k: CtKind) => show.includes(k);
  if (on("email") && e.email) {
    const v = e.email.value;
    items.push({ kind: "email", text: v, href: contactHref(e.email), aria: name ? t(lang, "ct.email_to", { name, v }) : t(lang, "ct.email", { v }), field: fieldOf(e.email, lang), caption: t(lang, "ct.cap_email") });
  }
  if (on("phone") && e.phone) {
    const v = shownValue(e.phone);
    items.push({ kind: "phone", text: v, href: contactHref(e.phone), aria: t(lang, "ct.call", { v }), field: fieldOf(e.phone, lang), caption: t(lang, "ct.cap_call") });
  }
  if (on("address") && e.address) {
    const forms = addressForms(addressParts(e.address));
    const what = e.address.label ? t(lang, "ct.the_label_address", { label: e.address.label.toLowerCase() }) : t(lang, "ct.the_address");
    items.push({ kind: "address", text: forms.query, href: "", aria: "", field: fieldOf(e.address, lang), caption: t(lang, "ct.cap_map"), forms, what });
  }
  if (on("link")) {
    for (const l of e.links) {
      const text = linkText(l);
      items.push({ kind: "link", text, href: linkHref(l), aria: l.label && l.label !== text ? `${text} (${l.label})` : text, field: fieldOf(l, lang), caption: t(lang, "ct.cap_web") });
    }
  }
  return { items: items.slice(0, CT_MAX), more: Math.max(0, items.length - CT_SHORT), name };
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

/** Characters of the email as a whole and of its longer half ("local@" or the domain), for the CSS fit. */
export function emailChars(v: string): { all: number; half: number } {
  const at = v.indexOf("@");
  return { all: v.length, half: at < 0 ? v.length : Math.max(at + 1, v.length - at - 1) };
}

/** The email with a break chance after "@" (it wraps there, never mid-word, never cut). */
const emailHtml = (v: string) => esc(v).replace("@", "@<wbr>");

/**
 * The tile's markup. `id`: unique on the page (the popover id and anchor name); `lang` for the texts.
 * Items: ul.ct > li.ct-r.ct-<kind>: a field label (.ct-l, lowercase mono, hidden from screen readers:
 * the link's name says it) and the value, a link (the address a button) holding the small square's
 * word (.ct-w, shown only there) and the text (.ct-t); the address holds its four forms (.ct-a-s, -l,
 * -m, -f); the CSS adds the chooser hint after them.
 */
/** Whether a slot can be a small square (under 200 px of content and short): size small, one board row at most
 *  (2 grid rows), phone 1 of 2 columns, desktop up to 3 of 12. Only then does the page get the square's CSS and words. */
export const canBeSquare = (which: string, size: string, span: { w: number; h: number }): boolean =>
  size === "small" && span.h <= 2 && (which === "phone" ? span.w <= 1 : span.w <= 3);

/**
 * The extra CSS files (components/tiles/inline/<name>.css) a tile needs besides Contact.css: ContactOne for one
 * item; ContactMore for 5 or 6 items; ContactSq where the slot can be a small square; ContactTn where it can be tall and narrow (more than one
 * board row, or a desktop slot of 2 columns or fewer: one row is taller than 260 px only on screens of about
 * 1730 px and wider, where 3 columns are wider than 330 px). Each goes on a page only where a tile needs it.
 */
export function contactCss(which: string, size: string, span: { w: number; h: number }, n: number): string[] {
  if (n <= 1) return n ? ["ContactOne"] : [];
  return [...(n > CT_SHORT ? ["ContactMore"] : []), ...(canBeSquare(which, size, span) ? ["ContactSq"] : []),
    ...(span.h > 2 || (which === "desktop" && span.w <= 2) ? ["ContactTn"] : [])];
}

export function contactHtml(m: ContactModel, o: { label: string; id: string; lang?: LangRef; words?: boolean }): string {
  const lang = o.lang ?? "en";
  const k = `<span class="k">${esc(o.label)}</span>`;
  const n = m.items.length;
  if (!n) return `${k}<span class="status ct-none">${esc(t(lang, "ct.none"))}</span>`;
  const rows = m.items.map((it, i) => {
    const cls = `ct-r ct-${it.kind}${i >= CT_SHORT ? " ct-x" : ""}`;
    // the CSS fits a one-line value to the width by its characters (an email by both halves too), so nothing is cut
    const ec = emailChars(it.text);
    const fit = it.kind === "email" ? ` style="--ct-el:${ec.all};--ct-eh:${ec.half}"` : it.kind === "address" ? "" : ` style="--ct-c:${it.text.length}"`;
    const field = `<span class="ct-l" aria-hidden="true">${esc(it.field)}</span>`;
    // the small square's word: only where the slot can be a small square (o.words; default on), to save bytes elsewhere
    const word = o.words === false ? "" : `<span class="ct-w" aria-hidden="true">${esc(it.caption)}</span>`;
    if (it.kind !== "address") {
      const ext = it.kind === "link" ? ` rel="noopener"` : "";
      const text = it.kind === "email" ? emailHtml(it.text) : esc(it.text);
      return `<li class="${cls}"${fit}>${field}<a class="ct-v" href="${esc(it.href)}"${ext} aria-label="${esc(it.aria)}">${word}<span class="ct-t">${text}</span></a></li>`;
    }
    // the address: without script a link to the OpenStreetMap search (every device, no app; a form would need a
    // CSP form-action change). /js/contact-tile.js makes it a button that opens the map chooser (/js/contact-map.js).
    const f = it.forms!;
    return `<li class="${cls}">${field}<a class="ct-v" href="${esc(mapLinks(f.query).osm)}" data-h="${esc(t(lang, "ct.open_in", { what: it.what ?? "" }))}">` +
      `${word}<span class="ct-t"><span class="ct-a-s">${esc(f.short)}</span><span class="ct-a-l">${esc(f.line)}</span><span class="ct-a-m">${esc(f.mid)}</span>` +
      `<span class="ct-a-f">${f.full.map(esc).join("<br>")}</span></span><span class="sr-only">. ${esc(t(lang, "ct.open_aria", { what: it.what ?? "" }))}</span></a></li>`;
  }).join("");
  const more = m.more > 0 ? `<span class="status ct-more">${esc(t(lang, "ct.more", { n: m.more }))}</span>` : "";
  return `${k}<ul class="ct ct-n${Math.min(n, 5)}${n >= 3 ? " ct-m" : ""}">${rows}</ul>${more}`;
}
