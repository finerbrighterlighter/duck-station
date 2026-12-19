/**
 * Copy lint (docs/admin-glossary.md, section 6.3; owner: "Too much information and
 * difficult to scan. Use STE controlled language."). It reads the admin text with the regex
 * extractor in copy-lint.ts and fails on:
 *   - a rejected synonym from the glossary (section 3.1) or an internal name (rule R11)
 *   - a label, button or option over 4 words (a closing example in brackets, "(18 JAN 2027)", is free);
 *     a hint over 15 words or over 2 sentences (the plan's own R10 pattern "Empty: …" and counters
 *     such as "{n} characters." add a short second sentence; the 15-word cap keeps hints short)
 *   - a <Help> block over 3 sentences or with a sentence over 20 words; a toast over 10 words
 *   - a toast that starts with a past participle outside the verb pairs (rule R8)
 *   - "saves automatically" more than once in a file
 * An exception goes into ALLOW below, with the reason beside it.
 */
import { describe, expect, test } from "vitest";
import { extract, sentences, words, type Copy } from "./copy-lint";

/** Rejected words (glossary "Rejected" column) and internal names. Case-insensitive unless noted. */
const BANNED: Array<[RegExp, string]> = [
  [/\barrangements?\b/i, "board"],
  [/\blayouts?\b/i, "board"],
  [/\brecords?\b/i, "item"],
  [/\bdrafts?\b/i, "New (status) or local copy"],
  [/\bmarked for removal\b/i, "Leaving"],
  [/\bgo(es)? live\b/i, "Publish"],
  [/\bputs? it live\b/i, "Publish"],
  [/\b([Tt]he|[Aa]|[Nn]ext|[Ll]ast|[Ee]ach|[Ee]very|[Nn]o) publish(es)?\b/, "when you publish / release"], // "the Publish screen" is fine
  [/\bclick(s|ed|ing)?\b/i, "select"],
  [/\btap\b/i, "select"],
  [/\bholes?\b/i, "gap"],
  [/\bempty area\b/i, "gap"],
  [/\broom to grow\b/i, "free space"],
  [/\bpadder\b/i, "blank tile"],
  [/\bplain colou?r block\b/i, "blank tile"],
  [/\bmedia library\b/i, "Media"],
  [/\bAdvanced \(YAML\)/, "Advanced"],
  [/\bText screen\b/i, "Advanced"],
  [/\bLive (line|dot)\b/i, "Data line / Red dot"],
  [/\bby itself\b/i, "automatically"],
  [/\bsaves at once\b/i, "global fact: cut"],
  [/\bNothing waits\b|\bwaits? for the Publish\b/i, "change"],
  [/\bpending\b/i, "Changed / change"],
  [/\bstored\b/i, "saved"],
  [/\bResearchers?\b/, "People"],
  [/\blog ?(in|out)\b|\blogin\b|\blogged (in|out)\b|\blogging in\b/i, "Sign in / Sign out"],
  [/\bpromot(e|ed|es|ing)\b/i, "Send to main site"],
  [/\bkinds?\b/i, "type"],
  [/\bshort key\b|\bkey\b(?!s)/i, "ID (key stays only as keys of a keyboard)"],
  [/\bsite path\b|\bpath\b/i, "address"],
  [/\bURL\b/, "link"],
  [/\bPublic address\b/, "Address"],
  [/\bleaves? (the|this) tile out\b|\bleaves this photo out\b/i, "hide"],
  [/\bPin to a time zone\b|\bPinned time zone\b/i, "fixed time zone"],
  [/\bCopy settings from\b|\bCopy this\b/i, "Match / Duplicate"],
  [/\bPost settings\b|\bNext stop settings\b/i, "details / section row"],
  [/\bqueue\b/i, "Coming up"],
  [/\bShow (from|until)\b/, "Start date / End date"],
  [/\bNot (saved|discarded|removed|deleted|replaced|renamed|changed): \{x\}/, "Could not …: {reason}"],
  // internal names (R11)
  [/PocketBase/i, "internal name"],
  [/CodeMirror/i, "internal name"],
  [/og:image/i, "internal name"],
  [/\bIANA\b/, "internal name"],
  [/\bWebP\b/i, "internal name"],
  [/\boslo\b(?!\/)/, "internal name (the server)"],
  [/\b(ops|releases)\/[\w/.-]+|backup-history\.log/, "internal path"],
  [/%PDF-/, "internal name"],
  [/\bstate check\b|\bhad no code\b/i, "internal name"],
  [/\bcanvas\b/i, "internal name"],
  [/\bKoito\b|\bListenBrainz\b|\bCalibre-Web\b|\bAudiobookshelf\b/, "internal service name"],
  [/\bcollection\b/i, "internal name"],
];

/** Past participles that may start a toast (R8: the button's verb, past tense). */
const VERBS = new Set(["Published", "Discarded", "Removed", "Deleted", "Duplicated", "Uploaded", "Replaced", "Saved", "Restored", "Merged", "Dismissed", "Rolled", "Sent", "Scheduled", "Loaded", "Copied", "Added", "Changed", "Cleared", "Renamed", "Undone", "Moved", "Cancelled", "Applied", "Signed", "Filled", "Linked", "Unpinned", "Pinned", "Created", "Reset", "Retried"]);

/**
 * Justified exceptions: file part, text (string = exact text, RegExp = match), the rule, and why.
 * Keep each one short and reasoned; the reviewer reads this list.
 */
