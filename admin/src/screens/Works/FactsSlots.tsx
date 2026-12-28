/**
 * Paper facts: four fixed slots (decisions.md "Paper facts"). Each slot has a
 * value and a label; the page shows the slots named in `facts.show`, at most two.
 * Values get thousands commas on save (`factsForSave`), except the period slot,
 * which holds years.
 */
import { useState } from "preact/hooks";
import { commas } from "./doi";

export const FACT_KEYS = ["period", "subjects", "outcome", "analysis"] as const;
export type FactKey = (typeof FACT_KEYS)[number];
export type Fact = { value: string; label: string; [k: string]: unknown }; // extra keys (e.g. `source`) are kept
export type Facts = Record<FactKey, Fact | null> & { show: FactKey[] };

const NAME: Record<FactKey, string> = { period: "Period", subjects: "Subjects", outcome: "Outcome", analysis: "Analysis" };
const HINT: Record<FactKey, string> = {
  period: "e.g. 2010 to 2024", subjects: "e.g. 114364", outcome: "e.g. 2.61 per 100 PY", analysis: "e.g. Multi-state model",
};

export function emptyFacts(): Facts {
  return { period: null, subjects: null, outcome: null, analysis: null, show: [] };
}

/** Normalise a stored `facts` value (null, partial, old shapes) to four slots. */
export function factsFrom(v: unknown): Facts {
  const f = emptyFacts();
  if (!v || typeof v !== "object") return f;
  const src = v as Record<string, any>;
  for (const k of FACT_KEYS) {
    const s = src[k];
    if (s && typeof s === "object") f[k] = { ...s, value: String(s.value ?? ""), label: String(s.label ?? "") };
  }
  f.show = (Array.isArray(src.show) ? src.show : []).filter((k: string) => (FACT_KEYS as readonly string[]).includes(k)).slice(0, 2);
  return f;
}

const isFilled = (s: Fact | null) => Boolean(s && s.value.trim());

/**
 * Toggle `key` in the shown list. Showing needs a filled slot and a free place
 * (at most two); otherwise the list comes back unchanged.
 */
export function toggleShow(show: FactKey[], key: FactKey, filled: Record<FactKey, boolean>): FactKey[] {
  if (show.includes(key)) return show.filter((k) => k !== key);
  if (!filled[key] || show.length >= 2) return show;
  return [...show, key];
}

/** What gets stored: empty slots become null, values get commas, `show` keeps only filled slots. */
export function factsForSave(f: Facts): Facts | null {
  const out = emptyFacts();
  for (const k of FACT_KEYS) {
    const s = f[k];
    if (!isFilled(s)) continue;
    const value = s!.value.trim();
    out[k] = { ...s!, value: k === "period" ? value : commas(value), label: s!.label.trim() };
  }
  out.show = f.show.filter((k) => out[k] != null).slice(0, 2);
  return FACT_KEYS.some((k) => out[k]) ? out : null;
}

export function FactsSlots({ facts, onChange }: { facts: Facts; onChange: (f: Facts) => void }) {
  const [note, setNote] = useState("");
  const filled = Object.fromEntries(FACT_KEYS.map((k) => [k, isFilled(facts[k])])) as Record<FactKey, boolean>;

  const setSlot = (k: FactKey, part: "value" | "label", v: string) => {
    const cur = facts[k] ?? { value: "", label: "" };
    const next: Facts = { ...facts, [k]: { ...cur, [part]: v } };
    // a slot emptied while shown stops being shown
    if (part === "value" && !v.trim()) next.show = facts.show.filter((x) => x !== k);
    onChange(next);
  };

  const toggle = (k: FactKey) => {
    const next = toggleShow(facts.show, k, filled);
    if (next === facts.show) setNote(!filled[k] ? `Type a ${NAME[k].toLowerCase()} value first.` : "2 facts show. Hide one first.");
    else setNote("");
    onChange({ ...facts, show: next });
  };

  return (
    <fieldset class="facts">
      <legend class="label">Facts</legend>
      <p class="hint">The page shows 2.</p>
      <div class="facts-grid">
        {FACT_KEYS.map((k) => {
          const on = facts.show.includes(k);
          return (
            <div class={`fact${on ? " fact-on" : ""}`} key={k}>
              <div class="fact-head">
                <strong>{NAME[k]}</strong>
                <button
                  type="button" class="btn btn-quiet fact-show" aria-pressed={on ? "true" : "false"}
                  aria-label={`Show ${NAME[k]}`} onClick={() => toggle(k)}
                >
                  {on ? "Shown" : "Show"}
                </button>
              </div>
              <label class="sr" for={`fact-${k}-v`}>{NAME[k]} value</label>
              <input id={`fact-${k}-v`} class="input" placeholder={HINT[k]} value={facts[k]?.value ?? ""}
                onInput={(e) => setSlot(k, "value", (e.currentTarget as HTMLInputElement).value)} />
              <label class="sr" for={`fact-${k}-l`}>{NAME[k]} label</label>
              <input id={`fact-${k}-l`} class="input fact-label" placeholder="label, e.g. participants" value={facts[k]?.label ?? ""}
                onInput={(e) => setSlot(k, "label", (e.currentTarget as HTMLInputElement).value)} />
            </div>
          );
        })}
      </div>
      <p class="hint" role="status">{note || "Numbers get thousands commas when you save."}</p>
    </fieldset>
  );
}
