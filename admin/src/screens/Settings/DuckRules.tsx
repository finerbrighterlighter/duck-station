/**
 * Settings, Ducks (more ducks pass, owner 2026-12-04; holidays and aurora 2026-12-05): the Name
 * tile duck rules, settings.data.duck_rules (web/src/lib/name-rules.ts). One box per rule, under
 * one heading per group, in priority order (the first rule that matches the date in the owner's
 * base zone wins): Your dates, Birthday, Northern lights, Myanmar, Norway, Thailand, Global, Your
 * events. A rule with `first` (owner 2026-12-05: songkran over thingyan, santa over nisse) wins
 * over the country order; it stays under its own heading with a "wins over its country" note,
 * and a box in its form sets it. "Rule N" is the place in the priority, so those rules have low
 * numbers under a later heading.
 * Once rules (the owner's dated events) sit on top and win over all (owner, 2026-12-05). The
 * birthday and aurora rows come next: their label and duck can change, and a box switches them
 * off; they cannot move or go. Rows move only within their group (and among the rules of the group
 * with the same `first` box). A computed holiday row (Easter, påske, Mother's
 * and Father's Days, Lunar New Year) shows its dates in the next 12 months. Every-year and once
 * rows have their days. Each row has a Label (the hover text) and, beside it, a Link (owner,
 * 2026-12-05: an https:// address, for example the holiday's wiki page; the duck links to it on
 * that day; the seed links are English Wikipedia defaults). A folded row shows a small link icon
 * when its rule has a link. Below: the rare duck, 1 visit in N.
 * Without a `duck_rules` key the form shows the seed rules; a change saves them.
 * Based in (owner 2026-12-05): every rule matches the date where the owner is based, not the
 * visitor's; the aurora rule only while based in Norway. Since the same day it is one site-wide
 * setting, `settings.data.based_in`, edited in Settings, Profile (BasedIn.tsx); this page shows
 * one line about it with a link there. The "Today" line uses the stored value (what the site does now).
 * The group headings fold their rules (all folded at first), and each rule folds to one line
 * (its days, its duck, its label) with Edit; a new rule or a rule with an error opens. A filter
 * box finds rules by label, duck, group or day and opens the groups it finds them in
 * (owner-efficiency C4: the page was 11,395 px tall on a phone).
 * Below the rare duck: the Weather group (WeatherRules.tsx, 2026-12-06).
 */
import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { moveItem, setIn } from "../../forms/json";
import { MoveButtons } from "../../forms/Reorder";
import { DuckPicker } from "../Home/DuckPicker";
import { BIRTHDAY, DUCK_LABEL_MAX, GROUPS, baseZone, labelTooLong, duckLinkError, groupOf, isOnce, packRules, rareProblem, rulePick, ruleProblem, storedRules, withFixed, type DuckRules as Rules, type NameRule } from "@site/lib/name-rules";
import { BASED_SEED, basedSummary, storedBasedIn } from "@site/lib/based-in";
import { href } from "../../route";
import { holidayRanges } from "@site/lib/holidays";
import { kitDuckSrc } from "@site/lib/tile-duck";
import { Help } from "../../ui/Help";
import { WeatherSection, weatherRuleProblems } from "./WeatherRules";

/** The rule errors of the settings data, by "duck_rules.<i>" (i: the row in the form) and "duck_rules.rare" (the form's validate). */
export function duckRuleProblems(data: Record<string, any>): Record<string, string> {
  if (data?.duck_rules === undefined) return {};
  const w = weatherRuleProblems(data);
  const r = storedRules(data);
  const e: Record<string, string> = {};
  r.rules.forEach((x, i) => { const m = ruleProblem(x); if (m) e[`duck_rules.${i}`] = m; });
  const m = rareProblem(r.rare);
  if (m) e["duck_rules.rare"] = m;
  return { ...e, ...w };
}

