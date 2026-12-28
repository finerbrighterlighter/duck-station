/**
 * Site settings and profile forms (Round C), logic without UI.
 *
 *   TOPIC_GROUPS                 work_filters keys and their labels (web/src/lib/works.ts)
 *   tagSuggestions(works, key)   the tags the works use, most used first
 *   SETTINGS_KNOWN               settings.data keys with a form; the others are read-only
 *   ieltsProblems(sittings)      {"ielts.<i>.<band>": message}
 *   PROFILE                      profile fields (paths in profile.data) for the SpecForm (contacts: Contacts.tsx)
 *   otherPaths(data, known)      leaf paths of `data` that no form field covers
 */
import type { Spec } from "../../forms/SpecForm";
import { fieldsOf, type WorkRec } from "../../records";

export const TOPIC_GROUPS: { key: "conditions" | "datasource" | "methods"; label: string }[] = [
  { key: "conditions", label: "Conditions" },
  { key: "datasource", label: "Data sources" },
  { key: "methods", label: "Methods" },
];

export function tagSuggestions(works: WorkRec[], key: string): string[] {
  const count = new Map<string, number>();
  for (const w of works) {
    if (w.unpublish) continue;
    for (const t of ([] as unknown[]).concat(fieldsOf(w)[key] ?? [])) {
      const s = String(t ?? "").trim();
      if (s) count.set(s, (count.get(s) ?? 0) + 1);
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
}

export const SETTINGS_KNOWN = ["work_filters", "ielts", "github_repository", "burmese_enabled", "languages", "duck_rules", "based_in", "work",
  "watches", "words", "exhibition_gate", "search_description"]; // tiles A (2026-12-05); exhibition gate, search description (2026-12-09); languages (2026-12-27)

export const BANDS = ["listening", "reading", "writing", "speaking", "overall"] as const;
export type Sitting = { date: string; listening: number | ""; reading: number | ""; writing: number | ""; speaking: number | ""; overall: number | ""; retake?: string };

export function ieltsProblems(sittings: Sitting[]): Record<string, string> {
  const e: Record<string, string> = {};
  sittings.forEach((s, i) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s.date ?? ""))) e[`ielts.${i}.date`] = "Pick the test day.";
    for (const b of BANDS) {
      const v = s[b];
      if (v === "" || v == null) { e[`ielts.${i}.${b}`] = "Write the band."; continue; }
      const n = Number(v);
      if (!(n >= 0 && n <= 9 && Math.round(n * 2) === n * 2)) e[`ielts.${i}.${b}`] = "A band is 0 to 9 in steps of 0.5.";
    }
  });
  return e;
}

const P = (...path: string[]) => ["data", ...path];

// Name, job, contacts and where they show: Settings › Contacts (Contacts.tsx, 2026-12-07). The CV city is
// Based in; the Burmese name is the /mm/ page title (Pages) since 2026-12-08.
export const PROFILE: Spec[] = [
  { path: P("cv", "show_qs_rankings"), label: "QS rankings on CV", kind: "bool", group: "CV" },
];

/** Top-level groups of `data` under `prefix` that no field covers, e.g. "cv.header". */
export function otherPaths(data: Record<string, any>, specs: Spec[]): string[] {
  const covered = specs.map((s) => s.path.slice(1).join("."));
  const out: string[] = [];
  const walk = (v: any, path: string[]) => {
    const p = path.join(".");
    if (covered.includes(p)) return;
    const inside = covered.some((c) => c.startsWith(`${p}.`));
    if (inside && v && typeof v === "object" && !Array.isArray(v)) {
      for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
      return;
    }
    out.push(p);
  };
  for (const [k, v] of Object.entries(data ?? {})) walk(v, [k]);
  return out;
}
