/**
 * Generated tile options form (tile templates step 3, 2026-12-04; decisions "Tile templates"
 * and "Tile editor (Q6)"). The form comes from the template's schema in registry.json, read
 * through web/src/lib/tile-options.ts schemaOf(type): no option is written by hand here.
 *
 *   <SchemaForm part="view" .../>     the View select (class home-view), if the template has views
 *   <SchemaForm part="options" .../>  the other options: the template's own, then Label and Live dot
 *   <SchemaForm part="look" .../>     the options with `"group": "look"` (2026-12-06: the Text title size, alignment,
 *                                     vertical position and style), in the Inspector's Look group
 *
 * The Inspector puts the View first and the options after the type's own content fields.
 *
 * Controls per kind: "view" and "select": a select; "bool": a checkbox; "text": a text input;
 * "timezone" (2026-12-04): a text input for an IANA name with a list of every zone the browser
 * knows (datalist, Intl.supportedValuesOf + UTC) and the time there now beside it, as a check;
 * a city field of a zone shows the city the site derives (the zone's last part) as placeholder; "date": a date input; "number" (step 5): a text input that stores a number once
 * the text is a whole number (a half-typed "63." stays text and shows the range error). An option with `when` shows only while it applies
 * (optionApplies). A choice with `lang` (older: `mm`) shows only while that language is on (prop
 * `langs`, from useLanguagesLive(); null while it loads counts as off); a stored choice of that kind
 * stays in the list, marked, so the select never shows a wrong value.
 * optionErrors() messages show under their field (for example an unknown time zone: the
 * site shows UTC); a message without a shown field shows at the top of the options.
 *
 * Storage (applyOption):
 *   - a value equal to the option's default removes the key (a bool without a default: false)
 *   - empty text removes the key
 *   - zones: the settings go through migrateZones first, so a record with the older preset
 *     values (bangkok, "other" + timezone) is stored with IANA names on its next edit
 *   - "schedule" (Working hours `days`, 2026-12-04): the whole week in day order (normSchedule);
 *     the default week removes the key. ScheduleField draws it as a 7-row table.
 *   - "checks" (Reading `sources`, 2026-12-04): a checkbox per choice (ChecksField); the checked
 *     values in choice order; all the default ones removes the key. The last checked box cannot
 *     be unchecked (at least one). An older text value ("both") shows as its list (legacyValue).
 *   - "contacts" (Contact `entries`, 2026-12-14): a checkbox per entry the profile offers the tile (prop `profile`,
 *     contactChoices); the ticked ids in profile order; all ticked removes the key (the tile shows all). The last
 *     ticked box cannot be unticked. A note says when more are ticked than the size shows (prop `size`, limitOf).
 * "duck" (tile duck option, 2026-12-04): DuckPicker.tsx, a thumbnail grid instead of a long select.
 * Based in (2026-12-05, web/src/lib/based-in.ts; prop `site`: settings.data): a "timezone" option
 * with `auto` (Clock zone) is a select, Automatic (where you are based) or Pin, and the zone input
 * only when pinned; Automatic removes the zone and the city. Working hours has no zone option: its
 * options start with the line "Uses Based in (Profile): Bangkok → Trondheim on 19 Jan 2027"; a
 * record with its own zone from before says it is pinned and offers "Use Based in".
 * Records with the older zone values: the form shows the IANA names the site uses for them
 * (migrateZones).
 */
import { Field } from "../../ui";
import { DuckPicker } from "./DuckPicker";
import { languages, type Language } from "@site/i18n/languages";
import { autoDuck } from "@site/lib/tile-duck";
import { basedIn, basedShort, storedBasedIn } from "@site/lib/based-in";
import { href } from "../../route";
import {
  DAY_NAMES, WEEKDAYS, choiceLang, ZONE_KEYS, clockText, dayRowError, followsBase, migrateZones, normSchedule, optionApplies, optionErrors, optionOf, schemaOf,
  validZone, viewOf, viewSpec, zoneOf,
  type DayKey, type DayRow, type OptionChoice, type OptionSpec,
} from "@site/lib/tile-options";
import type { SiteData } from "./TileView";
import { contactChoices, limitOf } from "@site/lib/contact-tile";

