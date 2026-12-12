/**
 * Burmese helpers that outlived the /mm/ templates (localisation S5: the Burmese pages are the
 * page-type templates in src/templates/ with the `mm` registry entry; their strings are in
 * i18n/mm.json). What stays: the Burmese switch and the off-mark reader.
 */
import { langOn } from "../i18n/languages";

/**
 * Is the Burmese site on? The language registry decides (i18n/languages.ts: the `mm` entry of
 * settings.languages, else the legacy `burmese_enabled: true`; a missing key means off;
 * decisions.md "Burmese site off until localised").
 * Off: no /mm/ page ships, every /mm/ URL answers 302 to its English page
 * (integrations/redirects.ts), and English pages drop their links to /mm/.
 */
export function burmeseOn(settings: Record<string, any> | null | undefined): boolean {
  return langOn(settings, "mm");
}

export { offMarkIds } from "../i18n/languages";

