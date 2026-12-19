/**
 * Settings, Profile: **Based in** (owner 2026-12-05, one site-wide setting; web/src/lib/based-in.ts).
 * Where the owner is based: a time zone and a city now, and planned moves (a date, a zone, a city).
 * Stored in the settings record as `settings.data.based_in` (the Profile form edits the profile
 * record, so this box is its own small form on the settings record, with its own save line).
 * Who follows it: the Name tile duck rules, every Working hours tile, and each Clock tile whose
 * zone is Automatic. The Cities tile keeps its own zones.
 *
 * Starting value: BASED_SEED (Bangkok, then Trondheim from 19 January 2027, the owner's arrival).
 * Until it is saved here the site uses the stored value (none: Bangkok, no move); **Save this** (or
 * any change) saves it. Moves that already happened show
 * folded into the place now (settleBasedIn).
 * Latitude and longitude (weather ducks, 2026-12-06): for the base and each move. They go to
 * /data/place.json at each publish; the job on the VPS fetches the weather of the current city by
 * them. A change of the city (or of the zone with an empty city) fills them for a known city
 * (KNOWN_COORDS: Bangkok, Trondheim) when they were empty or held the old city's known values.
 */
import { useRef } from "preact/hooks";
import { useRecordForm } from "../../forms/record";
import { Card, Section } from "../../forms/kit/parts";
import { useSaveEntry } from "../../forms/kit/SaveBar";
import { ZoneInput, TimeZoneList } from "../Home/SchemaForm";
import { clockText, validZone } from "@site/lib/tile-options";
import { BASED_SEED, basedProblems, basedSummary, cityName, coordsOf, settleBasedIn, storedBasedIn, type BasedIn, type PlaceMove } from "@site/lib/based-in";
import type { SingletonRec } from "../../records";
import { getRecord } from "../../data";
import { pb } from "../../pb";
import "./settings.css";
import { Help } from "../../ui/Help";

type Form = { based: BasedIn; save: boolean };

/** The errors of a Based in value, by "based_in.<part>". */
export const basedErrors = (b: BasedIn) => Object.fromEntries(Object.entries(basedProblems(b)).map(([k, v]) => [`based_in.${k}`, v]));

/** The form value of a settings record: the stored Based in (or the starting value), settled at `now`. */
export function basedForm(r: SingletonRec | null, now: Date): Form {
  return { based: settleBasedIn(storedBasedIn(r?.data) ?? BASED_SEED, now), save: false };
}

export function BasedInBox({ id, now: now0 }: { id: string; now?: Date }) {
  const now = now0 ?? new Date();
  const f = useRecordForm<Form, "settings">({
    coll: "settings",
    id,
    key: `form/settings/${id}/based_in`,
    toForm: (r) => basedForm(r, now),
    // only based_in changes; the other keys stay as stored now
    // (read again before each save: another tab may have saved Settings since this box loaded)
    toFields: async (form, r) => {
      const fresh = r ? await getRecord("settings", r.id).catch(() => r) : r;
      return { data: { ...(fresh?.data ?? {}), based_in: clean(form.based) } };
    },
    validate: (form) => basedErrors(form.based),
  });
  useSaveEntry(f);
  if (f.loadError) return <p class="error" role="alert">Could not open Based in: {f.loadError}</p>;
  if (!f.loaded) return <p class="muted">Loading…</p>;
  const saved = !!f.rec?.data?.based_in;
  return (
    <Section id="set-based" title="Based in" why="Where you are now, and planned moves. Duck rules, clocks and working hours use it." data="based-in">
      {f.prompt}
      <Card class="kfold kpad">
        <BasedFields based={f.form.based} errors={f.errors} now={now} onChange={(b) => f.set((x) => ({ ...x, based: b }))}
          onPick={(b) => f.setNow((x) => ({ ...x, based: b }))} />
        <p class="dr-today" data-based-line>Now: {basedSummary(storedBasedIn(f.rec?.data), now)}.</p>
        {!saved && (
          <div class="row dr-wide">
            <p class="muted">Default: Trondheim from 19 January 2027. Not saved: the site uses Bangkok.</p>
            <button type="button" class="btn" data-based-save onClick={() => f.setNow((x) => ({ ...x, save: true }))}>Save this</button>
          </div>
        )}
      </Card>
      {f.dialog}
    </Section>
  );
}