type Settings = Record<string, unknown>;

/** The settings after option `key` of `type` is set to `value`, by the storage rules above. */
export function applyOption(type: string, settings: Settings, key: string, value: unknown): Settings {
  const next = { ...migrateZones(type, settings) };
  const o = schemaOf(type).find((x) => x.key === key);
  if (o?.kind === "timezone" && typeof value === "string") value = value.trim();
  if (o?.kind === "number" && typeof value === "string") {
    const n = Number(value.trim());
    if (value.trim() !== "" && Number.isFinite(n) && String(n) === value.trim()) value = n;
  }
  if (o?.kind === "checks") {
    const order = (o.options ?? []).map((c) => c.value);
    const list = order.filter((v) => Array.isArray(value) && value.map(String).includes(v));
    if (!list.length) return next; // at least one: an empty pick changes nothing
    if (JSON.stringify(list) === JSON.stringify(o.default)) delete next[key];
    else next[key] = list;
    return next;
  }
  if (o?.kind === "contacts") {
    // ContactsField passes the ticked ids in profile order, or null when all are ticked (the default: all)
    if (Array.isArray(value) && value.length) next[key] = value.map(String);
    else delete next[key];
    return next;
  }
  if (o?.kind === "schedule") {
    // Working hours `days`: the whole week in day order; the default week removes the key
    const week = normSchedule((value ?? {}) as Partial<Record<DayKey, DayRow>>);
    if (JSON.stringify(week) === JSON.stringify(normSchedule(o.default as Record<DayKey, DayRow>))) delete next[key];
    else next[key] = week;
    return next;
  }
  const def = o?.default ?? (o?.kind === "bool" ? false : "");
  const empty = value === undefined || value === null || (typeof value === "string" && value.trim() === "");
  if (empty || value === def) delete next[key];
  else next[key] = value;
  return next;
}

/** The settings the form reads: an older Clock gets the zone the site uses for it. */
function effective(type: string, settings: Settings): Settings {
  const s = migrateZones(type, settings);
  // a missing view is the template's default view (options with `when: {view: ...}` follow it);
  // the view key is "view", or "show" on the GitHub tile (2026-12-05)
  const v = viewSpec(type);
  return v && (s[v.key] === undefined || s[v.key] === "") ? { ...s, [v.key]: viewOf(type, s) } : s;
}

/** The choices to list: a choice that needs a language only while it is on, except the stored one. */
function choicesOf(o: OptionSpec, stored: string, isOn: (id: string) => boolean): OptionChoice[] {
  return (o.options ?? []).filter((c) => { const need = choiceLang(c); return !need || isOn(need) || c.value === stored; });
}

type Props = {
  type: string;
  settings: Settings;
  /** changes the settings (the Inspector passes its setSettings) */
  onChange: (fn: (s: Settings) => Settings) => void;
  /** the live language registry (useLanguagesLive); null while it loads = every other language off */
  langs?: Language[] | null;
  /** older callers: whether the Burmese site is on (used when `langs` is not given) */
  burmese?: boolean | null;
  part: "view" | "options" | "look";
  /** settings.data (Based in, for the Clock's Automatic zone and the Working hours line); undefined while it loads */
  site?: SiteData["settings"];
  /** the profile working copy (the Contact tile's entries); undefined while it loads */
  profile?: Record<string, any>;
  /** the tile's size in the layout shown (the Contact tile's limit) */
  size?: string;
};

