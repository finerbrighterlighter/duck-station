/**
 * Settings screen (sections as tabs, UX redesign Q9; one data-entry system 2026-12-07,
 * docs/plans/done/2026-12-07-settings-ui.md): #/settings (Topics), #/settings/<tab>,
 * #/settings/redirect/<id|new>. Every tab sits in one SaveScope: one status bar shows the save state of its forms.
 */
import { specFields, specForm, SpecField, type SpecValues } from "../../forms/SpecForm";
import { useRecordForm } from "../../forms/record";
import type { Route } from "../../route";
import { RedirectForm, RedirectList } from "./Redirects";
import { BasedInBox } from "./BasedIn";
import { WorkBox } from "./WorkHours";
import { ContactsScreen } from "./Contacts";
import { otherPaths, PROFILE } from "./settings";
import { SettingsScreen, useSingleton } from "./SettingsForm";
import { DATA_SECTIONS, sectionOf } from "./SettingsTabs";
import { SettingsPage, SettingsWait } from "./page";
import { Card, Section } from "../../forms/kit/parts";
import { SaveScope, useSaveEntry } from "../../forms/kit/SaveBar";
import { pb } from "../../pb";
import { getRecord } from "../../data";

/** The groups of the Profile tab: the spec `group` that starts each, and its one-line why. */
const GROUPS: { group: string; title: string; why: string }[] = [
  { group: "CV", title: "CV", why: "The QS rankings switch. The CV city comes from Based in." },
];

/** The specs of group `g` (from its first spec to the next group's). */
const groupSpecs = (g: number) => {
  const from = PROFILE.findIndex((s) => s.group === GROUPS[g].group);
  const to = g + 1 < GROUPS.length ? PROFILE.findIndex((s) => s.group === GROUPS[g + 1].group) : PROFILE.length;
  return PROFILE.slice(from, to);
};

function Profile() {
  const { id, error } = useSingleton("profile");
  // Based in (2026-12-05) and Working hours (2026-12-07) live in the settings record: their own small forms
  const set = useSingleton("settings");
  if (error || !id) return <SettingsWait on="profile" error={error} />;
  return <ProfileForm id={id} key={id} settingsId={set.id} settingsError={set.error} />;
}

function ProfileForm({ id, settingsId, settingsError }: { id: string; settingsId: string | null; settingsError: string }) {
  const f = useRecordForm<SpecValues, "profile">({
    coll: "profile", id,
    toForm: (r) => specForm(PROFILE, r),
    // the Contacts tab edits other keys of the same item: read it fresh, change only these paths
    toFields: async (v, r) => specFields(PROFILE, v, r ? await getRecord("profile", r.id).catch(() => r) : r),
  });
  useSaveEntry(f);
  if (f.loadError || !f.loaded) return <SettingsWait on="profile" error={f.loadError ? `Could not open the item: ${f.loadError}` : ""} />;
  // identity, contacts, picks and the dated roles: the Contacts tab
  const rest = f.rec ? otherPaths(f.rec.data ?? {}, PROFILE).filter((p) => !/^(identity|contacts|picks|dated)(\.|$)/.test(p)) : [];
  return (
    <SettingsPage on="profile" f={f} yaml={f.rec ? `#/text/profile/${f.rec.id}` : undefined} form="profile">
      {settingsId && <BasedInBox id={settingsId} key={settingsId} />}
      {settingsId && <WorkBox id={settingsId} key={`work-${settingsId}`} />}
      {settingsError && <p class="error">{settingsError}</p>}
      {GROUPS.map((g, gi) => (
        <Section id={`set-prof-${gi}`} title={g.title} why={g.why}>
          <Card class="kgrid">{groupSpecs(gi).map((s) => <SpecField s={s} f={f} noGroup />)}</Card>
        </Section>
      ))}
      {rest.length > 0 && (
        <Section id="set-prof-other" title="Other profile data" why="Read-only here. Edit it in Advanced.">
          <div class="field rf-extra kcard kpad">
            <ul>{rest.map((p) => <li><code>{p}</code></li>)}</ul>
          </div>
        </Section>
      )}
    </SettingsPage>
  );
}

function Tab({ route }: { route: Route }) {
  const [a, b] = route.params;
  if (a === "profile") return <Profile />;
  if (a === "contacts") return <ContactsScreen />;
  if (a === "redirects") return <RedirectList />;
  if (a === "redirect" && b) return <RedirectForm id={b} key={b} />;
  const sec = sectionOf(a);
  return <SettingsScreen section={DATA_SECTIONS.includes(sec) ? sec : "topics"} />;
}

export default function Settings({ route }: { route: Route }) {
  // one scope per tab; the data tabs share one form, so they share one scope (the form stays mounted)
  const [a] = route.params;
  const data = a === undefined || DATA_SECTIONS.includes(a as never) || !["profile", "contacts", "redirects", "redirect"].includes(a);
  return <SaveScope key={data ? "data" : a}><Tab route={route} /></SaveScope>;
}
