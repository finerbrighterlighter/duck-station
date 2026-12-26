/**
 * Dated roles (decisions.md "Dated roles", 2026-12-18; OPEN #15): lib/dated-profile.ts profileAt, the one
 * resolver of the profile on a date. The cases are shared with py/tests/test_dated_profile.py (htb.dated).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { activeDated, datedDay, datedProblems, profileAt } from "../src/lib/dated-profile";

const WEB = resolvePath(__dirname, "..");
const CASES = JSON.parse(readFileSync(join(WEB, "..", "py", "tests", "fixtures", "dated_profile_cases.json"), "utf-8")).cases as any[];

describe("profileAt: the shared cases", () => {
  it.each(CASES.map((c) => [c.name, c]))("%s", (_name, c) => {
    const at = new Date(c.at);
    expect(datedDay(c.settings, at)).toBe(c.day);
    expect(activeDated(c.profile, c.settings, at)).toEqual(c.active);
    const got = profileAt(c.profile, c.settings, at);
    expect(got.identity).toEqual(c.identity);
    expect(got.picks).toEqual(c.picks);
    expect(datedProblems(c.profile)).toEqual(c.problems);
    const rest = (p: Record<string, any>) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== "identity" && k !== "picks"));
    expect(rest(got)).toEqual(rest(c.profile));
  });
});

describe("profileAt: no change without an entry", () => {
  it("gives the same object when no entry applies", () => {
    const c = CASES[1];
    expect(profileAt(c.profile, c.settings, new Date(c.at))).toBe(c.profile);
    expect(profileAt(undefined, undefined, new Date())).toEqual({});
  });
  it("never changes the saved data", () => {
    const c = CASES[2];
    const before = JSON.stringify(c.profile);
    profileAt(c.profile, c.settings, new Date(c.at));
    expect(JSON.stringify(c.profile)).toBe(before);
  });
});

// ------------------------------------------------------------------ the readers

import { readdirSync, statSync } from "node:fs";
import { personLd, sameAs } from "../src/lib/jsonld";
import { contactChoices, contactModel } from "../src/lib/contact-tile";
import { fillRole, roleOf } from "../src/lib/name-role";
import { identityOf } from "../src/lib/contacts";
import { shownProfile } from "../src/lib/dated-profile";

const FIX = JSON.parse(readFileSync(join(WEB, "test", "fixtures", "profile.json"), "utf-8"))[0].published.data;
/** The fixture profile with an example role from 2027-01-19 and a new work email (examples only). */
const WITH_ROLE = {
  ...FIX,
  contacts: [...FIX.contacts, { id: "emx", kind: "email", label: "Work", value: "person@new.example" }],
  picks: { ...FIX.picks, tile: { email: "em1", phone: "ph1", address: "", links: [] } },
  dated: [{ id: "move", from: "2027-01-19", identity: { job_title: "PhD Candidate", affiliation: "New University", faculty: "" },
    picks: { tile: { email: "emx", phone: "" }, about: { email: "emx", links: ["ln3"] } } }],
};
const SITE = { profile: WITH_ROLE, settings: { based_in: { zone: "Asia/Bangkok", moves: [{ from: "2027-01-19", zone: "Europe/Oslo" }] } } };
const BEFORE = new Date("2027-01-18T12:00:00Z");
const AFTER = new Date("2027-01-19T12:00:00Z");

describe("the web readers take the profile of the build date", () => {
  it("JSON-LD: job title, affiliation and the About links", () => {
    const old = process.env.HTB_NOW;
    try {
      process.env.HTB_NOW = BEFORE.toISOString();
      const a = personLd(SITE as any, "full");
      expect(a.jobTitle).toBe("Graduate Research Assistant");
      process.env.HTB_NOW = AFTER.toISOString();
      const b = personLd(SITE as any, "full");
      expect(b.jobTitle).toBe("PhD Candidate");
      expect((b.affiliation as any).name).toBe("New University"); // no faculty that day: the university only
      expect(sameAs(SITE as any)).toEqual(["https://orcid.org/0000-0002-1076-9513"]);
    } finally {
      if (old === undefined) delete process.env.HTB_NOW; else process.env.HTB_NOW = old;
    }
  });

  it("Contact tile: the picks of the date; the choices offer the entries of every date", () => {
    const before = contactModel(shownProfile(SITE, BEFORE), {});
    const after = contactModel(shownProfile(SITE, AFTER), {});
    expect(before.items.map((i) => i.id)).toEqual(["em1", "ph1"]);
    expect(after.items.map((i) => i.id)).toEqual(["emx"]);
    expect(contactChoices(WITH_ROLE).map((c) => c.value)).toEqual(["em1", "ph1", "emx"]);
    expect(contactChoices(FIX).map((c) => c.value)).toEqual(contactChoices({ ...FIX, dated: [] }).map((c) => c.value));
  });

  it("Name tile role: fields in braces take the identity of the date", () => {
    const role = { role: "{Job title}, {Affiliation}" };
    expect(roleOf(role, identityOf(shownProfile(SITE, BEFORE)))).toBe("Graduate Research Assistant, Mahidol University");
    expect(roleOf(role, identityOf(shownProfile(SITE, AFTER)))).toBe("PhD Candidate, New University");
    expect(roleOf({ role: "Typed text, as before" }, identityOf(shownProfile(SITE, AFTER)))).toBe("Typed text, as before");
    expect(roleOf({ ...role, show_role: false }, identityOf(shownProfile(SITE, AFTER)))).toBe("");
    const id = { job_title: "PhD Candidate", affiliation: "NTNU", department: "", faculty: "F" };
    expect(fillRole("{Job title}, {Department}, {Affiliation}", id)).toBe("PhD Candidate, NTNU");
    expect(fillRole("{Department}, {job_title}", id)).toBe("PhD Candidate");
    expect(fillRole("{job_title} at {affiliation}", id)).toBe("PhD Candidate at NTNU");
    expect(fillRole("{Unknown}, {constructor}", id)).toBe("{Unknown}, {constructor}");
    expect(fillRole("{Job title}", undefined)).toBe("{Job title}");
  });

  it("no source file reads site.profile past the resolver", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
    walk(join(WEB, "src"));
    const raw = files.filter((f) => /\.(ts|astro|tsx|js)$/.test(f) && !f.endsWith("dated-profile.ts"))
      .filter((f) => /\bsite\??\.profile\b/.test(readFileSync(f, "utf-8")));
    expect(raw).toEqual([]);
  });
});
