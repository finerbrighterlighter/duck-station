/**
 * Settings tabs (revised 2026-12-27): 4 calm tabs on one line, no hidden "More" menu.
 *
 *   #/settings (or #/settings/identity, alias contacts)   Identity, Contact list, Where it shows, Dated roles
 *   #/settings/schedule (alias profile)                   Based in, Working hours, Away, CV QS rankings
 *   #/settings/site (aliases topics, languages, redirects) Search, Exhibition, Redirects, Topics, Languages
 *   #/settings/tiles (aliases ducks, ielts, github)       Name tile duck, Weather, IELTS, GitHub
 */
import { useEffect, useState } from "preact/hooks";
import { listCached } from "../../data";
import { href } from "../../route";
import { allowLeave } from "../../ui";
import { basedProblems, storedBasedIn } from "@site/lib/based-in";
import { contactsOf, missingPicks } from "@site/lib/contacts";
import { datedProblems } from "@site/lib/dated-profile";
import { ieltsProblems } from "./settings";
import { duckRuleProblems } from "./DuckRules";
import "../../forms/kit/kit.css";
import "./settings.css";

export type SettingsSection = "identity" | "schedule" | "site" | "tiles";

/** Sections backed by the settings singleton form (switching between them keeps unsaved edits). */
export const DATA_SECTIONS: SettingsSection[] = ["site", "tiles"];

/** The 4 tabs in order. `hint`: one-line why. */
export const SECTIONS: { key: SettingsSection; label: string; hint: string }[] = [
  { key: "identity", label: "Identity", hint: "Your name, job, contact list, and dated roles." },
  { key: "schedule", label: "Schedule", hint: "Based in, planned moves, working hours, and CV city." },
  { key: "site", label: "Site", hint: "Search description, exhibition, redirects, topics, and languages." },
  { key: "tiles", label: "Tiles", hint: "Name tile duck, weather rules, IELTS, and GitHub." },
];

const ALIAS: Record<string, SettingsSection> = {
  identity: "identity",
  contacts: "identity",
  schedule: "schedule",
  profile: "schedule",
  site: "site",
  topics: "site",
  languages: "site",
  redirects: "site",
  tiles: "tiles",
  ducks: "tiles",
  ielts: "tiles",
  github: "tiles",
};

export function sectionOf(param: string | undefined): SettingsSection {
  return (param && ALIAS[param]) || "identity";
}

export const sectionHref = (k: SettingsSection) => (k === "identity" ? href("settings") : href("settings", k));

type Warn = Partial<Record<SettingsSection, string>>;

/** Warnings of the stored settings and profile, grouped by the 4 tabs (red dots). */
type Data = { [k: string]: any };
export function tabWarnings(settings: Data | null, profile: Data | null): Warn {
  const w: Warn = {};
  if (profile) {
    const n = missingPicks(profile).length
      + contactsOf(profile).filter((c) => (c.kind === "phone" || c.kind === "fax") && c.value && !c.display).length;
    if (n) w.identity = `${n} ${n === 1 ? "entry needs" : "entries need"} a look`;
    else if (Object.keys(datedProblems(profile)).length) w.identity = "A dated role has a problem";
  }
  if (settings) {
    const has = (e: Record<string, string>) => Object.keys(e).length > 0;
    if (settings.based_in && has(basedProblems(storedBasedIn(settings)))) w.schedule = "Based in has a problem";
    if (has(duckRuleProblems(settings))) w.tiles = "A duck rule has a problem";
    else if (has(ieltsProblems(settings.ielts?.sittings ?? []))) w.tiles = "An IELTS sitting has a problem";
  }
  return w;
}

function useTabWarnings(): Warn {
  const [w, setW] = useState<Warn>({});
  useEffect(() => {
    let alive = true;
    Promise.all([listCached("settings", { sort: "created", fields: "id,data" }), listCached("profile", { sort: "created", fields: "id,data" })])
      .then(([s, p]) => { if (alive) setW(tabWarnings(s[0]?.data ?? null, p[0]?.data ?? null)); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return w;
}

export function SettingsTabs({ on, warn: own }: { on: SettingsSection; warn?: Warn }) {
  const stored = useTabWarnings();
  const warn: Warn = { ...stored, ...own };
  const go = (k: SettingsSection) => () => { if (DATA_SECTIONS.includes(on) && DATA_SECTIONS.includes(k)) allowLeave(); };
  return (
    <nav class="kt" aria-label="Settings sections">
      {SECTIONS.map((s) => (
        <a
          key={s.key}
          class="kt-tab"
          aria-current={on === s.key ? "page" : undefined}
          href={sectionHref(s.key)}
          onClick={go(s.key)}
          aria-label={warn[s.key] ? `${s.label} (${warn[s.key]})` : undefined}
          data-tab={s.key}
        >
          {s.label}{warn[s.key] && <span class="kt-dot" title={warn[s.key]} />}
        </a>
      ))}
    </nav>
  );
}

/** The one-line why of a tab. */
export const hintOf = (k: SettingsSection) => SECTIONS.find((s) => s.key === k)!.hint;