export function SchemaForm(p: Props) {
  const isOn = (id: string) => (p.langs !== undefined ? !!p.langs?.some((l) => l.id === id && l.enabled) : id === "mm" && p.burmese === true);
  const nameOf = (id: string) => (p.langs ?? languages({})).find((l) => l.id === id)?.name ?? id;
  const eff = effective(p.type, p.settings);
  const all = schemaOf(p.type);
  // which options a part shows: "view" the View, "look" the options with group "look" (the Inspector's Look group), "options" the rest
  const inPart = (o: OptionSpec) => (p.part === "view" ? o.kind === "view" : p.part === "look" ? o.group === "look" : o.kind !== "view" && o.group !== "look");
  const shown = all.filter((o) => inPart(o) && optionApplies(o, eff));
  if (!shown.length) return null;
  const errors = optionErrors(p.type, eff, isOn);
  const errorOf = (o: OptionSpec) => errors.filter((e) => e.startsWith(`${o.label}:`)).join(" ") || undefined;
  // a message for a field this part does not show (the other part shows its own)
  const mine = all.filter(inPart);
  const loose = p.part === "options"
    ? errors.filter((e) => !shown.some((o) => e.startsWith(`${o.label}:`)) && !all.some((o) => (o.kind === "view" || o.group === "look") && e.startsWith(`${o.label}:`)))
    : [];
  const set = (key: string, v: unknown) => p.onChange((s) => applyOption(p.type, s, key, v));
  const now = new Date();
  const place = basedIn(p.site, now);
  const based = `Uses Based in${p.site ? "" : " (loading)"}: ${basedShort(storedBasedIn(p.site), now)}`;
  /** Automatic: the zone and the city go (the tile follows Based in); a label that names the shown city names {city} */
  const useBase = () => p.onChange((s) => {
    const n = { ...migrateZones(p.type, s) };
    const shown = zoneOf(p.type, n, "zone", "city").name;
    const label = String(n.label ?? "");
    if (shown && !label.includes("{city}") && label.includes(shown)) n.label = label.split(shown).join("{city}");
    delete n.zone; delete n.city;
    return n;
  });
  /** Pin: the place where the owner is based now, zone and city (the label keeps its text) */
  const pin = () => p.onChange((s) => ({ ...migrateZones(p.type, s), zone: place.zone, city: place.city }));

  // a Working hours text override shows the global text (Settings › Profile › Working hours), else the default
  const textHint = (o: OptionSpec) => (p.type === "WorkHours" && o.key.startsWith("text_")
    ? String((p.site?.work?.texts as Record<string, string> | undefined)?.[o.key.slice(5)] ?? "").trim() || o.placeholder : o.placeholder);
  return (
    <div class={`home-schema home-schema-${p.part}`} data-part={p.part} data-keys={mine.map((o) => o.key).join(" ")}>
      {loose.map((e) => <p class="error">{e}</p>)}
      {p.part === "options" && p.type === "WorkHours" && (followsBase(p.type, eff)
        ? <p class="hint home-based" data-based>{based}. Working days, texts and Away: <a href={href("settings", "profile")}>Settings › Profile</a>.</p>
        : <p class="hint home-based" data-based>Fixed time zone: {String(eff.zone)}. <button type="button" class="btn btn-quiet" onClick={useBase}>Use Based in</button></p>)}
      {shown.some((o) => o.kind === "timezone") && <TimeZoneList />}
      {shown.map((o) => {
        const raw = eff[o.key];
        if (o.kind === "bool") {
          const v = optionOf(p.type, eff, o.key) !== false;
          const err = errorOf(o);
          return (
            <div class="field home-opt" data-key={o.key}>
              <label class="tf-check">
                <input type="checkbox" checked={v} onChange={(e) => set(o.key, (e.currentTarget as HTMLInputElement).checked)} />
                {" "}{o.label}
              </label>
              {o.help && <p class="hint">{o.help}</p>}
              {err && <p class="error">{err}</p>}
            </div>
          );
        }
        if (o.kind === "view" || o.kind === "select") {
          const stored = raw === undefined || raw === null ? "" : String(raw);
          const value = String(optionOf(p.type, eff, o.key) ?? "");
          const choices = choicesOf(o, stored, isOn);
          const chosen = choices.find((c) => c.value === value);
          const hint = [o.help, chosen?.help].filter(Boolean).join(" ") || undefined;
          return (
            <Field label={o.label} hint={hint} error={errorOf(o)}>
              {(id) => (
                <select id={id} class={`input ${o.kind === "view" ? "home-view" : "home-opt"}`} data-key={o.key} value={value}
                  onChange={(e) => set(o.key, (e.currentTarget as HTMLSelectElement).value)}>
                  {choices.map((c) => <option value={c.value}>{c.label}{choiceLang(c) && !isOn(choiceLang(c)!) ? ` (needs the ${nameOf(choiceLang(c)!)} site)` : ""}</option>)}
                </select>
              )}
            </Field>
          );
        }
        if (o.kind === "duck") {
          return <DuckPicker label={o.label} hint={o.help} error={errorOf(o)} auto={autoDuck(p.type, eff, place)}
            value={String(optionOf(p.type, eff, o.key) ?? "auto")} onSet={(v) => set(o.key, v)} />;
        }
        if (o.kind === "checks") return <ChecksField o={o} value={optionOf(p.type, eff, o.key) as string[]} error={errorOf(o)} onSet={(v) => set(o.key, v)} />;
        if (o.kind === "contacts") return <ContactsField o={o} raw={raw} profile={p.profile} size={p.size} error={errorOf(o)} onSet={(v) => set(o.key, v)} />;
        if (o.kind === "schedule") return <ScheduleField o={o} raw={raw} onSet={(v) => set(o.key, v)} />;
        const text = raw === undefined || raw === null ? "" : String(raw);
        if (o.kind === "timezone" && o.auto) {
          const pinned = !!text.trim();
          const now = pinned && validZone(text) ? clockText(text.trim(), new Date()) : "";
          return (
            <>
              <Field label={o.label} hint={pinned ? o.help : `${based}.`} error={pinned ? undefined : errorOf(o)}>
                {(id) => (
                  <select id={id} class="input home-opt" data-key={`${o.key}-mode`} value={pinned ? "pin" : "auto"}
                    onChange={(e) => ((e.currentTarget as HTMLSelectElement).value === "pin" ? pin() : useBase())}>
                    <option value="auto">Automatic ({place.city})</option>
                    <option value="pin">Fixed time zone</option>
                  </select>
                )}
              </Field>
              {pinned && (
                <Field label="Time zone name" error={errorOf(o)}>
                  {(id) => <ZoneInput id={id} cls="home-opt" dataKey={o.key} value={text} placeholder="Europe/Oslo" now={now}
                    invalid={!!errorOf(o)} onInput={(v) => set(o.key, v)} />}
                </Field>
              )}
            </>
          );
        }
        if (o.kind === "timezone") {
          const tz = text.trim() || String(o.default ?? "");
          const now = tz && validZone(tz) ? clockText(tz, new Date()) : "";
          return (
            <Field label={o.label} hint={o.help} error={errorOf(o)}>
              {(id) => <ZoneInput id={id} cls="home-opt" dataKey={o.key} value={text} placeholder={String(o.default ?? "")} now={now}
                invalid={!!errorOf(o)} onInput={(v) => set(o.key, v)} />}
            </Field>
          );
        }
        // the city of a zone: the city the site derives, as placeholder
        const zk = ZONE_KEYS[p.type]?.find((k) => k[2] === o.key)?.[0];
        return (
          <Field label={o.label} hint={o.help} error={errorOf(o)} type={o.kind === "date" ? "date" : "text"}
            placeholder={zk ? zoneOf(p.type, eff, zk).name : textHint(o)}
            value={o.kind === "date" ? text.slice(0, 10) : text} onInput={(v) => set(o.key, v)} />
        );
      })}
    </div>
  );
}

