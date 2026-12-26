/**
 * Plain names of the publish steps and checks: a copy of LABELS in py/htb/publish/progress.py
 * (the names the publish log uses). test/publish-labels.test.ts compares the two, so they stay
 * in step. The admin uses its own glossary word where LABELS differs (ADMIN_WORDING in that test).
 */
export const CHECK_LABEL: Record<string, string> = {
  collect: "Collect changes",
  cv: "Build CV PDFs",
  build: "Astro build",
  urls: "Check: old addresses",
  layout: "Check: board",
  pdfs: "Check: PDFs",
  burmese: "Check: Burmese line breaks",
  a11y: "Check: accessibility (phone and desktop)",
  headers: "Check: security headers",
  stamps: "Check: synced sources",
  exhibition: "Check: exhibition labels",
  weight: "Check: page weight",
  images: "Check: image sizes",
  deploy: "Upload to Cloudflare",
  deploy_main: "Upload to the main site",
  commit: "Save published state",
  swap: "Swap release",
  done: "Done",
  rollback: "Roll back",
  promote: "Send to main site",
  lock: "Another publish",
  only: "Selected changes",
};

/** The plain name of a step or check; an unknown name shows as it is. */
export const checkLabel = (name: string): string => (Object.hasOwn(CHECK_LABEL, name) ? CHECK_LABEL[name] : name);

/** "burmese: Burmese site off" (checks.skipped) → "Check: Burmese line breaks (Burmese site off)". */
export function skippedLabel(entry: string): string {
  const m = /^(\w+): (.*)$/.exec(entry);
  return m && Object.hasOwn(CHECK_LABEL, m[1]) ? `${CHECK_LABEL[m[1]]} (${m[2]})` : entry;
}