type Allow = { file: string; text: string | RegExp; rule: string; why: string };
const ALLOW: Allow[] = [
  // code, not copy: database filters and template pieces the regex extractor cannot tell apart
  { file: "admin/src/dismiss.ts", text: /^key = \{:key\}$/, rule: "banned", why: "database filter" },
  { file: "admin/src/media/PdfControl.tsx", text: /^path = \{:p\}$/, rule: "banned", why: "database filter" },
  { file: "admin/src/screens/Works/saveWork.ts", text: /^path = \{:p\}$/, rule: "banned", why: "database filter" },
  { file: "admin/src/screens/Home/TileView.tsx", text: /\$\{kind/, rule: "banned", why: "template code" },
  { file: "admin/src/screens/Settings/DayLists.tsx", text: /f\.kind ===/, rule: "banned", why: "template code" },
  { file: "admin/src/screens/Home/TileForms.tsx", text: /stored: Record$/, rule: "banned", why: "TypeScript type" },
  { file: "admin/src/screens/Pages/PageForm.tsx", text: /\$\{queue/, rule: "banned", why: "template code" },
  { file: "admin/src/writing/slash.ts", text: /^:::figure/, rule: "banned", why: "Markdown that the slash menu inserts, not copy" },
  // real exceptions
  { file: "admin/src/screens/Settings/DayLists.tsx", text: /watch\.webp/, rule: "banned", why: "an example address of a real file; not the format jargon" },
  { file: "admin/src/ui/layout.tsx", text: "Drag to resize. Double-click to reset.", rule: "banned", why: "R13: a double click has no device-neutral word; the tooltip is for a mouse pointer only" },
];

const allowed = (c: Copy, rule: string) =>
  ALLOW.some((a) => c.file.includes(a.file) && (a.rule === rule || a.rule === "*") && (typeof a.text === "string" ? c.text === a.text : a.text.test(c.text)));

const all = extract();
const fmt = (c: Copy, why: string) => `${c.file}:${c.line} ${why}: ${c.text}`;

function report(rule: string, check: (c: Copy) => string | null): string[] {
  const out: string[] = [];
  for (const c of all) {
    const why = check(c);
    if (why && !allowed(c, rule)) out.push(fmt(c, why));
  }
  return out;
}

describe("admin copy lint", () => {
  test("the extractor finds the admin text", () => {
    expect(all.length).toBeGreaterThan(800);
    expect(all.some((c) => c.kind === "help")).toBe(true);
    expect(all.some((c) => c.kind === "toast")).toBe(true);
    expect(all.some((c) => c.file.includes("registry.json"))).toBe(true);
  });

  test("glossary: no rejected synonyms, no internal names", () => {
    const bad = report("banned", (c) => {
      const hit = BANNED.find(([re]) => re.test(c.text));
      return hit ? `banned “${c.text.match(hit[0])?.[0]}” (use ${hit[1]})` : null;
    });
    expect(bad, bad.join("\n")).toEqual([]);
  });

  test("labels, buttons and options: 4 words or fewer", () => {
    const bad = report("label", (c) => {
      if (c.kind !== "label") return null;
      const n = words(c.text.replace(/\s*\([^()]*\)$/, ""));
      return n > 4 ? `label of ${n} words` : null;
    });
    expect(bad, bad.join("\n")).toEqual([]);
  });

  test("hints: 15 words or fewer, 2 sentences or fewer", () => {
    const bad = report("hint", (c) => {
      if (c.kind !== "hint") return null;
      if (words(c.text) > 15) return `hint of ${words(c.text)} words`;
      if (sentences(c.text) > 2) return `hint of ${sentences(c.text)} sentences`;
      return null;
    });
    expect(bad, bad.join("\n")).toEqual([]);
  });

  test("help blocks: 3 sentences or fewer, each 20 words or fewer", () => {
    const bad = report("help", (c) => {
      if (c.kind !== "help") return null;
      if (sentences(c.text) > 3) return `help of ${sentences(c.text)} sentences`;
      const long = c.text.split(/(?<=[.?!])\s+/).find((s) => words(s) > 20);
      return long ? `help sentence of ${words(long)} words` : null;
    });
    expect(bad, bad.join("\n")).toEqual([]);
  });

  test("toasts: 10 words or fewer (without the reason), verb pairs", () => {
    const bad = report("toast", (c) => {
      if (c.kind !== "toast") return null;
      const own = c.text.replace(/:?\s*\{x\}\.?$/, "");
      if (words(own) > 10) return `toast of ${words(own)} words`;
      const first = own.split(/\s+/)[0].replace(/[.,:]$/, "");
      if (/^[A-Z][a-z]+ed$/.test(first) && !VERBS.has(first)) return `toast verb “${first}” is not in the verb pairs`;
      return null;
    });
    expect(bad, bad.join("\n")).toEqual([]);
  });

  test("“saves automatically” at most once per file", () => {
    const count = new Map<string, number>();
    for (const c of all) if (/\bsaves? automatically\b/i.test(c.text)) count.set(c.file, (count.get(c.file) ?? 0) + 1);
    const bad = [...count].filter(([f, n]) => n > 1 && !ALLOW.some((a) => f.includes(a.file) && a.rule === "saves")).map(([f, n]) => `${f}: ${n} times`);
    expect(bad, bad.join("\n")).toEqual([]);
  });
});
