/**
 * Consistency check on the Station (streamline 2026-12-08, audit C Q5): facts typed in two places that
 * can drift apart. Read-only warnings, each with a link to the place that fixes it. Pure.
 *
 *   typed-contact    an email or phone number typed into a tile's text: a Contacts change does not reach it
 *                    (the Contact tile reads Contacts)
 *   successor-size   a dated tile whose next tile has another size or span: when the date passes, a duck
 *                    stands in (lib/tiles.ts standIns) until the next build
 *   move-day         a Next stop tile that ends on another day than the Based in move it belongs to
 *   pair-differs     phone and desktop tiles that disagree on content (Home/layout.ts pairWarnings)
 *
 * The data is the working copy (what the site shows after the next publish).
 */
import { LAYOUTS, ROW_UNITS, layoutNameOf, slotOf, spanOf, untilOf } from "@site/lib/tiles";
import { contactsOf, shownValue } from "@site/lib/contacts";
import { dayIn, placesOf, storedBasedIn } from "@site/lib/based-in";
import type { TileRec } from "../../records";
import { href } from "../../route";
import { warnKey } from "../../dismiss";
import { fmtDay } from "../../ui/date";
import { tileName } from "../Home/Board";
import { pairWarnings } from "../Home/layout";
import type { Warn } from "./warnings";

const GROUP = "Consistency";
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
// a phone number: 8 or more digits, with spaces, dots, dashes, brackets or a leading +
const PHONE = /[+(]{0,2}\d[\d\s().-]{6,}\d/g;
const digits = (s: string) => s.replace(/\D/g, "");
const live = (t: TileRec) => !t.unpublish && t.settings?.filler === undefined;
const DAY_MS = 24 * 3600 * 1000;

/** Every text of a tile: its settings strings and the per-language texts (i18n). */
function textsOf(t: TileRec): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(t.settings ?? {});
  walk(t.i18n ?? {});
  return out;
}

/** Emails and phone numbers typed in a tile (each once, in the order found). */
export function typedContacts(t: TileRec): { kind: "email" | "phone"; value: string }[] {
  const seen = new Set<string>();
  const out: { kind: "email" | "phone"; value: string }[] = [];
  for (const text of textsOf(t)) {
    const emails = text.match(EMAIL) ?? [];
    for (const e of emails) if (!seen.has(e.toLowerCase())) { seen.add(e.toLowerCase()); out.push({ kind: "email", value: e }); }
    // no digits of an email, a date (2027-01-19) or a web address count as a phone
    const rest = text.replace(EMAIL, " ").replace(/https?:\/\/\S+/g, " ").replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ");
    for (const m of rest.match(PHONE) ?? []) {
      const d = digits(m);
      if (d.length < 8 || seen.has(d)) continue;
      seen.add(d);
      out.push({ kind: "phone", value: m.trim() });
    }
  }
  return out;
}

/** The size of a tile on one board, as the Board names it: "wide, 5 × 1" (grid columns × board rows). */
function shape(t: TileRec, w: (typeof LAYOUTS)[number]): string {
  const s = spanOf(t, w);
  return `${slotOf(t, w).size}, ${s.w} × ${(s.h / ROW_UNITS).toLocaleString("en-US")}`;
}

export function consistencyWarnings(input: { tiles?: TileRec[]; settings?: Record<string, unknown> | null; profile?: Record<string, unknown> | null; now?: Date }): Warn[] {
  const now = input.now ?? new Date();
  const tiles = (input.tiles ?? []).filter(live);
  const out: Warn[] = [];
  const byId = new Map(tiles.map((t) => [t.id, t]));

  // 1. contact details typed into a tile
  const contacts = input.profile ? contactsOf(input.profile) : [];
  const known = new Set(contacts.flatMap((c) => (c.kind === "email" ? [c.value.toLowerCase()] : c.kind === "phone" || c.kind === "fax" ? [digits(c.value), digits(shownValue(c))] : [])));
  for (const t of tiles) {
    if (t.type === "Contact") continue;
    const found = typedContacts(t);
    if (!found.length) continue;
    const listed = found.filter((f) => known.has(f.kind === "email" ? f.value.toLowerCase() : digits(f.value)));
    const what = found.map((f) => f.value).join(", ");
    out.push({
      group: GROUP, key: warnKey("tiles", t.id, "typed-contact"), href: href("home", "tile", t.id),
      text: `${tileName(t)} (${layoutNameOf(t) ?? "both boards"}): ${what} typed in the tile. ` +
        (listed.length === found.length
          ? "A change in Contacts does not reach it. A Contact tile reads Contacts."
          : "Contacts does not have it. Check that it is still correct."),
    });
  }

  // 2. a dated tile whose next tile has another size: a duck stands in after the date
  for (const t of tiles) {
    const s = t.successor ? byId.get(t.successor) : undefined;
    if (!s || !untilOf(t)) continue;
    for (const w of LAYOUTS) {
      const own = layoutNameOf(t);
      if (own && own !== w) continue;
      const a = spanOf(t, w);
      const b = spanOf(s, w);
      if (slotOf(t, w).size === slotOf(s, w).size && a.w === b.w && a.h === b.h) continue;
      out.push({
        group: GROUP, key: warnKey("tiles", t.id, "successor-size", w), href: href("home", "tile", s.id),
        text: `${tileName(t)} (${w}) ends ${fmtDay(String(untilOf(t)))}. The tile after it, ${tileName(s)}, has another size (${shape(s, w)}, not ${shape(t, w)}). A duck shows in its place until you publish again. Give both the same size.`,
      });
    }
  }

  // 3. a Next stop that ends on another day than the Based in move
  const places = placesOf(storedBasedIn(input.settings ?? null));
  for (const t of tiles.filter((x) => x.type === "NextStop")) {
    const until = untilOf(t);
    if (!until) continue;
    const end = new Date(until);
    for (let i = 1; i < places.length; i++) {
      const m = places[i];
      const moveAt = new Date(`${m.from}T00:00:00Z`).getTime();
      if (Math.abs(end.getTime() - moveAt) > 14 * DAY_MS || moveAt < now.getTime() - DAY_MS) continue;
      const endDay = dayIn(end, places[i - 1].zone);
      if (endDay === m.from) continue;
      const gap = Math.round((Date.parse(m.from) - Date.parse(endDay)) / DAY_MS);
      out.push({
        group: GROUP, key: warnKey("tiles", t.id, "move-day", m.from), href: href("home", "tile", t.id),
        text: `Next stop (${layoutNameOf(t) ?? "both boards"}) ends ${fmtDay(endDay)} in ${places[i - 1].city}, ` +
          `${Math.abs(gap) === 1 ? "one day" : `${Math.abs(gap)} days`} ${gap > 0 ? "before" : "after"} Based in moves to ${m.city} (${fmtDay(m.from)}). ` +
          "Set the end date to the move day, or change the move in Settings › Profile.",
      });
    }
  }

  // 4. phone and desktop tiles with different content
  for (const p of pairWarnings(tiles, tileName)) {
    out.push({ group: GROUP, key: warnKey("tiles", p.ids.join("+"), "pair-differs"), text: p.text, href: href("home", "tile", p.ids[1]) });
  }
  return out;
}
