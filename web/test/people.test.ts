/**
 * People model (one researcher per person, per-work affiliations): helpers, and
 * the migration promise that no published page changes.
 *
 * test/fixtures/pre-migration/ holds works.json and researchers.json as they were
 * before py/htb/migrate_people.py (old shape: {id, highlight}, string affiliations,
 * `amarit` and `amarit-chula` as two records). test/fixtures/ holds the migrated data.
 * Both copies later went through htb.migrate_identifiers (identifiers and render),
 * so this test compares the people change only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "node-html-parser";
import { FIXTURES_DIR, loadAll } from "../src/lib/pb";
import { affKey, affiliationsOf, authorAffiliationTexts, authorParts, matchAffiliation } from "../src/lib/people";
import { authorNames } from "../src/lib/works";

const WEB = resolve(__dirname, "..");
const PRE = join(FIXTURES_DIR, "pre-migration");

describe("people helpers", () => {
  it("affKey gives short stable keys", () => {
    expect(affKey("Department of Clinical Epidemiology and Biostatistics, Faculty of Medicine Ramathibodi Hospital, Mahidol University, Bangkok, Thailand")).toBe("rama");
    expect(affKey("Research Affairs, Faculty of Medicine, Chulalongkorn University, Bangkok, Thailand")).toBe("chula");
    expect(affKey("King Chulalongkorn Memorial Hospital, Bangkok, Thailand")).toBe("kcmh");
    expect(affKey("Faculty of Medicine, Khon Kaen University, Khon Kaen, Thailand")).toBe("khon-kaen");
    expect(affKey("Chulalongkorn University", ["chula"])).toBe("chula-2");
  });

  it("reads old string affiliations and new {key, text} ones", () => {
    expect(affiliationsOf({ affiliations: ["A Hospital, Ramathibodi"] })).toEqual([{ key: "rama", text: "A Hospital, Ramathibodi" }]);
    expect(affiliationsOf({ affiliations: [{ key: "x", text: "Y" }] })).toEqual([{ key: "x", text: "Y" }]);
  });

  it("old {id} authors get every affiliation of the record; new authors only the chosen ones", () => {
    const people = new Map([["a", { key: "a", affiliations: [{ key: "rama", text: "R" }, { key: "chula", text: "C" }] }]]);
    expect(authorParts({ id: "a", highlight: true }, people)).toEqual({ person: "a", affiliations: ["rama", "chula"], highlight: true });
    expect(authorAffiliationTexts({ person: "a", affiliations: ["chula"] }, people)).toEqual(["C"]);
  });

  it("matchAffiliation: exact first, then shared distinctive words", () => {
    const affs = [
      { key: "rama", text: "Department of Clinical Epidemiology and Biostatistics, Faculty of Medicine Ramathibodi Hospital, Mahidol University, Bangkok, Thailand" },
      { key: "chula", text: "Research Affairs, Faculty of Medicine, Chulalongkorn University, Bangkok, Thailand" },
    ];
    expect(matchAffiliation("Chulalongkorn University", affs)).toEqual({ key: "chula", exact: false });
    expect(matchAffiliation(`${affs[0].text}.`, affs)).toEqual({ key: "rama", exact: true });
    expect(matchAffiliation("Hunter Medical Research Institute, Newcastle, Australia", affs)).toBeNull();
  });
});

describe("migration leaves every published page as it was", () => {
  let pre = "";
  let post = "";
  let preFixtures = "";
  const scratch = join(WEB, "node_modules", ".cache");

  const build = (out: string, fixtures?: string) =>
    execFileSync(process.execPath, [join(WEB, "node_modules/astro/bin/astro.mjs"), "build", "--outDir", out], {
      cwd: WEB,
      env: {
        ...process.env, HTB_SOURCE: "fixtures", HTB_NOW: "2026-12-03T00:00:00Z",
        ASTRO_TELEMETRY_DISABLED: "1", ...(fixtures ? { HTB_FIXTURES_DIR: fixtures } : {}),
      },
      stdio: "pipe",
    });

  beforeAll(() => {
    mkdirSync(scratch, { recursive: true });
    // full fixture set with the two pre-migration files swapped in
    preFixtures = mkdtempSync(join(scratch, "htb-pre-fixtures-"));
    cpSync(FIXTURES_DIR, preFixtures, { recursive: true, filter: (src) => !src.includes("pre-migration") });
    cpSync(join(PRE, "works.json"), join(preFixtures, "works.json"));
    cpSync(join(PRE, "researchers.json"), join(preFixtures, "researchers.json"));
    pre = mkdtempSync(join(scratch, "htb-pre-dist-"));
    post = mkdtempSync(join(scratch, "htb-post-dist-"));
    build(pre, preFixtures);
    build(post);
  }, 300_000);

  afterAll(() => {
    for (const d of [pre, post, preFixtures]) if (d) rmSync(d, { recursive: true, force: true });
  });

  it("the fixtures really are migrated (one Amarit, three affiliations)", async () => {
    const site = await loadAll({ source: "fixtures" });
    const amarit = site.researchers.filter((r) => r.name === "Amarit Tansawet");
    expect(amarit.length).toBe(1);
    expect(affiliationsOf(amarit[0]).map((a) => a.key)).toEqual(["rama", "vajira", "chula"]);
    expect(site.works.every((w) => w.authors.every((a) => "person" in a))).toBe(true);
    const old = await loadAll({ source: "fixtures", fixturesDir: preFixtures });
    expect(old.researchers.filter((r) => r.name === "Amarit Tansawet").length).toBe(2);
  });

  it("author names, highlights and affiliation texts are identical for every work", async () => {
    const before = await loadAll({ source: "fixtures", fixturesDir: preFixtures });
    const after = await loadAll({ source: "fixtures" });
    expect(after.works.map((w) => w.id)).toEqual(before.works.map((w) => w.id));
    const strip = (xs: ReturnType<typeof authorNames>) => xs.map(({ name, highlight, affiliations }) => ({ name, highlight, affiliations }));
    for (const w of before.works) {
      const w2 = after.works.find((x) => x.id === w.id)!;
      expect(strip(authorNames(w2, after.researchers)), w.url).toEqual(strip(authorNames(w, before.researchers)));
      expect(authorNames(w2, after.researchers).every((a) => a.affiliations.length > 0), w.url).toBe(true);
    }
  });

  it("every work page and the works list render the same HTML", () => {
    const pages = (root: string, dir = "works"): string[] =>
      readdirSync(join(root, dir)).flatMap((n) => {
        const p = join(dir, n);
        return statSync(join(root, p)).isDirectory() ? pages(root, p) : n.endsWith(".html") ? [p] : [];
      });
    const list = pages(post).sort();
    expect(list.length).toBeGreaterThan(5);
    expect(pages(pre).sort()).toEqual(list);
    for (const p of list) {
      const a = readFileSync(join(pre, p), "utf-8");
      const b = readFileSync(join(post, p), "utf-8");
      const authors = (h: string) => parse(h).querySelector("p.authors")?.outerHTML ?? "";
      expect(authors(b), p).toBe(authors(a));
      expect(b, p).toBe(a);
    }
    // the CV page lists works too
    expect(readFileSync(join(post, "cv/index.html"), "utf-8")).toBe(readFileSync(join(pre, "cv/index.html"), "utf-8"));
  });
});
