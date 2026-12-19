/**
 * Tiles A test data (plan docs/plans/done/2026-12-05-tiles-a.md): a fixtures copy gets two watches, two words,
 * a Based in with the move to Trondheim and a donation count on /blood/, so every new tile draws.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function addTilesAData(fx: string): void {
  const read = (f: string) => JSON.parse(readFileSync(join(fx, f), "utf-8"));
  const write = (f: string, v: unknown) => writeFileSync(join(fx, f), JSON.stringify(v));
  const settings = read("settings.json");
  const d = settings[0].published.data;
  d.based_in ??= { zone: "Asia/Bangkok", city: "Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo", city: "Trondheim" }] };
  d.watches = [{ name: "Seiko 5", movement: "automatic" }, { name: "Casio F-91W", movement: "quartz" }];
  d.words = [{ word: "Å", ipa: "/oː/", gloss: "vowel" }, { word: "Ø", ipa: "/øː/", gloss: "vowel" }];
  settings[0].data = d;
  write("settings.json", settings);
  const pages = read("pages.json");
  pages.find((p: any) => p.published?.url === "/blood/").published.data.blood.donations = { count: 18, last: "2026-11-12", gap_days: 90 };
  write("pages.json", pages);
}
