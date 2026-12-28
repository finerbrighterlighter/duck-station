/**
 * Settings screen (revised 2026-12-27): 4 tabs — Identity (default), Schedule, Site, Tiles.
 * Every legacy URL (#/settings/contacts, profile, topics, languages, redirects, ducks, ielts, github)
 * resolves to its tab and opens the matching section.
 */
import { specFields, specForm, SpecField, type SpecValues } from "../../forms/SpecForm";
import { useRecordForm } from "../../forms/record";
import type { Route } from "../../route";
import { RedirectForm } from "./Redirects";
import { BasedInBox } from "./BasedIn";
import { WorkBox, type Work } from "./WorkHours";
import { ContactsScreen } from "./Contacts";
import { otherPaths, PROFILE } from "./settings";
import { SettingsScreen, useSingleton } from "./SettingsForm";
import { DATA_SECTIONS, sectionOf } from "./SettingsTabs";
import { SettingsPage, SettingsWait, RecordSection } from "./page";
import { Card, Section } from "../../forms/kit/parts";
import { SaveScope, useSaveEntry } from "../../forms/kit/SaveBar";
import { getRecord } from "../../data";
import { basedSummary, storedBasedIn } from "@site/lib/based-in";
import { DEFAULT_DAYS, normSchedule } from "@site/lib/tile-options";

const GROUPS: { group: string; title: string; why: string }[] = [
  { group: "CV", title: "CV", why: "The QS rankings switch. The CV city comes from Based in." },
];

const groupSpecs = (g: number) => {
  const from = PROFILE.findIndex((s) => s.group === GROUPS[g].group);
  const to = g + 1 < GROUPS.length ? PROFILE.findIndex((s) => s.group === GROUPS[g + 1].group) : PROFILE.length;
  return PROFILE.slice(from, to);
};

function workSummaryLine(work: Work | undefined): string {
  const days = normSchedule({ ...DEFAULT_DAYS, ...(work?.days ?? {}) });
  const active = Object.entries(days).filter(([, r]) => r && !("off" in r && r.off));
  if (!active.length) return "All days off";
  const first = active[0][1] as { start?: string; end?: string };
  return `${active.length} working ${active.length === 1 ? "day" : "days"} (${first.start || "09:00"}–${first.end || "17:00"})`;
}

function Schedule() {
  const { id, error } = useSingleton("profile");
  const set = useSingleton("settings");
  if (error || !id) return <SettingsWait on="schedule" error={error} />;
  return <ScheduleForm id={id} key={id} settingsId={set.id} settingsError={set.error} />;
}

function ScheduleForm({ id, settingsId, settingsError }: { id: string; settingsId: string | null; settingsError: string }) {
  const f = useRecordForm<SpecValues, "profile">({
    coll: "profile", id,
    toForm: (r) => specForm(PROFILE, r),
    toFields: async (v, r) => specFields(PROFILE, v, r ? await getRecord("profile", r.id).catch(() => r) : r),
  });
  useSaveEntry(f);
  const sf = useRecordForm<Record<string, unknown>, "settings">({
    coll: "settings",
    id: settingsId ?? "new",
    key: `form/settings/${settingsId ?? "none"}/profile-history`,
    toForm: (r) => ({ ...(r?.data ?? {}) }),
    toFields: (v) => ({ data: v }),
  });
  if (f.loadError || !f.loaded) return <SettingsWait on="schedule" error={f.loadError ? `Could not open the item: ${f.loadError}` : ""} />;
  const rest = f.rec ? otherPaths(f.rec.data ?? {}, PROFILE).filter((p) => !/^(identity|contacts|picks|dated)(\.|$)/.test(p)) : [];
  const now = new Date();
  const sdata = (sf.rec?.data ?? null) as Record<string, any> | null;
  return (
    <SettingsPage on="schedule" f={f} yaml={f.rec ? `#/text/profile/${f.rec.id}` : undefined} form="profile">
      {sdata && (
        <p class="set-summary" data-schedule-summary>
          <b>Now:</b> {basedSummary(storedBasedIn(sdata), now)} · {workSummaryLine(sdata.work as Work | undefined)}.
        </p>
      )}
      {settingsId && <BasedInBox id={settingsId} key={settingsId} />}
      {settingsId && <WorkBox id={settingsId} key={`work-${settingsId}`} />}
      {settingsId && sf.rec && <RecordSection f={sf} id="set-settings-record" title="Location and hours history" yaml={`#/text/settings/${sf.rec.id}`} />}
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
  if (a === "redirect" && b) return <RedirectForm id={b} key={b} />;
  const sec = sectionOf(a);
  if (sec === "identity") return <ContactsScreen />;
  if (sec === "schedule") return <Schedule />;
  return <SettingsScreen section={sec} sub={a} />;
}

export default function Settings({ route }: { route: Route }) {
  const [a] = route.params;
  const sec = sectionOf(a);
  const data = a !== "redirect" && DATA_SECTIONS.includes(sec);
  return <SaveScope key={data ? "data" : a === "redirect" ? "redirect" : sec}><Tab route={route} /></SaveScope>;
}