/** The "checks" kind (Reading `sources`): a group of checkboxes; the last checked one is disabled. */
function ChecksField({ o, value, error, onSet }: { o: OptionSpec; value: string[]; error?: string; onSet: (v: string[]) => void }) {
  const on = new Set(value);
  return (
    <fieldset class="field home-opt home-checks" data-key={o.key}>
      <legend>{o.label}</legend>
      {(o.options ?? []).map((c) => {
        const checked = on.has(c.value);
        return (
          <label class="tf-check">
            <input type="checkbox" value={c.value} checked={checked} disabled={checked && on.size === 1}
              onChange={(e) => {
                const next = new Set(on);
                if ((e.currentTarget as HTMLInputElement).checked) next.add(c.value);
                else next.delete(c.value);
                onSet([...next]);
              }} />
            {" "}{c.label}
          </label>
        );
      })}
      {o.help && <p class="hint">{o.help}</p>}
      {error && <p class="error">{error}</p>}
    </fieldset>
  );
}

/** The "contacts" kind (Contact `entries`): a checkbox per entry the profile offers; the last ticked one is disabled. */
function ContactsField({ o, raw, profile, size, error, onSet }: { o: OptionSpec; raw: unknown; profile?: Record<string, any>; size?: string;
  error?: string; onSet: (v: string[] | null) => void }) {
  const choices = contactChoices(profile);
  const stored = Array.isArray(raw) ? raw.map(String) : null;
  const on = new Set(stored ?? choices.map((c) => c.value));
  const ticked = choices.filter((c) => on.has(c.value));
  const limit = limitOf(size);
  const change = (id: string, yes: boolean) => {
    const next = new Set(on);
    if (yes) next.add(id); else next.delete(id);
    const list = choices.map((c) => c.value).filter((v) => next.has(v));
    onSet(list.length === choices.length ? null : list);
  };
  return (
    <fieldset class="field home-opt home-checks" data-key={o.key}>
      <legend>{o.label}</legend>
      {!profile && <p class="hint">Loading the contact entries.</p>}
      {profile && !choices.length && <p class="hint">No entries yet. Settings › Contacts › Contact tile picks them.</p>}
      {choices.map((c) => {
        const checked = on.has(c.value);
        return (
          <label class="tf-check">
            <input type="checkbox" value={c.value} checked={checked} disabled={checked && ticked.length === 1}
              onChange={(e) => change(c.value, (e.currentTarget as HTMLInputElement).checked)} />
            {" "}{c.label}
          </label>
        );
      })}
      {o.help && <p class="hint">{o.help}</p>}
      {ticked.length > limit && <p class="hint home-ct-cut">This size shows {limit}: the first {limit} ticked. Not shown: {ticked.slice(limit).map((c) => c.label).join(", ")}.</p>}
      {error && <p class="error">{error}</p>}
    </fieldset>
  );
}