/** The stored form: trimmed text, no empty city, coordinates only when both are set. */
function clean(b: BasedIn): BasedIn {
  const city = (c?: string) => (String(c ?? "").trim() ? { city: String(c).trim() } : {});
  const at = (p: Coords) => (set(p.lat) && set(p.lon) ? { lat: p.lat, lon: p.lon } : {});
  return {
    zone: String(b.zone ?? "").trim(), ...city(b.city), ...at(b),
    moves: (b.moves ?? []).map((m) => ({ from: m.from, zone: String(m.zone ?? "").trim(), ...city(m.city), ...at(m) })),
  };
}

type Coords = { zone?: string; city?: string; lat?: number | null; lon?: number | null };
const set = (v: unknown) => v !== undefined && v !== null && v !== "";

/**
 * `next` (a place after an edit of its city or zone) with the coordinates of its city when it is a
 * known city and the coordinates of `prev` were empty or the known ones of the old city; known
 * values of the old city with no known values for the new one go.
 */
export function withCoords<T extends Coords>(prev: T, next: T): T {
  const was = coordsOf(cityName(prev.zone ?? "", prev.city));
  const now = coordsOf(cityName(next.zone ?? "", next.city));
  const auto = was && prev.lat === was[0] && prev.lon === was[1];
  if (!auto && (set(prev.lat) || set(prev.lon))) return next;
  if (now) return { ...next, lat: now[0], lon: now[1] };
  if (!auto) return next;
  const { lat: _a, lon: _o, ...rest } = next;
  return rest as T;
}

/** The value of a number box: undefined when empty (NaN for words: the check names it). */
const num = (e: Event) => { const v = (e.currentTarget as HTMLInputElement).value.trim(); return v === "" ? undefined : Number(v); };

