/**
 * Settings tabs (UX redesign Q9, 2026-12-03; one data-entry system 2026-12-07,
 * docs/plans/done/2026-12-07-settings-ui.md): underlined text tabs on one line, a red dot on a tab
 * with a warning, the seldom-used tabs under "More ▾" (IELTS, GitHub). Each tab is a link,
 * so a section has its own address:
 *   #/settings (Topics), #/settings/profile, #/settings/contacts, #/settings/ducks, #/settings/words,
 *   #/settings/watches, #/settings/redirects, #/settings/languages, #/settings/ielts, #/settings/github
 * Topics, Ducks, Words, Watches, Languages, IELTS and GitHub edit the settings record and share
 * one form: going between them keeps the edits and does not ask. Profile and Contacts edit the profile
 * record (Profile also Based in and Working hours of the settings record); Redirects are their own records.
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
import { dayListProblems } from "./DayLists";
import "../../forms/kit/kit.css";
import "./settings.css";

export type SettingsSection = "topics" | "ielts" | "github" | "languages" | "ducks" | "profile" | "contacts" | "redirects"
  | "watches" | "words"; // tiles A (2026-12-05)

/** Sections of the settings record (the others are their own screens). */
export const DATA_SECTIONS: SettingsSection[] = ["topics", "ielts", "github", "languages", "ducks", "watches", "words"];

/** The tabs in their order; `more`: under "More ▾". `hint`: the screen's one-line why. */
export const SECTIONS: { key: SettingsSection; label: string; hint: string; more?: boolean }[] = [
  { key: "topics", label: "Topics", hint: "Topics that the Works filters show first." },
  { key: "profile", label: "Profile", hint: "Based in, working hours, CV city." },
  { key: "contacts", label: "Contacts", hint: "Your name, job and contact list, and where each shows." },
  { key: "ducks", label: "Ducks", hint: "Which duck the Name tile shows on which days." },
  { key: "words", label: "Words", hint: "Norwegian words for the Dagens ord tile." },
  { key: "watches", label: "Watches", hint: "Watches for the Watch of the day tile." },
  { key: "redirects", label: "Redirects", hint: "Old addresses that send visitors to a new address." },
  { key: "languages", label: "Languages", hint: "Burmese pages, the exhibition and the search description." },
  { key: "ielts", label: "IELTS", hint: "Your IELTS results. Only the IELTS tile shows them.", more: true },
  { key: "github", label: "GitHub", hint: "Repositories that the GitHub tile and its feed show.", more: true },
];

export function sectionOf(param: string | undefined): SettingsSection {
  return (SECTIONS.find((s) => s.key === param)?.key) ?? "topics";
}

export const sectionHref = (k: SettingsSection) => (k === "topics" ? href("settings") : href("settings", k));

type Warn = Partial<Record<SettingsSection, string>>;

/** The warnings of the stored settings and profile, by tab (the red dots). */
type Data = { [k: string]: any };
export function tabWarnings(settings: Data | null, profile: Data | null): Warn {
  const w: Warn = {};
  if (profile) {
    const n = missingPicks(profile).length
      + contactsOf(profile).filter((c) => (c.kind === "phone" || c.kind === "fax") && c.value && !c.display).length;
    if (n) w.contacts = `${n} ${n === 1 ? "entry needs" : "entries need"} a look`;
    else if (Object.keys(datedProblems(profile)).length) w.contacts = "A dated role has a problem";
  }
  if (settings) {
    const has = (e: Record<string, string>) => Object.keys(e).length > 0;
    if (has(ieltsProblems(settings.ielts?.sittings ?? []))) w.ielts = "A sitting has a problem";
    if (has(duckRuleProblems(settings))) w.ducks = "A rule has a problem";
    const d = dayListProblems(settings);
    if (Object.keys(d).some((k) => k.startsWith("watches"))) w.watches = "A watch has a problem";
    if (Object.keys(d).some((k) => k.startsWith("words"))) w.words = "A word has a problem";
    if (settings.based_in && has(basedProblems(storedBasedIn(settings)))) w.profile = "Based in has a problem";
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
  const main = SECTIONS.filter((s) => !s.more);
  const more = SECTIONS.filter((s) => s.more);
  const inMore = more.some((s) => s.key === on);
  // a tab of the same shared form: the edits stay, so the route change does not ask
  const go = (k: SettingsSection) => () => { if (DATA_SECTIONS.includes(on) && DATA_SECTIONS.includes(k)) allowLeave(); };
  const tab = (s: (typeof SECTIONS)[number], cls: string) => (
    <a class={cls} aria-current={on === s.key ? "page" : undefined} href={sectionHref(s.key)} onClick={go(s.key)}
      aria-label={warn[s.key] ? `${s.label} (${warn[s.key]})` : undefined} data-tab={s.key}>
      {s.label}{warn[s.key] && <span class="kt-dot" title={warn[s.key]} />}
    </a>
  );
  return (
    <nav class="kt" aria-label="Settings sections">
      {main.map((s) => tab(s, "kt-tab"))}
      <details class="kt-more">
        <summary class="kt-tab" aria-current={inMore ? "page" : undefined}>
          {inMore ? more.find((s) => s.key === on)!.label : "More"} ▾
          {more.some((s) => warn[s.key]) && <span class="kt-dot" />}
        </summary>
        <ul class="kt-menu">{more.map((s) => <li>{tab(s, "")}</li>)}</ul>
      </details>
    </nav>
  );
}

/** The one-line why of a tab, for its first section. */
export const hintOf = (k: SettingsSection) => SECTIONS.find((s) => s.key === k)!.hint;