const TZ_LIST = "home-tz-list";
let zoneNames: string[] | null = null;
/** Every IANA zone the browser knows, and UTC (the autocomplete list of the "timezone" fields). */
export function allZones(): string[] {
  if (!zoneNames) {
    const list = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    zoneNames = [...new Set(["UTC", ...list])];
  }
  return zoneNames;
}
/** The datalist the zone inputs read (render it once per form). */
export function TimeZoneList() {
  return <datalist id={TZ_LIST}>{allZones().map((z) => <option value={z} />)}</datalist>;
}

/**
 * A time zone input: the IANA name (the TimeZoneList autocomplete) and the time there now beside it,
 * as a check (`now`: clockText, "" for none). The "timezone" option fields and Settings, Ducks "Based in".
 */
export function ZoneInput(p: { id: string; value: string; now: string; invalid?: boolean; placeholder?: string; cls?: string; dataKey?: string;
  describedBy?: string; onInput: (v: string) => void }) {
  return (
    <span class="home-tz">
      <input id={p.id} class={`input${p.cls ? ` ${p.cls}` : ""}`} data-key={p.dataKey} list={TZ_LIST} value={p.value} placeholder={p.placeholder}
        autocomplete="off" spellcheck={false} aria-invalid={p.invalid ? true : undefined}
        aria-describedby={[p.describedBy, p.now && `${p.id}-now`].filter(Boolean).join(" ") || undefined}
        onInput={(e) => p.onInput((e.currentTarget as HTMLInputElement).value)} />
      {p.now && <span class="home-tz-now" id={`${p.id}-now`} data-tz-now>{`Now ${p.now} there`}</span>}
    </span>
  );
}

const WEEKDAY_KEYS: DayKey[] = ["mon", "tue", "wed", "thu", "fri"];