/** The zone, the city and the moves (onChange: typing, onPick: a click that saves at once). */
export function BasedFields(p: { based: BasedIn; errors: Record<string, string>; now: Date; onChange: (b: BasedIn) => void; onPick: (b: BasedIn) => void }) {
  const b = p.based;
  const moves = b.moves ?? [];
  const err = (k: string) => p.errors[`based_in.${k}`];
  const at = (z: string) => (validZone(z) ? clockText(z.trim(), p.now) : "");
  const add = useRef<HTMLButtonElement>(null);
  const setMove = (i: number, m: Partial<PlaceMove>) => p.onChange({ ...b, moves: moves.map((x, j) => (j === i ? { ...x, ...m } : x)) });
  // a whole move (withCoords may drop lat and lon)
  const putMove = (i: number, m: PlaceMove) => p.onChange({ ...b, moves: moves.map((x, j) => (j === i ? m : x)) });
  const cityHint = (z: string) => (validZone(z) ? cityName(z.trim()) : "");
  return (
    <fieldset class="dr-base" data-base>
      <legend>Where you are based</legend>
      <TimeZoneList />
      <div class="field dr-wide">
        <label class="label" for="bi-zone">Time zone</label>
        <ZoneInput id="bi-zone" value={b.zone ?? ""} now={at(b.zone ?? "")} placeholder="Asia/Bangkok" invalid={!!err("zone")}
          describedBy={err("zone") ? "bi-zone-err" : undefined} onInput={(v) => p.onChange(withCoords(b, { ...b, zone: v }))} />
        {err("zone") && <p class="error" id="bi-zone-err">{err("zone")}</p>}
      </div>
      <div class="field dr-wide">
        <label class="label" for="bi-city">City name</label>
        <input id="bi-city" class="input" value={b.city ?? ""} placeholder={cityHint(b.zone ?? "")} aria-invalid={err("city") ? true : undefined}
          aria-describedby={err("city") ? "bi-city-err" : undefined} onInput={(e) => p.onChange(withCoords(b, { ...b, city: (e.currentTarget as HTMLInputElement).value }))} />
        {err("city") && <p class="error" id="bi-city-err">{err("city")}</p>}
      </div>
      <CoordFields id="bi" place={b} error={err("coords")} onChange={(c) => p.onChange({ ...b, ...c })} />
      {moves.map((m, i) => (
        <div class="dr-move dr-wide" data-move={i}>
          <div class="field">
            <label class="label" for={`bi-move-${i}-from`}>Move on</label>
            <input id={`bi-move-${i}-from`} class="input" type="date" value={m.from ?? ""} aria-invalid={err(`moves.${i}`) ? true : undefined}
              aria-describedby={err(`moves.${i}`) ? `bi-move-${i}-err` : undefined} onInput={(e) => setMove(i, { from: (e.currentTarget as HTMLInputElement).value })} />
          </div>
          <div class="field dr-move-zone">
            <label class="label" for={`bi-move-${i}-zone`}>To time zone</label>
            <ZoneInput id={`bi-move-${i}-zone`} value={m.zone ?? ""} now={at(m.zone ?? "")} placeholder="Europe/Oslo" invalid={!!err(`moves.${i}`)}
              describedBy={err(`moves.${i}`) ? `bi-move-${i}-err` : undefined} onInput={(v) => putMove(i, withCoords(m, { ...m, zone: v }))} />
          </div>
          <div class="field">
            <label class="label" for={`bi-move-${i}-city`}>City</label>
            <input id={`bi-move-${i}-city`} class="input" value={m.city ?? ""} placeholder={cityHint(m.zone ?? "")}
              onInput={(e) => putMove(i, withCoords(m, { ...m, city: (e.currentTarget as HTMLInputElement).value }))} />
          </div>
          <CoordFields id={`bi-move-${i}`} place={m} error={err(`moves.${i}.coords`)} onChange={(c) => setMove(i, c)} />
          <button type="button" class="btn btn-danger" aria-label={`Remove move ${i + 1}`}
            onClick={() => { p.onPick({ ...b, moves: moves.filter((_, j) => j !== i) }); add.current?.focus(); }}>Remove</button>
          {err(`moves.${i}`) && <p class="error" id={`bi-move-${i}-err`}>{err(`moves.${i}`)}</p>}
        </div>
      ))}
      <div class="row dr-wide">
        <button type="button" class="btn btn-quiet" ref={add} onClick={() => p.onChange({ ...b, moves: [...moves, { from: "", zone: "", city: "" }] })}>Add move</button>
      </div>
      <p class="hint dr-wide">Used by duck rules, clocks and working hours.</p>
      <Help id="based-in" class="dr-wide">A move takes effect at midnight on its date. Empty city: the last part of the time zone name. The Cities tile keeps its own time zones.</Help>
    </fieldset>
  );
}

/** "13.775, 100.524" (or "13.775 100.524"), as Google Maps copies a spot: both numbers, else null (owner 2026-12-06). */
export function pastedCoords(text: string): { lat: number; lon: number } | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** Latitude and longitude of one place (degrees; north and east are positive). */
function CoordFields(p: { id: string; place: Coords; error?: string; onChange: (c: { lat?: number; lon?: number }) => void }) {
  const box = (k: "lat" | "lon", label: string, ph: string) => (
    <div class="field">
      <label class="label" for={`${p.id}-${k}`}>{label}</label>
      <input id={`${p.id}-${k}`} class="input" type="number" step="any" inputMode="decimal" placeholder={ph}
        value={set(p.place[k]) ? String(p.place[k]) : ""} aria-invalid={p.error ? true : undefined}
        aria-describedby={p.error ? `${p.id}-coords-err` : undefined} onInput={(e) => p.onChange({ [k]: num(e) })}
        onPaste={(e) => { const c = pastedCoords(e.clipboardData?.getData("text") ?? ""); if (c) { e.preventDefault(); p.onChange(c); } }} />
    </div>
  );
  return (
    <div class="dr-coords dr-wide" data-coords>
      {box("lat", "Latitude", "13.775")}
      {box("lon", "Longitude", "100.524")}
      {p.id === "bi" && <p class="hint dr-wide">For the weather ducks. Paste "lat, lon" from a map into either box.</p>}
      {p.error && <p class="error" id={`${p.id}-coords-err`}>{p.error}</p>}
    </div>
  );
}
