/**
 * About duck map (owner scope change, 2026-12-04; docs/plans/done/2026-12-04-duck-pass.md, status):
 * each h2 section of the About body gets the duck of what it is about, and the sticky timeline
 * panel (desktop) shows the duck of the section in view (public/js/about-duck.js).
 *
 * Order, first match wins (owner's choices, 2026-12-04; kit 34a28bd tags job:* and country:*):
 *   1. a job word in the section heading or its first sentence
 *      dental, dentist, dentistry                    `dentist`
 *      epidemiology, epidemiologist                  `epidemiologist`
 *      PhD, doctoral                                 `phd-student`
 *      research, researcher                          `researcher`
 *      data engineer, data engineering, pipeline     `data-engineer`
 *      (no doctor or lab ducks)
 *   2. the country of the "Place, years" heading (a country name, or a known city), with the
 *      primary duck of that country: Norway `norway`, Thailand `thai`, Myanmar/Burma `burmese`
 *   3. the master duck (`duck`)
 * A variant whose file the site does not have (`available`, the names in web/public/ducks)
 * is skipped, so the next rule decides: no placeholder ducks.
 */
/** The variants in web/public/ducks (the build runs in web/; tests may run from the repo root).
 *  Node only; node:fs loads here, not at import, so the admin (browser) can import this file
 *  for zoneDuck and placeDuck (tile duck option, 2026-12-04). */
export function siteDucks(): Set<string> {
  const { existsSync, readdirSync } = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const { join } = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = [join(process.cwd(), "public", "ducks"), join(process.cwd(), "web", "public", "ducks")].find((d) => existsSync(d));
  return new Set(dir ? readdirSync(dir).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4)) : []);
}

const JOBS: [RegExp, string][] = [
  [/\bdent(al|ist|istry)\b/i, "dentist"],
  [/\bepidemiolog\w*/i, "epidemiologist"],
  [/\b(ph\.?d|doctoral)\b/i, "phd-student"],
  [/\bresearch(er)?\b/i, "researcher"],
  [/\b(data engineer(ing)?|pipelines?)\b/i, "data-engineer"],
];

const COUNTRIES: [RegExp, string][] = [
  [/\b(norway|trondheim|oslo|bergen)\b/i, "norway"],
  [/\b(thailand|bangkok|chiang mai)\b/i, "thai"],
  [/\b(myanmar|burma|yangon|rangoon|mandalay)\b/i, "burmese"],
];

/** The primary duck of the country a place text names (a country name or a known city), else "". */
export function placeDuck(place: unknown): string {
  const text = String(place ?? "");
  return COUNTRIES.find(([re]) => re.test(text))?.[1] ?? "";
}

/**
 * Tile duck option (2026-12-04): the IANA zones of the kit's countries (tags country:no, th, mm),
 * with the primary duck of each. Other zones: "".
 */
const ZONE_DUCKS: Record<string, string> = {
  "Europe/Oslo": "norway", "Arctic/Longyearbyen": "norway", "Atlantic/Jan_Mayen": "norway",
  "Asia/Bangkok": "thai",
  "Asia/Yangon": "burmese", "Asia/Rangoon": "burmese",
};

/** The primary duck of the country of an IANA zone (`Europe/Oslo` → `norway`), else "". */
export function zoneDuck(tz: unknown): string {
  const z = String(tz ?? "").trim();
  return Object.hasOwn(ZONE_DUCKS, z) ? ZONE_DUCKS[z] : "";
}

/**
 * A "Place, years" heading: "Yangon, 2012–2019", "Ramathibodi, since 2021", "Trondheim, from 2027".
 * Burmese headings too (2026-12-05): the Burmese comma ၊ and Myanmar digits (၂၀၁၂–၂၀၁၉).
 * Group 1: the place; group 2: the years as typed. Shared with lib/about.ts.
 */
const Y = "[0-9\u1040-\u1049]{4}";
export const PLACE_YEARS = new RegExp(`^(.+?)\\s*[,\u104A]\\s*((?:since|from)\\s+${Y}|${Y}\\s*[–-]\\s*${Y})\\s*$`, "i");

/** The place part of a "Place, years" heading, else "". */
const placeOf = (heading: string) => PLACE_YEARS.exec(heading.trim())?.[1] ?? "";

/** The duck variant of one section (heading text and its first sentence). */
/** Owner picks for a place heading, ahead of the word rules (2026-12-04: Bangkok is the data work). */
const PLACES: [RegExp, string][] = [[/^bangkok\b/i, "data-engineer"]];

export function duckFor(heading: string, firstLine: string, available: ReadonlySet<string>): string {
  const has = (v: string) => available.has(v);
  for (const [re, v] of PLACES) if (has(v) && re.test(heading)) return v;
  for (const [re, v] of JOBS) if (has(v) && (re.test(heading) || re.test(firstLine))) return v;
  const place = placeOf(heading);
  for (const [re, v] of COUNTRIES) if (has(v) && re.test(place)) return v;
  return "duck";
}

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();

/**
 * The About body HTML with `data-duck="<variant>"` on each h2 (`<h2 id="...">`), from the
 * heading and the first sentence of the section's first paragraph. `chosen` ({heading id: kit
 * duck}, the owner's timeline settings, lib/about.ts chosenDucks) wins over the rules.
 */
export function markSections(html: string, available: ReadonlySet<string>, chosen: ReadonlyMap<string, string> = new Map()): string {
  return html.replace(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>([\s\S]*?)(?=<h2 |$)/g, (_all, id: string, head: string, rest: string) => {
    const para = /<p[^>]*>([\s\S]*?)<\/p>/.exec(rest)?.[1] ?? "";
    const first = text(para).split(/(?<=[.!?])\s/)[0] ?? "";
    return `<h2 id="${id}" data-duck="${chosen.get(id) ?? duckFor(text(head), first, available)}">${head}</h2>${rest}`;
  });
}

/** Heading id → duck of HTML that markSections marked (a Map: an id may be "constructor"). */
export function sectionDucks(html: string): Map<string, string> {
  return new Map([...html.matchAll(/<h2 id="([^"]+)" data-duck="([^"]+)"/g)].map((m) => [m[1], m[2]]));
}