const nameOf = (v: string) => v.replace(/-/g, " ");
const pad = (n: number) => String(n).padStart(2, "0");
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "Today, 24 December in Asia/Bangkok, the Name tile shows santa (Christmas Eve)." for the line above the rules (the date in the base zone; no aurora). */
export function todayLine(r: Rules, now: Date): string {
  const [v, l] = rulePick(packRules(r, undefined, now).packed, now, 1);
  const zone = baseZone(r, now);
  const day = `${now.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: zone })} in ${zone}`;
  return v ? `Today, ${day}, the Name tile shows ${nameOf(v)}${l ? ` (${l})` : ""}.` : `Today, ${day}, no rule matches: the Name tile shows its usual duck.`;
}

/** "2027-03-21 – 03-29" (a range within one year) or "2027-12-31 – 2028-01-01". */
const span = ([a, b]: [string, string]) => (a === b ? a : `${a} – ${a.slice(0, 4) === b.slice(0, 4) ? b.slice(5) : b}`);

/** The dates of a computed holiday in the 12 months from `now`, as "next: …" text. */
export function nextDates(id: string, now: Date): string {
  const from = isoDay(now);
  const until = isoDay(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()));
  const got = holidayRanges(id, now.getFullYear(), 2, from).filter(([a]) => a <= until);
  return got.length ? `next: ${got.map(span).join(", ")}` : "none in the next 12 months";
}

/** The one-line "when" of a folded rule. */
export function whenOf(x: NameRule, now: Date): string {
  if (x.kind === "birthday") return `Every year, ${BIRTHDAY}`;
  if (x.kind === "aurora") return "Aurora likely";
  if (x.kind === "holiday") return nextDates(x.id!, now);
  if (isOnce(x)) return x.date_from || x.date_until ? span([x.date_from || "?", x.date_until || "?"]) : "No days yet";
  return x.from || x.until ? (x.from === x.until ? x.from! : `${x.from || "?"} – ${x.until || "?"}`) : "No days yet";
}

/** The new place of each row after an edit: `perm[j]` is the old index of the row now at j (-1: new). */
const reorder = (n: number, fn: (ix: number[]) => number[]) => fn([...Array(n).keys()]);

