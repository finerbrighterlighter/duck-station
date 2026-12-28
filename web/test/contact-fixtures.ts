/**
 * Contact tile test data (docs/plans/done/2026-12-07-contact-tile.md): a fixtures copy gets the owner's work
 * contacts in the 2026-12-07 shape (phone E.164 + display, address parts; public work details only)
 * and the migrated tile pick {email, phone, address, links}. `links` adds more link entries (the
 * "+N more" and six-icon cases).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const WORK_CONTACTS = [
  { id: "em1", kind: "email", label: "Work", value: "htun.tez@mahidol.ac.th" },
  { id: "ph1", kind: "phone", label: "Work", value: "+6622010833", display: "+66 2 201 0833" },
  { id: "ad1", kind: "address", label: "Work", parts: { unit: "4th Floor", building: "Sukho Place Building", street: "Sukhothai Road", district: "Dusit", city: "Bangkok", postcode: "10300", country: "Thailand" } },
  { id: "ln2", kind: "link", label: "Work site", value: "ceb-rama.org", href: "https://www.rama.mahidol.ac.th/ceb/" },
];
export const MIGRATED_TILE = { email: "em1", phone: "ph1", address: "ad1", links: ["ln2"] };

/** Two more links (six items in all), the longest values (the "+N more" and six-icon cases). */
export const CONTACT_MORE = {
  extra: [
    { id: "lx1", kind: "link", label: "LinkedIn", value: "linkedin.com/in/a-rather-long-profile-name" },
    { id: "lx2", kind: "link", label: "ORCID", value: "0000-0002-1076-9513" },
  ],
  tile: { email: "em1", phone: "ph1", address: "ad1", links: ["ln2", "lx1", "lx2"] },
};

/** The profile data with the work contacts first (others kept) and picks.tile set. */
export function withContactTile(data: Record<string, any>, tile: Record<string, any> = MIGRATED_TILE, extra: any[] = []): Record<string, any> {
  const ids = new Set([...WORK_CONTACTS, ...extra].map((c) => c.id));
  const rest = (data.contacts ?? []).filter((c: any) => !ids.has(c.id));
  return { ...data, contacts: [...WORK_CONTACTS, ...extra, ...rest], picks: { ...data.picks, tile } };
}

export function addContactData(fx: string, tile: Record<string, any> = MIGRATED_TILE, extra: any[] = []): void {
  const f = join(fx, "profile.json");
  const recs = JSON.parse(readFileSync(f, "utf-8"));
  recs[0].published.data = withContactTile(recs[0].published.data, tile, extra);
  if (recs[0].data) recs[0].data = recs[0].published.data;
  writeFileSync(f, JSON.stringify(recs));
}
