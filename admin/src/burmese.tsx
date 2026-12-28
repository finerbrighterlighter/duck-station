/**
 * Burmese site switch (decisions.md "Burmese site off until localised", 2026-12-03).
 *
 *   burmeseLive(settingsRec)  true only when the PUBLISHED settings turn Burmese on: the `mm`
 *                             entry of `languages`, else the legacy burmese_enabled: true
 *                             (what the site shows; a missing key = off; the site's
 *                             registry web/src/i18n/languages.ts decides, shared here)
 *   useBurmeseLive()          the same for the settings singleton; null while it loads
 *   MM_OFF_NOTE               the note on Burmese records while the Burmese site is off
 *
 * Burmese records stay editable while the site is off (localisation work).
 */
import { useEffect, useState } from "preact/hooks";
import { listCached } from "./data";
import type { SingletonRec } from "./records";
import { langOn, languages, type Language } from "@site/i18n/languages";

export const MM_OFF_NOTE = "Not on the site while the Burmese site is off.";

export function burmeseLive(settings: SingletonRec | undefined | null): boolean {
  try {
    return langOn(settings?.published?.data, "mm");
  } catch {
    return false; // a broken registry builds nothing in Burmese either
  }
}

export function useBurmeseLive(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    listCached("settings", { sort: "created" }).then((rs) => setOn(burmeseLive(rs[0])), () => setOn(null));
  }, []);
  return on;
}

/** The language registry the PUBLISHED settings give (what the site builds); defaults when broken. */
export function liveLanguages(settings: SingletonRec | undefined | null): Language[] {
  try {
    return languages(settings?.published?.data);
  } catch {
    return languages({});
  }
}

/** liveLanguages for the settings singleton; null while it loads. */
export function useLanguagesLive(): Language[] | null {
  const [langs, setLangs] = useState<Language[] | null>(null);
  useEffect(() => {
    listCached("settings", { sort: "created" }).then((rs) => setLangs(liveLanguages(rs[0])), () => setLangs(null));
  }, []);
  return langs;
}

/** The note, or nothing while the Burmese site is on (or the setting is still loading). */
export function MmOffNote({ on, inline }: { on: boolean | null; inline?: boolean }) {
  if (on !== false) return null;
  return inline
    ? <small class="mm-off muted" data-mm-off>{MM_OFF_NOTE}</small>
    : <p class="hint mm-off" data-mm-off>{MM_OFF_NOTE} Turn it on in Settings › Languages.</p>;
}