export function DuckRulesSection(p: { data: Record<string, any>; errors: Record<string, string>; now?: Date; live?: any; onChange: (r: Rules) => void }) {
  const seeded = !Array.isArray(p.data?.duck_rules?.rules);
  const now = p.now ?? new Date();
  const stored = storedRules(p.data);
  // Based in is its own setting (Profile): the rules saved here carry no base
  // a date rule change keeps the stored weather key as it is (absent, or even unreadable); a weather
  // change writes only the weather key (no `rules` key stays absent: the date rules stay the code defaults)
  const { base: _base, ...r } = stored;
  const rawDr: Record<string, any> = p.data?.duck_rules ?? {};
  const save = ({ base: _b, weather: _w, ...next }: Rules) =>
    p.onChange((rawDr.weather === undefined ? next : { ...next, weather: rawDr.weather }) as Rules);
  const saveWeather = (wv: Rules["weather"] | undefined) => {
    const { base: _b, weather: _w, ...keep } = rawDr;
    p.onChange((wv === undefined ? keep : { ...keep, weather: wv }) as Rules);
  };
  const rules = r.rules;
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [q, setQ] = useState("");
  const [openRuns, setOpenRuns] = useState<Set<string>>(() => new Set());
  /** Open or fold a group; folding it also folds its open rules (a rule with an error stays open). */
  const toggleRun = (k: string) => {
    const o = new Set(openRuns);
    if (runOpen(k)) {
      o.delete(k);
      const rows = new Set(open);
      runOf.forEach((x, j) => { if (x === k) rows.delete(j); });
      setOpen(rows);
    } else o.add(k);
    setOpenRuns(o);
  };
  const [focus, setFocus] = useState<{ i: number; to: "form" | "line" | "first" } | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focus) return;
    const row = box.current?.querySelector(`[data-rule="${focus.i}"]`);
    row?.querySelector<HTMLElement>(focus.to === "form" ? "input, select, button" : focus.to === "first" ? "[data-first]" : ".dr-edit")?.focus();
    setFocus(null);
  }, [focus]);
  /**
   * Save `next` in priority order (withFixed sorts it); the open rows follow their rule (`perm`:
   * the old index of each row of `next`, see reorder; none: the same rows); `also` (an index of
   * `next`) opens too. Returns the new index of each row of `next`.
   */
  const set = (next: NameRule[], perm: number[] = reorder(next.length, (a) => a), also?: number) => {
    const fin = withFixed(next);
    const to = next.map((x) => fin.indexOf(x));
    const o = new Set<number>();
    perm.forEach((old, j) => { if (open.has(old) && to[j] >= 0) o.add(to[j]); });
    if (also !== undefined && to[also] >= 0) o.add(to[also]);
    setOpen(o);
    save({ ...r, rules: fin });
    return to;
  };
  const at = (i: number, k: string, v: unknown) => set(setIn(rules, [i, k], v));
  /** Tick or untick "Wins over its country order": the rule moves, and the focus follows its box. */
  const setFirst = (i: number, on: boolean) => {
    const { first: _f, ...keep } = rules[i];
    const next = rules.map((x, j) => (j === i ? (on ? { ...keep, first: true } : keep) : x));
    const to = set(next);
    setFocus({ i: to[i], to: "first" });
  };
  const fold = (i: number, on: boolean) => {
    const o = new Set(open);
    if (on) o.add(i); else o.delete(i);
    setOpen(o);
    // Done keeps the group open (a new rule opened it), so the focus has an Edit button to go to
    if (!on && !openRuns.has(runOf[i])) setOpenRuns(new Set(openRuns).add(runOf[i]));
    setFocus({ i, to: on ? "form" : "line" });
  };
  // switching keeps the days: Once takes this year's dates of the Every year days, and back
  const kind = (i: number, once: boolean) => {
    // `first` goes too: a once rule has no country order, and a new every-year rule starts in Your events
    const { from, until, date_from, date_until, first: _first, ...keep } = rules[i];
    const y = new Date().getFullYear();
    // a once rule goes to the top (Your dates), an every-year rule back to the end (Your events)
    const moved = once
      ? { ...keep, group: "dates" as const, date_from: from ? `${y}-${from}` : "", date_until: until ? `${y}-${until}` : "" }
      : { ...keep, group: "event" as const, from: date_from ? date_from.slice(5) : "", until: date_until ? date_until.slice(5) : "" };
    const rest = rules.filter((_, j) => j !== i);
    const ix = reorder(rules.length, (a) => a.filter((j) => j !== i));
    set(once ? [moved, ...rest] : [...rest, moved], once ? [i, ...ix] : [...ix, i]);
  };
  const err = (i: number) => p.errors[`duck_rules.${i}`];
  const day = (i: number, k: keyof NameRule, label: string, once: boolean) => {
    const common = {
      id: `dr-${i}-${k}`, class: "input", value: String(rules[i][k] ?? ""),
      "aria-invalid": err(i) ? true : undefined,
      "aria-describedby": err(i) ? `dr-${i}-err` : undefined,
      onInput: (e: Event) => at(i, k, (e.currentTarget as HTMLInputElement).value),
    };
    return (
      <div class="field">
        <label class="label" for={`dr-${i}-${k}`}>{label}</label>
        {once ? <input type="date" {...common} /> : <input type="text" placeholder="MM-DD" inputMode="numeric" maxLength={5} {...common} />}
      </div>
    );
  };
  // a row moves among the rows of its group with the same `first` box (withFixed would undo any
  // other move); their places in the list keep, the rows trade them
  const peers = (i: number) => rules.map((_, j) => j).filter((j) => groupOf(rules[j]) === groupOf(rules[i]) && !rules[j].first === !rules[i].first);
  const move = (i: number, a: number, c: number) => {
    const slots = peers(i);
    const order = moveItem(slots, a, c);
    const ix = reorder(rules.length, (x) => x);
    slots.forEach((slot, k) => { ix[slot] = order[k]; });
    set(ix.map((j) => rules[j]), ix);
  };
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rules.map((x, i) => {
    if (!words.length || err(i)) return true; // a rule with an error always shows
    const g = groupOf(x);
    const text = `${x.label ?? ""} ${x.note ?? ""} ${x.duck} ${nameOf(x.duck)} ${GROUPS[g as keyof typeof GROUPS] ?? g} ${whenOf(x, now)} rule ${i + 1}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const count = shown.filter(Boolean).length;
  // one heading per group, in GROUPS order; the rows of a group in list order (its `first` rules
  // come first: they sit higher in the list); each group folds
  const runOf: string[] = rules.map(groupOf);
  const rows = (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).flatMap((g) => rules.map((_, i) => i).filter((i) => runOf[i] === g));
  const runSize = (k: string) => runOf.filter((x) => x === k).length;
  const runOpen = (k: string) => words.length > 0 || openRuns.has(k)
    || runOf.some((x, j) => x === k && (open.has(j) || !!err(j)));
  return (
    <div class="dr-root" ref={box as any}>
      <Help id="duck-rules">Groups run in order, top to bottom. “Top priority” rules go above every country group. A rule duck shows in colour; with a link, the duck opens that page in a new tab.</Help>
      <BasedLine data={p.data} now={now} />
      {/* what the site does now: the stored base (none: Asia/Bangkok), not the starting value */}
      <p class="dr-today" data-today>{todayLine(stored, now)}</p>
      {seeded && <p class="muted">Default rules, not saved yet.</p>}
      <div class="field dr-filter">
        <label class="label" for="dr-q">Find a rule</label>
        <input id="dr-q" class="input" type="search" value={q} placeholder="Label, duck, group or day"
          aria-describedby="dr-q-n" onInput={(e) => setQ((e.currentTarget as HTMLInputElement).value)} />
        <p class="hint" id="dr-q-n" aria-live="polite">{words.length ? `${count} of ${rules.length} rules match.` : `${rules.length} rules.`}</p>
      </div>
      <ol class="dr-list">
        {rows.map((i, pos) => {
          const x = rules[i];
          if (!shown[i]) return null;
          const once = x.date_from !== undefined || x.date_until !== undefined;
          const fixed = x.kind === "birthday" || x.kind === "aurora";
          const g = groupOf(x);
          const before = rows.slice(0, pos).filter((j) => shown[j]);
          const prev = before.length ? before[before.length - 1] : -1;
          const run = runOf[i];
          const exp = runOpen(run);
          const n = runSize(run);
          const head = (prev < 0 || runOf[prev] !== run) && (
            <li class="dr-head">
              <h3 class="dr-group">
                <button type="button" class="dr-fold" aria-expanded={exp ? "true" : "false"} onClick={() => toggleRun(run)}>
                  <span class="dr-name">{GROUPS[g as keyof typeof GROUPS] ?? g}</span>{" "}
                  <span class="dr-count">{n} rule{n === 1 ? "" : "s"}</span>
                </button>
              </h3>
            </li>
          );
          if (!exp) return <Fragment key={i}>{head}</Fragment>;
          const name = x.note || x.label;
          if (!open.has(i) && !err(i)) {
            return (<Fragment key={i}>
              {head}
              <li class="dr-row" data-rule={i} data-group={g}>
                <div class={`dr-line${x.off ? " dr-off" : ""}`}>
                  <img class="dr-thumb" src={kitDuckSrc(x.duck || "duck", import.meta.env.BASE_URL)} alt="" width={28} height={28} loading="lazy" />
                  <span class="dr-line-when" data-next={x.kind === "holiday" ? "" : undefined}>{whenOf(x, now)}</span>
                  <span class="dr-line-label">{x.off ? "Off · " : ""}{name || nameOf(x.duck)}</span>
                  {x.first && !fixed && !once && <span class="dr-line-first">Top priority</span>}
                  {x.link && (
                    <span class="dr-line-link" role="img" aria-label="Has a link" title={x.link} data-link>
                      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
                        <path d="M6.5 9.5l3-3" /><path d="M7 4.5l1.2-1.2a2.6 2.6 0 013.7 3.7L10.7 8.2" /><path d="M9 11.5l-1.2 1.2a2.6 2.6 0 01-3.7-3.7L5.3 7.8" />
                      </svg>
                    </span>
                  )}
                  <button type="button" class="btn btn-quiet dr-edit" aria-expanded="false"
                    aria-label={`Edit rule ${i + 1}${name ? ` · ${name}` : ""}`} onClick={() => fold(i, true)}>Edit</button>
                </div>
              </li>
            </Fragment>);
          }
          return (<Fragment key={i}>
            {head}
            <li class="dr-row" data-rule={i} data-group={g}>
              <fieldset class="dr-set">
                <legend>Rule {i + 1}{x.note || x.label ? ` · ${x.note || x.label}` : ""}</legend>
                {fixed && (
                  <div class="field dr-when dr-wide">
                    <label><input type="checkbox" checked={!x.off} onChange={(e) => at(i, "off", !(e.currentTarget as HTMLInputElement).checked)} /> Show</label>
                    <p class="hint">{x.kind === "birthday" ? `Every year on ${BIRTHDAY}. Only your dates win over it.` : "When the northern lights are likely in Trondheim, and you are based in Norway."}</p>
                  </div>
                )}
                {x.kind === "holiday" && (
                  <div class="field dr-when dr-wide"><span class="label">When</span><p class="dr-next" data-next>{nextDates(x.id!, now)}</p></div>
                )}
                {!fixed && x.kind !== "holiday" && <>
                  <div class="field dr-when">
                    <label class="label" for={`dr-${i}-kind`}>When</label>
                    <select id={`dr-${i}-kind`} class="input" value={once ? "once" : "year"} onChange={(e) => kind(i, (e.currentTarget as HTMLSelectElement).value === "once")}>
                      <option value="year">Every year</option>
                      <option value="once">Once</option>
                    </select>
                  </div>
                  {day(i, once ? "date_from" : "from", "From", once)}
                  {day(i, once ? "date_until" : "until", "Until", once)}
                </>}
                <div class="field dr-note">
                  <label class="label" for={`dr-${i}-label`}>Label</label>
                  <input id={`dr-${i}-label`} class="input" value={x.label ?? ""} aria-describedby={`dr-${i}-label-n`} onInput={(e) => at(i, "label", (e.currentTarget as HTMLInputElement).value)} />
                  <p class="hint" id={`dr-${i}-label-n`} data-label-n>{labelTooLong(x.label ?? "") || `Up to ${DUCK_LABEL_MAX} characters fit.`}</p>
                </div>
                <div class="field dr-link">
                  <label class="label" for={`dr-${i}-link`}>Link</label>
                  <input id={`dr-${i}-link`} class="input" type="text" inputMode="url" autoComplete="off" spellcheck={false} placeholder="https://en.wikipedia.org/wiki/…" value={x.link ?? ""}
                    aria-invalid={duckLinkError(x.link) ? true : undefined} aria-describedby={err(i) ? `dr-${i}-err` : undefined}
                    onInput={(e) => { const v = (e.currentTarget as HTMLInputElement).value; at(i, "link", v.trim() ? v : undefined); }} />
                </div>
                <div class="dr-duck">
                  <DuckPicker label="Duck" auto={null} dataKey={`duck_rules.${i}`} value={x.duck} onSet={(v) => at(i, "duck", v)} />
                </div>
                {!fixed && !once && (
                  <div class="field dr-first dr-wide">
                    <label><input type="checkbox" data-first checked={!!x.first} onChange={(e) => setFirst(i, (e.currentTarget as HTMLInputElement).checked)} /> Top priority</label>
                    <p class="hint">Ticked: wins over every country group.</p>
                  </div>
                )}
                {!fixed && (
                  <div class="row dr-actions">
                    <MoveButtons i={peers(i).indexOf(i)} n={peers(i).length} what={`rule ${i + 1}`} onMove={(a, c) => move(i, a, c)} />
                    <button type="button" class="btn btn-danger" aria-label={`Remove rule ${i + 1}`} onClick={() => set(rules.filter((_, j) => j !== i), reorder(rules.length, (a) => a.filter((j) => j !== i)))}>Remove</button>
                  </div>
                )}
                {err(i) && <p class="error" id={`dr-${i}-err`}>{err(i)}</p>}
                <div class="dr-done">
                  <button type="button" class="btn btn-quiet" aria-expanded="true" aria-label={`Fold rule ${i + 1}`}
                    disabled={!!err(i)} onClick={() => fold(i, false)}>Done</button>
                </div>
              </fieldset>
            </li>
          </Fragment>);
        })}
      </ol>
      <div class="row">
        <button type="button" class="btn btn-quiet" onClick={() => { setQ(""); set([{ date_from: "", date_until: "", duck: "party-hat", label: "", group: "dates" }, ...rules], [-1, ...reorder(rules.length, (a) => a)], 0); }}>Add date</button>
        <button type="button" class="btn btn-quiet" onClick={() => { setQ(""); set([...rules, { from: "", until: "", duck: "party-hat", label: "", group: "event" }], reorder(rules.length, (a) => a), rules.length); }}>Add yearly rule</button>
      </div>

      <h3 class="dr-rare-h">Rare duck</h3>
      <div class="field">
        <label><input type="checkbox" data-field="rare" checked={!!r.rare}
          onChange={(e) => save({ ...r, rare: (e.currentTarget as HTMLInputElement).checked ? { duck: "sceptic", one_in: 20 } : null })} /> Show rare duck</label>
        <p class="hint">Only when no rule matches.</p>
      </div>
      {r.rare && (
        <div class="dr-set dr-rare">
          <div class="dr-duck">
            <DuckPicker label="Rare duck" auto={null} dataKey="duck_rules.rare" value={r.rare.duck} onSet={(v) => save({ ...r, rare: { ...r.rare!, duck: v } })} />
          </div>
          <div class="field">
            <label class="label" for="dr-rare-n">One visit in</label>
            <input id="dr-rare-n" class="input" type="number" min="2" step="1" inputMode="numeric" value={String(r.rare.one_in ?? "")}
              aria-invalid={p.errors["duck_rules.rare"] ? true : undefined}
              onInput={(e) => { const t = (e.currentTarget as HTMLInputElement).value; save({ ...r, rare: { ...r.rare!, one_in: t === "" ? ("" as any) : Number(t) } }); }} />
          </div>
          {p.errors["duck_rules.rare"] && <p class="error">{p.errors["duck_rules.rare"]}</p>}
        </div>
      )}

      {/* weather ducks (2026-12-06): no weather key = the defaults; Reset to defaults removes the key */}
      <WeatherSection data={p.data} errors={p.errors} now={now} live={p.live} onChange={saveWeather} />
    </div>
  );
}

/**
 * "Based in": the base zone now and the scheduled moves (a date and a zone each). Labels beside
 * the controls; each zone shows the time there now, as a check.
 */
/** "Based in: Bangkok (Asia/Bangkok), moving to Trondheim on 19 Jan 2027 — change in Profile" (the Profile box's value). */
function BasedLine({ data, now }: { data: Record<string, any>; now: Date }) {
  const b = storedBasedIn(data);
  return (
    <p class="dr-based" data-based-line>
      Based in: {basedSummary(b ?? BASED_SEED, now)}{!b && " (default, not saved: the site uses Bangkok)"} — <a href={href("settings", "schedule")}>change in Schedule</a>
    </p>
  );
}
