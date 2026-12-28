/**
 * A phone or fax number field (kit/phone.ts): type it any way; under the field the number as it
 * will show, the country, the type and what it dials, or what is wrong. The parent stores the
 * result: `onChange({ raw, value, display, problem })` (problem "" when the number is good).
 */
import { useEffect, useState } from "preact/hooks";
import { countryName, loadPhoneLib, readLine, readPhone, type PhoneLib } from "./phone";

export type PhonePatch = { raw: string; value: string; display: string; problem: string };

export function PhoneField(p: { id: string; label: string; raw?: string; value: string; display?: string; country: string; error?: string; onChange: (x: PhonePatch) => void }) {
  const [lib, setLib] = useState<PhoneLib | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { loadPhoneLib().then(setLib, () => setFailed(true)); }, []);
  const text = p.raw ?? (p.display || p.value);
  const read = lib && text.trim() ? readPhone(lib, text, p.country) : null;
  const put = (raw: string) => {
    const r = lib ? readPhone(lib, raw, p.country) : null;
    if (!r) p.onChange({ raw, value: p.value, display: p.display ?? "", problem: "Checking the number…" });
    else if (r.ok) p.onChange({ raw, value: r.value, display: r.display, problem: "" });
    else p.onChange({ raw, value: p.value, display: p.display ?? "", problem: r.problem });
  };
  // a number typed before the library came: read it now
  useEffect(() => { if (lib && p.raw !== undefined) put(p.raw); }, [lib]);
  const hintId = `${p.id}-read`;
  const problem = p.error || (read && !read.ok ? read.problem : "");
  return (
    <div class="field kf-phone">
      <label class="label" for={p.id}>{p.label} <span class="kf-sub">· type it any way</span></label>
      <input id={p.id} class="input kf-mono" type="tel" inputMode="tel" autoComplete="off" value={text}
        aria-invalid={problem ? true : undefined} aria-describedby={hintId}
        onInput={(e) => put((e.currentTarget as HTMLInputElement).value)} />
      <p id={hintId} class={problem ? "error" : "kf-ok"} aria-live="polite">
        {problem ? problem
          : read && read.ok ? <>✓ {readLine(read)}</>
          : failed ? "Could not load the number check. Reload the page."
          : !lib ? "Checking the number…"
          : p.country ? `No country code: ${countryName(p.country)} (Based in).` : "Start with + and the country code."}
      </p>
      {read && read.ok && p.raw !== undefined && !/^\(?\s*\+/.test(p.raw.trim()) && p.country && (
        <p class="hint">No country code? {countryName(p.country)} is used (Based in).</p>
      )}
    </div>
  );
}
