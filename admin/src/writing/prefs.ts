/**
 * "Writing editor" (Writing Phase 1): Rich (CodeMirror) or Plain (a text box), remembered
 * per device in localStorage. The default ("Automatic") is Rich, except Burmese text on a
 * touch device (iPhone, iPad, Android): Plain there. The owner's iPhone test (iOS 18.7)
 * showed that the iOS Myanmar keyboard's pre-base vowel (ေ, typed first as U+200B + U+1031,
 * then moved after the consonant) does not work in CodeMirror, and does in a text box.
 */

export type EditorPref = "auto" | "rich" | "plain";
export type EditorKind = "rich" | "plain";

const KEY = "htb-writing-editor";
/** The choice when this device stored none (tests set "plain": the older tests type into a textarea). */
export const prefDefault: { pref: EditorPref } = { pref: "auto" };

export function getPref(): EditorPref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "rich" || v === "plain" || v === "auto" ? v : prefDefault.pref;
  } catch {
    return prefDefault.pref;
  }
}

export function setPref(p: EditorPref): void {
  try {
    localStorage.setItem(KEY, p);
  } catch { /* storage off: the choice lasts this page */ }
}

/** A phone or tablet: iOS, iPadOS (which says "Macintosh" with touch points) or Android. */
export function isTouchDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent ?? "";
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

/** Myanmar letters outnumber Latin letters in `text` (the first 4,000 characters). */
export function mostlyMyanmar(text: string): boolean {
  const s = text.slice(0, 4000);
  const my = s.match(/[က-႟]/g)?.length ?? 0;
  const latin = s.match(/[A-Za-z]/g)?.length ?? 0;
  return my > 0 && my > latin;
}

/** The editor to show: the device's choice, or Automatic (Plain for Burmese on touch devices). */
export function chooseEditor(pref: EditorPref, burmese: boolean, touch = isTouchDevice()): EditorKind {
  if (pref !== "auto") return pref;
  return burmese && touch ? "plain" : "rich";
}
