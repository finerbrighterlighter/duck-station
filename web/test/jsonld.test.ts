/**
 * JSON-LD builders (lib/jsonld.ts; crossover plan C5): escaping, empty fields, the owner's data
 * without contact details. The built pages are checked in jsonld-build.test.ts.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { alumniOf, blogPostingLd, endYear, homeLd, jobsNow, jobTitle, ldJson, personLd, scholarlyArticleLd, websiteLd, worksFor, PERSON_ID } from "../src/lib/jsonld";
import { defaultLanguage } from "../src/i18n/languages";
import { loadAll, type Site } from "../src/lib/pb";

describe("ldJson", () => {
  it("no string can end the script element; JSON.parse gives the text back", () => {
    const evil = 'a</script><script>alert(1)</script><!-- b';
    const out = ldJson({ "@type": "Thing", name: evil });
    expect(out).not.toContain("<");
    expect(JSON.parse(out).name).toBe(evil);
    expect(JSON.parse(out)["@context"]).toBe("https://schema.org");
  });

  it("an array is a @graph; one item is written alone", () => {
    expect(JSON.parse(ldJson([{ "@type": "A" }, { "@type": "B" }]))["@graph"]).toHaveLength(2);
    expect(JSON.parse(ldJson([{ "@type": "A" }]))["@type"]).toBe("A");
  });
});

describe("alumniOf (2026-12-08: the CV's ended education rows)", () => {
  it("end year: a range or a year; none for an open or expected end", () => {
    expect(endYear("2019 - 2021")).toBe(2021);
    expect(endYear("2018")).toBe(2018);
    expect(endYear("From 2027")).toBeNull();
    expect(endYear("2021 - Present")).toBeNull();
    expect(endYear("2027 - 2030 (expected)")).toBeNull();
  });

  it("one school per ended row, named by its institutions record when the text starts with it", () => {
    const edu = (time: string, university: string) => ({ section: "education", fields: { time, university } }) as any;
    const site = {
      cv: [edu("From 2027", "Norwegian University of Science and Technology, Norway"), edu("2019 - 2021", "Mahidol University, Thailand"),
        edu("2012 - 2019", "University of Dental Medicine Yangon, Myanmar"), edu("2017 - 2018", "Mahidol University, Thailand"),
        { section: "experience", fields: { time: "2010 - 2011", institution: "X" } } as any, edu("2001 - 2002", "A School, Somewhere")],
      institutions: [{ name: "Mahidol University", url: "https://mahidol.ac.th/" }, { name: "University of Dental Medicine, Yangon", url: "https://www.udmy.edu.mm/" },
        { name: "Norwegian University of Science and Technology", url: "https://www.ntnu.no" }] as any[],
    };
    expect(alumniOf(site, new Date("2026-12-08T00:00:00Z"))).toEqual([
      { "@type": "CollegeOrUniversity", name: "Mahidol University", url: "https://mahidol.ac.th/" },
      { "@type": "CollegeOrUniversity", name: "University of Dental Medicine, Yangon", url: "https://www.udmy.edu.mm/" },
      { "@type": "CollegeOrUniversity", name: "A School, Somewhere" },
    ]);
    // the PhD row counts once it has ended
    expect(alumniOf({ ...site, cv: [edu("2027 - 2030", "Norwegian University of Science and Technology, Norway")] }, new Date("2031-01-01T00:00:00Z")))
      .toEqual([{ "@type": "CollegeOrUniversity", name: "Norwegian University of Science and Technology", url: "https://www.ntnu.no" }]);
  });
});

describe("jobs now: worksFor and jobTitle (2026-12-09)", () => {
  const job = (time: string, role: string, institution: string, more: Record<string, unknown> = {}) =>
    ({ section: "experience", fields: { time, role, institution, ...more } }) as any;
  const institutions = [{ name: "Mahidol University", url: "https://mahidol.ac.th/" },
    { name: "NTNU", url: "https://www.ntnu.no/" }] as any[];
  const cv = [
    job("2027 -", "PhD candidate", "NTNU, Norwegian Centre for Headache Research", { next: true, until: "2027-01-15" }),
    job("2021 - Present", "Graduate Research Assistant", "Mahidol University, Faculty of Medicine Ramathibodi Hospital"),
    job("2019 - 2021", "Graduate Student Researcher", "Mahidol University"),
    job("2018", "House Officer", "A Hospital"),
    { section: "education", fields: { time: "2019 - 2021", university: "Mahidol University, Thailand" } } as any,
  ];
  const profile = { identity: { name: "Htun Teza", job_title: "Typed title" } } as any;

  it("a future job is not a job yet; ended rows and one-year rows are out", () => {
    expect(jobsNow({ cv }, new Date("2026-12-09T00:00:00Z"))).toEqual([
      { role: "Graduate Research Assistant", org: "Mahidol University, Faculty of Medicine Ramathibodi Hospital" }]);
    expect(worksFor({ cv, institutions }, new Date("2026-12-09T00:00:00Z")))
      .toEqual([{ "@type": "Organization", name: "Mahidol University", url: "https://mahidol.ac.th/" }]);
    expect(jobTitle({ cv, profile }, new Date("2026-12-09T00:00:00Z"))).toBe("Graduate Research Assistant");
  });

  it("the next row starts on its until day; an open end stays open; an unknown employer has no url", () => {
    expect(jobsNow({ cv }, new Date("2027-01-10T00:00:00Z")).map((j) => j.role)).toEqual(["Graduate Research Assistant"]);
    const later = new Date("2027-02-01T00:00:00Z");
    expect(jobTitle({ cv, profile }, later)).toEqual(["PhD candidate", "Graduate Research Assistant"]);
    expect(worksFor({ cv, institutions }, later).map((o) => o.name)).toEqual(["NTNU", "Mahidol University"]);
    // after the move the owner closes the Mahidol row: it ends with its year
    const moved = [cv[0], job("2021 - 2026", "Graduate Research Assistant", "Mahidol University")];
    expect(jobsNow({ cv: moved }, later).map((j) => j.role)).toEqual(["PhD candidate"]);
    expect(jobsNow({ cv: [job("2025 - 2028 (expected)", "Fellow", "Some Lab")] }, later)).toHaveLength(1);
    expect(worksFor({ cv: [job("2025 -", "Fellow", "Some Lab, Oslo")] }, later)).toEqual([{ "@type": "Organization", name: "Some Lab, Oslo" }]);
  });

  it("no job now: jobTitle is the profile's job title; worksFor is empty without profile, or profile affiliation with profile", () => {
    expect(jobTitle({ cv: [cv[2]], profile }, new Date("2026-12-09T00:00:00Z"))).toBe("Typed title");
    expect(worksFor({ cv: [cv[2]], institutions }, new Date("2026-12-09T00:00:00Z"))).toEqual([]);
    // Jan 2027 transition gap: old job ended "2021 - 2027", next job starts "2027-02-01" -> falls back to shownProfile
    const gapCv = [
      job("From 2027", "PhD Research Fellow", "NTNU", { next: true, until: "2027-02-01" }),
      job("2021 - 2027", "Graduate Research Assistant", "Mahidol University"),
    ];
    const datedProfile = {
      identity: { name: "Htun Teza", job_title: "Graduate Research Assistant", affiliation: "Mahidol University" },
      dated: [{ id: "ntnu", from: "2027-01-19", identity: { job_title: "PhD Research Fellow", affiliation: "NTNU" } }],
    } as any;
    expect(worksFor({ cv: gapCv, institutions, profile: datedProfile }, new Date("2027-01-10T12:00:00Z")))
      .toEqual([{ "@type": "Organization", name: "Mahidol University", url: "https://mahidol.ac.th/" }]);
    expect(worksFor({ cv: gapCv, institutions, profile: datedProfile }, new Date("2027-01-20T12:00:00Z")))
      .toEqual([{ "@type": "Organization", name: "NTNU", url: "https://www.ntnu.no/" }]);
    expect(jobTitle({ cv: gapCv, profile: datedProfile }, new Date("2027-01-20T12:00:00Z"))).toBe("PhD Research Fellow");
  });
});

describe("builders on the fixtures", () => {
  let site: Site;
  beforeAll(async () => { site = await loadAll({ source: "fixtures" }); });

  it("Person: profile links, no email or phone; the home form is short", () => {
    const full = personLd(site, "full");
    const text = JSON.stringify(full);
    expect(full["@id"]).toBe(PERSON_ID);
    expect(full.sameAs).toContain("https://orcid.org/0000-0002-1076-9513");
    expect(full.jobTitle).toBeTruthy();
    expect(full.alumniOf).toHaveLength(2);
    for (const t of [text, JSON.stringify(personLd(site, "min"))]) expect(t).not.toMatch(/@mahidol\.ac\.th|gmail|\+66|email|telephone/i);
    const min = personLd(site, "min");
    expect(Object.keys(min).sort()).toEqual(["@id", "@type", "name", "sameAs", "url"]);
    // the logo duck PNG from house_style (owner, 2026-12-07), absolute, on the Brand (schema.org has no Person logo)
    expect(full.brand).toEqual({ "@type": "Brand", name: "Htun Teza", logo: "https://htunteza.com/house-style/logo/favicon/icon-512.png" });
    expect((websiteLd(site).publisher as any)["@id"]).toBe(PERSON_ID);
  });

  it("home Person (2026-12-09): the search description, jobTitle, worksFor, alumniOf; empty description: none", () => {
    const text = "Htun Teza studies when routinely collected clinical data can be reused.";
    const on = { ...site, settings: { ...site.settings, search_description: `  ${text} ` } } as Site;
    const me = websiteLd(on).publisher as any;
    expect(Object.keys(me).sort()).toEqual(["@id", "@type", "alumniOf", "description", "jobTitle", "name", "sameAs", "url", "worksFor"]);
    expect(me.description).toBe(text);
    expect(typeof me.jobTitle).toBe("string");
    for (const o of [...me.worksFor, ...me.alumniOf]) {
      expect(["Organization", "CollegeOrUniversity"]).toContain(o["@type"]);
      expect(o.name).toBeTruthy();
      if (o.url) expect(o.url).toMatch(/^https:\/\/\S+$/);
    }
    const off = { ...site, settings: { ...site.settings, search_description: "" } } as Site;
    expect((websiteLd(off).publisher as any).description).toBeUndefined();
    // another language's home: the same facts, no description
    const mm = homeLd(on, { ...defaultLanguage(site.settings), default: false } as any) as any;
    expect(mm["@type"]).toBe("Person");
    expect(mm.description).toBeUndefined();
    expect(mm.worksFor).toEqual(me.worksFor);
  });

  it("an archive post writes no datePublished; Burmese content is inLanguage my", () => {
    const archive = site.posts.find((p) => (p as any).archive && p.lang === "en")!;
    const [post] = blogPostingLd(archive, site);
    expect(post.datePublished).toBeUndefined();
    expect(post.dateModified).toBeUndefined();
    expect(post.inLanguage).toBe("my");
  });

  it("a work without DOI or venue writes no empty identifier, sameAs or isPartOf", () => {
    const w = { ...site.works[0], doi: "", pmid: "", venue: "", pdf_path: "" };
    const [art] = scholarlyArticleLd(w, site);
    for (const k of ["identifier", "sameAs", "isPartOf", "encoding"]) expect(art[k], k).toBeUndefined();
    expect(art.author).toContainEqual(expect.objectContaining({ "@id": PERSON_ID }));
  });
});