/**
 * The "schedule" kind (2026-12-04; since 2026-12-07 Settings › Profile › Working hours): one row per weekday with Off, Start,
 * End and an optional break (Start, End), HH:MM in the tile's time zone. An off day keeps its
 * times, so "on" again brings them back. Each row shows its own error (dayRowError); the site
 * uses the default row of a day while its row is not valid. Copy Monday to the weekdays (Tuesday
 * to Friday), or to all seven days.
 */
export function ScheduleField({ o, raw, onSet }: { o: OptionSpec; raw: unknown; onSet: (v: Record<DayKey, DayRow>) => void }) {
  const def = o.default as unknown as Record<DayKey, DayRow>;
  const stored = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Partial<Record<DayKey, DayRow>>) : {};
  const rows = Object.fromEntries(WEEKDAYS.map((d) => [d, { ...(stored[d] ?? def[d]) }])) as Record<DayKey, DayRow>;
  const put = (d: DayKey, row: DayRow) => onSet({ ...rows, [d]: row });
  const firstTimes = (): DayRow => {
    const src = WEEKDAYS.map((d) => rows[d]).find((r) => r.off !== true && r.start && r.end) ?? def.mon;
    return { start: src.start, end: src.end };
  };
  const toggle = (d: DayKey, off: boolean) => {
    const r = { ...rows[d] };
    if (off) r.off = true;
    else {
      delete r.off;
      if (!r.start || !r.end) Object.assign(r, firstTimes());
    }
    put(d, r);
  };
  const edit = (d: DayKey, k: keyof DayRow, v: string) => put(d, { ...rows[d], [k]: v });
  const copy = (to: DayKey[]) => onSet({ ...rows, ...Object.fromEntries(to.map((d) => [d, { ...rows.mon }])) });
  const time = (d: DayKey, k: "start" | "end" | "break_start" | "break_end", what: string) => (
    <input type="text" class="input home-time" inputMode="numeric" maxLength={5} placeholder={k.startsWith("break") ? "" : "09:00"}
      aria-label={`${DAY_NAMES[d]}: ${what}`} data-day={d} data-k={k} value={String(rows[d][k] ?? "")} disabled={rows[d].off === true}
      onInput={(e) => edit(d, k, (e.currentTarget as HTMLInputElement).value)} />
  );
  return (
    <div class="field home-opt home-sched" data-key={o.key} role="group" aria-label={o.label}>
      <span class="label">{o.label}</span>
      {o.help && <p class="hint">{o.help}</p>}
      <table class="home-sched-t">
        <thead><tr><th scope="col">Day</th><th scope="col">Off</th><th scope="col">Start</th><th scope="col">End</th><th scope="col">Break</th></tr></thead>
        <tbody>
          {WEEKDAYS.map((d) => {
            const err = dayRowError(rows[d]);
            return (
              <>
                <tr data-day={d} class={rows[d].off === true ? "is-off" : undefined}>
                  <th scope="row">{DAY_NAMES[d].slice(0, 3)}</th>
                  <td><input type="checkbox" aria-label={`${DAY_NAMES[d]}: off`} checked={rows[d].off === true}
                    onChange={(e) => toggle(d, (e.currentTarget as HTMLInputElement).checked)} /></td>
                  <td>{time(d, "start", "start")}</td>
                  <td>{time(d, "end", "end")}</td>
                  <td class="home-sched-brk">{time(d, "break_start", "break start")}<span aria-hidden="true">–</span>{time(d, "break_end", "break end")}</td>
                </tr>
                {err && <tr class="home-sched-err"><td colSpan={5}><p class="error">{DAY_NAMES[d]}: {err}. The site uses the default.</p></td></tr>}
              </>
            );
          })}
        </tbody>
      </table>
      <p class="home-sched-copy">
        <button type="button" class="btn btn-quiet" onClick={() => copy(WEEKDAY_KEYS)}>Use Monday for weekdays</button>{" "}
        <button type="button" class="btn btn-quiet" onClick={() => copy([...WEEKDAYS])}>Use Monday for all days</button>
      </p>
    </div>
  );
}
